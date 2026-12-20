// Lexical source inventory, not a semantic/dataflow audit. Non-display clock arithmetic is included for review.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
// CWA-03C: reviewed radius-token routing only, based on cd8ff55. Original asset/hero guards remain exact.
const protectedBlobs = {
  "apps/web/src/features/account/account.css": "d68cea7443c1cd5d3b8f939b68bd39403761018c",
  "apps/web/src/styles/global.css": "bc8d57b0ac96e09bf8c4d858a5a969881eb9551e",
  "packages/ui/src/assets/maze-v5-glints.svg": "4c02656f6c9a1fd05dc2625a40b89879c587b3e6",
  "packages/ui/src/assets/maze-v5.ts": "db267d0a0c93cd021c0d8b4bda3aed6e9ae6cea4",
  "packages/ui/src/maze.tsx": "d436f1fb4cb4fcffec063265ab3af3711200b02f",
  "packages/ui/src/style.css": "32fd158fd035e0c4e9c23aa126dad30b04690608",
};
const baseline = "89e58c61fcd220af5cf8f2bcf947b08b2dbe0b27";
for (const [path, expected] of Object.entries(protectedBlobs)) {
  const bytes = await readFile(join(root,path));
  const actual = createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  assert.equal(actual,expected,"Protected chronograph asset/style changed: "+path);
}
const commerce=await readFile(join(root,"apps/web/src/features/account/CommercePages.tsx"),"utf8");
const start=commerce.indexOf("function SubscriptionHero("), end=commerce.indexOf("export function DashboardPage()");
assert.ok(start>=0 && end>start);
const hero=commerce.slice(start,end);
let heroFingerprint=14695981039346656037n;
for(let i=0;i<hero.length;i++) heroFingerprint=BigInt.asUintN(64,(heroFingerprint^BigInt(hero.charCodeAt(i)))*1099511628211n);
// RF-04 F10 + RPI-04 UX-04: the only newly reviewed change is the device
// registrationLabel projection (finite, unlimited and inherited limits).
// All layout, artwork, MonitorIcon and remaining hero source stay protected.
assert.equal(hero.length,4942,"Protected SubscriptionHero length changed");
assert.equal(heroFingerprint.toString(16),"7e50b8c886eef948","Protected SubscriptionHero source changed");
const matches=[], sharedImports=[];
let files=0;
async function scan(dir){
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const absolute=join(dir,entry.name);
    if(entry.isDirectory()){await scan(absolute);continue;}
    if(!/\.tsx?$/.test(entry.name)||/\.(test|spec)\./.test(entry.name))continue;
    const path=relative(root,absolute).replaceAll("\\","/");
    const source=await readFile(absolute,"utf8");
    files++;
    for(const [i,line] of source.split("\n").entries()){
      const pattern=/\btoLocale(?:String|DateString|TimeString)\(|Intl\.(?:NumberFormat|DateTimeFormat|PluralRules)|\btoFixed\(|\bDate\.parse\(|\bnew Date\(|\bformatMinorAmount\(/;
      if(pattern.test(line)) matches.push({path,line:i+1,source:line.trim()});
      if(/@vpn\/shared\/(?:format\/|money-display)/.test(line)) sharedImports.push({path,line:i+1,source:line.trim()});
    }
  }
}
for(const dir of ["apps/admin/src","apps/web/src","packages/ui/src"]) await scan(join(root,dir));
matches.sort((a,b)=>a.path.localeCompare(b.path)||a.line-b.line);
sharedImports.sort((a,b)=>a.path.localeCompare(b.path)||a.line-b.line);
const report={baseline,files,protectedBlobs,heroFingerprint:heroFingerprint.toString(16),matches,sharedImports};
if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(report,null,2)+"\n");
console.log("MZT format inventory:",files,"source files,",matches.length,"lexical formatting/clock sites,",sharedImports.length,"narrow imports;",Object.keys(protectedBlobs).length,"protected blobs + hero unchanged");
for(const entry of matches) console.log(entry.path+":"+entry.line,entry.source);
