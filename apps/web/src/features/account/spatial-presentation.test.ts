import {describe,expect,it} from "vitest";
import {spatialTransform,type SpatialOrigin} from "./spatial-presentation";
const origin:SpatialOrigin={id:"order",rect:{left:16,top:100,width:328,height:180},width:360,height:800,created:10};
const destination={left:16,top:180,width:328,height:360};
const viewport={width:360,height:800};
describe("CX-06 spatial route evidence",()=>{
  it("uses the actual measured origin and destination",()=>{
    expect(spatialTransform(origin,destination,"order",viewport,100,"PUSH")).toBe("translate(0px, -80px) scale(1, 0.5)");
  });
  it("never replays on POP, wrong record, stale ticket or viewport change",()=>{
    for(const [id,size,time,nav] of [["order",viewport,100,"POP"],["different",viewport,100,"PUSH"],["order",viewport,1511,"PUSH"],["order",{width:390,height:800},100,"PUSH"]] as const)
      expect(spatialTransform(origin,destination,id,size,time,nav)).toBeNull();
  });
  it("fails closed for offscreen or invalid geometry",()=>{
    for(const rect of [{...destination,top:900},{...destination,width:0},{...destination,left:-10},{...destination,height:NaN}])
      expect(spatialTransform(origin,rect,"order",viewport,100,"PUSH")).toBeNull();
  });
});
