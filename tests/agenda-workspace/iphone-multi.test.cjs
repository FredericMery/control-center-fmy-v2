const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const ts=require('typescript');
const cache=new Map();
function load(file,overrides={}){
  const filename=path.resolve(__dirname,'../../',file),m={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=id=>{
    if(Object.hasOwn(overrides,id))return overrides[id];
    if(id.startsWith('.'))return load(path.relative(path.resolve(__dirname,'../../'),path.resolve(path.dirname(filename),id+'.ts')),overrides);
    return require(id);
  };
  new Function('require','module','exports',source)(req,m,m.exports);return m.exports;
}
const m=load('lib/calendar/workspace/iphoneMultiModel.ts');
const v1=load('lib/calendar/workspace/iphoneSyncModel.ts');
const now=Date.parse('2027-01-03T10:00:00Z'),key='test-only-credential-key-32-chars-minimum';
const a='Travail',b='Famille';
const select=(names=[a,b])=>m.selectMulti(m.updateCatalog(m.initialMulti(),[a,b,'Vide'],now),{selected:names,revision:0});
const row=(name,start='2027-01-04T10:00:00+01:00',end='2027-01-04T11:00:00+01:00')=>name+'|'+start+'|'+end;
const payload=(rows,at=now,revision=1,extra={})=>({revision,capturedAt:new Date(at).toISOString(),from:'2027-01-03T00:00:00Z',to:'2027-02-02T00:00:00Z',count:rows.length,intervals:rows.join('\n'),complete:true,...extra});
const source=meta=>({id:m.multiId('alpha',key),provider:'manual',metadata:meta,is_enabled:true,access_token:'hash',last_sync_status:'success'});
const range={start:'2027-01-04T00:00:00.000Z',end:'2027-01-05T00:00:00.000Z'};
test('V2 has a separate deterministic source and cannot masquerade as V1 or another account',()=>{
 const s=source(select());assert.notEqual(s.id,v1.sourceId('alpha',key));assert.notEqual(s.id,m.multiId('beta',key));assert.equal(m.isMultiSource(s),true);assert.equal(v1.isIPhoneSource(s),false);
});
test('catalog deduplicates exact names and preserves previously discovered empty calendars',()=>{
 const catalog=m.catalogNames({names:'Travail\nFamille\nTravail'});assert.deepEqual(catalog,[a,b]);
 const meta=m.updateCatalog(select(),[a],now);assert.ok(meta.catalog.includes(b));assert.deepEqual(meta.selected,[a,b]);
 for(const x of [{names:'a|b'},{names:['a']},{names:'x',title:'private'},{names:'x'.repeat(101)}])assert.throws(()=>m.catalogNames(x));
});
test('selection validates revision and detected names and does not change V1',()=>{
 const meta=select();assert.equal(meta.revision,1);assert.throws(()=>m.selectMulti(meta,{selected:[a],revision:0}),/liste a changé/);assert.throws(()=>m.selectMulti(meta,{selected:['inconnu'],revision:1}));
 const changed=m.selectMulti(meta,{selected:[b],revision:1});assert.equal(changed.revision,2);assert.deepEqual(changed.selected,[b]);assert.deepEqual(meta.selected,[a,b]);
});
test('multi import distinct calendars, colors, private events and overlapping times',()=>{
 const meta=m.receiveMulti(select(),payload([row(a),row(b),row(a)]),now).meta;
 const view=m.multiView(source(meta),range,now);assert.equal(view.warnings.length,0);assert.equal(view.calendars.length,2);assert.notEqual(view.calendars[0].color,view.calendars[1].color);assert.equal(view.events.length,2);assert.ok(view.events.every(e=>e.title==='Occupé'&&!e.editable&&e.blocking&&!e.location&&!e.description));
 const occ=load('lib/calendar/workspace/occupation.ts');
 const hours={day_start_time:'09:00',day_end_time:'18:00',lunch_start_time:null,lunch_end_time:null,minimum_buffer_minutes:0,allow_meetings_on_weekends:true};
 assert.equal(occ.occupationForDay('2027-01-04','Europe/Paris',hours,view.events,[]).bookedMinutes,60);
});
test('rejects unauthorized names, malformed/private fields, wrong count, stale revisions, mismatched times',()=>{
 const meta=select();for(const x of [payload([row('Unknown')]),payload([row(a)],now,0),payload([row(a)],now,1,{count:3}),payload([row(a)],now,1,{title:'private'}),payload([row(a)],now,1,{complete:false}),payload([row(a)+'|note']),payload([row(a,'2027-01-04T12:00:00Z','2027-01-04T11:00:00Z')])])assert.throws(()=>m.receiveMulti(meta,x,now));
});
test('empty first read and disappearance require independent confirmation, preserve old blocks meanwhile',()=>{
 const initial=m.receiveMulti(select(),payload([row(a),row(b)]),now);
 const later=m.receiveMulti(initial.meta,payload([row(a)],now+60000),now+60000);assert.equal(later.accepted,false);
 assert.equal(later.meta.entries.find(e=>e.name===b).snapshot.blocks.length,1);assert.equal(m.multiView(source(later.meta),range,now+60000).warnings.length,1);
 const repeat=m.receiveMulti(later.meta,payload([row(a)],now+360000),now+360000);assert.equal(repeat.accepted,true);assert.equal(repeat.meta.entries.find(e=>e.name===b).snapshot.blocks.length,0);
 const fresh=m.receiveMulti(select(),payload([]),now);assert.equal(fresh.accepted,false);assert.equal(m.multiView(source(fresh.meta),range,now).warnings.length,4);
});
test('replays are idempotent and changed/older requests cannot replace accepted occupancy',()=>{
 const p=payload([row(a),row(b)]),x=m.receiveMulti(select(),p,now);
 assert.equal(m.receiveMulti(x.meta,p,now).changed,false);
 assert.throws(()=>m.receiveMulti(x.meta,payload([row(a)],now),now),/déjà reçue/);
 assert.throws(()=>m.receiveMulti(x.meta,payload([row(a),row(b)],now-60000),now),/ancienne/);
});
test('freshness warning and public status exclude credentials, blocks and review details',()=>{
 const meta=m.receiveMulti(select(),payload([row(a),row(b)]),now).meta,s=source(meta);
 assert.equal(m.multiView(s,range,now+3*3600000).warnings.length,2);
 const status=m.publicMulti(s);assert.deepEqual(status.selected,[a,b]);assert.equal(status.calendars[0].count,1);assert.equal('access_token' in status,false);assert.ok(!JSON.stringify(status).includes('intervals'));assert.ok(!JSON.stringify(status).includes('blocks'));
});
test('service scopes tokens to V2 and account; pairing is one-time, re-pair revokes old token, disconnect leaves V1',async()=>{
 const rows=new Map();
 const db={from(table){assert.equal(table,'calendar_sources');let filter=[],operation='select',values={};
  const q={select(){return q;},eq(k,v){filter.push(r=>r[k]===v);return q;},contains(k,v){filter.push(r=>Object.entries(v).every(([a,b])=>r[k]?.[a]===b));return q;},update(v){operation='update';values=v;return q;},insert(v){if(rows.has(v.id))return Promise.resolve({error:{}});rows.set(v.id,{...v,updated_at:new Date().toISOString()});return Promise.resolve({error:null});},async maybeSingle(){const r=[...rows.values()].find(x=>filter.every(f=>f(x)));if(!r)return {data:null,error:null};if(operation==='update')Object.assign(r,values);return {data:structuredClone(r),error:null};}};return q;
 }};
 process.env.CALENDAR_CREDENTIAL_KEY=key;
 const server=load('lib/calendar/workspace/iphoneMulti.ts',{'./serverAuth':{db},'./iphoneSyncModel':v1});
 const v1id=v1.sourceId('alpha',key),v1row={id:v1id,user_id:'alpha',provider:'manual',metadata:{adapter:v1.IPHONE_ADAPTER},access_token:'existing',is_enabled:true};rows.set(v1id,v1row);
 const pair=await server.multiPair('alpha',true);assert.equal((await server.multiStatus('beta')).connected,false);
 assert.equal(rows.get(m.multiId('alpha',key)).refresh_token,v1.hashSecret(pair.code));
 const {token}=await server.claimMulti(pair.code);
 await assert.rejects(server.claimMulti(pair.code),e=>e.status===401);await assert.rejects(server.deviceConfig(v1.issueSecret('sync',v1id)),e=>e.status===401);
 const catalog=await server.deviceCatalog(token,{names:'Travail\nFamille'});assert.equal(catalog.selected,'');assert.equal(catalog.titleMode,'titles-v1');
 await server.changeMulti('alpha',{selected:[a,b],revision:0});
 assert.deepEqual(await server.deviceConfig(token),{revision:1,selected:a+'\n'+b,horizonDays:300});
 await assert.rejects(server.changeMulti('beta',{selected:[a],revision:1}),e=>e.status===409);
 const beforeMask=rows.get(m.multiId('alpha',key));
 beforeMask.last_sync_status='success';
 const maskedStatus=await server.changeMulti('alpha',{selected:[a,b],revision:1,maskTitles:true});
 assert.equal(maskedStatus.maskTitles,true);assert.equal(maskedStatus.revision,1);assert.equal(maskedStatus.showTitles,true);assert.equal(beforeMask.last_sync_status,'success');
 assert.equal((await server.deviceCatalog(token,{names:'Travail\nFamille'})).titleMode,'titles-v1');
 const stamp=Date.now(),date=(offset)=>new Date(stamp+offset).toISOString();
 const goodRows=[a,b].map(n=>n+'|'+date(3600000)+'|'+date(7200000));
 const good={revision:1,capturedAt:date(0),from:date(-60000),to:date(300*86400000-60000),count:2,intervals:goodRows.join('\n'),complete:true,horizonDays:300};
 await assert.rejects(server.deviceSnapshot(token,{...good,count:99}),e=>e.status===400);
 assert.equal(rows.get(m.multiId('alpha',key)).last_sync_status,'error');
 assert.equal(rows.get(m.multiId('alpha',key)).metadata.entries.length,0);
 await assert.rejects(server.deviceSnapshot(token,{...good,revision:0}),e=>e.status===409);
 assert.equal((await server.deviceSnapshot(token,good)).accepted,true);
 assert.equal(rows.get(m.multiId('alpha',key)).last_sync_status,'success');
 assert.equal(rows.get(m.multiId('alpha',key)).last_sync_error,null);
 const next=await server.multiPair('alpha');assert.equal((await server.deviceConfig(token)).revision,1);
 const pending=await server.multiStatus('alpha');assert.equal(pending.connected,true);assert.equal(pending.pairPending,true);assert.deepEqual(pending.selected,[a,b]);
 const renewed=await server.claimMulti(next.code);await assert.rejects(server.deviceConfig(token),e=>e.status===401);assert.equal((await server.deviceConfig(renewed.token)).revision,1);
 const after=await server.multiStatus('alpha');assert.equal(after.connected,true);assert.equal(after.pairPending,false);assert.deepEqual(after.selected,[a,b]);assert.equal(after.maskTitles,true);assert.equal(after.showTitles,true);
 await server.disconnectMulti('alpha');await assert.rejects(server.deviceConfig(renewed.token),e=>e.status===401);assert.equal(rows.get(v1id).access_token,'existing');assert.equal(rows.get(v1id).is_enabled,true);
});
test('named snapshot requires explicit title consent and does not expose titles in status',()=>{
 const meta=select(),named=(name,title)=>row(name)+'|'+Buffer.from(title,'utf8').toString('base64');
 const x=payload([named(a,'Réunion équipe'),named(b,'Dentiste')],now,1,{format:'titles-v1'});
 assert.throws(()=>m.receiveMulti(meta,x,now),e=>e.status===403);
 const consent=m.selectMulti(meta,{selected:[a,b],revision:1,showTitles:true});
 assert.equal(consent.showTitles,true);assert.equal(consent.revision,2);
 const received=m.receiveMulti(consent,{...x,revision:2},now);
 assert.equal(received.accepted,true);
 assert.deepEqual(m.multiView(source(received.meta),range,now).events.map(e=>e.title),['Réunion équipe','Dentiste']);
 assert.equal(m.publicMulti(source(received.meta)).showTitles,true);
 assert.ok(!JSON.stringify(m.publicMulti(source(received.meta))).includes('Réunion équipe'));
});
test('revocation removes stored titles immediately, rejects old revision and leaves busy times',()=>{
 const meta=m.selectMulti(select(),{selected:[a,b],revision:1,showTitles:true});
 const named=(name,title)=>row(name)+'|'+Buffer.from(title,'utf8').toString('base64');
 const received=m.receiveMulti(meta,payload([named(a,'Réunion'),named(b,'Perso')],now,2,{format:'titles-v1'}),now).meta;
 const revoked=m.selectMulti(received,{selected:[a,b],revision:2,showTitles:false});
 assert.ok(revoked.entries.every(e=>e.named===undefined));assert.equal(m.multiView(source(revoked),range,now).events[0].title,'Occupé');
 assert.throws(()=>m.receiveMulti(revoked,payload([named(a,'Réunion')],now+60000,2,{format:'titles-v1'}),now+60000),e=>e.status===409);
 assert.throws(()=>m.receiveMulti(revoked,payload([named(a,'Réunion')],now+60000,3,{format:'titles-v1'}),now+60000),e=>e.status===403);
});
test('title payload keeps distinct appointments with identical times and accepts old V2 format',()=>{
 const consent=m.selectMulti(select(),{selected:[a,b],revision:1,showTitles:true});
 const named=(name,title)=>row(name)+'|'+Buffer.from(title,'utf8').toString('base64');
 const received=m.receiveMulti(consent,payload([named(a,'Réunion | équipe'),named(a,'Autre\nnom'),named(b,'Dentiste')],now,2,{format:'titles-v1'}),now).meta;
 const view=m.multiView(source(received),range,now);
 assert.equal(view.events.length,3);assert.ok(view.events.some(e=>e.title==='Réunion | équipe'));assert.ok(view.events.some(e=>e.title==='Autre nom'));
 assert.throws(()=>m.receiveMulti(consent,payload([row(a)+'|%%%'],now,2,{format:'titles-v1'}),now));
 const old=m.receiveMulti(received,payload([row(a),row(b)],now+60000,2),now+60000).meta;
 assert.ok(m.multiView(source(old),range,now+60000).events.every(e=>e.title==='Occupé'));assert.equal(old.titlesReceivedAt,undefined);
});
test('selected calendars retain distinctive colors after adding or removing another',()=>{
 const meta=select(),initial=m.multiView(source(meta)).calendars;
 const changed=m.selectMulti(meta,{selected:[b,'Vide'],revision:1});
 const next=m.multiView(source(changed)).calendars;
 assert.equal(next.find(c=>c.label===b).color,initial.find(c=>c.label===b).color);
 assert.notEqual(next[0].color,next[1].color);
});

test('display-only masking keeps snapshots and consent, including in-flight named syncs',()=>{
 const allowed=m.selectMulti(select(),{selected:[a,b],revision:1,showTitles:true});
 const named=(name,title)=>row(name)+'|'+Buffer.from(title,'utf8').toString('base64');
 const captured=m.receiveMulti(allowed,payload([named(a,'Réunion confidentielle'),named(a,'Autre rendez-vous'),named(b,'Dentiste')],now,2,{format:'titles-v1'}),now).meta;
 const hidden=m.selectMulti(captured,{selected:[a,b],revision:2,maskTitles:true});
 assert.equal(hidden.revision,2);assert.equal(hidden.showTitles,true);assert.equal(hidden.lastCapture,captured.lastCapture);
 assert.equal(hidden.titlesReceivedAt,captured.titlesReceivedAt);
 const view=m.multiView(source(hidden),range,now);assert.equal(view.events.length,3);assert.ok(view.events.every(e=>e.title==='Occupé'));assert.ok(!JSON.stringify(view).includes('confidentielle'));
 const fresh=m.receiveMulti(hidden,payload([named(a,'Nouveau titre'),named(b,'Dentiste')],now+60000,2,{format:'titles-v1'}),now+60000).meta;
 assert.equal(fresh.maskTitles,true);assert.equal(fresh.showTitles,true);assert.ok(m.multiView(source(fresh),range,now+60000).events.every(e=>e.title==='Occupé'));
 const restored=m.selectMulti(fresh,{selected:[a,b],revision:2,maskTitles:false});
 assert.ok(m.multiView(source(restored),range,now+60000).events.some(e=>e.title==='Nouveau titre'));
 assert.equal(restored.revision,2);
 const revoked=m.selectMulti(restored,{selected:[a,b],revision:2,showTitles:false,maskTitles:true});
 assert.ok(revoked.entries.every(e=>!e.named));assert.equal(revoked.titlesReceivedAt,undefined);
 assert.throws(()=>m.receiveMulti(revoked,payload([named(a,'Nouveau titre')],now+120000,3,{format:'titles-v1'}),now+120000),e=>e.status===403);
});

test('retire a previously excluded legacy bridge from the interface only after successful migration',()=>{
 const legacy={id:'legacy',provider:'manual',metadata:{adapter:v1.IPHONE_ADAPTER},is_enabled:true,access_token:'hash'};
 const key=v1.bridgeCalendar(legacy).key;
 const active={...source(select()),last_sync_at:new Date(now).toISOString()};
 const prefs={defaultCalendar:'hplus',hidden:[key],ignoredForAvailability:[key]};
 assert.deepEqual(m.workspaceLegacyBridges([legacy,active],prefs),[]);
 assert.deepEqual(m.workspaceLegacyBridges([legacy],prefs),[legacy]);
 assert.deepEqual(m.workspaceLegacyBridges([legacy,{...active,last_sync_at:null}],prefs),[legacy]);
 assert.deepEqual(m.workspaceLegacyBridges([legacy,{...active,metadata:m.initialMulti()}],prefs),[legacy]);
 assert.deepEqual(m.workspaceLegacyBridges([legacy,active],{...prefs,hidden:[]}),[legacy]);
 assert.deepEqual(m.workspaceLegacyBridges([legacy,active],{...prefs,ignoredForAvailability:[]}),[legacy]);
 assert.equal(legacy.is_enabled,true);
 assert.equal(legacy.access_token,'hash');
});

test('shortcut download uses the final public signed asset with a stable install name',()=>{
 const onboarding=load('lib/calendar/workspace/iphoneMultiOnboarding.ts');
 assert.equal(onboarding.MULTI_SHORTCUT_FILE,'H+ Multi-agendas.shortcut');
 assert.equal(onboarding.MULTI_SHORTCUT_DOWNLOAD,'/shortcuts/HPlus-Multi-Agendas.shortcut?v=horizon-300');
 const signed=fs.readFileSync(path.resolve(__dirname,'../../public/shortcuts/HPlus-Multi-Agendas.shortcut'));
 assert.equal(onboarding.hasSignedShortcutHeader(Uint8Array.from(signed).buffer),true);
 assert.equal(require('node:crypto').createHash('sha256').update(signed).digest('hex'),'91a69441a9791ff930d198fe4afc18ce34a09cd3102b6d247c8402bfec3717c4');
 assert.equal(onboarding.hasSignedShortcutHeader(new TextEncoder().encode('<html>'+'.'.repeat(100)).buffer),false);
 assert.equal(onboarding.hasSignedShortcutHeader(new TextEncoder().encode('AEA1').buffer),false);
});

test('iPhone setup opens the external Apple installation page without the file viewer, preserving its signed-file fallback',()=>{
 const onboarding=load('lib/calendar/workspace/iphoneMultiOnboarding.ts');
 assert.equal(onboarding.MULTI_SHORTCUT_ICLOUD,'https://www.icloud.com/shortcuts/bc9c3746484040ca95435d9994bd49f3');
 const setup=fs.readFileSync(path.resolve(__dirname,'../../components/agenda/IPhoneMultiSetup.tsx'),'utf8');
 assert.match(setup,/const download=<a[^>]+href=\{MULTI_SHORTCUT_ICLOUD\} target="_blank" rel="noopener noreferrer">/);
 assert.match(setup,/href=\{MULTI_SHORTCUT_DOWNLOAD\} download=\{MULTI_SHORTCUT_FILE\} target="_blank" rel="noopener noreferrer"/);
 assert.doesNotMatch(setup,/navigator\.share\(|navigator\.canShare\(/);
});

test('configurable V2 horizon defaults to 300 but accepts legacy 30-day captures and reports actual coverage',()=>{
 const meta=select(),old=m.receiveMulti(meta,payload([row(a),row(b)]),now).meta;
 assert.equal(m.publicMulti(source(old)).horizonDays,300);
 assert.equal(m.publicMulti(source(old)).coveredDays,30);
 assert.equal(m.publicMulti(source(old)).dynamicHorizon,false);
 const options=m.selectMulti(old,{selected:[a,b],revision:1,horizonDays:90});
 assert.equal(options.revision,2);assert.equal(options.horizonDays,90);
 assert.deepEqual(options.entries,old.entries);
 for(const invalid of [0,31,301,'300',null])assert.throws(()=>m.selectMulti(old,{selected:[a,b],revision:1,horizonDays:invalid}));
});
test('300-day capture with names covers future meetings, preserves V1 and rejects mismatch or legacy downgrade',()=>{
 const meta=m.selectMulti(select(),{selected:[a,b],revision:1,showTitles:true});
 const long=(rows,extra={})=>({...payload(rows,now,2),to:'2027-10-30T00:00:00Z',horizonDays:'300',format:'titles-v1',...extra});
 const names=[row(a,'2027-09-10T10:00:00+02:00','2027-09-10T11:00:00+02:00')+'|'+Buffer.from('Réunion future').toString('base64'),row(b)+'|'];
 const imported=m.receiveMulti(meta,long(names),now).meta;
 assert.equal(m.publicMulti(source(imported)).coveredDays,300);
 assert.equal(m.publicMulti(source(imported)).dynamicHorizon,true);
 const v=m.multiView(source(imported),{start:'2027-09-10T00:00:00Z',end:'2027-09-11T00:00:00Z'},now);
 assert.equal(v.warnings.length,0);assert.equal(v.events[0].title,'Réunion future');
 assert.throws(()=>m.receiveMulti(imported,payload([row(a),row(b)],now+60000,2),now+60000),/mis à jour/);
 assert.throws(()=>m.receiveMulti(meta,long(names,{horizonDays:90}),now),/durée/);
 assert.throws(()=>m.receiveMulti(meta,long(names,{to:'2027-10-29T00:00:00Z'}),now),/période/);
 assert.throws(()=>v1.parseSnapshot({capturedAt:new Date(now).toISOString(),from:'2027-01-03T00:00:00Z',to:'2027-10-30T00:00:00Z',complete:true,count:1,intervals:row(a).split('|').slice(1).join('|')},now));
});
test('extended V2 accepts a high-volume 300-day capture and rejects excessive payload without touching prior coverage',()=>{
 const meta=select([a]),rows=Array.from({length:6000},(_,i)=>{
 const start=new Date(Date.parse('2027-01-03T00:00:00Z')+i*3600000).toISOString();
 const end=new Date(Date.parse(start)+1800000).toISOString();return row(a,start,end);});
 const p={...payload(rows),to:'2027-10-30T00:00:00Z',horizonDays:300};
 const imported=m.receiveMulti(meta,p,now).meta;
 assert.equal(imported.entries[0].snapshot.count,6000);
 assert.equal(m.publicMulti(source(imported)).coveredDays,300);
 assert.throws(()=>m.receiveMulti(meta,{...p,intervals:'x'.repeat(m.MAX_MULTI_BODY+1)},now),e=>e.status===413);
 assert.throws(()=>m.receiveMulti(meta,{...p,count:10001},now),/Nombre/);
});

test('dynamic horizon changes retain previous snapshot until correctly scoped new read',()=>{
 const meta=select([a]),old=m.receiveMulti(meta,{...payload([row(a)]),to:'2027-10-30T00:00:00Z',horizonDays:300},now).meta;
 const changed=m.selectMulti(old,{selected:[a],revision:1,horizonDays:90});
 assert.equal(changed.revision,2);assert.equal(m.publicMulti(source(changed)).coveredDays,300);
 assert.throws(()=>m.receiveMulti(changed,{...payload([row(a)],now+60000,2),to:'2027-10-30T00:00:00Z',horizonDays:300},now+60000),/durée/);
 const smaller=m.receiveMulti(changed,{...payload([row(a)],now+60000,2),to:'2027-04-03T00:00:00Z',horizonDays:90},now+60000).meta;
 assert.equal(m.publicMulti(source(smaller)).coveredDays,90);
 const outside=m.multiView(source(smaller),{start:'2027-05-01T00:00:00Z',end:'2027-05-02T00:00:00Z'},now+60000);
 assert.equal(outside.warnings.length,1);
});

test('two independent complete imports archive missing calendars, preserve selection, and restore on reappearance',()=>{
  let meta=m.receiveMulti(select(),payload([row(a),row(b)]),now).meta;
  const firstAt=now+60000, secondAt=now+360000;
  meta=m.receiveMulti(m.updateCatalog(meta,[a],firstAt),payload([row(a)],firstAt),firstAt).meta;
  assert.ok(m.multiView(source(meta),range,firstAt).calendars.some(c=>c.label===b));
  assert.equal(m.publicMulti(source(meta)).archivedCount,0);
  meta=m.receiveMulti(m.updateCatalog(meta,[a],secondAt),payload([row(a)],secondAt),secondAt).meta;
  const archivedStatus=m.publicMulti(source(meta));
  assert.equal(archivedStatus.archivedCount,2); // Famille and previously detected, unselected Vide
  assert.deepEqual(archivedStatus.catalog,[a]);
  assert.deepEqual(archivedStatus.selected,[a,b]);assert.equal(archivedStatus.activeSelectedCount,1);
  assert.deepEqual(m.multiView(source(meta),range,secondAt).calendars.map(c=>c.label),[a]);
  assert.ok(!m.multiView(source(meta),range,secondAt).events.some(e=>e.calendarKey===m.multiCalendar(source(meta),b).key));
  const restoreAt=now+420000;
  meta=m.receiveMulti(m.updateCatalog(meta,[a,b],restoreAt),payload([row(a),row(b)],restoreAt),restoreAt).meta;
  assert.deepEqual(m.multiView(source(meta),range,restoreAt).calendars.map(c=>c.label),[a,b]);
  assert.equal(m.publicMulti(source(meta)).activeSelectedCount,2);
});
test('catalog-only, empty catalog, failed snapshot and same catalog replay never falsely archive',()=>{
  let meta=m.receiveMulti(select(),payload([row(a),row(b)]),now).meta;
  let at=now+60000;
  meta=m.updateCatalog(meta,[a],at);
  assert.equal(m.publicMulti(source(meta)).archivedCount,0);
  assert.throws(()=>m.receiveMulti(meta,payload([row(a)],at,1,{complete:false}),at));
  meta=m.receiveMulti(meta,payload([row(a)],at),at).meta;
  at=now+360000;
  meta=m.receiveMulti(meta,payload([row(a)],at),at).meta;
  assert.equal(m.publicMulti(source(meta)).archivedCount,0);
  at=now+420000;
  meta=m.receiveMulti(m.updateCatalog(meta,[],at),payload([],at),at).meta;
  at=now+780000;
  meta=m.receiveMulti(m.updateCatalog(meta,[],at),payload([],at),at).meta;
  assert.equal(m.publicMulti(source(meta)).archivedCount,0);
});
test('hourly cadence is inferred only from successful imports, not an installed automation',()=>{
  const base=select(),hour=3600000;
  let meta=m.receiveMulti(base,payload([row(a),row(b)]),now).meta;
  assert.equal(m.observedHourly(meta,now),false);
  for(const at of [now+hour,now+2*hour])meta=m.receiveMulti(meta,payload([row(a),row(b)],at),at).meta;
  assert.equal(m.observedHourly(meta,now+2*hour),true);
  assert.equal(m.observedHourly(meta,now+5*hour),false);
});

test('archived selected calendars cannot silently certify availability after import becomes stale',()=>{
  let meta=m.receiveMulti(select([a]),payload([row(a)]),now).meta;
  const first=now+60000,second=now+360000;
  meta=m.receiveMulti(m.updateCatalog(meta,[b],first),payload([],first),first).meta;
  meta=m.receiveMulti(m.updateCatalog(meta,[b],second),payload([],second),second).meta;
  assert.equal(m.multiView(source(meta),range,second).calendars.length,0);
  assert.equal(m.multiView(source(meta),range,second).warnings.length,0);
  assert.equal(m.multiView(source(meta),range,second+3*3600000).warnings.length,1);
});

test('rolling 300-day empty snapshot confirms a missing selected calendar without identical window dates',()=>{
  const base=select(),hour=3600000;
  const rolling=(rows,at)=>({...payload(rows,at),from:new Date(at-60000).toISOString(),to:new Date(at-60000+300*86400000).toISOString(),horizonDays:300});
  let meta=m.receiveMulti(base,rolling([row(a),row(b)],now),now).meta;
  const at1=now+hour,at2=now+2*hour;
  meta=m.receiveMulti(m.updateCatalog(meta,[a],at1),rolling([row(a)],at1),at1).meta;
  assert.ok(meta.entries.find(e=>e.name===b).review);
  assert.ok(m.publicMulti(source(meta)).catalog.includes(b));
  const result=m.receiveMulti(m.updateCatalog(meta,[a],at2),rolling([row(a)],at2),at2);
  assert.equal(result.accepted,true);
  assert.ok(!m.publicMulti(source(result.meta)).catalog.includes(b));
  assert.equal(m.multiView(source(result.meta),range,at2).calendars.length,1);
  assert.equal(m.multiView(source(result.meta),range,at2).warnings.length,0);
});
test('unselected absent calendars are archived on a complete accepted import and reappear on return',()=>{
  let meta=m.receiveMulti(select(),payload([row(a),row(b)]),now).meta;
  let at=now+60000;
  meta=m.receiveMulti(m.updateCatalog(meta,[a,b],at),payload([row(a),row(b)],at),at).meta;
  assert.deepEqual(m.publicMulti(source(meta)).catalog,[a,b]);
  assert.equal(m.publicMulti(source(meta)).archivedCount,1);
  at+=60000;
  meta=m.receiveMulti(m.updateCatalog(meta,[a,b,'Vide'],at),payload([row(a),row(b)],at),at).meta;
  assert.ok(m.publicMulti(source(meta)).catalog.includes('Vide'));
  assert.equal(m.publicMulti(source(meta)).archivedCount,0);
});
test('rolling window must have two independent fresh catalogues; no confirmation on replay',()=>{
  const hour=3600000,rolling=(rows,at)=>({...payload(rows,at),from:new Date(at-60000).toISOString(),to:new Date(at-60000+300*86400000).toISOString(),horizonDays:300});
  let meta=m.receiveMulti(select(),rolling([row(a),row(b)],now),now).meta;
  let at=now+hour;
  meta=m.receiveMulti(m.updateCatalog(meta,[a],at),rolling([row(a)],at),at).meta;
  at+=hour;
  meta=m.receiveMulti(meta,rolling([row(a)],at),at).meta;
  assert.ok(m.publicMulti(source(meta)).catalog.includes(b));
  assert.ok(meta.entries.find(e=>e.name===b).review);
});
test('date coverage is separate from real stale or error alerts; server still reports unknown availability',()=>{
  const meta=m.receiveMulti(select(),payload([row(a),row(b)]),now).meta;
  const historical={start:'2026-12-01T00:00:00.000Z',end:range.end};
  const v=m.multiView(source(meta),historical,now);
  assert.equal(v.warnings.length,2);
  assert.ok(v.warnings.every(w=>w.kind==='coverage'));
  assert.equal(v.coverage.length,2);
  assert.equal(m.multiView(source(meta),range,now).warnings.length,0);
  assert.ok(m.multiView(source(meta),range,now+3*3600000).warnings.every(w=>w.kind==='stale'));
  assert.ok(m.multiView({...source(meta),last_sync_status:'error'},range,now).warnings.every(w=>w.kind==='error'));
});
test('cadence is account scoped metadata and changes without invalidating snapshots or revision',()=>{
 const meta={...select(),lastCapture:'2027-01-03T10:00:00Z',recentCaptures:['2027-01-03T09:00:00Z','2027-01-03T09:30:00Z','2027-01-03T10:00:00Z']};
 assert.equal(m.configuredCadence(meta),60);
 const changed=m.selectMulti(meta,{selected:meta.selected,revision:meta.revision,syncMinutes:30});
 assert.equal(changed.revision,meta.revision);assert.equal(changed.lastCapture,meta.lastCapture);assert.equal(changed.entries,meta.entries);
 assert.equal(m.readMulti(source(changed)).syncMinutes,30);
 assert.equal(m.observedCadence(changed,30,now),true);
 assert.equal(m.observedCadence(changed,60,now),false);
 assert.equal(m.observedCadence(changed,30,now+46*60000),false);
 assert.throws(()=>m.selectMulti(meta,{selected:meta.selected,revision:meta.revision,syncMinutes:15}));
});

test('automation prompt uses selected cadence and only the established shortcut',()=>{
 const {multiAutomationPrompt,multiAutomationTimes,MULTI_SHORTCUT_NAME}=load('lib/calendar/workspace/iphoneMultiOnboarding.ts');
 for(const cadence of [30,60]){
  const times=multiAutomationTimes(cadence),prompt=multiAutomationPrompt(cadence);
  assert.equal(times.length,1440/cadence);assert.equal(new Set(times).size,times.length);
  assert.equal(times[0],'00:00');assert.equal(times.at(-1),cadence===30?'23:30':'23:00');
  assert.ok(prompt.includes('toutes les '+cadence+' minutes'));assert.ok(prompt.includes(MULTI_SHORTCUT_NAME));
  assert.ok(prompt.includes(times.join(', ')));assert.match(prompt,/sans créer de nouveau raccourci/);
  assert.match(prompt,/Exécuter immédiatement/);assert.match(prompt,/manuellement/);
  assert.equal(times.includes('00:30'),cadence===30);
  assert.doesNotMatch(prompt,/hp-pair\.|hp-sync\./);
 }
 const setup=fs.readFileSync(path.resolve(__dirname,'../../components/agenda/IPhoneMultiSetup.tsx'),'utf8');
 assert.match(setup,/multiAutomationPrompt\(cadence\)/);
 assert.match(setup,/href="shortcuts:\/\/create-automation">Créer une automatisation/);
 assert.match(setup,/href="shortcuts:\/\/">Si l’écran ne s’ouvre pas/);
 assert.doesNotMatch(setup,/shortcutOpen\(MULTI_SHORTCUT_NAME\)/);
 assert.doesNotMatch(setup,/Télécharger le raccourci de synchronisation/);
});
