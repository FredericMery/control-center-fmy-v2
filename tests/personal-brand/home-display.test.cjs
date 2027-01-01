const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const compile=path=>ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const display={},moduleData={};
vm.runInNewContext(compile('lib/identity/homeDisplay.ts'),{exports:display});
vm.runInNewContext(compile('lib/modules/dashboardModules.ts'),{exports:moduleData});
test('All selected modules are rendered by the historical classic layout',()=>{
  const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
  const classic=page.split('homeDisplayMode === "classic" ? (')[1].split(') : (')[0];
  assert.match(classic,/cards\.map\(\(module\)/);
  assert.doesNotMatch(classic,/cards\.slice/);
  assert.match(classic,/styles\.quickSection/);
  assert.match(classic,/styles\.quickButton/);
  assert.match(classic,/styles\.modules/);
  assert.match(classic,/styles\.dock/);
  assert.match(classic,/isBudgetOwner\(user\?\.id\)/);
});
test('Monogram always has definite, proportional pixel dimensions on narrow, short and wide displays',()=>{
 for(const [w,h] of [[320,250],[350,450],[393,600],[430,800],[812,180],[1024,700],[1,1],[0,0]])for(const originalWidth of [360,420,480]){
   const fit=display.fitHomeMonogram(w,h,originalWidth,420);
   assert.ok(fit.width<=w+1e-8 && fit.height<=h+1e-8 && fit.width<=430+1e-8);
   assert.ok(Math.abs(fit.width*420-fit.height*originalWidth)<1e-6);
   if(w&&h)assert.ok(fit.width>0&&fit.height>0);
 }
 const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
 assert.match(page,/new ResizeObserver\(measure\)/);
 assert.match(page,/width:boardSize.width,height:boardSize.height/);
 assert.match(page,/fitHomeMonogram\(stage.clientWidth,stage.clientHeight/);
});
test('Personalized is the default, preference is safely parsed and keyed per account',()=>{
  assert.equal(display.parseHomeDisplay(null),'personalized');
  assert.equal(display.parseHomeDisplay('wrong'),'personalized');
  assert.equal(display.parseHomeDisplay('classic'),'classic');
  assert.notEqual(display.homeDisplayPreferenceKey('a'),display.homeDisplayPreferenceKey('b'));
  const preference=fs.readFileSync('app/dashboard/home-display.tsx','utf8');
  assert.match(preference,/window.localStorage.setItem\(homeDisplayPreferenceKey\(accountId\),next\)/);
  const layout=fs.readFileSync('app/dashboard/layout.tsx','utf8');
  assert.match(layout,/onClick=\{homeDisplay.toggle\}/);
  assert.match(layout,/Affichage classique/);
  assert.match(layout,/Affichage personnalisé/);
});
test('Classic view fits the stage and retains historical actions',()=>{
  const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
  const css=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
  const classic=page.split('homeDisplayMode === "classic" ? (')[1].split(') : (')[0];
  assert.match(classic,/setQuickCreateOpen\(\(prev\) => !prev\)/);
  assert.match(classic,/moduleNotifications\[module.id\]/);
  assert.match(css,/\.classicStage[^}]*min-height:0/);
  assert.match(css,/\.classicRadial[^}]*height:var\(--classic-dial-diameter\)/);
  assert.match(page,/className=\{styles.identityStage\}/);
});
