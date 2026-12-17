import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** Additional actual interaction-state images, separate from the existing
 * viewport matrix. All callers run only against local synthetic fixtures. */
export async function captureContextualState({site,name,selector,send,evaluate}) {
  if (!process.env.MZT_VISUAL_DIR || process.env.MZT_CAPTURE_SCREENSHOTS==="false") return;
  const output=join(process.env.MZT_VISUAL_DIR,"contextual",site);
  await mkdir(output,{recursive:true});
  const previous=await evaluate("({x:scrollX,y:scrollY,width:innerWidth})");
  try {
    if(selector)await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e?.checkVisibility())throw Error("Missing contextual capture target");e.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});})()`);
    await delay(200);
    const image=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(join(output,name+"-"+previous.width+".png"),Buffer.from(image.data,"base64"));
    console.log("CX-07 visual evidence "+site+"/"+name+"-"+previous.width+".png");
  } finally {
    if(selector)await evaluate(`window.scrollTo({left:${previous.x},top:${previous.y},behavior:"instant"})`);
  }
}
