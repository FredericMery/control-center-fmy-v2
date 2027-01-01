import { personalInitial } from "./personalBrand";

export const HOME_BOARD_WIDTH = 360;
export const HOME_BOARD_HEIGHT = 420;
export const HOME_TILE_WIDTH = 56;
export const HOME_TILE_HEIGHT = 40;
// Preserve the approved spacing, slot selection and letter imbrication.
// Only the visible modules get smaller.
const HOME_SLOT_WIDTH = 64;
const HOME_SLOT_HEIGHT = 46;
export const HOME_STROKE_WIDTH = 114;
export const HOME_ADD_DIAMETER = 62;
export type TileShape = "rounded";
export type HomeTile = { x: number; y: number; w: number; h: number; shape: TileShape };
export type HomeLetterLayout = { outline?: string; strokePath?: string; add: HomeTile; tiles: HomeTile[] };

// Every letter is constructed around the same fixed-size rectangles. Never
// shrink a tile to fit a stroke: the stroke wraps the tile instead.
const tile = (cx: number, cy: number): HomeTile => ({
  x: cx - HOME_TILE_WIDTH / 2, y: cy - HOME_TILE_HEIGHT / 2,
  w: HOME_TILE_WIDTH, h: HOME_TILE_HEIGHT, shape: "rounded",
});

const fOutline = "M32 10 H323 Q350 10 350 37 V69 Q350 96 323 96 H130 Q121 96 121 105 V130 Q121 139 130 139 H299 Q326 139 326 166 V198 Q326 225 299 225 H130 Q121 225 121 234 V382 Q121 410 94 410 H37 Q10 410 10 383 V37 Q10 10 32 10 Z";

type Skeleton = { paths: string[]; add: string };
// Long straight strokes only. The SVG renderer rounds every join and cap;
// module positions may be sampled along a stroke but never enter the path.
const skeletons: Record<string, Skeleton> = {
  B: {paths:["04 00 20 22 02","22 24 04"],add:"12"},
  C: {paths:["20 00 04 24"],add:"02"},
  D: {paths:["04 00 10 21 23 14 04"],add:"02"},
  E: {paths:["20 00 04 24","02 22"],add:"12"},
  G: {paths:["20 00 04 24 22 12"],add:"12"},
  H: {paths:["00 04","20 24","02 22"],add:"12"},
  I: {paths:["00 20","10 14","04 24"],add:"12"},
  J: {paths:["00 20 24 04 03"],add:"22"},
  K: {paths:["00 04","20 02 24"],add:"02"},
  L: {paths:["00 04 24"],add:"02"},
  M: {paths:["04 00 12 20 24"],add:"12"},
  N: {paths:["04 00 24 20"],add:"12"},
  O: {paths:["00 20 24 04 00"],add:"02"},
  P: {paths:["04 00 20 22 02"],add:"02"},
  Q: {paths:["00 20 24 04 00","12 24"],add:"12"},
  R: {paths:["04 00 20 22 02","12 24"],add:"12"},
  S: {paths:["20 00 02 22 24 04"],add:"12"},
  T: {paths:["00 20","10 14"],add:"12"},
  U: {paths:["00 04 24 20"],add:"14"},
  V: {paths:["00 14 20"],add:"14"},
  W: {paths:["00 04 12 24 20"],add:"12"},
  X: {paths:["00 24","20 04"],add:"12"},
  Y: {paths:["00 12 20","12 14"],add:"12"},
  Z: {paths:["00 20 04 24"],add:"12"},
};

type Point = [number, number];
const gridPoint = (key: string): Point => [64 + Number(key[0])*116, 60 + Number(key[1])*75];
const pathFrom = (points: Point[]) => points.map(([x,y],i) => `${i===0?"M":"L"}${x} ${y}`).join(" ");

// Only the transitions are curved: each actual edge remains one straight
// SVG line. A quadratic fillet avoids a succession of tiny bevel segments.
export function roundedHomeStroke(path:string|undefined, radius=15):string {
  if(!path)return "";
  const fmt=(p:Point)=>p.map(n=>Number(n.toFixed(3))).join(" ");
  const trim=(corner:Point,neighbor:Point,d:number):Point=>{
    const distance=Math.hypot(neighbor[0]-corner[0],neighbor[1]-corner[1]);
    return [corner[0]+(neighbor[0]-corner[0])*d/distance,corner[1]+(neighbor[1]-corner[1])*d/distance];
  };
  return (path.match(/M[^M]+/g)||[]).map(part=>{
    let points=Array.from(part.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g),m=>[Number(m[1]),Number(m[2])] as Point);
    const same=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
    points=points.filter((p,i)=>i===0||!same(p,points[i-1]));
    if(points.length<2)return points.length?`M${fmt(points[0])}`:"";
    const closed=points.length>3&&same(points[0],points[points.length-1]);
    if(closed)points.pop();
    const corners=points.map((p,i)=>{
      if(!closed&&(i===0||i===points.length-1))return {entry:p,exit:p,curve:false};
      const prev=points[(i+points.length-1)%points.length],next=points[(i+1)%points.length];
      const a=Math.hypot(prev[0]-p[0],prev[1]-p[1]),b=Math.hypot(next[0]-p[0],next[1]-p[1]);
      const cross=(p[0]-prev[0])*(next[1]-p[1])-(p[1]-prev[1])*(next[0]-p[0]);
      if(!a||!b||Math.abs(cross)<.001)return {entry:p,exit:p,curve:false};
      const d=Math.min(radius,a/4,b/4);
      return {entry:trim(p,prev,d),exit:trim(p,next,d),curve:true};
    });
    let result=`M${fmt(corners[0].entry)}`;
    for(let i=0;i<points.length;i++){
      const c=corners[i];
      if(i)result+=` L${fmt(c.entry)}`;
      if(c.curve)result+=` Q${fmt(points[i])} ${fmt(c.exit)}`;
    }
    return result+(closed?" Z":"");
  }).join(" ");
}

export const HOME_MODULE_ORDER = ["pro","memoire","perso","expenses","planning","reunions","courrier","emails","english"];
export function homeLetterLayout(initial: string): HomeLetterLayout {
  const letter = personalInitial(initial);
  if (letter === "F") return {
    outline: fOutline,
    add: tile(166,181),
    tiles: [tile(53,55),tile(138,55),tile(223,55),tile(64,181),tile(268,181),tile(64,256),tile(64,318),tile(307,55),tile(64,380)],
  };
  if (letter === "A") {
    const apex:Point=[180,60], left:Point=[64,360], right:Point=[296,360];
    const legX=(y:number,side:number)=>180+side*(y-60)*116/300;
    const crossY=234;
    const at=(y:number,side:number):Point=>[legX(y,side),y];
    return {
      strokePath: [pathFrom([left,apex,right]),pathFrom([at(crossY,-1),at(crossY,1)])].join(" "),
      add: tile(180,crossY),
      tiles: [tile(...apex),...([154,crossY,296,360].flatMap(y=>[tile(...at(y,-1)),tile(...at(y,1))]))],
    };
  }
  const skeleton = skeletons[letter] || skeletons.H;
  const nodes = skeleton.paths.map(path => path.split(" "));
  const addPoint = gridPoint(skeleton.add);
  const paths = nodes.map(path => path.map(gridPoint));
  const grid = Array.from({length:5},(_,row)=>Array.from({length:3},(_,col)=>gridPoint(`${col}${row}`))).flat();
  const original = grid.filter(p=>paths.some(path=>path.slice(1).some((b,i)=>segmentDistanceSquared(p,path[i],b)<.0001)))
    .filter(p=>p[0]!==addPoint[0]||p[1]!==addPoint[1]);
  // Search the existing strokes for additional cards without changing the
  // outline, the card proportions or the central button's clearance.
  const extras: Point[] = [];
  for (const path of paths) {
    for (let i=1;i<path.length;i++) {
      const [x0,y0]=path[i-1], [x1,y1]=path[i];
      const divisions = Math.floor(Math.max(Math.abs(x1-x0)/(HOME_SLOT_WIDTH+6), Math.abs(y1-y0)/(HOME_SLOT_HEIGHT+6)));
      for(let j=1;j<divisions;j++) extras.push([x0+(x1-x0)*j/divisions,y0+(y1-y0)*j/divisions]);
    }
  }
  const fits = (p: Point, selected: Point[]) =>
    (Math.abs(p[0]-addPoint[0]) >= (HOME_SLOT_WIDTH+HOME_ADD_DIAMETER)/2+4 ||
     Math.abs(p[1]-addPoint[1]) >= (HOME_SLOT_HEIGHT+HOME_ADD_DIAMETER)/2+4) &&
    selected.every(q => Math.abs(p[0]-q[0]) >= HOME_SLOT_WIDTH+6 || Math.abs(p[1]-q[1]) >= HOME_SLOT_HEIGHT+6);
  const selected: Point[] = [];
  for(const p of [...original,...extras]) {
    if(selected.length===HOME_MODULE_ORDER.length) break;
    if(fits(p,selected)) selected.push(p);
  }
  return {
    strokePath: paths.map(pathFrom).join(" "),
    add: tile(...addPoint),
    tiles: selected.map(p => tile(...p)),
  };
}

export const TILE_PATHS: Record<TileShape,string> = {
  rounded: "M20 3 H80 Q97 3 97 20 V80 Q97 97 80 97 H20 Q3 97 3 80 V20 Q3 3 20 3 Z",
};

// The secondary initial is only used on the interactive dashboard, never
// on the installable app icon or manifest.
export function surnameFromMetadata(metadata: Record<string, unknown> | undefined): string {
  for (const key of ["last_name", "family_name"]) {
    const value = metadata?.[key];
    if (typeof value === "string") return value.trim().slice(0,60);
  }
  return "";
}

export const HOME_SECONDARY_STROKE = 84;
export function surnameCornerRadius(initial:string):number {
  return "ABKMNRVWXYZ".includes(personalInitial(initial)) ? 7 : 12;
}
// Deliberate horizontal swipes only; taps and vertical gestures stay untouched.
export function isHomeLetterSwipe(dx:number,dy:number):boolean {
  return Math.abs(dx)>=45 && Math.abs(dx)>Math.abs(dy)*1.35;
}
export const HOME_LETTER_GAP = 9;
export type HomeSecondaryLetter = { initial: string; strokePath: string; tiles: HomeTile[] };
export type HomeMonogramLayout = HomeLetterLayout & { secondary?: HomeSecondaryLetter; boardWidth?: number };

const secondarySkeleton = (letter: string): Point[][] => {
  // The B needs a waist between its two lobes; two stacked rectangles
  // with a shared vertical edge hide this defining silhouette.
  if(letter==="B") return [[[0,1],[0,0]],[[0,0],[.55,0],[1,.25],[.55,.5],[0,.5]],[[0,.5],[.55,.5],[1,.75],[.55,1],[0,1]]];
  if(letter==="A") return [[[0,1],[.5,0],[1,1]],[[.21,.58],[.79,.58]]];
  if(letter==="M") return [[[0,1],[0,0],[.5,.5],[1,0],[1,1]]];
  if(letter==="F") return [[[0,1],[0,0],[1,0]],[[0,.5],[.82,.5]]];
  const skeleton=skeletons[letter] || skeletons.H;
  return skeleton.paths.map(path=>path.split(" ").map(key=>[Number(key[0])/2,Number(key[1])/4] as Point));
};
// Distinguishing features, in each glyph's own normalized coordinates.
// Each group matters independently: e.g. both bowls of B, not its stem.
// Nothing here changes the actual path or the size of the clickable tools.
const characteristicFeatures:Record<string,Point[][]>={
  A:[[[.5,0],[.3,.4],[.7,.4]],[[.25,.58],[.5,.58],[.75,.58]]],
  B:[[[.7,.08],[1,.25],[.7,.42]],[[.7,.58],[1,.75],[.7,.92]]],
  C:[[[1,0],[.5,0]],[[1,1],[.5,1]],[[0,.4],[0,.6]]],
  D:[[[.5,0],[.75,.125],[1,.25]],[[1,.5],[1,.75],[.75,.875]]],
  E:[[[.5,0],[1,0]],[[.5,.5],[1,.5]],[[.5,1],[1,1]]],
  F:[[[.5,0],[1,0]],[[.4,.5],[.82,.5]]],
  G:[[[1,0],[.5,0]],[[1,.75],[1,.5],[.5,.5]]],
  H:[[[0,.25],[0,.75]],[[1,.25],[1,.75]],[[.35,.5],[.65,.5]]],
  I:[[[0,0],[1,0]],[[0,1],[1,1]],[[.5,.35],[.5,.65]]],
  J:[[[1,.55],[1,1]],[[.5,1],[0,1],[0,.75]]],
  K:[[[1,0],[.5,.25]],[[.5,.75],[1,1]]],
  L:[[[0,.6],[0,1]],[[.5,1],[1,1]]],
  M:[[[0,0],[.25,.25]],[[.5,.5],[.75,.25],[1,0]]],
  N:[[[0,0],[.5,.5],[1,1]],[[1,0],[1,.25]]],
  O:[[[0,.2],[0,.8]],[[.3,0],[.7,0]],[[1,.2],[1,.8]],[[.3,1],[.7,1]]],
  P:[[[.5,0],[1,0]],[[1,.25],[1,.5],[.5,.5]]],
  Q:[[[.3,0],[.7,0]],[[1,.2],[1,.6]],[[.65,.65],[1,1]]],
  R:[[[.5,0],[1,0],[1,.25],[1,.5]],[[.75,.75],[1,1]]],
  S:[[[1,0],[0,0],[0,.25]],[[0,.5],[.5,.5],[1,.5]],[[1,.75],[1,1],[0,1]]],
  T:[[[0,0],[.5,0],[1,0]],[[.5,.4],[.5,.8]]],
  U:[[[0,.5],[0,1]],[[.3,1],[.7,1]],[[1,.5],[1,1]]],
  V:[[[.25,.5],[.5,1],[.75,.5]]],
  W:[[[0,1],[.25,.75]],[[.5,.5],[.75,.75],[1,1]]],
  X:[[[0,0],[.25,.25],[.75,.75],[1,1]],[[1,0],[.75,.25],[.25,.75],[0,1]]],
  Y:[[[0,0],[.25,.25],[.5,.5]],[[1,0],[.75,.25]],[[.5,.75],[.5,1]]],
  Z:[[[.3,0],[1,0]],[[.75,.25],[.25,.75]],[[0,1],[.7,1]]],
};
const rightSignature=new Set(["B","C","D","E","F","G","K","L","P","Q","R"]);
const segmentDistanceSquared=(p:Point,a:Point,b:Point) => {
  const x=b[0]-a[0],y=b[1]-a[1],d=x*x+y*y;
  const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/d)):0;
  return (p[0]-a[0]-t*x)**2+(p[1]-a[1]-t*y)**2;
};
function primaryContainment(initial:string, primary:HomeLetterLayout): (p:Point,extra?:number)=>boolean {
  if(initial==="F") {
    const rects=[[10,10,350,96],[10,139,326,225],[10,10,121,410]];
    return ([x,y],extra=0)=>rects.some(([l,t,r,b])=>x>=l-extra&&x<=r+extra&&y>=t-extra&&y<=b+extra);
  }
  const paths=primary.strokePath?.match(/M[^M]+/g) || [];
  const nodesByPath=paths.map(path=>Array.from(path.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g),m=>[Number(m[1]),Number(m[2])] as Point));
  const segments=nodesByPath.flatMap(nodes=>nodes.slice(1).map((b,i)=>[nodes[i],b] as [Point,Point]));
  return (p,extra=0)=>{
    const r=HOME_STROKE_WIDTH/2+extra;
    return segments.some(([a,b])=>segmentDistanceSquared(p,a,b)<=r*r);
  };
}
const center=(t:HomeTile):Point=>[t.x+t.w/2,t.y+t.h/2];
const separated=(p:Point,q:Point)=>Math.abs(p[0]-q[0])>=HOME_SLOT_WIDTH+5 || Math.abs(p[1]-q[1])>=HOME_SLOT_HEIGHT+5;

export function homeMonogramLayout(first:string,surname:string):HomeMonogramLayout {
  const initial=personalInitial(first), primary=homeLetterLayout(initial);
  if(!surname.trim()) return primary;
  const second=personalInitial(surname);
  const skeleton=secondarySkeleton(second);
  const occupied=primary.tiles.map(center), add=center(primary.add);
  // Prefer the available space around the first letter. Permit overlap
  // between the illuminated contours when it gives a more useful layout.
  const inside=primaryContainment(initial,primary);
  const best:{score:number;recognition:number;average:number;layout?:HomeSecondaryLetter;boardWidth?:number}={score:-Infinity,recognition:0,average:0};
  const evaluate=(x:number,y:number,w:number,h:number,boardWidth=HOME_BOARD_WIDTH)=>{
    const rim=HOME_SECONDARY_STROKE/2;
    if(x<rim||y<rim||x+w+rim>boardWidth||y+h+rim>HOME_BOARD_HEIGHT)return;
    // A compact B loses the notch between its two lobes under the
    // thick luminous rim. Keep sufficient height for its silhouette.
    if(second==="B"&&(h<132||w<108))return;
    const paths=skeleton.map(path=>path.map(([px,py])=>[x+px*w,y+py*h] as Point));
    const vertices=paths.flat();
    const samples:Point[]=[];
    for(const path of paths)for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const n=Math.max(1,Math.ceil(length/20));
      for(let j=0;j<=n;j++)samples.push([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n]);
    }
    const visible=samples.filter(p=>!inside(p)).length/Math.max(1,samples.length);
    if(visible<(second==="B"?.23:.38))return;
    const features=(characteristicFeatures[second]||characteristicFeatures.H).map(group=>
      group.reduce((sum,[px,py])=>{
        const p:Point=[x+px*w,y+py*h];
        // Reward a visible center AND room around the defining edge.
        // The small clearance prevents a primary stroke from swallowing it.
        if(second==="B"){
          const rim:Point=[p[0]+HOME_SECONDARY_STROKE*.4,p[1]];
          return sum+(!inside(p)?1:0)*.35+(!inside(rim,2)?1:0)*.65;
        }
        return sum+(!inside(p,0)?1:0)*.7+(!inside(p,HOME_SECONDARY_STROKE*.24)?1:0)*.3;
      },0)/group.length);
    const recognition=Math.min(...features);
    const average=features.reduce((a,b)=>a+b,0)/features.length;
    const side=rightSignature.has(second)?(x+w/2)/boardWidth:0;
    // A letter with a right-side signature belongs on the right, rather
    // than exposing its generic stem to the left of the first letter.
    if(second==="B"&&initial==="A"&&x+w/2<HOME_BOARD_WIDTH*.60)return;
    const clear=samples.filter(p=>!inside(p,HOME_SECONDARY_STROKE/2+HOME_LETTER_GAP)).length/Math.max(1,samples.length);
    const valid=(p:Point)=>p[0]>=HOME_SLOT_WIDTH/2+3&&p[0]<=boardWidth-HOME_SLOT_WIDTH/2-3&&
      p[1]>=HOME_SLOT_HEIGHT/2+3&&p[1]<=HOME_BOARD_HEIGHT-HOME_SLOT_HEIGHT/2-3&&
      !inside(p,8)&&occupied.every(q=>separated(p,q))&&
      (Math.abs(p[0]-add[0])>=(HOME_SLOT_WIDTH+HOME_ADD_DIAMETER)/2+4||
       Math.abs(p[1]-add[1])>=(HOME_SLOT_HEIGHT+HOME_ADD_DIAMETER)/2+4);
    const candidates=[...vertices,...samples].filter(valid);
    const slots:Point[]=[];
    for(const p of candidates)if(slots.length<4&&slots.every(q=>separated(p,q)))slots.push(p);
    const score=recognition*32+average*18+slots.length*6+visible*4+clear*2+side*7+
      (w+h)/300*3+(second==="B"?h/158.7*6:0)+(y+h/2)/HOME_BOARD_HEIGHT*.7-(boardWidth-HOME_BOARD_WIDTH)*.12;
    const layout={initial:second,strokePath:paths.map(pathFrom).join(" "),tiles:slots.sort((a,b)=>a[1]-b[1]||a[0]-b[0]).map(p=>tile(...p))};
    if(score>best.score){best.score=score;best.recognition=recognition;best.average=average;best.layout=layout;best.boardWidth=boardWidth;}
    return layout;
  };
  // F + M: keep the successful layout in the lower-right opening. Other
  // letters can overlap if needed, behind the primary outline.
  if(initial==="F"){
    const layout=evaluate(178,282,128,92);
    if(layout&&layout.tiles.length>=3) return {...primary,secondary:layout};
  }
  const margin=HOME_SECONDARY_STROKE/2+4;
  // A 15% enlargement is available when it reveals the characteristic
  // contour. The primary letter and the universal tile size stay intact.
  const sizes=[[132,108],[130,138],[108,114],[96,90],[80,78],[151.8,124.2],[149.5,158.7]];
  for(const [w,h] of sizes){
    const maxX=HOME_BOARD_WIDTH-margin-w,maxY=HOME_BOARD_HEIGHT-margin-h;
    for(let x=margin;x<=maxX;x+=16)for(let y=margin;y<=maxY;y+=16)evaluate(x,y,w,h);
    evaluate(maxX,margin,w,h);
    evaluate(maxX,maxY,w,h);
  }
  if(best.layout&&best.layout.tiles.length>=2&&(best.recognition>=.65||(best.recognition>=.45&&best.average>=.70)))return {...primary,secondary:best.layout};
  // If even a partly overlapping compact layout cannot accommodate enough
  // tools, allow a little extra width rather than shrinking individual cards.
  for(const [w,h] of [[126,112],[108,100],[96,90],[144.9,128.8],[149.5,158.7]]){
    for(let x=HOME_BOARD_WIDTH-margin-w;x<=HOME_BOARD_WIDTH+margin+20;x+=16){
      const boardWidth=Math.max(HOME_BOARD_WIDTH,x+w+margin);
      for(const y of [180,220,260,HOME_BOARD_HEIGHT-margin-h])evaluate(x,y,w,h,boardWidth);
    }
  }
  return best.layout?{...primary,secondary:best.layout,boardWidth:best.boardWidth}:primary;
}

/** Geometry for the second view. Keep the original module assignments and
 * contours; only move/resize the two independent planes. */
export type HomePlane = { scale:number; x:number; y:number; tileScale:number };
type HomeBounds = { x:number; y:number; w:number; h:number };
export type HomeDepthSwap = { primary:HomePlane; surname:HomePlane; add:Point };
const glyphBounds=(path:string,rim:number):HomeBounds=>{
  const nodes=Array.from(path.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g),m=>[+m[1],+m[2]]);
  const x=Math.min(...nodes.map(p=>p[0]))-rim,y=Math.min(...nodes.map(p=>p[1]))-rim;
  return {x,y,w:Math.max(...nodes.map(p=>p[0]))+rim-x,h:Math.max(...nodes.map(p=>p[1]))+rim-y};
};
export function homePlanePoint(plane:HomePlane,point:Point):Point {
  return [point[0]*plane.scale+plane.x,point[1]*plane.scale+plane.y];
}
export function homePlaneTile(plane:HomePlane,t:HomeTile):HomeTile {
  const [x,y]=homePlanePoint(plane,center(t)),w=t.w*plane.tileScale,h=t.h*plane.tileScale;
  return {...t,x:x-w/2,y:y-h/2,w,h};
}
const intersects=(a:HomeBounds,b:HomeBounds,gap=2)=>
  a.x<b.x+b.w+gap&&a.x+a.w+gap>b.x&&a.y<b.y+b.h+gap&&a.y+a.h+gap>b.y;
const intersection=(a:HomeBounds,b:HomeBounds)=>
  Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
export function homeDepthSwap(layout:HomeMonogramLayout):HomeDepthSwap | undefined {
  if(!layout.secondary)return;
  const width=layout.boardWidth||HOME_BOARD_WIDTH,height=HOME_BOARD_HEIGHT,margin=7;
  const pBounds=layout.outline?{x:10,y:10,w:340,h:400}:glyphBounds(layout.strokePath!,HOME_STROKE_WIDTH/2);
  const sBounds=glyphBounds(layout.secondary.strokePath,HOME_SECONDARY_STROKE/2);
  const candidates=(bounds:HomeBounds,tiles:HomeTile[],scales:number[],front:boolean)=>{
    return scales.flatMap(scale=>{
      const w=bounds.w*scale,h=bounds.h*scale;
      if(w>width-2*margin||h>height-2*margin)return [];
      return [0,.5,1].flatMap(fx=>[0,.5,1].map(fy=>{
        const x=margin+(width-2*margin-w)*fx,y=margin+(height-2*margin-h)*fy;
        const plane={scale,x:x-bounds.x*scale,y:y-bounds.y*scale,tileScale:front?Math.min(1.05,scale*.98):scale};
        return {plane,box:{x,y,w,h},tiles:tiles.map(t=>homePlaneTile(plane,t)),fx,fy};
      }));
    });
  };
  const maxFront=Math.min((width-2*margin)/sBounds.w,(height-2*margin)/sBounds.h);
  const front=candidates(sBounds,layout.secondary.tiles,[.99,.91,.83,.75,.67,.59].map(f=>maxFront*f),true);
  const back=candidates(pBounds,layout.tiles,[.67,.61,.55,.49,.43,.37,.31],false);
  let score=-Infinity,result:HomeDepthSwap|undefined;
  const sphereRadius=HOME_ADD_DIAMETER/2;
  const points:Point[]=[];
  for(let y=36;y<=height-36;y+=16)for(let x=36;x<=width-36;x+=16)points.push([x,y]);
  const sphereFree=(p:Point,tiles:HomeTile[])=>p[0]>=sphereRadius+3&&p[0]<=width-sphereRadius-3&&p[1]>=sphereRadius+3&&p[1]<=height-sphereRadius-3&&tiles.every(t=>{
    const x=Math.max(t.x,Math.min(p[0],t.x+t.w)),y=Math.max(t.y,Math.min(p[1],t.y+t.h));
    return Math.hypot(x-p[0],y-p[1])>=sphereRadius+3;
  });
  const surnamePaths=layout.secondary.strokePath.match(/M[^M]+/g)||[];
  const surnameSegments=surnamePaths.flatMap(path=>{
    const nodes=Array.from(path.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g),m=>[+m[1],+m[2]] as Point);
    return nodes.slice(1).map((b,i)=>[nodes[i],b] as [Point,Point]);
  });
  for(const f of front)for(const b of back){
    if(f.box.w*f.box.h<b.box.w*b.box.h*1.28||f.box.h<b.box.h*1.1||f.box.w<b.box.w*1.05)continue;
    if(f.tiles.some(t=>b.tiles.some(u=>intersects(t,u))))continue;
    const overlap=intersection(f.box,b.box)/(b.box.w*b.box.h);
    // Favour a generous foreground, a readable background, and modest
    // imbrication without hiding the background letter's silhouette.
    const value=3.0*(f.box.w/width+f.box.h/height)+4.8*b.plane.scale
      -1.7*Math.abs(overlap-.20)-.24*f.fx-.30*f.fy+.24*b.fx+.30*b.fy;
    if(value<=score)continue;
    const all=[...f.tiles,...b.tiles];
    const frontCenter:Point=[f.box.x+f.box.w/2,f.box.y+f.box.h/2];
    let bestAdd:Point|undefined,bestAddScore=Infinity;
    for(const p of points){
      if(!sphereFree(p,all))continue;
      const local:Point=[(p[0]-f.plane.x)/f.plane.scale,(p[1]-f.plane.y)/f.plane.scale];
      const strokeDistance=Math.sqrt(Math.min(...surnameSegments.map(([a,z])=>segmentDistanceSquared(local,a,z))))*f.plane.scale;
      const v=Math.hypot(p[0]-frontCenter[0],p[1]-frontCenter[1])+.9*strokeDistance;
      if(v<bestAddScore){bestAddScore=v;bestAdd=p;}
    }
    if(!bestAdd)continue;
    score=value;
    result={primary:b.plane,surname:f.plane,add:bestAdd};
  }
  return result;
}

/** One alphabet, one silhouette per initial. Both depth states use exactly
 * the same canonical geometry (including outline, stroke and corner radii).
 * A plane changes by uniform scaling and translation, never by redrawing. */
export type HomeCanonicalMonogram = Omit<HomeLetterLayout,"tiles"> & {
  tiles:HomeTile[];
  secondary?:HomeLetterLayout & {initial:string};
  boardWidth:number;
  firstFront?:HomeDepthSwap;
  surnameFront?:HomeDepthSwap;
};
const canonicalBounds=(l:HomeLetterLayout):HomeBounds=>
  l.outline?{x:10,y:10,w:340,h:400}:glyphBounds(l.strokePath!,HOME_STROKE_WIDTH/2);

function canonicalToolSlots(layout:HomeLetterLayout,count:number):HomeTile[]{
  // Select well-separated slots along the actual foreground alphabet's
  // strokes. Keeping the number of slots preserves the existing tools.
  const available=[...layout.tiles,layout.add],chosen:HomeTile[]=[];
  if(!count)return chosen;
  const bounds=canonicalBounds(layout);
  while(chosen.length<count&&available.length){
    let bestIndex=0,best=-Infinity;
    for(let i=0;i<available.length;i++){
      const p=center(available[i]);
      const value=chosen.length?Math.min(...chosen.map(t=>{
        const q=center(t);return Math.hypot(p[0]-q[0],p[1]-q[1]);
      })) : Math.hypot(p[0]-(bounds.x+bounds.w/2),p[1]-(bounds.y+bounds.h/2));
      if(value>best){best=value;bestIndex=i;}
    }
    chosen.push(available.splice(bestIndex,1)[0]);
  }
  return chosen.sort((a,b)=>a.y-b.y||a.x-b.x);
}

type CanonicalCandidate={plane:HomePlane;box:HomeBounds;tiles:HomeTile[];fx:number;fy:number};
function canonicalPose(front:HomeLetterLayout,back:HomeLetterLayout,frontInitial:string,width:number,preferFirst:boolean){
  const height=HOME_BOARD_HEIGHT,margin=7;
  const fBounds=canonicalBounds(front),bBounds=canonicalBounds(back);
  const position=(bounds:HomeBounds,tiles:HomeTile[],scale:number,x:number,y:number,fx:number,fy:number,foreground:boolean):CanonicalCandidate=>{
    const plane={scale,x:x-bounds.x*scale,y:y-bounds.y*scale,tileScale:foreground?Math.min(1.05,scale*1.05):scale};
    return {plane,box:{x,y,w:bounds.w*scale,h:bounds.h*scale},tiles:tiles.map(t=>homePlaneTile(plane,t)),fx,fy};
  };
  const make=(bounds:HomeBounds,tiles:HomeTile[],scales:number[],fractions:number[],foreground:boolean)=>{
    return scales.flatMap(scale=>{
      const w=bounds.w*scale,h=bounds.h*scale;
      if(w>width-2*margin+.001||h>height-2*margin+.001)return [];
      return fractions.flatMap(fx=>fractions.map(fy=>
        position(bounds,tiles,scale,margin+(width-2*margin-w)*fx,margin+(height-2*margin-h)*fy,fx,fy,foreground)));
    });
  };
  const maxFront=Math.min(1,(width-2*margin)/fBounds.w,(height-2*margin)/fBounds.h);
  const fronts=make(fBounds,front.tiles,[1,.92,.84,.76,.68].map(f=>maxFront*f),[0,.5,1],true);
  // Preserve the original hero's exact geometry/position whenever possible.
  if(preferFirst)fronts.unshift(position(fBounds,front.tiles,1,fBounds.x,fBounds.y,0,0,true));
  const backs=make(bBounds,back.tiles,[.59,.53,.47,.41,.35,.30],[0,.25,.5,.75,1],false);
  const frontInside=primaryContainment(frontInitial,front);
  // Sample the back's true shape, not its bounding rectangle.
  const backSamples:Point[]=back.outline
    ? [[12,55],[64,55],[140,55],[180,55],[250,55],[340,55],[65,135],[64,181],[150,181],[230,181],[315,181],[64,270],[64,350],[64,400]]
    : (back.strokePath!.match(/M[^M]+/g)||[]).flatMap(path=>{
      const ps=Array.from(path.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g),m=>[+m[1],+m[2]] as Point);
      return ps.flatMap((p,i)=>i===0?[p]:[p,[(p[0]+ps[i-1][0])/2,(p[1]+ps[i-1][1])/2] as Point]);
    });
  const points:Point[]=[];
  for(let y=36;y<=height-36;y+=16)for(let x=36;x<=width-36;x+=16)points.push([x,y]);
  const free=(p:Point,tiles:HomeTile[])=>p[0]>=34&&p[0]<=width-34&&p[1]>=34&&p[1]<=height-34&&tiles.every(t=>{
    const x=Math.max(t.x,Math.min(p[0],t.x+t.w)),y=Math.max(t.y,Math.min(p[1],t.y+t.h));
    return Math.hypot(x-p[0],y-p[1])>=HOME_ADD_DIAMETER/2+2;
  });
  let score=-Infinity,result:{front:HomePlane;back:HomePlane;add:Point}|undefined;
  for(const f of fronts)for(const b of backs){
    if(f.box.w<b.box.w*1.08||f.box.h<b.box.h*1.08||f.box.w*f.box.h<b.box.w*b.box.h*1.3)continue;
    if(f.tiles.some(t=>b.tiles.some(u=>intersects(t,u))))continue;
    const visible=backSamples.filter(p=>{
      const q=homePlanePoint(b.plane,p);
      return !frontInside([(q[0]-f.plane.x)/f.plane.scale,(q[1]-f.plane.y)/f.plane.scale]);
    }).length/Math.max(1,backSamples.length);
    if(visible<.32)continue;
    const overlap=intersection(f.box,b.box)/(b.box.w*b.box.h);
    const exact=preferFirst&&f.plane.scale===1&&f.plane.x===0&&f.plane.y===0;
    const value=6.4*f.plane.scale+8.0*b.plane.scale+3.1*visible-1.0*Math.abs(overlap-.24)
      +.22*(b.fx+b.fy)-.15*(f.fx+f.fy)+(exact?2.5:0);
    if(value<=score)continue;
    const all=[...f.tiles,...b.tiles];
    const intended=homePlanePoint(f.plane,center(front.add));
    if(exact&&!free(intended,all))continue;
    let add:Point|undefined=free(intended,all)?intended:undefined;
    if(!add){
      let nearest=Infinity;
      for(const p of points){
        if(!free(p,all))continue;
        const local:Point=[(p[0]-f.plane.x)/f.plane.scale,(p[1]-f.plane.y)/f.plane.scale];
        const d=Math.hypot(p[0]-intended[0],p[1]-intended[1])+(frontInside(local)?0:100);
        if(d<nearest){nearest=d;add=p;}
      }
    }
    if(!add)continue;
    score=value;result={front:f.plane,back:b.plane,add};
  }
  return result;
}

export function homeCanonicalMonogram(first:string,surname:string,legacy=homeMonogramLayout(first,surname)):HomeCanonicalMonogram {
  const primary=homeLetterLayout(first);
  if(!legacy.secondary)return {...primary,boardWidth:HOME_BOARD_WIDTH};
  const secondInitial=personalInitial(surname),canonical=homeLetterLayout(secondInitial);
  const secondary={...canonical,initial:secondInitial,tiles:canonicalToolSlots(canonical,legacy.secondary.tiles.length)};
  const firstInitial=personalInitial(first);
  // Use the existing canvas, extending it only if the two recognizable
  // outlines cannot otherwise be laid out without overlapping tools.
  for(const width of [...new Set([legacy.boardWidth||HOME_BOARD_WIDTH,420,480])]){
    const a=canonicalPose(primary,secondary,firstInitial,width,true);
    const b=canonicalPose(secondary,primary,secondInitial,width,false);
    if(a&&b)return {...primary,secondary,boardWidth:width,
      firstFront:{primary:a.front,surname:a.back,add:a.add},
      surnameFront:{primary:b.back,surname:b.front,add:b.add}};
  }
  // The single-letter fallback is intentional if no safe layout exists.
  return {...primary,boardWidth:HOME_BOARD_WIDTH};
}
