// RF-04B: AST inventory, not a proof of runtime reachability or contextual correctness.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const require=createRequire(join(root,"packages/ui/package.json"));
const ts=require("typescript");
const master=JSON.parse(await readFile(join(root,"docs/design/atelier/MZT-Icon-Master-1.0.json"),"utf8"));
const registry=await readFile(join(root,"packages/ui/src/icons.tsx"),"utf8");
const legacy=new Set([...registry.matchAll(/^  (\w+): "/gm)].map(x=>x[1]));
const files=[],sites=[],named=new Map(),assets=[],dynamic=[];
const compatibilityNames=["SupportStatusSymbol","SupportPrioritySymbol","MobileNavigation","MobileSidebar","emptyIcons"];
const compatibility=Object.fromEntries(compatibilityNames.map(name=>[name,[]]));
const iconFields=new Set(["icon","headerIcon","emptyIcon","leadingIcon","iconName"]);
function location(file,node,path){const pos=file.getLineAndCharacterOfPosition(node.getStart(file));return {path,line:pos.line+1,column:pos.character+1};}
function record(file,node,path,kind,extra={}){sites.push({...location(file,node,path),kind,...extra,source:node.getText(file).replace(/\s+/g," ").slice(0,240)});}
function textOf(node){return node&&(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))?node.text:undefined;}
async function scan(dir){
  for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const absolute=join(dir,entry.name),path=relative(root,absolute).replaceAll("\\","/");
    if(entry.isDirectory()){await scan(absolute);continue;}
    if(/\.(svg|png|ico|webp|woff2|webmanifest)$/i.test(entry.name)){assets.push(path);continue;}
    if(!/\.tsx?$/.test(entry.name)||/\.(test|spec)\./.test(entry.name)||/\.d\.ts$/.test(entry.name))continue;
    files.push(path);
    const code=await readFile(absolute,"utf8");
    const file=ts.createSourceFile(path,code,ts.ScriptTarget.Latest,true,entry.name.endsWith(".tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
    assert.equal(file.parseDiagnostics.length,0,"Syntax diagnostics: "+path);
    const aliases=new Map(),compatAliases=new Map();
    for(const node of file.statements){
      if(!ts.isImportDeclaration(node))continue;
      const mod=textOf(node.moduleSpecifier),bindings=node.importClause?.namedBindings;
      if(bindings&&ts.isNamedImports(bindings)){
        for(const b of bindings.elements){
          const name=(b.propertyName??b.name).text;
          if(compatibilityNames.includes(name))compatAliases.set(b.name.text,name);
        }
      }
      if(mod?.includes("atelier")&&bindings&&ts.isNamedImports(bindings)){
        for(const b of bindings.elements){const name=(b.propertyName??b.name).text;if(!name.endsWith("Icon"))continue;aliases.set(b.name.text,name);if(!named.has(name))named.set(name,[]);named.get(name).push({...location(file,b,path),kind:"import"});}
      }
    }
    function walk(node){
      if(ts.isIdentifier(node)){
        const name=compatAliases.get(node.text)??node.text;
        if(compatibilityNames.includes(name)){
          const parent=node.parent;
          const kind=ts.isImportSpecifier(parent)?"import":ts.isExportSpecifier(parent)?"reexport":
            (ts.isFunctionDeclaration(parent)||ts.isVariableDeclaration(parent))&&parent.name===node?"declaration":
            (ts.isJsxOpeningElement(parent)||ts.isJsxSelfClosingElement(parent))&&parent.tagName===node?"jsx":
            ts.isJsxClosingElement(parent)&&parent.tagName===node?"jsx-close":"reference";
          compatibility[name].push({...location(file,node,path),kind});
        }
      }
      if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node)||ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){
        const spec=ts.isCallExpression(node)?node.arguments[0]:node.moduleSpecifier;
        const mod=textOf(spec);
        if(mod&&/(?:@atelier\/icons|@vpn\/ui\/atelier)\/dynamic(?:\/|$)/.test(mod))dynamic.push({...location(file,node,path),module:mod});
      }
      if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
        const tag=node.tagName.getText(file);
        if(tag==="svg")record(file,node,path,"inline-svg");
        if(tag==="Icon"){
          const attr=node.attributes.properties.find(p=>ts.isJsxAttribute(p)&&p.name.getText(file)==="name");
          const val=attr?.initializer;const value=textOf(val)??(val&&ts.isJsxExpression(val)?textOf(val.expression):undefined);
          record(file,node,path,value?"legacy-jsx":"legacy-jsx-dynamic",{value:value??null});
        }
        if(aliases.has(tag))named.get(aliases.get(tag)).push({...location(file,node,path),kind:"jsx"});
      }
      if(ts.isJsxAttribute(node)&&iconFields.has(node.name.getText(file))){
        const init=node.initializer,expr=init&&ts.isJsxExpression(init)?init.expression:init,value=textOf(expr);
        if(value&&legacy.has(value))record(file,node,path,"legacy-prop",{value});
        else if(expr&&!value){
          record(file,node,path,"icon-prop-expression");
          if(ts.isIdentifier(expr)&&aliases.has(expr.text))named.get(aliases.get(expr.text)).push({...location(file,node,path),kind:"prop"});
        }
      }
      if(ts.isPropertyAssignment(node)&&iconFields.has(node.name.getText(file).replace(/["']/g,""))){
        const value=textOf(node.initializer);
        if(value&&legacy.has(value))record(file,node,path,"legacy-object-property",{value});
        else record(file,node,path,"icon-object-expression");
      }
      if(ts.isStringLiteral(node)&&legacy.has(node.text)&&!ts.isImportDeclaration(node.parent)){
        // Candidate strings include business data and status keys: never classify automatically as icons.
        record(file,node,path,"legacy-key-candidate",{value:node.text});
      }
      ts.forEachChild(node,walk);
    }
    walk(file);
  }
}
for(const dir of ["apps/admin/src","apps/web/src","packages/ui/src","apps/admin/public","apps/web/public"]){
  try{await scan(join(root,dir));}catch(error){if(error.code!=="ENOENT"||!dir.endsWith("/public"))throw error;}
}
const rows=master.rows.map(row=>({id:row.id,pass:row.pass,label:row.label,decision:row.decision,originalAnchors:row.source_anchors,components:(row.sdk_components??[]).map(name=>({name,locations:named.get(name)??[]}))}));
const summary={sourceFiles:files.length,assetFiles:assets.length,mapRows:rows.length,namedFamiliesImported:named.size,counts:Object.fromEntries([...new Set(sites.map(s=>s.kind))].sort().map(k=>[k,sites.filter(s=>s.kind===k).length])),dynamicImports:dynamic.length};
const compatibilitySummary=Object.fromEntries(Object.entries(compatibility).map(([name,locations])=>[name,{
  applicationReferences:locations.filter(site=>site.path.startsWith("apps/")&&!["import","reexport","declaration","jsx-close"].includes(site.kind)).length,
  sharedReferences:locations.filter(site=>site.path.startsWith("packages/ui/")&&!["import","reexport","declaration","jsx-close"].includes(site.kind)).length,
  declarations:locations.filter(site=>site.kind==="declaration").length,
  imports:locations.filter(site=>site.kind==="import").length,
  reexports:locations.filter(site=>site.kind==="reexport").length
}]));
// Verify the intake baseline, not whatever happens to be present in HEAD.
const protectedManifest=JSON.parse(await readFile(join(root,"docs/design/atelier/RF-04B_PROTECTED_ORIGINALS.json"),"utf8"));
function fingerprint(text){
  let hash=14695981039346656037n;
  for(let i=0;i<text.length;i++)hash=BigInt.asUintN(64,(hash^BigInt(text.charCodeAt(i)))*1099511628211n);
  return {length:text.length,fnv1a64:hash.toString(16).padStart(16,"0")};
}
const protectedEvidence=[];
for(const entry of protectedManifest.files){
  const bytes=await readFile(join(root,entry.path));
  const actual=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  protectedEvidence.push({path:entry.path,kind:"git-blob",expected:entry.gitBlobSha1,actual,match:actual===entry.gitBlobSha1});
}
for(const entry of protectedManifest.sections){
  const source=await readFile(join(root,entry.path),"utf8");
  const start=source.indexOf(entry.start),end=source.indexOf(entry.end,start+entry.start.length);
  const actual=start>=0&&end>=0&&source.indexOf(entry.start,start+entry.start.length)===-1?fingerprint(source.slice(start,end)):null;
  protectedEvidence.push({path:entry.path,label:entry.label,kind:"source-slice",expected:{length:entry.length,fnv1a64:entry.fnv1a64},actual,match:actual?.length===entry.length&&actual?.fnv1a64===entry.fnv1a64});
}
const report={summary,compatibilitySummary,compatibility,protectedEvidence,limitations:["AST inventory only: dynamic expressions need caller tracing; import presence does not establish implementation of a map row.","Protected illustrations and unused compatibility definitions may legitimately appear. No automatic replacements.","Compatibility reference counts are lexical (including imported aliases); namespace access, computed references and transitive runtime reachability need independent review. Zero references does not authorize deletion."],files,assets,rows,sites,dynamic};
const output=resolve(process.argv[2]??"atelier-final-inventory.json");await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2)+"\n");
console.log("RF-04B inventory",JSON.stringify(summary));
console.log("RF-04B compatibility references",JSON.stringify(compatibilitySummary));
assert.equal(new Set(rows.map(r=>r.id)).size,204,"Master decision count/uniqueness changed");
assert.equal(rows.length,204,"Master row count changed");
assert.deepEqual(dynamic,[],"Full Atelier dynamic registry must not be imported");
console.log("RF-04B protected originals",JSON.stringify({verified:protectedEvidence.filter(x=>x.match).length,total:protectedEvidence.length}));
assert.equal(protectedManifest.files.length,25,"Protected file inventory count changed");
assert.equal(protectedManifest.sections.length,6,"Protected source slice count changed");
assert.deepEqual(protectedEvidence.filter(x=>!x.match),[],"Protected original geometry changed; explicit review required");
