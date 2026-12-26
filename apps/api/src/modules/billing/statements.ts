import { sha256 } from "../../lib/crypto";
import { prisma } from "../../lib/prisma";
import { invoke } from "../payments/contract";
import { recordObservation } from "../payments/ledger";
import { movementsOf, observationSchema } from "../payments/provider";
import { fence, type ProviderRegistry } from "../payments/registry";
import { lockEntitlementAccount } from "../payments/store";
import { allocateObserved } from "../subscriptions/allocation";
import { current, type Claim } from "./queue";

export async function openWindow(registry:ProviderRegistry,account:string,revision:number,from:Date,to:Date) {
  if (!(to>from) || +to-+from>86400000) throw new RangeError("Statement window");
  return prisma.$transaction(async db=>{
    const binding=await registry.binding(db,account,revision,0,"WEB");
    const contract=binding?.context.api.listStatement;
    if (!binding || !contract || !binding.context.verified.includes("listStatement")) throw new Error("No statement contract");
    const id=sha256(JSON.stringify([account,revision,contract,from,to]));
    await db.$executeRaw`INSERT INTO mzt_finance.manifest(id,account,revision,environment,contract,source,actor,start_at,end_at)
      VALUES(${id},${account},${revision},${binding.context.environment},${contract},'api/utc/v1','billing',${from},${to})
      ON CONFLICT DO NOTHING`;
    const created=await db.$executeRaw`INSERT INTO mzt_finance.progress(manifest) VALUES(${id}) ON CONFLICT DO NOTHING`;
    if (created) await db.$queryRaw`SELECT 1 FROM mzt_finance.schedule(${account},'statement',${id},clock_timestamp())`;
    return id;
  });
}

type Window={start_at:Date;end_at:Date;revision:number;contract:string;cursor_next:string};
export async function importPage(registry:ProviderRegistry,j:Claim) {
  const [w]=await prisma.$queryRaw<Window[]>`SELECT m.*,p.cursor_next FROM mzt_finance.manifest m
    JOIN mzt_finance.progress p ON m.id=p.manifest WHERE m.id=${j.subject} AND m.account=${j.account} AND p.complete_to IS NULL`;
  if (!w) return null;
  const binding=await prisma.$transaction(async db=>{
    await fence(db,false);
    const pin=await registry.binding(db,j.account,w.revision,0,"WEB");
    if (!pin || pin.context.api.listStatement!==w.contract || pin.account.lifecycle==="SUSPENDED") throw new Error("Statement suspended");
    const latest=await registry.binding(db,j.account,pin.account.configVersion,0,"WEB");
    if (!latest?.context.verified.includes("listStatement")) throw new Error("Statement disabled");
    return {...pin,context:{...pin.context,secretRef:latest.context.secretRef,keyVersion:latest.context.keyVersion}};
  });
  const page=await invoke(binding.provider,binding.context,"listStatement",{from:w.start_at,to:w.end_at,cursor:w.cursor_next||undefined});
  if (page.rows.length>20 || (page.cursor!==undefined && (!page.cursor || page.cursor.length>256 || page.cursor===w.cursor_next))
    || (page.completeTo && (+page.completeTo!==+w.end_at || page.cursor)) ||
    (page.finalTo && (!page.completeTo || page.finalTo>page.completeTo))) throw new Error("Invalid page");
  if (!page.cursor && !page.completeTo) throw new Error("Unattested statement boundary");
  const rows=page.rows.map(row=>observationSchema.parse(row));
  const raw=JSON.stringify(rows);
  const digest=sha256(raw);
  await prisma.$transaction(async db=>{
    await lockEntitlementAccount(db,j.account);
    if (!await current(db,j)) {
      // The worker lost its checkpoint, not the provider's immutable evidence.
      for (const row of rows) if (movementsOf(row).length || row.dispute)
        await recordObservation(db,binding.account,row,"LOOKUP",undefined,"statement:"+digest);
      return;
    }
    const updated=await db.$executeRaw`UPDATE mzt_finance.progress SET cursor_next=${page.cursor??w.cursor_next},
      rows_seen=rows_seen+${rows.length},complete_to=${page.completeTo??null},final_to=${page.finalTo??null}
      WHERE manifest=${j.subject} AND cursor_next=${w.cursor_next} AND complete_to IS NULL`;
    if (!updated) return;
    await db.$executeRaw`INSERT INTO mzt_finance.page(manifest,cursor_in,cursor_out,digest,entries)
      VALUES(${j.subject},${w.cursor_next},${page.cursor??null},${digest},${raw}::jsonb)`;
    for (const row of rows) {
      await recordObservation(db,binding.account,row,"LOOKUP",undefined,"statement:"+digest);
      await allocateObserved(db,binding.account,row.externalPaymentId,row.merchantReference);
    }
  });
  return page.cursor?0:null;
}

// Walk the first uncovered instant, never a maximum cursor across holes.
// Limit the replay overlap to five minutes and schedule one bounded window per turn.
export async function coverGap(registry:ProviderRegistry,j:Claim,start:Date,now:Date) {
  const [range]=await prisma.$queryRaw<{edge:Date}[]>`WITH spans AS (
    SELECT range_agg(tstzrange(m.start_at,p.complete_to,'[)')) AS covered
    FROM mzt_finance.manifest m JOIN mzt_finance.progress p ON p.manifest=m.id
    WHERE m.account=${j.account} AND m.revision=${j.revision} AND p.complete_to>${start}
  ) SELECT upper(r) edge FROM spans,unnest(covered) r WHERE r @> ${start}::timestamptz`;
  const from=new Date(Math.max(+start,+(range?.edge??start)-300000));
  const to=new Date(Math.min(+from+86400000,+now));
  if (to>from) await openWindow(registry,j.account,j.revision,from,to);
  return +to<+now?60000:3600000;
}
