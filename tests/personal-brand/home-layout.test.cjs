const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const compile = path => ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const brand = {};
vm.runInNewContext(compile('lib/identity/personalBrand.ts'),{exports:brand});
const layouts = {};
vm.runInNewContext(compile('lib/identity/homeLayout.ts'),{exports:layouts,require:() => brand});
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
test('toutes les lettres disposent de cibles distinctes dans le cadre',()=>{
 for(const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
   const layout=layouts.homeLetterLayout(letter);
   const tiles=[layout.add,...layout.tiles];
   assert.ok(tiles.length>=4&&tiles.length<=10,letter);
   for(const tile of tiles) assert.ok(tile.x>=0&&tile.y>=0&&tile.x+tile.w<=layouts.HOME_BOARD_WIDTH&&tile.y+tile.h<=layouts.HOME_BOARD_HEIGHT,letter);
   for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++)assert.ok(!overlap(tiles[i],tiles[j]),letter+' '+i+' '+j);
 }
});
test('les emplacements des modules sont uniformes pour les 26 lettres',()=>{
 for(const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
   const layout=layouts.homeLetterLayout(letter);
   assert.ok(layout.outline || layout.strokePath,letter);
   for(const tile of [layout.add,...layout.tiles]){
     assert.equal(tile.w,layouts.HOME_TILE_WIDTH,letter);
     assert.equal(tile.h,layouts.HOME_TILE_HEIGHT,letter);
     assert.equal(tile.shape,'rounded',letter);
   }
 }
 assert.equal(layouts.homeLetterLayout('A').tiles.length,9);
 assert.equal(layouts.homeLetterLayout('F').tiles.length,9);
 assert.equal(layouts.homeLetterLayout('X').tiles.length,8);
 assert.equal(layouts.homeLetterLayout('Y').tiles.length,6);
});
test('tous les modules conservent une place dans Outils et le budget reste protégé',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 assert.match(page,/cards\.filter\(module => homeSearchMatches/);
 assert.match(page,/isBudgetOwner\(user\?\.id\) && <Link href="\/dashboard\/budget"/);
 assert.match(page,/openAssistantWithVoice/);
 assert.match(page,/\/dashboard\/notifications/);
});

test('F : les branches respirent et Réunions/Courrier gardent les mêmes proportions',()=>{
 const f=layouts.homeLetterLayout('F');
 assert.match(f.outline,/H130 Q121 96 121 105 V130 Q121 139 130 139/);
 assert.equal(139-96,43);
 const top=f.tiles.filter(t=>t.y<96), middle=[f.add,...f.tiles.filter(t=>t.y>=139&&t.y<225)], bottom=f.tiles.filter(t=>t.y>=225);
 assert.ok(top.every(t=>t.y+t.h<=96));
 assert.ok(middle.every(t=>t.y>=139&&t.y+t.h<=225));
 assert.ok(bottom.every(t=>t.y>=225&&t.y+t.h<=410&&t.x+t.w<=121));
 assert.equal(top.length,4);
 assert.equal(middle.length,3);
 assert.equal(bottom.length,3);
 for(const t of bottom) {
   assert.equal(t.w,top[0].w);
   assert.equal(t.h,top[0].h);
 }
});
test('la lettre reste interactive et reprend la palette officielle de H+',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 const style=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
 assert.match(page,/className=\{styles\.identityBoard\} data-initial=\{initial\}/);
 assert.match(page,/slice\(0,homeTiles.length\)/);
 assert.match(page,/homeTileStyle\(tile,boardWidth\)/);
 assert.match(page,/strokeWidth="2" \/>/);
 assert.doesNotMatch(page,/data-(?:compact|narrow)=/);
 assert.match(style,/\.moduleSurface\s*\{/);
 const icon=fs.readFileSync('app/api/identity/icon/route.ts','utf8');
 for(const color of ['#30e5ff','#4398ff','#bd75ff','#133c77','#060b25']){
   assert.ok(icon.includes(color),color);
   assert.ok(page.includes(color),color);
 }
 assert.match(page,/<ellipse[^>]*rotate\(-23 180 210\)/);
});

test('pictogrammes affinés, même taille pour tous les modules et halo inchangé',()=>{
 const css=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
 const style=css.slice(css.indexOf('/* H+ signature dashboard'));
 assert.match(style,/\.markTileLink svg\s*\{ width:min\(var\(--home-tool-icon-size\),calc\(13 \* 100cqw \/ var\(--home-board-width,360\)\)\);height:min\(var\(--home-tool-icon-size\),calc\(13 \* 100cqw \/ var\(--home-board-width,360\)\)\)/);
 assert.doesNotMatch(style,/data-(?:compact|narrow)[^\n]*svg\s*\{/);
 assert.match(style,/--home-icon-size:15px/);
 assert.match(style,/\.identityBoard::before[^}]*radial-gradient/);
 assert.doesNotMatch(style,/data-(?:compact|narrow)/);
 assert.match(style,/--tile-top:/);
 assert.match(style,/stroke-width:1\.2/);
});

test('accueil simplifié : réglages à gauche, marque à droite, recherche dans Outils uniquement',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 const layout=fs.readFileSync('app/dashboard/layout.tsx','utf8');
 assert.ok(layout.indexOf('className={styles.homeSettings}') < layout.indexOf('styles.brandMark'));
 assert.doesNotMatch(page,/Que souhaitez-vous faire|className=\{styles.searchTrigger\}/);
 assert.match(page,/className=\{styles.toolsSearch\}/);
 assert.match(page,/className=\{styles.homeNavItem\} aria-expanded=\{toolsOpen\}/);
});

test('le bouton Ajouter est une sphère de 62 unités, indépendante des modules, sans collision',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 const style=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
 assert.equal(layouts.HOME_ADD_DIAMETER,62);
 assert.match(page,/className=\{styles.markAddOrb\}/);
 assert.match(page,/aria-label="Ajouter — ajout rapide"/);
 assert.match(style,/\.markAddOrb\s*\{[^}]*aspect-ratio:1;border-radius:50%/);
 for(const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
   const {add,tiles}=layouts.homeLetterLayout(letter);
   const cx=add.x+add.w/2,cy=add.y+add.h/2,r=layouts.HOME_ADD_DIAMETER/2;
   for(const t of tiles){
     const x=Math.max(t.x,Math.min(cx,t.x+t.w)),y=Math.max(t.y,Math.min(cy,t.y+t.h));
     assert.ok(Math.hypot(x-cx,y-cy)>=r,letter);
   }
 }
});

test('monogrammes : mêmes dimensions, aucune collision et initiale secondaire contenue',()=>{
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
 const pairs=[...alphabet].flatMap(a=>[...alphabet].map(b=>[a,b]));
 for(const [a,b] of pairs){
   const layout=layouts.homeMonogramLayout(a,b);
   assert.equal(layout.secondary.initial,b,a+b);
   const coords=[...layout.secondary.strokePath.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
   const half=layouts.HOME_SECONDARY_STROKE/2;
   for(const [x,y] of coords)assert.ok(x-half>=0&&y-half>=0&&x+half<=(layout.boardWidth||layouts.HOME_BOARD_WIDTH)&&y+half<=layouts.HOME_BOARD_HEIGHT,a+b);

   const canonical=layouts.homeCanonicalMonogram(a,b,layout);
   assert.ok(canonical.firstFront&&canonical.surnameFront,a+b+' canonical poses');
   const originalA=layouts.homeCanonicalLetterLayout(a),originalB=layouts.homeCanonicalLetterLayout(b);
   assert.equal(canonical.outline,originalA.outline,a+b+' primary outline');
   assert.equal(canonical.strokePath,originalA.strokePath,a+b+' primary stroke');
   assert.equal(canonical.secondary.outline,originalB.outline,a+b+' surname outline');
   assert.equal(canonical.secondary.strokePath,originalB.strokePath,a+b+' surname stroke');
   assert.equal(canonical.tiles.length,layout.tiles.length,a+b+' primary count');
   assert.equal(canonical.secondary.tiles.length,layout.secondary.tiles.length,a+b+' surname count');
   for(const [pose,front] of [[canonical.firstFront,"primary"],[canonical.surnameFront,"surname"]]){
     assert.ok(pose[front].scale>pose[front==="primary"?"surname":"primary"].scale,a+b+' canonical hierarchy');
     const moved=[...canonical.tiles.map(t=>layouts.homePlaneTile(pose.primary,t)),...canonical.secondary.tiles.map(t=>layouts.homePlaneTile(pose.surname,t))];
     for(const t of moved){
       assert.ok(t.x>=0&&t.y>=0&&t.x+t.w<=canonical.boardWidth&&t.y+t.h<=layouts.HOME_BOARD_HEIGHT,a+b+' canonical bounds');
       const [cx,cy]=pose.add,x=Math.max(t.x,Math.min(cx,t.x+t.w)),y=Math.max(t.y,Math.min(cy,t.y+t.h));
       assert.ok(Math.hypot(x-cx,y-cy)>=layouts.HOME_ADD_DIAMETER/2,a+b+' canonical add');
     }
     for(let i=0;i<moved.length;i++)for(let j=i+1;j<moved.length;j++)assert.ok(!overlap(moved[i],moved[j]),a+b+' canonical collision');
   }
   const swapped=layouts.homeDepthSwap(layout);
   assert.ok(swapped,a+b+' swap');
   assert.ok(swapped.primary.scale<1&&swapped.surname.scale>1,a+b+' hierarchy');
   assert.ok(swapped.surname.tileScale>swapped.primary.tileScale,a+b+' tool hierarchy');
   const moved=[...layout.tiles.map(t=>layouts.homePlaneTile(swapped.primary,t)),...layout.secondary.tiles.map(t=>layouts.homePlaneTile(swapped.surname,t))];
   assert.equal(moved.length,layout.tiles.length+layout.secondary.tiles.length);
   for(const t of moved){
     assert.ok(t.x>=0&&t.y>=0&&t.x+t.w<=(layout.boardWidth||layouts.HOME_BOARD_WIDTH)&&t.y+t.h<=layouts.HOME_BOARD_HEIGHT,a+b+' swap bounds');
     const [cx,cy]=swapped.add,x=Math.max(t.x,Math.min(cx,t.x+t.w)),y=Math.max(t.y,Math.min(cy,t.y+t.h));
     assert.ok(Math.hypot(x-cx,y-cy)>=layouts.HOME_ADD_DIAMETER/2,a+b+' swap add');
   }
   for(let i=0;i<moved.length;i++)for(let j=i+1;j<moved.length;j++)assert.ok(!overlap(moved[i],moved[j]),a+b+' swap collision '+i+' '+j);
   const pCoords=layout.outline?[[10,10],[350,410]]:[...layout.strokePath.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
   const bounds=(ps,rim,plane)=>({w:(Math.max(...ps.map(p=>p[0]))-Math.min(...ps.map(p=>p[0]))+rim*2)*plane.scale,h:(Math.max(...ps.map(p=>p[1]))-Math.min(...ps.map(p=>p[1]))+rim*2)*plane.scale});
   const primary=bounds(pCoords,layout.outline?0:layouts.HOME_STROKE_WIDTH/2,swapped.primary),surname=bounds(coords,layouts.HOME_SECONDARY_STROKE/2,swapped.surname);
   assert.ok(surname.w>primary.w&&surname.h>primary.h,a+b+' actual foreground size');
   const tiles=[layout.add,...layout.tiles,...layout.secondary.tiles];
   for(const tile of tiles) {
     assert.equal(tile.w,layouts.HOME_TILE_WIDTH,a+b);
     assert.equal(tile.h,layouts.HOME_TILE_HEIGHT,a+b);
     assert.ok(tile.x>=0&&tile.y>=0&&tile.x+tile.w<=(layout.boardWidth||layouts.HOME_BOARD_WIDTH)&&tile.y+tile.h<=layouts.HOME_BOARD_HEIGHT,a+b);
   }
   for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++)assert.ok(!overlap(tiles[i],tiles[j]),a+b+' '+i+' '+j);
   const cx=layout.add.x+layout.add.w/2,cy=layout.add.y+layout.add.h/2;
   for(const t of tiles.slice(1)){
     const x=Math.max(t.x,Math.min(cx,t.x+t.w)),y=Math.max(t.y,Math.min(cy,t.y+t.h));
     assert.ok(Math.hypot(x-cx,y-cy)>=layouts.HOME_ADD_DIAMETER/2,a+b);
   }
 }
 assert.ok(layouts.homeMonogramLayout('Frédéric','Mery').secondary.tiles.length>=3);
 assert.equal(layouts.homeMonogramLayout('F','').secondary,undefined);
 assert.equal(layouts.surnameFromMetadata({email:'fred@example.com'}),'');
 assert.equal(layouts.surnameFromMetadata({family_name:'Mery'}),'Mery');
 assert.equal(layouts.surnameFromMetadata({last_name:'',family_name:'Mery'}),'');
});

test('F/M : deux liserés séparés par un espace, quatre modules identiques disponibles',()=>{
 const l=layouts.homeMonogramLayout('Frédéric','Mery');
 const points=[...l.secondary.strokePath.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
 const half=layouts.HOME_SECONDARY_STROKE/2;
 assert.ok(Math.min(...points.map(p=>p[0]))-half-121>=layouts.HOME_LETTER_GAP);
 assert.ok(Math.min(...points.map(p=>p[1]))-half-225>=layouts.HOME_LETTER_GAP);
 assert.equal(l.secondary.tiles.length,4);
 assert.equal(l.boardWidth,undefined);
 assert.equal(layouts.HOME_TILE_WIDTH,56);
 assert.equal(layouts.HOME_TILE_HEIGHT,40);
});

test('tracés longs : angles arrondis par un seul raccord, pas de petits segments',()=>{
 for(const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
   const l=layouts.homeLetterLayout(a);
   if(l.outline)continue; // le F possède déjà ses angles arrondis
   for(const path of l.strokePath.match(/M[^M]+/g)){
     const nodes=[...path.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
     assert.ok(nodes.length<=7,a);
     for(let i=1;i<nodes.length-1;i++){
       const [p,q,r]=nodes.slice(i-1,i+2);
       assert.ok(Math.abs((q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0]))>.001,a);
     }
   }
   const rendered=layouts.roundedHomeStroke(l.strokePath);
   assert.doesNotMatch(rendered,/NaN|Infinity|[CAHVS]/,a);
 }
 assert.equal(layouts.roundedHomeStroke('M0 0 L100 0 L100 100',10),'M0 0 L90 0 Q100 0 100 10 L100 100');
 assert.match(layouts.roundedHomeStroke(layouts.homeLetterLayout('O').strokePath),/ Z$/);
});
test('les contours peuvent se chevaucher sans modifier la taille des modules ni la dominante',()=>{
 const l=layouts.homeMonogramLayout('H','H');
 assert.equal(l.boardWidth,undefined);
 assert.ok(l.secondary.tiles.length>=3);
 assert.ok(layouts.HOME_SECONDARY_STROKE<layouts.HOME_STROKE_WIDTH);
 const xs=[...l.secondary.strokePath.matchAll(/[ML](-?\d+(?:\.\d+)?) /g)].map(m=>+m[1]);
 assert.ok(xs.some(x=>Math.abs(x-64)<layouts.HOME_STROKE_WIDTH/2+layouts.HOME_SECONDARY_STROKE/2));
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 assert.match(page,/homeLetterGlyph\(letterLayout.secondary,"surname",activeDepth\?\.surname/);
 assert.match(page,/homeLetterGlyph\(letterLayout,"primary",activeDepth\?\.primary/);
 assert.match(page,/roundedHomeStroke\(letter.strokePath\)/);
 assert.doesNotMatch(page,/HOME_SECONDARY_STROKE/);
});

test('A/B : les deux lobes caractéristiques du B sont visibles à droite du A',()=>{
 const l=layouts.homeMonogramLayout('Alisson','Bernard');
 const coords=[...l.secondary.strokePath.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
 const left=Math.min(...coords.map(p=>p[0])),right=Math.max(...coords.map(p=>p[0]));
 const top=Math.min(...coords.map(p=>p[1])),bottom=Math.max(...coords.map(p=>p[1]));
 assert.ok(left>=180 && right>=300);
 assert.ok(bottom-top>=132 && bottom-top<=158.7+.001);
 assert.ok(right-left<=151.8+.001);
 assert.equal(l.boardWidth,undefined);
 const tips=coords.filter(p=>Math.abs(p[0]-right)<.001);
 assert.equal(tips.length,2);
 assert.ok(tips[1][1]>tips[0][1]);
 // The front A stays exactly as in the validated rounded preview.
 assert.equal(l.strokePath,layouts.homeLetterLayout('A').strokePath);
 assert.ok(l.secondary.tiles.length>=2);
});
test('les initiales secondaires restent plus petites et leurs tracés gardent des angles arrondis',()=>{
 for(const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
   const l=layouts.homeMonogramLayout('A',a);
   const coords=[...l.secondary.strokePath.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map(m=>[+m[1],+m[2]]);
   assert.ok(Math.max(...coords.map(p=>p[0]))-Math.min(...coords.map(p=>p[0]))<=151.8+.001,a);
   assert.ok(Math.max(...coords.map(p=>p[1]))-Math.min(...coords.map(p=>p[1]))<=158.7+.001,a);
   assert.doesNotMatch(layouts.roundedHomeStroke(l.secondary.strokePath,12),/NaN|Infinity/,a);
 }
});

test('accueil sans défilement : cadre borné au viewport, scène flexible et lettre qui tient en hauteur',()=>{
 const css=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
 const style=css.slice(css.indexOf('/* H+ signature dashboard'));
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 assert.match(style,/height:100dvh;max-height:100dvh;min-height:0/);
 assert.match(style,/overflow:hidden;overflow:clip/);
 assert.match(style,/\.identityStage[^}]*flex:1 1 0[^}]*min-height:0[^}]*container-type:size/);
 assert.match(page,/width:boardSize.width,height:boardSize.height/);
 assert.match(page,/className=\{styles.identityStage\}/);
 assert.match(style,/\.toolsSheet[^}]*overflow-y:auto/);
 assert.equal(layouts.surnameCornerRadius('B'),7);
 assert.equal(layouts.surnameCornerRadius('C'),12);
});

test('échange de profondeur : balayage horizontal intentionnel et outils attachés aux mêmes lettres',()=>{
 assert.ok(layouts.isHomeLetterSwipe(60,4));
 assert.ok(layouts.isHomeLetterSwipe(-60,4));
 assert.ok(!layouts.isHomeLetterSwipe(7,1));
 assert.ok(!layouts.isHomeLetterSwipe(50,60));
 assert.ok(!layouts.isHomeLetterSwipe(55,45));
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 const css=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
 assert.match(page,/surnameInFront \? \[primaryGlyph, surnameGlyph\] : \[surnameGlyph, primaryGlyph\]/);
 assert.match(page,/data-letter=\{index<letterLayout.tiles.length \? "primary" : "surname"\}/);
 assert.match(page,/data-letter=\{cards.length\+index<letterLayout.tiles.length \? "primary" : "surname"\}/);
 assert.match(page,/onPointerUpCapture/);
 assert.match(page,/suppressHomeClickUntil/);
 assert.match(page,/const activeDepth = surnameInFront \? depthSwap : letterLayout.firstFront/);
 assert.match(page,/homeLetterGlyph\(letterLayout.secondary,"surname",activeDepth\?\.surname/);
 assert.match(page,/homeLetterGlyph\(letterLayout,"primary",activeDepth\?\.primary/);
 assert.match(page,/homeTileMotionStyle\(tile,index<letterLayout.tiles.length/);
 assert.match(page,/homeAddMotionStyle\(letterLayout.add,activeDepth\?\.add\)/);
 assert.match(css,/transform-box:view-box;transform-origin:0 0/);
 assert.match(css,/transition:transform \.44s/);
 assert.match(css,/prefers-reduced-motion:reduce[\s\S]*transition:none/);
});

test('alphabet typographique : les lettres à boucles ont des contours explicites, communs aux deux profondeurs',()=>{
 for(const a of 'BDOPQR'){
   const shaped=layouts.homeCanonicalLetterLayout(a);
   assert.ok(shaped.outline.includes(' C'),a);
   assert.ok(shaped.outline.split(' M').length>=2,a);
   assert.equal(shaped.tiles.length,layouts.homeLetterLayout(a).tiles.length,a);
   for(const t of shaped.tiles){assert.equal(t.w,layouts.HOME_TILE_WIDTH);assert.equal(t.h,layouts.HOME_TILE_HEIGHT);}
 }
 const b=layouts.homeCanonicalLetterLayout('B').outline;
 assert.equal(b.split(' M').length,3,'deux ouvertures distinctes');
 assert.match(b,/C324 155 298 187 250 201 C314 216 350 253 350 302/,'encoche entre les deux lobes');
 const pair=layouts.homeCanonicalMonogram('Alisson','Bernard');
 assert.ok(pair.surnameFront&&pair.firstFront);
 assert.ok(pair.surnameFront.surname.scale>pair.surnameFront.primary.scale);
 assert.equal(pair.secondary.outline,b);
});
