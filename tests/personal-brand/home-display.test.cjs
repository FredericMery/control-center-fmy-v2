const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const compile=path=>ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const display={},moduleData={};
vm.runInNewContext(compile('lib/identity/homeDisplay.ts'),{exports:display});
vm.runInNewContext(compile('lib/modules/dashboardModules.ts'),{exports:moduleData});
test('Every selected module has a unique slot and the add orb stays centered',()=>{
  for(let n=0;n<=40;n++){
    const l=display.classicHomeLayout(n);
    assert.equal(l.modules.length,n);
    assert.equal(l.add.column,2);
    assert.equal(l.add.row+((l.add.rowSpan||1)-1)/2,(l.rows+1)/2);
    const used=new Set();
    for(let i=0;i<(l.add.rowSpan||1);i++)used.add((l.add.row+i)+':'+l.add.column);
    for(const c of l.modules){
      assert.ok(c.row>=1&&c.row<=l.rows&&c.column>=1&&c.column<=3);
      const key=c.row+':'+c.column;
      assert.ok(!used.has(key),'collision for '+n);
      used.add(key);
    }
  }
});
test('All 511 nonempty configured module selections have a complete classic grid',()=>{
  const modules=moduleData.DASHBOARD_MODULES;
  for(let mask=1;mask<(1<<modules.length);mask++){
    const selected=modules.filter((_,i)=>mask&(1<<i));
    const l=display.classicHomeLayout(selected.length);
    assert.equal(l.modules.length,selected.length);
  }
  const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
  assert.match(page,/const classicCards = useMemo\(\(\) => \[\.\.\.cards\]/);
  assert.match(page,/classicCards\.map\(\(module,index\)/);
  assert.doesNotMatch(page,/classicCards\.slice/);
  assert.match(page,/gridRow:\x60\$\{classicLayout.add.row\}/);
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
test('Classic grid fits the stage, reuses quick add and notification badges, leaves personalized condition intact',()=>{
  const page=fs.readFileSync('app/dashboard/page.tsx','utf8');
  const css=fs.readFileSync('app/dashboard/dashboard-home.module.css','utf8');
  const classic=page.split('homeDisplayMode === "classic" ? (')[1].split(') : (')[0];
  assert.match(classic,/setQuickCreateOpen\(true\)/);
  assert.match(classic,/moduleNotifications\[module.id\]/);
  assert.match(css,/\.classicStage[^}]*min-height:0/);
  assert.match(css,/\.classicBoard[^}]*height:min\(100%/);
  assert.match(page,/className=\{styles.identityStage\}/);
});
