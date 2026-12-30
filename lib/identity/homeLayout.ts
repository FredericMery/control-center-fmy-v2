import { personalInitial } from "./personalBrand";

export type TileShape = "rounded" | "cap" | "left" | "right" | "triangle";
export type HomeTile = { x: number; y: number; w: number; h: number; shape: TileShape };
export type HomeLetterLayout = { outline?: string; add: HomeTile; tiles: HomeTile[] };

// A and F use individually drawn, continuous outer contours. Other letters
// follow their own glyph strokes; their points are in the glyph coordinate system.
const aOutline = "M180 9 C151 9 137 19 124 47 L13 285 Q-2 318 34 323 L101 323 Q119 323 127 306 L147 258 Q153 245 166 245 H194 Q208 245 214 258 L234 306 Q242 323 259 323 H326 Q362 323 347 290 L236 47 C223 19 209 9 180 9 Z";
const fOutline = "M29 12 H321 Q347 12 347 38 V69 Q347 94 322 94 H137 Q130 94 130 101 V130 Q130 137 137 137 H292 Q318 137 318 163 V192 Q318 218 292 218 H137 Q130 218 130 225 V300 Q130 326 104 326 H32 Q9 326 9 302 V37 Q9 12 29 12 Z";

const tile = (x: number, y: number, w: number, h: number, shape: TileShape = "rounded"): HomeTile => ({x,y,w,h,shape});

const letterPoints: Record<string, number[][]> = {
 B: [[50,49],[49,12],[22,27],[78,25],[22,56],[80,57],[79,81],[22,85],[51,88]],
 C: [[16,50],[47,10],[22,24],[83,23],[21,75],[83,77],[49,90]],
 D: [[22,50],[23,12],[56,13],[81,32],[83,57],[72,80],[24,88],[48,88]],
 E: [[50,49],[28,12],[53,12],[77,12],[22,36],[22,61],[24,88],[51,88],[78,88]],
 G: [[56,53],[26,19],[54,10],[83,23],[16,50],[84,57],[27,82],[80,82],[55,90]],
 H: [[50,50],[20,13],[80,12],[20,39],[80,37],[20,63],[80,63],[20,88],[80,88]],
 I: [[50,50],[28,12],[70,12],[32,88],[72,88]],
 J: [[78,50],[78,13],[22,67],[73,82],[43,90]],
 K: [[51,49],[22,12],[81,12],[22,35],[22,60],[22,87],[83,88]],
 L: [[22,50],[22,12],[22,88],[48,88],[80,88]],
 M: [[46,54],[13,12],[85,14],[13,35],[87,39],[13,61],[87,63],[13,85],[87,88]],
 N: [[50,50],[20,12],[80,13],[20,35],[80,41],[20,60],[80,65],[20,87],[80,88]],
 O: [[15,50],[45,10],[69,14],[21,24],[84,37],[84,60],[22,78],[73,83],[48,90]],
 P: [[50,58],[22,12],[52,12],[78,20],[22,42],[77,50],[22,65],[22,88]],
 Q: [[60,65],[53,10],[23,21],[81,29],[15,54],[84,64],[29,85],[59,89],[88,92]],
 R: [[50,55],[27,12],[52,12],[76,18],[22,39],[80,43],[22,64],[22,88],[82,87]],
 S: [[50,50],[27,14],[52,10],[81,22],[22,38],[76,61],[17,76],[77,84],[47,90]],
 T: [[50,50],[13,12],[38,12],[62,12],[87,12],[50,87]],
 U: [[20,50],[20,12],[80,12],[80,38],[80,62],[21,73],[45,90],[70,85]],
 V: [[35,56],[14,13],[87,12],[75,37],[64,60],[50,88]],
 W: [[46,48],[9,12],[91,12],[15,39],[85,37],[21,63],[78,65],[27,88],[73,88]],
 X: [[50,50],[17,12],[83,12],[18,87],[83,88]],
 Y: [[48,51],[14,12],[84,14],[50,87]],
 Z: [[50,50],[18,12],[49,12],[82,12],[18,88],[47,88],[80,88]],
};

export const HOME_MODULE_ORDER = ["pro","memoire","perso","expenses","planning","reunions","courrier","emails","english"];
export function homeLetterLayout(initial: string): HomeLetterLayout {
  const letter = personalInitial(initial);
  if (letter === "A") return {
    outline: aOutline,
    add: tile(138,164,84,78,"triangle"),
    tiles: [
      tile(124,18,112,73,"cap"),
      tile(87,96,88,68,"left"),
      tile(185,96,88,68,"right"),
      tile(48,170,89,72,"left"),
      tile(223,170,89,72,"right"),
      tile(14,248,116,71,"left"),
      tile(224,248,56,71,"right"),
      tile(281,248,65,71,"right"),
    ],
  };
  if (letter === "F") return {
    outline: fOutline,
    add: tile(137,145,82,65),
    tiles: [
      tile(18,19,100,67),
      tile(129,19,100,67),
      tile(240,19,99,67),
      tile(18,145,104,65),
      tile(231,145,79,65),
      tile(18,225,104,43),
      tile(18,275,104,43),
    ],
  };
  const points = letterPoints[letter] || letterPoints.H;
  // Same view box as the large letter, with 8 units of safe padding.
  const pointTile = ([x,y]: number[]) => tile((x+8)*360/116-34, (y+8)*340/116-29,68,58);
  return { add: pointTile(points[0]), tiles: points.slice(1).map(pointTile) };
}

export const TILE_PATHS: Record<TileShape,string> = {
 rounded: "M20 3 H80 Q97 3 97 20 V80 Q97 97 80 97 H20 Q3 97 3 80 V20 Q3 3 20 3 Z",
 cap: "M42 3 H58 Q72 3 80 22 L95 73 Q103 97 78 97 H22 Q-3 97 5 73 L20 22 Q28 3 42 3 Z",
 left: "M34 3 H78 Q99 3 95 25 L77 79 Q71 97 55 97 H19 Q0 97 5 77 L22 22 Q27 3 34 3 Z",
 right: "M22 3 H66 Q73 3 78 22 L95 77 Q100 97 81 97 H45 Q29 97 23 79 L5 25 Q1 3 22 3 Z",
 triangle: "M43 7 Q50 -1 57 7 L96 78 Q106 97 84 97 H16 Q-6 97 4 78 Z",
};
