import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { BackgroundWake } from "../../lib/background";
import { claim,complete,deadline } from "./queue";

const epoch=randomUUID();
async function clear() {
  await prisma.$executeRaw`TRUNCATE mzt_finance.flight,mzt_finance.task,mzt_finance.lane,mzt_finance.scope,
    mzt_finance.page,mzt_finance.progress,mzt_finance.manifest`;
}
beforeEach(async()=>{
  await clear();
  await prisma.$executeRaw`INSERT INTO mzt_finance.scope(account,epoch,revision,horizon)
    VALUES ('a',${epoch}::uuid,1,interval '48 hours'),('b',${epoch}::uuid,1,interval '72 hours')`;
});
afterEach(clear);
function enqueue(a:string,k:string,id:string) {
  return prisma.$queryRaw`SELECT 1 FROM mzt_finance.schedule(${a},${k},${id},clock_timestamp())`;
}
it("fences expired claims and epoch changes, including delete/reinsert of a logical key",async()=>{
  await enqueue("a","lookup","one");
  const first=(await claim(epoch))!;
  expect(await claim(epoch)).toBeUndefined();
  await prisma.$executeRaw`UPDATE mzt_finance.task SET leased=clock_timestamp()-interval '1 second'`;
  const second=(await claim(epoch))!;
  expect(second.generation).toBeGreaterThan(first.generation);
  expect(await complete(first,null)).toBe(false);
  expect(await complete(second,null)).toBe(true);
  await enqueue("a","lookup","one");
  const third=(await claim(epoch))!;
  expect(third.generation).toBe(first.generation);
  expect(await complete(first,null)).toBe(false);
  await prisma.$executeRaw`UPDATE mzt_finance.scope SET epoch=gen_random_uuid()`;
  expect(await complete(third,null)).toBe(false);
  expect(await claim(epoch)).toBeUndefined();
});
it("bounds claims, rotates lanes and never mistakes a closed writer for closed recovery",async()=>{
  await enqueue("a","refund","one");
  expect(await deadline(epoch)).toBe(60000);
  await enqueue("a","recover","old");
  await enqueue("a","recover","other");
  await enqueue("a","reverse","chargeback");
  await enqueue("b","inbox","event");
  const jobs=(await Promise.all([claim(epoch),claim(epoch),claim(epoch)])).filter(j=>!!j);
  expect(jobs.map(j=>j.account).sort()).toEqual(["a","b"]);
  const a=jobs.find(j=>j.account==="a")!;
  expect(a.kind).toBe("recover");
  await complete(a,null);
  expect((await claim(epoch))?.kind).toBe("reverse");
});
it("rolls back a due and wakes only after a committed insert",async()=>{
  const listener=new BackgroundWake("mzt_billing_wake",()=>{throw new Error("Listener unavailable");});
  try {
    await listener.connect();
    expect(listener.listening).toBe(true);
    listener.beginScan();
    await expect(prisma.$transaction(async db=>{
      await db.$queryRaw`SELECT 1 FROM mzt_finance.schedule('a','inbox','event',clock_timestamp())`;
      throw new Error("rollback");
    })).rejects.toThrow("rollback");
    expect(await deadline(epoch)).toBe(60000);
    const waiting=listener.wait(4000);
    await enqueue("a","inbox","event");
    await waiting;
    expect(await deadline(epoch)).toBe(0);
  } finally {await listener.close();}
});

it("quarantines an orphaned writer across epochs without blocking local inbox recovery",async()=>{
  const {releaseTransport}=await import("./queue");
  await prisma.$executeRaw`UPDATE mzt_finance.scope SET dispatch=true`;
  await enqueue("a","refund","original");
  const orphan=(await claim(epoch,true))!;
  await prisma.$executeRaw`DELETE FROM mzt_finance.task`;
  const next=randomUUID();
  await prisma.$executeRaw`UPDATE mzt_finance.scope SET epoch=${next}::uuid`;
  await enqueue("b","refund","other");
  await enqueue("a","recover","original");
  expect(await claim(next,true)).toBeUndefined();
  expect(await deadline(next)).toBe(60000);
  await enqueue("a","inbox","callback");
  const local=(await claim(next,true))!;
  expect(local.kind).toBe("inbox");
  await complete(local,null);
  expect(await releaseTransport({...orphan,epoch:next})).toBe(false);
  expect(await releaseTransport(orphan)).toBe(true);
  const newer=(await claim(next,true))!;
  expect(await releaseTransport(orphan)).toBe(false);
  expect(await releaseTransport(newer)).toBe(true);
});
