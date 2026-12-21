"""Print a schema-wide review index and capacity scenarios. No connection needed."""
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[3] / "apps/api"
schema = (root / "prisma/schema.prisma").read_text()
sources = {str(p.relative_to(root / "src")):p.read_text() for p in (root / "src").rglob("*.ts")
           if not p.name.endswith(".test.ts") and "test" not in p.parts}
profiles = {
    "ledger": "Subscription Order Payment PaymentTransaction OrderAllocation PeriodGrant Adjustment RefundIntent PaymentCase WebhookEvent MerchantAccount",
    "authority": "AdminCommand AuditLog AdminConfirmation AdminOperationalSettings CustomerIdentityLimit ServiceHold OfferVersion PlanPrice Plan",
    "panel": "PanelObservation DesiredAssignment PanelBinding PanelInventory PanelInventoryFinding PanelAccessAction ContactQuarantine",
    "runtime": "FulfillmentJob FulfillmentLease WorkerHeartbeat PanelCooldown",
    "identity": "User AuthIdentity MztName PasskeyCredential StaffCredential AdminTotp AdminRecoveryCode",
    "temporary": "Session SessionFamily PendingRegistration VerificationToken AdminSession OAuthFlow IdentityProof AuthMailWindow StaffChallenge StaffInvite StaffReset PasskeyChallenge AdminAudiencePreview",
    "delivery": "NotificationOutbox",
    "audience": "AudienceCampaign AudienceCampaignRecipient OfferPublication CustomerNotice CustomerSegment",
    "support": "SupportCase SupportMessage SupportEvent SupportReadCursor StaffOperationalRead",
}
classified = {name:key for key, values in profiles.items() for name in values.split()}
stats = {}
width = {}
for line in Path(sys.argv[1]).read_text().splitlines():
    fields = line.split("|")
    if len(fields)==11:
        stats[fields[0]] = fields[1:]
    if len(fields)==2 and fields[0] in classified:
        width[fields[0]]=fields[1]
models = dict(re.findall(r'^model (\w+) \{(.*?)^\}',schema,re.M|re.S))
assert set(models)==set(classified),set(models)^set(classified)
print("| Relation | Class | FK targets | Sample B | Heap+TOAST / indexes KiB | I/U/HOT/D | Example application sites |")
print("|---|---|---|---|---|---|---|")
for name, definition in models.items():
    attr = name[0].lower()+name[1:]
    sites = {}
    for file, text in sources.items():
        for action in re.findall(r'\.'+attr+r'\.(\w+)',text):
            tag = {"create":"I","update":"U","delete":"D","upsert":"IU"}.get(action.removesuffix("ManyAndReturn").removesuffix("Many"),"R")
            sites.setdefault(tag, file)
        for sql, tag in (("INSERT INTO","I"),("UPDATE","U"),("DELETE FROM","D")):
            if re.search(sql+r'\s+"'+name+'"',text):
                sites.setdefault(tag,file)
    refs = re.findall(r'^\s*\w+\s+(\w+)\??\s+@relation\([^\n]*fields:',definition,re.M)
    row = stats[name]
    files = ", ".join(k+" "+Path(v).name for k,v in sorted(sites.items()))
    print(f"| {name} | {classified[name]} | {', '.join(refs) or '—'} | {width.get(name) or '—'} | {int(row[0])//1024}/{int(row[1])//1024} | {'/'.join(row[4:8])} | {files or 'SQL / relations'} |")
print()
print("| Clients | Days | Requested M | Capacity case M | Table GiB | Index GiB | Insert WAL GiB | Other MiB |")
print("|---|---|---|---|---|---|---|---|")
for clients in (100,1000,5000,10000):
    for days in (30,90,180,365,730):
        demand=clients*0.8*1440*days
        volume=min(demand,408*0.75*1440*days)
        other=clients*(8192+days*(.1*2048+1/30*8192+2/30*1536+1/100*4096))
        print(f"| {clients} | {days} | {demand/1e6:.2f} | {volume/1e6:.2f} | {volume*234.39/2**30:.2f} | {volume*151.49/2**30:.2f} | {volume*556.36/2**30:.2f} | {other/2**20:.1f} |")
