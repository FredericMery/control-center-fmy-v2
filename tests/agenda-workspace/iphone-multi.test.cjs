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
 const server=load('lib/calendar/workspace/iphoneMulti.ts',{'./serverAuth':{db}});
 const v1id=v1.sourceId('alpha',key),v1row={id:v1id,user_id:'alpha',provider:'manual',metadata:{adapter:v1.IPHONE_ADAPTER},access_token:'existing',is_enabled:true};rows.set(v1id,v1row);
 const pair=await server.multiPair('alpha');assert.equal((await server.multiStatus('beta')).connected,false);
 assert.equal(rows.get(m.multiId('alpha',key)).refresh_token,v1.hashSecret(pair.code));
 const {token}=await server.claimMulti(pair.code);
 await assert.rejects(server.claimMulti(pair.code),e=>e.status===401);await assert.rejects(server.deviceConfig(v1.issueSecret('sync',v1id)),e=>e.status===401);
 assert.equal((await server.deviceCatalog(token,{names:'Travail\nFamille'})).selected,'');
 await server.changeMulti('alpha',{selected:[a,b],revision:0});
 assert.deepEqual(await server.deviceConfig(token),{revision:1,selected:a+'\n'+b});
 await assert.rejects(server.changeMulti('beta',{selected:[a],revision:1}),e=>e.status===409);
 const next=await server.multiPair('alpha');assert.equal((await server.deviceConfig(token)).revision,1);
 const renewed=await server.claimMulti(next.code);await assert.rejects(server.deviceConfig(token),e=>e.status===401);assert.equal((await server.deviceConfig(renewed.token)).revision,1);
 await server.disconnectMulti('alpha');await assert.rejects(server.deviceConfig(renewed.token),e=>e.status===401);assert.equal(rows.get(v1id).access_token,'existing');assert.equal(rows.get(v1id).is_enabled,true);
});
