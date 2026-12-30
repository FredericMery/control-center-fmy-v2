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
const m=load('lib/calendar/workspace/iphoneSyncModel.ts');
const key='test-only-credential-key-32-chars-minimum';
process.env.CALENDAR_CREDENTIAL_KEY=key;
const payload=(now,intervals=[],extra={})=>{
  const from=new Date(now);from.setUTCHours(0,0,0,0);const to=new Date(+from+30*86400000);
  return {capturedAt:new Date(now).toISOString(),from:from.toISOString(),to:to.toISOString(),count:intervals.length,intervals:intervals.join('\n'),complete:true,...extra};
};
const now=Date.parse('2027-01-03T10:00:00Z');
const lines=['2027-01-04T10:00:00+01:00|2027-01-04T11:00:00+01:00','2027-01-18T00:00:00+01:00|2027-01-22T23:59:00+01:00'];
const snapshot=m.parseSnapshot(payload(now,lines),now);
test('valid ISO offsets, ongoing overlap, multi-day, and deduplication',()=>{
  const data=m.parseSnapshot(payload(now,[...lines,lines[0],'2027-01-02T00:00:00Z|2027-01-03T11:00:00Z']),now);
  assert.equal(data.count,4);assert.equal(data.blocks.length,3);
  assert.equal(data.blocks[0].start,'2027-01-03T00:00:00.000Z');
  assert.equal(data.blocks[1].start,'2027-01-04T09:00:00.000Z');
  assert.equal(data.blocks[2].end,'2027-01-22T22:59:00.000Z');
});
test('incomplete/invalid/private payloads never produce a snapshot',()=>{
  for(const extra of [{count:999},{complete:false},{title:'private'},{intervals:'2027-01-03T10:00:00|2027-01-03T11:00:00'},{intervals:'2027-01-03T12:00:00Z|2027-01-03T11:00:00Z'},{intervals:'2027-01-03T10:00:00Z|2027-01-03T11:00:00Z|private'},{intervals:'2027-02-31T10:00:00Z|2027-03-01T11:00:00Z'},{capturedAt:'2026-12-01T10:00:00Z'},{to:'2027-01-04T00:00:00Z'}])
    assert.throws(()=>m.parseSnapshot(payload(now,[lines[0]],extra),now));
});
test('normal replacement updates, removes and adds without duplicates; retries idempotent and older blocked',()=>{
  const first=m.decideSnapshot({adapter:m.IPHONE_ADAPTER},snapshot);
  const updated=m.parseSnapshot(payload(now+60000,[lines[1],'2027-01-05T13:00:00Z|2027-01-05T14:00:00Z']),now+60000);
  const second=m.decideSnapshot(first.meta,updated);assert.equal(second.accepted,true);
  assert.deepEqual(second.meta.snapshot.blocks,updated.blocks);
  assert.equal(m.decideSnapshot(second.meta,updated).changed,false);
  assert.throws(()=>m.decideSnapshot(second.meta,snapshot),/ancien/);
});
test('empty / large drop requires separate identical read and retains snapshot until then',()=>{
  const empty=m.parseSnapshot(payload(now+60000),now+60000);
  const first=m.decideSnapshot({adapter:m.IPHONE_ADAPTER,snapshot},empty);
  assert.equal(first.accepted,false);assert.deepEqual(first.meta.snapshot,snapshot);
  const tooSoon=m.decideSnapshot(first.meta,m.parseSnapshot(payload(now+120000),now+120000));
  assert.equal(tooSoon.accepted,false);assert.equal(tooSoon.meta.review.firstAt,empty.capturedAt);
  const verified=m.decideSnapshot(tooSoon.meta,m.parseSnapshot(payload(now+360000),now+360000));
  assert.equal(verified.accepted,true);assert.equal(verified.meta.snapshot.count,0);
  assert.equal(m.decideSnapshot({adapter:m.IPHONE_ADAPTER},empty).accepted,false);
});
test('calendar is read only, anonymous and blocks availability; overdue/partial coverage is warned',()=>{
  const s={id:m.sourceId('alpha',key),provider:'manual',metadata:{adapter:m.IPHONE_ADAPTER,snapshot},last_sync_status:'success'};
  const range={start:'2027-01-04T00:00:00Z',end:'2027-01-05T00:00:00Z'};
  const view=m.bridgeView(s,range,now);assert.equal(view.warnings.length,0);assert.equal(view.cal.writable,false);assert.equal(view.events[0].provider,'iphone');
  assert.equal(view.events[0].title,'Occupé Pro');assert.equal(view.events[0].blocking,true);assert.equal(view.events[0].editable,false);
  const model=load('lib/calendar/workspace/model.ts');
  const slots=model.freeSlots(view.events,'2027-01-04T09:00:00Z','2027-01-04T12:00:00Z','Europe/Paris',{day_start_time:'09:00',day_end_time:'19:00',minimum_buffer_minutes:0,allow_meetings_on_weekends:true},60);
  assert.equal(slots[0].start,'2027-01-04T10:00:00.000Z');
  assert.ok(m.bridgeView(s,range,now+3*3600000).warnings.length);
  assert.ok(m.bridgeView(s,{start:range.start,end:'2027-03-01T00:00:00Z'},now).warnings.length);
});
test('secrets are random, purpose-specific and hashes are not accepted as credentials',()=>{
  const id=m.sourceId('alpha',key),p=m.issueSecret('pair',id),t=m.issueSecret('sync',id);
  assert.notEqual(id,m.sourceId('beta',key));assert.notEqual(p,m.issueSecret('pair',id));assert.equal(m.tokenId(p,'pair'),id);assert.throws(()=>m.tokenId(p,'sync'));assert.throws(()=>m.tokenId(m.hashSecret(t),'sync'));
  assert.ok(m.matchesSecret(t,m.hashSecret(t)));assert.equal(m.matchesSecret(p,m.hashSecret(t)),false);
});
function mockDB(){
  const rows=new Map();
  return {rows,from(name){
    assert.equal(name,'calendar_sources');
    let predicates=[],op='select',vals;
    const match=r=>predicates.every(f=>f(r));
    const q={select(){return q;},eq(k,v){predicates.push(r=>r[k]===v);return q;},contains(k,v){predicates.push(r=>Object.entries(v).every(([a,b])=>r[k]?.[a]===b));return q;},update(v){op='update';vals=v;return q;},async insert(v){if(rows.has(v.id))return {error:{message:'conflict'}};rows.set(v.id,{access_token:null,refresh_token:null,token_expires_at:null,last_sync_at:null,last_sync_status:null,updated_at:new Date().toISOString(),...v});return {error:null};},async maybeSingle(){const r=[...rows.values()].find(match);if(!r)return {data:null,error:null};if(op==='update'){Object.assign(r,vals);return {data:{id:r.id},error:null};}return {data:structuredClone(r),error:null};}};
    return q;
  }};
}
test('pair / upload / revoke integration: one-time use, per-user isolation, no raw secret in DB, no changes to iCloud',async()=>{
  const db=mockDB(),api=load('lib/calendar/workspace/iphoneSync.ts',{'./serverAuth':{db},'./iphoneSyncModel':m});
  db.rows.set('icloud',{id:'icloud',user_id:'A',provider:'manual',metadata:{adapter:'icloud-caldav-v1'},access_token:'existing',is_enabled:true});
  const p=await api.startPairing('A'),pB=await api.startPairing('B');
  assert.equal((await api.bridgeStatus('A')).connected,false);
  assert.equal((await api.bridgeStatus('B')).pairPending,true);
  assert.ok(!JSON.stringify([...db.rows.values()]).includes(p.code));
  const {token}=await api.acceptPairing(p.code);
  await assert.rejects(api.acceptPairing(p.code),/expiré/);
  const ms=Date.now(),tomorrow=new Date(ms+86400000);tomorrow.setUTCHours(10,0,0,0);
  const good=payload(ms,[tomorrow.toISOString()+'|'+new Date(+tomorrow+3600000).toISOString()]);
  assert.equal((await api.receiveSnapshot(token,good)).accepted,true);
  assert.equal((await api.bridgeStatus('A')).count,1);assert.equal((await api.bridgeStatus('B')).count,null);
  assert.ok(!JSON.stringify([...db.rows.values()]).includes(token));
  await assert.rejects(api.receiveSnapshot(pB.code,good),/invalide/);
  const next=await api.startPairing('A');await api.acceptPairing(next.code);
  await assert.rejects(api.receiveSnapshot(token,good),/révoquée/);
  assert.equal((await api.bridgeStatus('A')).count,1);
  await api.disconnectBridge('A');
  assert.equal((await api.bridgeStatus('A')).connected,false);assert.equal((await api.bridgeStatus('A')).count,null);
  assert.equal(db.rows.get('icloud').access_token,'existing');assert.equal(db.rows.get('icloud').is_enabled,true);
});
test('bounded JSON body rejects oversized and malformed inputs',async()=>{
  const a=load('lib/calendar/workspace/iphoneSync.ts',{'./serverAuth':{db:{}},'./iphoneSyncModel':m});
  assert.deepEqual(await a.readBridgeBody(new Request('https://example.com',{method:'POST',body:'{"code":"x"}'}),50),{code:'x'});
  await assert.rejects(a.readBridgeBody(new Request('https://example.com',{method:'POST',body:'x'.repeat(100)}),50),/volumineux/);
  await assert.rejects(a.readBridgeBody(new Request('https://example.com',{method:'POST',body:'bad'}),50),/JSON/);
});
test('snapshot rejects raw event objects and exposes a safe message on the error response',async()=>{
  const data=payload(now,lines);
  for(const raw of [
    {...data,intervals:[{title:'private',start:lines[0].split('|')[0]}],count:1},
    {...data,events:[{title:'private'}]},
    {...data,intervals:JSON.stringify([{title:'private'}]),count:1}
  ])assert.throws(()=>m.parseSnapshot(raw,now));
  const route=load('app/api/calendar/iphone-sync/snapshot/route.ts',{
    '@/lib/calendar/workspace/serverAuth':{json:(body,status=200)=>({body,status})},
    '@/lib/calendar/workspace/iphoneSyncModel':m,
    '@/lib/calendar/workspace/iphoneSync':{readBridgeBody:async()=>({...data,events:[{title:'private'}]}),receiveSnapshot:async(_token,body)=>m.parseSnapshot(body,now)}
  });
  const result=await route.POST(new Request('https://example.com',{method:'POST',headers:{authorization:'Bearer '+m.issueSecret('sync',m.sourceId('alpha',key))}}));
  assert.equal(result.status,400);
  assert.equal(result.body.accepted,false);
  assert.equal(result.body.message,result.body.error);
  assert.ok(!JSON.stringify(result.body).includes('private'));
});
test('bridge diagnostic logs identify stages without logging credentials or calendar content',async()=>{
  const id=m.sourceId('alpha',key),code=m.issueSecret('pair',id),token=m.issueSecret('sync',id);
  const sample=payload(now,lines),logged=[],original=console.info;
  const common={
    '@/lib/calendar/workspace/serverAuth':{json:(body,status=200)=>({body,status})},
    '@/lib/calendar/workspace/iphoneSyncModel':m,
    '@/lib/calendar/workspace/iphoneSync':{
      readBridgeBody:async req=>req.json(),
      acceptPairing:async()=>({token,connected:true}),
      receiveSnapshot:async()=>({accepted:true})
    }
  };
  const pair=load('app/api/calendar/iphone-sync/pair/route.ts',common);
  const sync=load('app/api/calendar/iphone-sync/snapshot/route.ts',common);
  try{
    console.info=(...args)=>logged.push(args.join(' '));
    assert.equal((await pair.POST(new Request('https://example.com',{method:'POST',body:JSON.stringify({code})}))).status,200);
    assert.equal((await sync.POST(new Request('https://example.com',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(sample)}))).status,200);
    assert.equal((await sync.POST(new Request('https://example.com',{method:'POST',headers:{authorization:'Bearer INVALID-CREDENTIAL'}}))).status,401);
  }finally{console.info=original;}
  const log=logged.join('\n');
  assert.match(log,/pair succeeded/);
  assert.match(log,/snapshot finished accepted=true/);
  assert.match(log,/snapshot rejected stage=authorization-format status=401/);
  for(const secret of [token,code,'INVALID-CREDENTIAL',lines[0],lines[1],id]) assert.ok(!log.includes(secret));
});

test('calendar choice is user-confirmed only after a new successful receipt',()=>{
  const selection=load('lib/calendar/workspace/iphoneSelection.ts');
  const client=load('lib/calendar/workspace/iphoneSelectionClient.ts');
  const before='2027-01-03T10:00:00.000Z',receipt='2027-01-03T10:00:05.000Z';
  const status={connected:true,pairPending:false,lastSync:receipt,count:2,waiting:false,review:false,stale:false};
  const input={name:' Calendrier ',after:before,receipt,confirmed:true};
  assert.deepEqual(selection.confirmSelection(input,status,Date.parse(receipt)),{name:'Calendrier',receipt,confirmedAt:receipt});
  for(const s of [{...status,lastSync:before},{...status,waiting:true},{...status,review:true},{...status,stale:true},{...status,pairPending:true},{...status,connected:false}])assert.throws(()=>selection.confirmSelection(input,s),/réception/);
  for(const v of [{...input,confirmed:false},{...input,after:receipt},{...input,receipt:before},{...input,name:''},{...input,name:'a\nb'}])assert.throws(()=>selection.confirmSelection(v,status));
  assert.equal(selection.readSelection({name:'Calendrier',confirmedAt:'bad',receipt}),null);
  assert.match(client.OPEN_SHORTCUT,/^shortcuts:\/\/open-shortcut\?name=H%2B%20Calendar%20Sync$/);
  assert.match(client.calendarChangePrompt('Calendrier'),/Ne recrée aucun raccourci ni aucune automatisation/);
  assert.match(client.calendarChangePrompt('Calendrier'),/Authorization et x-vercel-protection-bypass/);
});
test('calendar selection route authenticates and preserves existing settings without touching tokens or snapshots',async()=>{
  const model=load('lib/calendar/workspace/iphoneSelection.ts');
  let writes=0,uid='A';
  const metadata={agenda_workspace:{defaultCalendar:'hplus'},other:{a:1}};
  const receipt='2027-01-03T10:00:05.000Z';
  const status={connected:true,pairPending:false,lastSync:receipt,count:2,waiting:false,review:false,stale:false};
  const db={from(table){assert.equal(table,'scheduling_preferences');return {select(field){assert.equal(field,'metadata');return this;},eq(k,v){assert.equal(k,'user_id');assert.equal(v,'A');return this;},async maybeSingle(){return {data:{metadata},error:null};},async upsert(row,opts){writes++;assert.equal(row.user_id,'A');assert.equal(opts.onConflict,'user_id');assert.deepEqual(row.metadata.agenda_workspace,metadata.agenda_workspace);assert.deepEqual(row.metadata.other,metadata.other);assert.equal(row.metadata.iphone_calendar_selection.name,'Calendrier');assert.equal(row.metadata.iphone_calendar_selection.receipt,receipt);return {error:null};}};}};
  const route=load('app/api/calendar/iphone-sync/selection/route.ts',{
    '@/lib/calendar/workspace/serverAuth':{db,userFor:async()=>uid,json:(body,status=200)=>({body,status})},
    '@/lib/calendar/workspace/iphoneSync':{bridgeStatus:async user=>{assert.equal(user,'A');return status;},readBridgeBody:async req=>req.json()},
    '@/lib/calendar/workspace/iphoneSyncModel':m,
    '@/lib/calendar/workspace/iphoneSelection':model,
  });
  const req=()=>new Request('https://example.com',{method:'PATCH',body:JSON.stringify({name:'Calendrier',after:'2027-01-03T10:00:00.000Z',receipt,confirmed:true})});
  uid=null;assert.equal((await route.GET(req())).status,401);assert.equal((await route.POST(req())).status,401);assert.equal((await route.PATCH(req())).status,401);assert.equal(writes,0);
  uid='A';assert.equal((await route.GET(req())).body.selection,null);assert.equal((await route.POST(req())).body.status.lastSync,receipt);assert.equal((await route.PATCH(req())).status,200);assert.equal(writes,1);
});

test('universal install only on stable H+ origin with a valid Apple share URL; no embedded credential',()=>{
  const o=load('lib/calendar/workspace/iphoneOnboarding.ts');
  const link='https://www.icloud.com/shortcuts/'+'a'.repeat(32);
  assert.equal(o.publicInstallLink(link,o.IPHONE_PUBLIC_ORIGIN),link);
  for(const u of [undefined,'https://evil.example/shortcuts/'+'a'.repeat(32),link+'?secret=x',link+'/extra','http://www.icloud.com/shortcuts/'+'a'.repeat(32)])assert.equal(o.publicInstallLink(u,o.IPHONE_PUBLIC_ORIGIN),null);
  assert.equal(o.publicInstallLink(link,'https://preview.vercel.app'),null);
  const prompt=o.universalTemplatePrompt();
  assert.ok(prompt.includes(o.IPHONE_PUBLIC_ORIGIN+'/api/calendar/iphone-sync/pair'));
  assert.ok(prompt.includes(o.IPHONE_PUBLIC_ORIGIN+'/api/calendar/iphone-sync/snapshot'));
  assert.ok(prompt.includes('HPlusAgendaIPhone-v1.json'));
  assert.doesNotMatch(prompt,/x-vercel-protection-bypass|TEST H\+|hp-sync\.[0-9a-f]{8}-/);
  assert.notEqual(o.shortcutName('legacy'),o.shortcutName('universal-v1'));
  assert.match(o.shortcutRun(o.shortcutName('universal-v1'),true),/input=clipboard$/);
  assert.match(o.automationPrompt(o.shortcutName('universal-v1')),/Réutilise les déclencheurs déjà présents/);
});
test('fresh onboarding requires receipt from a new pairing of the correct version',()=>{
  const o=load('lib/calendar/workspace/iphoneOnboarding.ts');
  const issued=Date.parse('2027-01-03T10:00:00Z');
  const good={connected:true,pairPending:false,shortcutVersion:'universal-v1',pairedAt:new Date(issued+1000).toISOString()};
  assert.equal(o.pairedForSetup(good,issued,'universal-v1'),true);
  for(const s of [null,{...good,pairedAt:null},{...good,pairedAt:new Date(issued-1000).toISOString()},{...good,pairPending:true},{...good,connected:false},{...good,shortcutVersion:'legacy'}])assert.equal(o.pairedForSetup(s,issued,'universal-v1'),false);
});
test('old and universal users remain isolated; version only changes after successful pairing and persists through receipts',async()=>{
  const db=mockDB(),api=load('lib/calendar/workspace/iphoneSync.ts',{'./serverAuth':{db},'./iphoneSyncModel':m});
  const old=await api.startPairing('existing'),{token:oldToken}=await api.acceptPairing(old.code);
  const next=await api.startPairing('new','universal-v1');
  assert.equal((await api.bridgeStatus('new')).shortcutVersion,'legacy');
  const {token:newToken}=await api.acceptPairing(next.code);
  const ms=Date.now(),tomorrow=new Date(ms+86400000);tomorrow.setUTCHours(10,0,0,0);
  const good=payload(ms,[tomorrow.toISOString()+'|'+new Date(+tomorrow+3600000).toISOString()]);
  await api.receiveSnapshot(newToken,good);
  let status=await api.bridgeStatus('new');assert.equal(status.shortcutVersion,'universal-v1');assert.ok(Date.parse(status.pairedAt)>=Date.parse(next.issuedAt));
  assert.equal(status.count,1);assert.equal((await api.bridgeStatus('existing')).count,null);
  await api.receiveSnapshot(oldToken,good);assert.equal((await api.bridgeStatus('existing')).shortcutVersion,'legacy');
  const renewal=await api.startPairing('existing','universal-v1');assert.equal((await api.bridgeStatus('existing')).shortcutVersion,'legacy');
  await api.acceptPairing(renewal.code);assert.equal((await api.bridgeStatus('existing')).shortcutVersion,'universal-v1');
  await assert.rejects(api.receiveSnapshot(oldToken,good),/révoquée/);
  await api.disconnectBridge('existing');assert.equal((await api.bridgeStatus('new')).connected,true);
  assert.equal((await api.bridgeStatus('new')).shortcutVersion,'universal-v1');
});
test('pair endpoint rejects extra fields before accepting an association',async()=>{
  let calls=0;
  const route=load('app/api/calendar/iphone-sync/pair/route.ts',{
    '@/lib/calendar/workspace/serverAuth':{json:(body,status=200)=>({body,status})},
    '@/lib/calendar/workspace/iphoneSyncModel':m,
    '@/lib/calendar/workspace/iphoneSync':{readBridgeBody:async req=>req.json(),acceptPairing:async()=>{calls++;return {connected:true};}}
  });
  const req=body=>new Request('https://example.com',{method:'POST',body:JSON.stringify(body)});
  assert.equal((await route.POST(req({code:'x',events:[]}))).status,400);
  assert.equal((await route.POST(req({code:'x'}))).status,200);assert.equal(calls,1);
});
