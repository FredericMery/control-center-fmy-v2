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

test('The module centers and depth swaps are SVG coordinates, not HTML percentages',()=>{
  const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
  const css=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
  const scene=page.slice(page.indexOf('const sceneModules ='),page.indexOf('const sceneTiles ='));
  assert.match(scene,/<HomeSceneTile key=\{module.id\}/);
  assert.match(scene,/<HomeSceneTile key=\{tool.id\}/);
  assert.match(page,/transform=\{\x60translate\(\$\{x\} \$\{y\}\) scale\(\$\{scale\}\)\x60\}/);
  assert.match(page,/<svg x=\{-w\/2\} y=\{-h\/2\} width=\{w\} height=\{h\}/);
  assert.doesNotMatch(page,/function homeTileStyle/);
  assert.match(css,/\.sceneTile,\.sceneAdd \{transform-box:view-box;transform-origin:0 0/);
  const a=display.homeScenePlacement({x:10,y:100,w:56,h:40},{x:25,y:30,scale:.6,tileScale:.8});
  assert.equal(a.x,47.8);
  assert.equal(a.y,102);
  assert.equal(a.scale,.8);
});

test('Both swipe directions paint every rear card behind the foreground silhouette',()=>{
  const primary={glyph:'F',tiles:['F-pro','F-reunions']};
  const surname={glyph:'M',tiles:['M-assistant','M-vocal']};
  const order=(front)=>Array.from(display.homeScenePaintOrder(primary,surname,front,'orbit'));
  assert.deepEqual(order(false),['M','M-assistant','M-vocal','F','orbit','F-pro','F-reunions']);
  assert.deepEqual(order(true),['F','F-pro','F-reunions','M','orbit','M-assistant','M-vocal']);
  assert.deepEqual(Array.from(display.homeScenePaintOrder(primary,null,false,'orbit')),['F','orbit','F-pro','F-reunions']);
  const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
  assert.match(page,/const sceneLayers = homeScenePaintOrder\(primaryScene,surnameScene,surnameInFront,/);
  assert.match(page,/\{sceneLayers\}\s*<HomeSceneAdd/);
});
