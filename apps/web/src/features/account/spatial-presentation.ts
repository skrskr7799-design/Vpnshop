/** Geometry-only ticket. No order content, credentials, history state or storage. */
export type SpatialRect = {left:number;top:number;width:number;height:number};
export type SpatialOrigin = {id:string;rect:SpatialRect;width:number;height:number;created:number};
export const spatialLifetime=1500;
export function spatialTransform(origin:SpatialOrigin, target:SpatialRect, id:string, viewport:{width:number;height:number}, now:number, navigation:string): string|null {
  const a=origin.rect,b=target;
  if(navigation!=="PUSH" || id!==origin.id || origin.width!==viewport.width || origin.height!==viewport.height ||
    !Number.isFinite(now-origin.created) || now<origin.created || now-origin.created>spatialLifetime) return null;
  const visible=(r:SpatialRect)=>[r.left,r.top,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&
    r.left>=-1&&r.left+r.width<=viewport.width+1&&r.top>=0&&r.top<viewport.height;
  if(!visible(a)||!visible(b))return null;
  const x=a.width/b.width,y=a.height/b.height;
  if(x<.2||y<.2||x>1.2||y>1.2)return null;
  return `translate(${a.left-b.left}px, ${a.top-b.top}px) scale(${x}, ${y})`;
}

/** Return ticket is measured from the actual detail panel, never replayed from
 * the original PUSH ticket. Validate the inverse against the forward limits. */
export function spatialReturnTransform(origin:SpatialOrigin,target:SpatialRect,id:string,viewport:{width:number;height:number},now:number,navigation:string):string|null {
  if(navigation!=="POP" && navigation!=="PUSH")return null;
  const reverse={...origin,rect:target};
  if(!spatialTransform(reverse,origin.rect,id,viewport,now,"PUSH"))return null;
  const a=origin.rect,b=target;
  return "translate("+(a.left-b.left)+"px, "+(a.top-b.top)+"px) scale("+a.width/b.width+", "+a.height/b.height+")";
}
export function headerProgress(top:number):number {
  return Number.isFinite(top)?Math.max(0,Math.min(1,-top/40)):0;
}
