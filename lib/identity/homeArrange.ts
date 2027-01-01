import { HOME_ADD_DIAMETER, HOME_STROKE_WIDTH, HOME_TILE_HEIGHT, HOME_TILE_WIDTH, roundedHomeStroke, type HomeCanonicalMonogram, type HomeLetterLayout, type HomePlane, type HomeTile } from "./homeLayout";

export type HomeLetter = "primary" | "surname";
export type HomePosition = { letter:HomeLetter; x:number; y:number }; // center in the immutable letter's own coordinates
export type HomePositions = Record<string,HomePosition>;
export type HomeArrangement = { version:1; signature:string; updatedAt:number; positions:HomePositions };
export type HomePose = { primary?:HomePlane; surname?:HomePlane; add:[number,number] };
export type HomeContains = (letter:HomeLetter,x:number,y:number)=>boolean;

export const HOME_ARRANGEMENT_METADATA = "hplus_home_arrangement_v1";
export const homeArrangementKey = (accountId:string) => "hplus:home-arrangement:v1:"+accountId;
export function parseHomeArrangement(value:unknown,signature:string):HomeArrangement|null {
  if(typeof value==="string")try{value=JSON.parse(value)}catch{return null}
  if(!value||typeof value!=="object")return null;
  const a=value as Partial<HomeArrangement>;
  if(a.version!==1||a.signature!==signature||!Number.isFinite(a.updatedAt)||!a.positions||typeof a.positions!=="object")return null;
  const positions:HomePositions={};
  for(const [id,p] of Object.entries(a.positions)){
    if(!/^[a-z-]{1,32}$/.test(id)||!p||!["primary","surname"].includes(p.letter)||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>480||p.y<0||p.y>420)continue;
    positions[id]={letter:p.letter,x:p.x,y:p.y};
  }
  return {version:1,signature,updatedAt:a.updatedAt!,positions};
}
export function homePosition(tile:HomeTile,letter:HomeLetter):HomePosition {
  return {letter,x:tile.x+tile.w/2,y:tile.y+tile.h/2};
}
export function positionedTile(tile:HomeTile,p:HomePosition):HomeTile {
  return {...tile,x:p.x-tile.w/2,y:p.y-tile.h/2};
}
export function homeArrangementPoses(layout:HomeCanonicalMonogram):HomePose[] {
  return [layout.firstFront??{add:[layout.add.x+layout.add.w/2,layout.add.y+layout.add.h/2] as [number,number]},...(layout.surnameFront?[layout.surnameFront]:[])];
}
export function projectHomePosition(p:HomePosition,pose:HomePose){
  const plane=pose[p.letter];
  const scale=plane?.tileScale??1;
  return {x:p.x*(plane?.scale??1)+(plane?.x??0),y:p.y*(plane?.scale??1)+(plane?.y??0),w:HOME_TILE_WIDTH*scale,h:HOME_TILE_HEIGHT*scale};
}
export function unprojectHomePosition(letter:HomeLetter,x:number,y:number,pose:HomePose):HomePosition {
  const plane=pose[letter];
  return {letter,x:(x-(plane?.x??0))/(plane?.scale??1),y:(y-(plane?.y??0))/(plane?.scale??1)};
}

/** Native geometry uses precisely the same silhouette and rounded stroke as the scene. */
export function createHomeContains(layout:HomeCanonicalMonogram):HomeContains|null {
  if(typeof document==="undefined"||typeof Path2D==="undefined")return null;
  const ctx=document.createElement("canvas").getContext("2d");
  if(!ctx)return null;
  const shape=(l:HomeLetterLayout)=>({outline:!!l.outline,path:new Path2D(l.outline??roundedHomeStroke(l.strokePath))});
  const shapes={primary:shape(layout),surname:layout.secondary?shape(layout.secondary):null};
  ctx.lineWidth=HOME_STROKE_WIDTH-4;ctx.lineCap="round";ctx.lineJoin="round";
  return (letter,x,y)=>{
    const g=shapes[letter];
    return !!g&&(g.outline?ctx.isPointInPath(g.path,x,y,"evenodd"):ctx.isPointInStroke(g.path,x,y));
  };
}
export function homePositionInside(p:HomePosition,poses:HomePose[],contains:HomeContains){
  // Test the whole card, including a narrow safety margin, at its largest relative size.
  const scale=Math.max(...poses.map(pose=>{
    const plane=pose[p.letter];return plane?plane.tileScale/plane.scale:1;
  }));
  const hw=HOME_TILE_WIDTH*scale/2+2,hh=HOME_TILE_HEIGHT*scale/2+2;
  const nx=Math.ceil(hw*2/4),ny=Math.ceil(hh*2/4);
  for(let i=0;i<=nx;i++)for(let j=0;j<=ny;j++)
    if(!contains(p.letter,p.x-hw+2*hw*i/nx,p.y-hh+2*hh*j/ny))return false;
  return true;
}
export function homePositionsCollide(a:HomePosition,b:HomePosition,poses:HomePose[]){
  return poses.some(pose=>{
    const p=projectHomePosition(a,pose),q=projectHomePosition(b,pose);
    return Math.abs(p.x-q.x)<(p.w+q.w)/2+1&&Math.abs(p.y-q.y)<(p.h+q.h)/2+1;
  });
}
export function homePositionHitsAdd(p:HomePosition,poses:HomePose[]){
  return poses.some(pose=>{
    const q=projectHomePosition(p,pose);
    return Math.hypot(Math.max(0,Math.abs(q.x-pose.add[0])-q.w/2),Math.max(0,Math.abs(q.y-pose.add[1])-q.h/2))<HOME_ADD_DIAMETER/2+1;
  });
}
export function homePositionAllowed(p:HomePosition,poses:HomePose[],contains:HomeContains){
  return homePositionInside(p,poses,contains)&&!homePositionHitsAdd(p,poses);
}
const same=(a:HomePosition,b:HomePosition)=>a.letter===b.letter&&a.x===b.x&&a.y===b.y;
/** Move freely, or exchange two occupied positions; reject any illegal result in either pose. */
export function moveHomePosition(positions:HomePositions,id:string,next:HomePosition,poses:HomePose[],contains:HomeContains,swapId?:string):HomePositions|null {
  const old=positions[id];if(!old||!homePositionAllowed(next,poses,contains))return null;
  const result={...positions,[id]:next};
  if(swapId&&swapId!==id&&positions[swapId]){
    if(!homePositionAllowed(old,poses,contains))return null;
    result[swapId]=old;
  }
  const changed=[id,...(swapId&&swapId!==id?[swapId]:[])];
  if(changed.some(key=>Object.entries(result).some(([other,p])=>other!==key&&homePositionsCollide(result[key],p,poses))))return null;
  return result;
}

/** Preserve a saved layout as a batch (including swaps); if available modules
 * change, keep valid saved cards and allocate unused original places to new ones.
 * The original layout is always a safe fallback. */
export function restoreHomePositions(defaults:HomePositions,saved:HomePositions|undefined,poses:HomePose[],contains:HomeContains|null,slots:HomePosition[]):HomePositions {
  if(!saved||!contains)return defaults;
  const result:HomePositions={};
  for(const [id,base] of Object.entries(defaults)){
    const p=saved[id];if(!p)continue;
    if((same(p,base)||homePositionAllowed(p,poses,contains))&&!Object.values(result).some(q=>homePositionsCollide(p,q,poses)))result[id]=p;
  }
  for(const [id,base] of Object.entries(defaults)){
    if(result[id])continue;
    const available=[base,...slots].find(p=>(same(p,base)||homePositionAllowed(p,poses,contains))&&!Object.values(result).some(q=>homePositionsCollide(p,q,poses)));
    if(!available)return defaults;
    result[id]=available;
  }
  return result;
}
