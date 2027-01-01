const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const source = fs.readFileSync('lib/identity/personalBrand.ts', 'utf8');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:exportsObject});
const {firstNameFromMetadata, personalInitial, glyphPath, moduleSlots, iconUrl, manifestUrl}=exportsObject;
test('prénom explicite uniquement, accents et repli',()=>{
  assert.equal(firstNameFromMetadata({first_name:' Alisson '}),'Alisson');
  assert.equal(firstNameFromMetadata({given_name:'Élodie'}),'Élodie');
  assert.equal(firstNameFromMetadata({email:'fred@example.com',username:'Fred'}),'');
  assert.equal(personalInitial('Élodie'),'E');
  assert.equal(personalInitial('Frédéric'),'F');
  assert.equal(personalInitial(''),'H');
  assert.equal(personalInitial('李'),'H');
});
test('toutes les lettres ont neuf emplacements distincts sans collision avec Ajouter',()=>{
 for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
   const slots = moduleSlots(letter);
   assert.equal(slots.length,9);
   assert.equal(new Set(slots).size,9);
   assert.ok(slots.every(s=>s>=1&&s<=12&&s!==8));
   assert.ok(glyphPath(letter).startsWith('M'));
 }
});
test('les adresses publiques ne contiennent que l’initiale',()=>{
 assert.equal(iconUrl('Alisson'),'/api/identity/icon?initial=A&size=180');
 assert.equal(manifestUrl('Frédéric'),'/api/identity/manifest?initial=F');
});

test('la marque d’accueil reste H+ pour tous les prénoms',()=>{
 const layout=fs.readFileSync('app/dashboard/layout.tsx','utf8');
 assert.match(layout,/pathname === "\/dashboard" \? "H\+" : "CC"/);
 assert.doesNotMatch(layout,/personalInitial|firstNameFromMetadata|\+ FMY/);
});
