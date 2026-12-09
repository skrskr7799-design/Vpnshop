import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function captureAtelierNavigation({site,send,evaluate,until,rail}) {
  const output=process.env.MZT_ATELIER_EVIDENCE;
  assert.ok(output,"Fast browser evidence directory is required");
  const dir=join(output,site);
  await mkdir(dir,{recursive:true});
  async function capture(name){
    await until("document.fonts.status==='loaded'");
    const image=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(join(dir,name+".png"),Buffer.from(image.data,"base64"));
  }
  const results=[];
  const check=async(name,width,height,opened)=>{
    const actual=await evaluate(`(()=>{const root=document.querySelector(".mz-command-deck"),r=document.querySelector(${JSON.stringify(rail)}),bar=root.querySelector(".mz-deck-bar"),tiles=[...root.querySelectorAll(".mz-deck-groups a")],links=[...r.querySelectorAll("a.mz-nav-link")];const read=a=>{const svg=a.querySelector("svg"),rect=svg?.getBoundingClientRect(),target=a.getBoundingClientRect();return {path:a.getAttribute("href"),hasIcon:Boolean(svg&&svg.querySelector("path,circle,line,polyline,polygon,rect,ellipse")),decorative:svg?.getAttribute("aria-hidden")==="true",size:rect?[rect.width,rect.height]:null,target:[target.width,target.height],visible:a.checkVisibility()}};return {desktop:links.map(read),quick:[...bar.querySelectorAll("a")].map(read),tiles:tiles.map(read),open:root.dataset.open,overflow:document.documentElement.scrollWidth>innerWidth};})()`);
    assert.equal(actual.overflow,false,"Navigation overflow "+site+" "+width);
    assert.ok(actual.desktop.length>0&&actual.tiles.length>0&&actual.quick.length>0);
    for(const entry of [...actual.desktop,...actual.tiles,...actual.quick]){
      assert.ok(entry.hasIcon&&entry.decorative,"Missing decorative icon "+site+" "+entry.path);
      if(entry.visible) assert.ok(entry.size.every(n=>n>0&&n<=22.5),"Invalid rendered icon "+site+" "+entry.path+JSON.stringify(entry));
    }
    const desktop=actual.desktop.map(x=>x.path).sort();
    const tiles=actual.tiles.map(x=>x.path).filter(p=>site!=="web"||p!=="/account/notices").sort();
    assert.deepEqual(tiles,desktop,"One navigation route registry for desktop and deck");
    assert.equal(actual.open,String(opened));
    results.push({name,width,height,...actual});
    await capture(name);
  };
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until('document.querySelector(".mz-deck-more").checkVisibility()&&document.querySelector(".mz-command-deck").dataset.open==="false"');
  await check("mobile-closed",390,844,false);
  await evaluate('document.querySelector(".mz-deck-more").click()');
  await until('(()=>{const d=document.querySelector(".mz-command-deck"),c=d.querySelector(".mz-deck-clip"),s=d.querySelector(".mz-deck-scroll");return d.dataset.open==="true"&&getComputedStyle(s).opacity==="1"&&![...c.getAnimations(),...d.getAnimations()].some(a=>a.playState==="running"||a.pending);})()');
  await check("mobile-expanded",390,844,true);
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await until('document.querySelector(".mz-command-deck").dataset.open==="false"');
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await until("document.querySelector("+JSON.stringify(rail)+").checkVisibility()&&!document.querySelector('.mz-command-deck').checkVisibility()");
  await check("desktop",1280,900,false);
  await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await until('document.querySelector(".mz-deck-more").checkVisibility()');
  await writeFile(join(dir,"navigation.json"),JSON.stringify(results,null,2)+"\n");
}
