import { personalInitial } from "./personalBrand";

export const HOME_BOARD_WIDTH = 360;
export const HOME_BOARD_HEIGHT = 420;
export const HOME_TILE_WIDTH = 64;
export const HOME_TILE_HEIGHT = 46;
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
      const divisions = Math.floor(Math.max(Math.abs(x1-x0)/(HOME_TILE_WIDTH+6), Math.abs(y1-y0)/(HOME_TILE_HEIGHT+6)));
      for(let j=1;j<divisions;j++) extras.push([x0+(x1-x0)*j/divisions,y0+(y1-y0)*j/divisions]);
    }
  }
  const fits = (p: Point, selected: Point[]) =>
    (Math.abs(p[0]-addPoint[0]) >= (HOME_TILE_WIDTH+HOME_ADD_DIAMETER)/2+4 ||
     Math.abs(p[1]-addPoint[1]) >= (HOME_TILE_HEIGHT+HOME_ADD_DIAMETER)/2+4) &&
    selected.every(q => Math.abs(p[0]-q[0]) >= HOME_TILE_WIDTH+6 || Math.abs(p[1]-q[1]) >= HOME_TILE_HEIGHT+6);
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
export const HOME_LETTER_GAP = 9;
export type HomeSecondaryLetter = { initial: string; strokePath: string; tiles: HomeTile[] };
export type HomeMonogramLayout = HomeLetterLayout & { secondary?: HomeSecondaryLetter; boardWidth?: number };

const secondarySkeleton = (letter: string): Point[][] => {
  if(letter==="A") return [[[0,1],[.5,0],[1,1]],[[.21,.58],[.79,.58]]];
  if(letter==="M") return [[[0,1],[0,0],[.5,.5],[1,0],[1,1]]];
  if(letter==="F") return [[[0,1],[0,0],[1,0]],[[0,.5],[.82,.5]]];
  const skeleton=skeletons[letter] || skeletons.H;
  return skeleton.paths.map(path=>path.split(" ").map(key=>[Number(key[0])/2,Number(key[1])/4] as Point));
};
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
const separated=(p:Point,q:Point)=>Math.abs(p[0]-q[0])>=HOME_TILE_WIDTH+5 || Math.abs(p[1]-q[1])>=HOME_TILE_HEIGHT+5;

export function homeMonogramLayout(first:string,surname:string):HomeMonogramLayout {
  const initial=personalInitial(first), primary=homeLetterLayout(initial);
  if(!surname.trim()) return primary;
  const second=personalInitial(surname);
  const skeleton=secondarySkeleton(second);
  const occupied=primary.tiles.map(center), add=center(primary.add);
  // Prefer the available space around the first letter. Permit overlap
  // between the illuminated contours when it gives a more useful layout.
  const inside=primaryContainment(initial,primary);
  const best:{score:number;layout?:HomeSecondaryLetter;boardWidth?:number}={score:-Infinity};
  const evaluate=(x:number,y:number,w:number,h:number,boardWidth=HOME_BOARD_WIDTH)=>{
    const paths=skeleton.map(path=>path.map(([px,py])=>[x+px*w,y+py*h] as Point));
    const vertices=paths.flat();
    const samples:Point[]=[];
    for(const path of paths)for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const n=Math.max(1,Math.ceil(length/20));
      for(let j=0;j<=n;j++)samples.push([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n]);
    }
    const visible=samples.filter(p=>!inside(p)).length/Math.max(1,samples.length);
    if(visible<.54)return;
    const clear=samples.filter(p=>!inside(p,HOME_SECONDARY_STROKE/2+HOME_LETTER_GAP)).length/Math.max(1,samples.length);
    const valid=(p:Point)=>p[0]>=HOME_TILE_WIDTH/2+3&&p[0]<=boardWidth-HOME_TILE_WIDTH/2-3&&
      p[1]>=HOME_TILE_HEIGHT/2+3&&p[1]<=HOME_BOARD_HEIGHT-HOME_TILE_HEIGHT/2-3&&
      !inside(p,8)&&occupied.every(q=>separated(p,q))&&
      (Math.abs(p[0]-add[0])>=(HOME_TILE_WIDTH+HOME_ADD_DIAMETER)/2+4||
       Math.abs(p[1]-add[1])>=(HOME_TILE_HEIGHT+HOME_ADD_DIAMETER)/2+4);
    const candidates=[...vertices,...samples].filter(valid);
    const slots:Point[]=[];
    for(const p of candidates)if(slots.length<4&&slots.every(q=>separated(p,q)))slots.push(p);
    const score=slots.length*8+visible*7+clear*4+(x+w/2)/boardWidth*1.1+(y+h/2)/HOME_BOARD_HEIGHT*.7
      -(boardWidth-HOME_BOARD_WIDTH)*.15;
    const layout={initial:second,strokePath:paths.map(pathFrom).join(" "),tiles:slots.sort((a,b)=>a[1]-b[1]||a[0]-b[0]).map(p=>tile(...p))};
    if(score>best.score){best.score=score;best.layout=layout;best.boardWidth=boardWidth;}
    return layout;
  };
  // F + M: keep the successful layout in the lower-right opening. Other
  // letters can overlap if needed, behind the primary outline.
  if(initial==="F"){
    const layout=evaluate(178,282,128,92);
    if(layout&&layout.tiles.length>=3) return {...primary,secondary:layout};
  }
  const margin=HOME_SECONDARY_STROKE/2+4;
  for(const [w,h] of [[132,108],[130,138],[108,114],[96,90],[80,78]]){
    const maxX=HOME_BOARD_WIDTH-margin-w,maxY=HOME_BOARD_HEIGHT-margin-h;
    for(let x=margin;x<=maxX;x+=16)for(let y=margin;y<=maxY;y+=16)evaluate(x,y,w,h);
    evaluate(maxX,maxY,w,h);
  }
  if(best.layout&&best.layout.tiles.length>=2)return {...primary,secondary:best.layout};
  // If even a partly overlapping compact layout cannot accommodate enough
  // tools, allow a little extra width rather than shrinking individual cards.
  for(const [w,h] of [[126,112],[108,100],[96,90]]){
    for(let x=HOME_BOARD_WIDTH-margin-w;x<=HOME_BOARD_WIDTH+margin+20;x+=16){
      const boardWidth=Math.max(HOME_BOARD_WIDTH,x+w+margin);
      for(const y of [180,220,260,HOME_BOARD_HEIGHT-margin-h])evaluate(x,y,w,h,boardWidth);
    }
  }
  return best.layout?{...primary,secondary:best.layout,boardWidth:best.boardWidth}:primary;
}
