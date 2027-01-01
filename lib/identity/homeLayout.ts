import { personalInitial } from "./personalBrand";

export const HOME_BOARD_WIDTH = 360;
export const HOME_BOARD_HEIGHT = 420;
export const HOME_TILE_WIDTH = 76;
export const HOME_TILE_HEIGHT = 56;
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
const skeletons: Record<string, Skeleton> = {
  B: {paths:["04 03 02 01 00 10 21 12 02","12 23 14 04"],add:"12"},
  C: {paths:["20 10 01 02 03 14 24"],add:"02"},
  D: {paths:["04 03 02 01 00 10 21 22 23 14 04"],add:"02"},
  E: {paths:["20 10 00 01 02 03 04 14 24","02 12 22"],add:"12"},
  G: {paths:["20 10 01 02 03 14 24 23 22 12"],add:"12"},
  H: {paths:["00 01 02 03 04","20 21 22 23 24","02 12 22"],add:"12"},
  I: {paths:["00 10 20","10 11 12 13 14","04 14 24"],add:"12"},
  J: {paths:["00 10 20 21 22 23 14 03"],add:"22"},
  K: {paths:["00 01 02 03 04","20 11 02 13 24"],add:"02"},
  L: {paths:["00 01 02 03 04 14 24"],add:"02"},
  M: {paths:["04 03 02 01 00 12 20 21 22 23 24"],add:"12"},
  N: {paths:["04 03 02 01 00 12 24 23 22 21 20"],add:"12"},
  O: {paths:["10 21 22 23 14 03 02 01 10"],add:"02"},
  P: {paths:["04 03 02 01 00 10 21 12 02"],add:"02"},
  Q: {paths:["10 21 22 23 14 03 02 01 10","12 24"],add:"12"},
  R: {paths:["04 03 02 01 00 10 21 12 02","12 23 24"],add:"12"},
  S: {paths:["20 10 01 12 23 14 04"],add:"12"},
  T: {paths:["00 10 20","10 11 12 13 14"],add:"12"},
  U: {paths:["00 01 02 03 14 23 22 21 20"],add:"14"},
  V: {paths:["00 01 14 21 20"],add:"14"},
  W: {paths:["00 01 04 12 24 21 20"],add:"12"},
  X: {paths:["00 12 24","20 12 04"],add:"12"},
  Y: {paths:["00 12 20","12 13 14"],add:"12"},
  Z: {paths:["00 10 20 12 04 14 24"],add:"12"},
};

type Point = [number, number];
const gridPoint = (key: string): Point => [64 + Number(key[0])*116, 60 + Number(key[1])*75];
const pathFrom = (points: Point[]) => points.map(([x,y],i) => `${i===0?"M":"L"}${x} ${y}`).join(" ");

export const HOME_MODULE_ORDER = ["pro","memoire","perso","expenses","planning","reunions","courrier","emails","english"];
export function homeLetterLayout(initial: string): HomeLetterLayout {
  const letter = personalInitial(initial);
  if (letter === "F") return {
    outline: fOutline,
    add: tile(166,181),
    tiles: [tile(53,55),tile(138,55),tile(223,55),tile(64,181),tile(268,181),tile(64,256),tile(64,318),tile(307,55),tile(64,380)],
  };
  if (letter === "A") {
    const left: Point[] = [[64,360],[64,285],[85,210],[120,135],[180,60]];
    const right: Point[] = [[180,60],[240,135],[275,210],[296,285],[296,360]];
    return {
      strokePath: [pathFrom(left),pathFrom(right),pathFrom([[85,210],[180,210],[275,210]])].join(" "),
      add: tile(180,210),
      tiles: [tile(180,60),tile(120,135),tile(240,135),tile(85,210),tile(275,210),tile(64,285),tile(296,285),tile(64,360),tile(296,360)],
    };
  }
  const skeleton = skeletons[letter] || skeletons.H;
  const nodes = skeleton.paths.map(path => path.split(" "));
  const keys = Array.from(new Set(nodes.flat())).filter(key => key !== skeleton.add);
  const addPoint = gridPoint(skeleton.add);
  const original = keys.sort((a,b) => Number(a[1])-Number(b[1]) || Number(a[0])-Number(b[0])).map(gridPoint);
  const paths = nodes.map(path => path.map(gridPoint));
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
