const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const compile=path=>ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const brand={},layout={},arrange={};
vm.runInNewContext(compile('lib/identity/personalBrand.ts'),{exports:brand});
vm.runInNewContext(compile('lib/identity/homeLayout.ts'),{exports:layout,require:()=>brand});
vm.runInNewContext(compile('lib/identity/homeArrange.ts'),{exports:arrange,require:()=>layout});
const plain=x=>JSON.parse(JSON.stringify(x));
const p=(x,y,letter='primary')=>({x,y,letter});
const contains=(letter,x,y)=>x>=10&&x<=350&&y>=10&&y<=410&&!(x>120&&x<220&&y>130&&y<220);
const pose={add:[180,350]};
const initial={pro:p(65,65),perso:p(150,65)};
test('accept a free center, retain exact letter-space position; reject outer edge, counters and add orb',()=>{
 const moved=arrange.moveHomePosition(initial,'pro',p(75,260),[pose],contains);
 assert.deepEqual(plain(moved.pro),p(75,260));
 for(const invalid of [p(25,60),p(170,170),p(180,350),p(345,60)]) assert.equal(arrange.moveHomePosition(initial,'pro',invalid,[pose],contains),null);
 assert.deepEqual(initial.pro,p(65,65));
});
test('refuse collision and support exchange of two icons',()=>{
 assert.equal(arrange.moveHomePosition(initial,'pro',initial.perso,[pose],contains),null);
 const swapped=arrange.moveHomePosition(initial,'pro',initial.perso,[pose],contains,'perso');
 assert.deepEqual(plain(swapped),{pro:initial.perso,perso:initial.pro});
});
test('a move to the other letter follows both poses and rejects collisions in the other pose',()=>{
 const a={primary:{x:0,y:0,scale:1,tileScale:1},surname:{x:200,y:0,scale:.5,tileScale:.5},add:[180,350]};
 const b={primary:{x:200,y:0,scale:.5,tileScale:.5},surname:{x:0,y:0,scale:1,tileScale:1},add:[180,350]};
 const target=p(70,260,'surname');
 const q=arrange.projectHomePosition(target,a);
 assert.deepEqual(plain(arrange.unprojectHomePosition('surname',q.x,q.y,a)),target);
 assert.deepEqual(plain(arrange.moveHomePosition(initial,'pro',target,[a,b],contains).pro),target);
 const occupied={pro:p(65,65),perso:p(300,65)};
 const dangerous=p(350,130,'surname');
 const c={...b,surname:{x:50,y:-65,scale:.7,tileScale:.7}};
 assert.equal(arrange.homePositionsCollide(occupied.perso,dangerous,[a]),false);
 // direct pure projection check for a collision in a subsequent pose
 const conflict=p(100,65,'surname');
 const d={...a,surname:{x:200,y:0,scale:1,tileScale:1}};
 assert.equal(arrange.homePositionsCollide(occupied.perso,conflict,[a]),false);
 assert.equal(arrange.homePositionsCollide(occupied.perso,conflict,[a,d]),true);
 assert.equal(arrange.moveHomePosition(occupied,'pro',conflict,[a,d],contains),null);
});
test('restoring a swapped arrangement preserves exact positions, and new modules receive free places',()=>{
 const saved={pro:p(150,65),perso:p(65,65)};
 const restored=arrange.restoreHomePositions(initial,saved,[pose],contains,Object.values(initial));
 assert.deepEqual(plain(restored),saved);
 const defaults={...initial,emails:p(300,65)};
 const next=arrange.restoreHomePositions(defaults,saved,[pose],contains,Object.values(defaults));
 assert.deepEqual(plain(next),{...saved,emails:defaults.emails});
});
test('persistence data is scoped to the account and current initials; malformed values are rejected',()=>{
 const data={version:1,signature:'F:M',updatedAt:123,positions:{...initial,bad:p(-1,200)}};
 assert.deepEqual(plain(arrange.parseHomeArrangement(JSON.stringify(data),'F:M').positions),initial);
 assert.equal(arrange.parseHomeArrangement(data,'A:B'),null);
 assert.equal(arrange.parseHomeArrangement('broken','F:M'),null);
 assert.notEqual(arrange.homeArrangementKey('alice'),arrange.homeArrangementKey('fred'));
});
test('current FM and AB defaults render without changing layout; every selected icon has one stable id',()=>{
 for(const [first,last] of [['F','M'],['A','B']]){
   const l=layout.homeCanonicalMonogram(first,last);
   const slots=[...l.tiles,...(l.secondary?.tiles??[])].map((t,i)=>arrange.homePosition(t,i<l.tiles.length?'primary':'surname'));
   const defaults=Object.fromEntries(slots.map((p,i)=>['item'+i,p]));
   assert.equal(arrange.restoreHomePositions(defaults,undefined,arrange.homeArrangementPoses(l),contains,slots),defaults);
   assert.ok(slots.length>=9);
 }
});
test('app binds long press, pointer capture, drag controls and local/account persistence',()=>{
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 const hook=fs.readFileSync('app/dashboard/use-home-arrangement.ts','utf8');
 assert.match(page,/setTimeout\(activate,500\)/);
 assert.match(page,/stage.setPointerCapture\(gesture.pointerId\)/);
 assert.match(page,/onPointerMoveCapture=\{moveArrangePointer\}/);
 assert.match(page,/if\(g.latest\)arrangement.save\(g.latest\)/);
 assert.match(page,/onClick=\{finishArrange\}>Terminé/);
 assert.match(hook,/localStorage.setItem\(homeArrangementKey\(accountId\)/);
 assert.match(hook,/supabase.auth.updateUser/);
});
