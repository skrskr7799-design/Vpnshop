import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";

const output = process.argv[2];
assert.ok(output,"Output file is required");
const result = {};
for (const site of ["web", "admin"]) {
  const assets=join("apps",site,"dist","assets");
  const files=[];
  for(const name of (await readdir(assets)).sort()){
    if(!/\.(js|css)$/.test(name))continue;
    const content=await readFile(join(assets,name));
    files.push({name,bytes:content.length,gzip:gzipSync(content).length});
  }
  const js=files.filter(f=>f.name.endsWith(".js"));
  assert.ok(js.length,"Expected production JS chunks for "+site);
  const entry=js.find(f=>/^index-.*\.js$/.test(f.name));
  const css=files.find(f=>/^index-.*\.css$/.test(f.name));
  result[site]={files,jsBytes:js.reduce((n,f)=>n+f.bytes,0),jsGzip:js.reduce((n,f)=>n+f.gzip,0),entryJsGzip:entry?.gzip??null,entryCssGzip:css?.gzip??null};
}
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify(result,null,2)+"\n");
console.log(JSON.stringify(Object.fromEntries(Object.entries(result).map(([site,{jsBytes,jsGzip,entryJsGzip,entryCssGzip}])=>[site,{jsBytes,jsGzip,entryJsGzip,entryCssGzip}]))));
// Same existing limits as scripts/visual-qa.mjs; no budget increase.
for(const [site,{entryJsGzip,entryCssGzip}] of Object.entries(result)){
  assert.ok(entryJsGzip!==null&&entryJsGzip<=150*1024,`${site} first route JS gzip budget: ${entryJsGzip} bytes / ${150*1024}`);
  assert.ok(entryCssGzip!==null&&entryCssGzip<=25*1024,`${site} first route CSS gzip budget: ${entryCssGzip} bytes / ${25*1024}`);
}
