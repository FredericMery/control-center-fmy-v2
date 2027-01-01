export type HomeDisplayMode = "personalized" | "classic";
export const DEFAULT_HOME_DISPLAY: HomeDisplayMode = "personalized";

export function homeDisplayPreferenceKey(accountId:string):string {
  return `hplus:home-display:${accountId}`;
}

export function parseHomeDisplay(value:string|null):HomeDisplayMode {
  return value==="classic"?"classic":DEFAULT_HOME_DISPLAY;
}

export type ClassicCell={row:number;column:number;rowSpan?:number};
export type ClassicHomeLayout={rows:number;modules:ClassicCell[];add:ClassicCell};

/** A three-column grid with the quick-add orb in the exact center.
 * The layout grows by pairs of rows rather than dropping any enabled tool. */
export function classicHomeLayout(count:number):ClassicHomeLayout {
  const size=Math.max(0,Math.floor(count));
  if(size<=8){
    const patterns:number[][]=[
      [],[1],[3,5],[1,3,5],[0,2,6,8],[0,2,3,5,7],[0,1,2,6,7,8],[0,1,2,3,5,6,8],[0,1,2,3,5,6,7,8],
    ];
    return {rows:3,add:{row:2,column:2},modules:patterns[size].map(i=>({row:Math.floor(i/3)+1,column:i%3+1}))};
  }
  const rows=Math.max(4,Math.ceil((size+2)/3));
  const mid=Math.floor((rows+1)/2);
  const add={row:mid,column:2,rowSpan:rows%2===0?2:1};
  const cells:ClassicCell[]=[];
  for(let row=1;row<=rows;row++)for(let column=1;column<=3;column++){
    if(column===2&&row>=add.row&&row<add.row+add.rowSpan)continue;
    cells.push({row,column});
  }
  // With nine modules, leave the bottom middle free, making the last row balanced.
  if(size===9)return {rows,add,modules:cells.filter(c=>!(c.row===rows&&c.column===2)).slice(0,size)};
  return {rows,add,modules:cells.slice(0,size)};
}

/** A definite pixel box for both SVG and absolutely positioned HTML tiles.
 * The viewBox-to-CSS ratio must be identical on each axis (including Safari). */
export function fitHomeMonogram(availableWidth:number,availableHeight:number,boardWidth:number,boardHeight:number) {
  if (![availableWidth,availableHeight,boardWidth,boardHeight].every(Number.isFinite) || availableWidth<=0 || availableHeight<=0 || boardWidth<=0 || boardHeight<=0) return {width:0,height:0};
  const scale=Math.min(availableWidth/boardWidth,availableHeight/boardHeight,430/boardWidth);
  return {width:boardWidth*scale,height:boardHeight*scale};
}

/** Position in the exact coordinate system of the monogram SVG. */
export function homeScenePlacement(tile:{x:number;y:number;w:number;h:number},plane?:{x:number;y:number;scale:number;tileScale:number},initialScale=1) {
  const x=tile.x+tile.w/2,y=tile.y+tile.h/2;
  return {x:plane?x*plane.scale+plane.x:x,y:plane?y*plane.scale+plane.y:y,scale:plane?.tileScale??initialScale};
}

/** In SVG, later elements paint over earlier ones. Each letter and its cards
 * must form one depth plane, while keyed elements retain their swipe animation.
 * Keep the orbit above the silhouettes and below the foreground cards. */
export function homeScenePaintOrder<T>(primary:{glyph:T;tiles:T[]},surname:{glyph:T;tiles:T[]}|null,surnameInFront:boolean,orbit:T):T[] {
  if (!surname) return [primary.glyph,orbit,...primary.tiles];
  const [back,front] = surnameInFront ? [primary,surname] : [surname,primary];
  return [back.glyph,...back.tiles,front.glyph,orbit,...front.tiles];
}
