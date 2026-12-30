const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const compile = path => ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const brand = {};
vm.runInNewContext(compile('lib/identity/personalBrand.ts'),{exports:brand});
const layouts = {};
vm.runInNewContext(compile('lib/identity/homeLayout.ts'),{exports:layouts,require:() => brand});
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
test('toutes les lettres disposent de cibles distinctes dans le cadre',()=>{
 for(const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'){
   const layout=layouts.homeLetterLayout(letter);
   const tiles=[layout.add,...layout.tiles];
   assert.ok(tiles.length>=4&&tiles.length<=9,letter);
   for(const tile of tiles) assert.ok(tile.x>=0&&tile.y>=0&&tile.x+tile.w<=360&&tile.y+tile.h<=340,letter);
   for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++)assert.ok(!overlap(tiles[i],tiles[j]),letter+' '+i+' '+j);
 }
});
test('A a son contour fermé et les boutons inclinés de la référence; F a son propre contour',()=>{
 const a=layouts.homeLetterLayout('A'),f=layouts.homeLetterLayout('F');
 assert.ok(a.outline.endsWith('Z'));assert.ok(f.outline.endsWith('Z'));assert.notEqual(a.outline,f.outline);
 assert.equal(a.add.shape,'triangle');
 assert.equal(a.tiles.length,8);
 assert.ok(a.tiles.some(t=>t.shape==='left')&&a.tiles.some(t=>t.shape==='right'));
});
test('tous les modules conservent une place dans Outils et le budget reste protégé',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 assert.match(page,/cards\.filter\(module => homeSearchMatches/);
 assert.match(page,/isBudgetOwner\(user\?\.id\) && <Link href="\/dashboard\/budget"/);
 assert.match(page,/openAssistantWithVoice/);
 assert.match(page,/\/dashboard\/notifications/);
});

test('F : les branches horizontales respirent et les boutons restent dans leurs contours',()=>{
 const f=layouts.homeLetterLayout('F');
 assert.match(f.outline,/H137 Q130 94 130 101 V130 Q130 137 137 137/);
 assert.equal(137-94,43);
 const top=f.tiles.slice(0,3), middle=[f.add,...f.tiles.slice(3,5)];
 assert.ok(top.every(t=>t.y+t.h<=94));
 assert.ok(middle.every(t=>t.y>=137&&t.y+t.h<=218));
 assert.ok(f.tiles.slice(5).every(t=>t.y>=218&&t.y+t.h<=326));
});

test('nouvel accueil : monogramme indépendant, tous les modules actifs accessibles directement',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 const block=page.slice(page.indexOf('className={styles.workspaceGrid}'),page.indexOf('{quickCreateOpen && ('));
 assert.match(page,/className=\{styles\.welcomeMonogram\}/);
 assert.match(page,/glyphPath\(initial\)/);
 assert.match(block,/\[\.\.\.cards\]\.sort\([^\n]*\)\.map\(module/);
 assert.doesNotMatch(block,/\.slice\(/);
 assert.match(block,/href=\{module\.link\}/);
 assert.match(block,/notifications\?module=/);
 assert.match(page,/className=\{styles\.primaryAdd\}/);
 assert.match(page,/quickCreateOptions\.map\(option/);
 assert.match(page,/onClick=\{\(\) => setQuickCreateOpen\(false\)\}/);
});
