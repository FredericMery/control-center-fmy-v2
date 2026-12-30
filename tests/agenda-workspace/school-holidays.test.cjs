const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const ts=require('typescript');const path=require('node:path');
const m={exports:{}};
new Function('module','exports',ts.transpileModule(fs.readFileSync(path.join(__dirname,'../../lib/calendar/workspace/schoolHolidays.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports);
const {schoolZone,publishedSchoolHolidays,schoolHolidayOn,schoolHolidayIcon,readSchoolRecords}=m.exports;
test('zone B default and explicit disabled option',()=>{assert.equal(schoolZone(undefined),'B');assert.equal(schoolZone('none'),'none');assert.deepEqual(publishedSchoolHolidays('none'),[]);});
test('zone B holiday boundaries and zones differ, rentrée excluded',()=>{
 const b=publishedSchoolHolidays('B'),c=publishedSchoolHolidays('C');
 assert.equal(schoolHolidayOn('2027-02-19',b),undefined);assert.ok(schoolHolidayOn('2027-02-20',b));assert.ok(schoolHolidayOn('2027-03-07',b));assert.equal(schoolHolidayOn('2027-03-08',b),undefined);
 assert.ok(schoolHolidayOn('2027-02-07',c));assert.equal(schoolHolidayOn('2027-02-07',b),undefined);
 assert.ok(schoolHolidayOn('2027-09-01',b));assert.equal(schoolHolidayOn('2027-09-02',b),undefined);
});
test('official timestamps use French civil dates and summer ends at known rentrée',()=>{
 const rows=readSchoolRecords([{description:'Vacances de Noël',start_date:'2027-12-17T23:00:00Z',end_date:'2028-01-02T23:00:00Z'},{description:'Début des Vacances d’Été',start_date:'2027-07-02T22:00:00Z',end_date:'2027-07-02T22:00:00Z'},{description:'Rentrée scolaire des élèves',start_date:'2027-09-01T22:00:00Z',end_date:'2027-09-01T22:00:00Z'}]);
 assert.deepEqual(rows.map(x=>[x.start,x.end]),[['2027-07-03','2027-09-02'],['2027-12-18','2028-01-03']]);
});
test('school icons match all six periods and official labels',()=>{
 for(const [label,icon] of [['Toussaint','🍄'],['Vacances de la Toussaint','🍄'],['Noël','🎅'],['Vacances de Noel','🎅'],["Vacances d’Hiver",'⛷️'],['Vacances de Printemps','🐣'],["Pont de l'Ascension",'✈️'],["Vacances d'Été",'🏖️']])assert.equal(schoolHolidayIcon(label),icon);
 assert.equal(schoolHolidayIcon('Autre période'),'🗓️');
});
test('Ascension covers official school-free dates, including single-day records',()=>{
 for(const zone of ['A','B','C']){
  const periods=publishedSchoolHolidays(zone);
  assert.equal(schoolHolidayIcon(schoolHolidayOn('2027-05-07',periods).label),'✈️');
  assert.equal(schoolHolidayOn('2027-05-08',periods),undefined);
  assert.equal(schoolHolidayIcon(schoolHolidayOn('2028-05-28',periods).label),'✈️');
  assert.equal(schoolHolidayOn('2028-05-29',periods),undefined);
 }
 const records=readSchoolRecords([{description:"Pont de l'Ascension",start_date:'2027-05-06T22:00:00Z',end_date:'2027-05-06T22:00:00Z'},{description:"Pont de l'Ascension",start_date:'2028-05-24T22:00:00Z',end_date:'2028-05-28T22:00:00Z'}]);
 assert.deepEqual(records.map(x=>[x.start,x.end]),[['2027-05-07','2027-05-08'],['2028-05-25','2028-05-29']]);
});
