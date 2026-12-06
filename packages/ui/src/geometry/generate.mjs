// Shared authoring source for the two responsive paint contours. No runtime JS.
import { readFileSync, writeFileSync } from "node:fs";
const coordinate = (value, end, inset) => {
  const v = value === '0px' ? inset : inset === '0px' ? value : `calc(${inset} + ${value})`;
  return end ? `calc(100% - ${v})` : v;
};
function contour(family, inner = false) {
  const inset = inner ? 'var(--mg-stroke)' : '0px';
  const radius = inner ? 'var(--mg-inner-radius)' : 'var(--mg-radius)';
  const cut = inner ? 'var(--mg-inner-cut)' : 'var(--mg-cut)';
  const transition = 'var(--mg-transition)';
  const half = `calc(${transition} / 2)`;
  const reach = `calc(${cut} + ${transition})`;
  const diagonal = `calc(${cut} - ${half})`;
  const xy = (corner, a, b) => {
    const [x,y,ex,ey] = [[a,b,true,false],[b,a,true,true],[a,b,false,true],[b,a,false,false]][corner];
    return `${coordinate(x,ex,inset)} ${coordinate(y,ey,inset)}`;
  };
  const clipped = i => family === 'cipher-quad' || (family === 'cipher-duo' && i % 2 === 0);
  const commands = [`${inner ? 'move to' : 'from'} ${xy(0,clipped(0)?reach:radius,'0px')}`];
  for(let i=0;i<4;i++){
    const c=clipped(i);
    if(i) commands.push(`line to ${xy(i,c?reach:radius,'0px')}`);
    if(c) commands.push(`curve to ${xy(i,diagonal,half)} with ${xy(i,cut,'0px')}`,`line to ${xy(i,half,diagonal)}`,`curve to ${xy(i,'0px',reach)} with ${xy(i,'0px',cut)}`);
    else commands.push(`curve to ${xy(i,'0px',radius)} with ${xy(i,'0px','0px')}`);
  }
  commands.push('close');
  return commands.join(',\n    ');
}
function geometryCss(){
  const families=['cipher-duo','cipher-quad'];
  return `/* MF-02B: opt-in geometry; legacy application geometry stays unchanged until migration. */
:root {
  --mzt-geometry-control: 12px;
  --mzt-geometry-card: 14px;
  --mzt-geometry-dialog: 16px;
  --mzt-geometry-panel: 16px;
  --mzt-geometry-dense: 8px;
  --mzt-geometry-chip: 10px;
  --mzt-geometry-cut: 20px;
  --mzt-geometry-transition: 6px;
  --mzt-geometry-stroke: 1px;
}
[data-mzt-geometry] {
  --mg-radius: var(--mzt-geometry-card);
  --mg-cut: var(--mzt-geometry-cut);
  --mg-transition: var(--mzt-geometry-transition);
  --mg-stroke: var(--mzt-geometry-stroke);
  --mg-inner-radius: max(0px, calc(var(--mg-radius) - var(--mg-stroke)));
  /* 2 - sqrt(2): inward parallel offset of a 45-degree line in inset coordinates. */
  --mg-inner-cut: calc(var(--mg-cut) - .585786438 * var(--mg-stroke));
  position: relative;
  isolation: isolate;
  border: var(--mg-stroke) solid var(--mzt-geometry-fallback-outline, var(--mz-line, #33303E));
  border-radius: var(--mg-radius);
  background: var(--mzt-geometry-fill, var(--mz-surface, #15131C));
}
[data-mzt-geometry="rounded"] { border-color: var(--mzt-geometry-outline, var(--mz-line, #33303E)); }
[data-mzt-geometry-size="control"] { --mg-radius: var(--mzt-geometry-control); }
[data-mzt-geometry-size="dialog"] { --mg-radius: var(--mzt-geometry-dialog); }
[data-mzt-geometry-size="panel"] { --mg-radius: var(--mzt-geometry-panel); }
[data-mzt-geometry-size="dense"] { --mg-radius: var(--mzt-geometry-dense); }
[data-mzt-geometry-size="chip"] { --mg-radius: var(--mzt-geometry-chip); }
/* Only card/panel/dialog surfaces may opt into a cut. Compact roles stay rounded. */
@supports (clip-path: shape(evenodd from 0 0, line to 100% 0, line to 100% 100%, close, move to 10px 10px, line to 20px 10px, line to 20px 20px, close)) {
  @media (forced-colors: none) {
${families.map(f=>`    [data-mzt-geometry="${f}"] {
      --mg-contour: shape(${contour(f)});
      --mg-ring: shape(evenodd ${contour(f)},\n    ${contour(f,true)});
    }`).join('\n')}
    :is([data-mzt-geometry="cipher-duo"], [data-mzt-geometry="cipher-quad"]):not([data-mzt-geometry-size="control"], [data-mzt-geometry-size="dense"], [data-mzt-geometry-size="chip"], [data-mzt-geometry-small]) {
      border-color: transparent;
      background: transparent;
    }
    :is([data-mzt-geometry="cipher-duo"], [data-mzt-geometry="cipher-quad"]):not([data-mzt-geometry-size="control"], [data-mzt-geometry-size="dense"], [data-mzt-geometry-size="chip"], [data-mzt-geometry-small])::before,
    :is([data-mzt-geometry="cipher-duo"], [data-mzt-geometry="cipher-quad"]):not([data-mzt-geometry-size="control"], [data-mzt-geometry-size="dense"], [data-mzt-geometry-size="chip"], [data-mzt-geometry-small])::after {
      content: "";
      position: absolute;
      inset: calc(-1 * var(--mg-stroke));
      pointer-events: none;
    }
    :is([data-mzt-geometry="cipher-duo"], [data-mzt-geometry="cipher-quad"]):not([data-mzt-geometry-size="control"], [data-mzt-geometry-size="dense"], [data-mzt-geometry-size="chip"], [data-mzt-geometry-small])::before {
      z-index: -2;
      background: var(--mzt-geometry-fill, var(--mz-surface, #15131C));
      clip-path: var(--mg-contour);
    }
    :is([data-mzt-geometry="cipher-duo"], [data-mzt-geometry="cipher-quad"]):not([data-mzt-geometry-size="control"], [data-mzt-geometry-size="dense"], [data-mzt-geometry-size="chip"], [data-mzt-geometry-small])::after {
      z-index: -1;
      background: var(--mzt-geometry-outline, var(--mz-line, #33303E));
      clip-path: var(--mg-ring);
    }
  }
}
@media (forced-colors: active) {
  [data-mzt-geometry] { border-color: CanvasText; background: Canvas; color: CanvasText; }
}
`;
}
const url = new URL("./geometry.css", import.meta.url);
const result = geometryCss();
if (process.argv.includes("--check")) {
  if (readFileSync(url, "utf8") !== result) throw new Error("Geometry CSS differs from contour source");
} else writeFileSync(url, result);
