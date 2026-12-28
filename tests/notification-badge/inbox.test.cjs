const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { stripTypeScriptTypes } = require("node:module");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "../..");
const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
let serial = 0;
async function setup(rows, tasks = []) {
  const mockKey = "__inboxMock" + (++serial);
  const mock = { rows, tasks, user: { id: "fred" }, calls: [], changes: 0, failUpdate: false };
  globalThis[mockKey] = mock;
  const mockSource = `const mock = globalThis[${JSON.stringify(mockKey)}];`;
  const dbUrl = asModule(mockSource + `
    class Query {
      constructor(table) { this.table = table; this.filters = []; this.patch = null; this.bounds = null; this.single = false; }
      select() { return this; } eq(k,v) { this.filters.push(r => r[k] === v); return this; }
      in(k,vs) { this.filters.push(r => vs.includes(r[k])); return this; } order() { return this; }
      range(a,b) { this.bounds = [a,b]; return this; } update(patch) { this.patch = patch; return this; }
      maybeSingle() { this.single = true; return this; }
      then(resolve, reject) {
        try {
          mock.calls.push({ table: this.table, range: this.bounds, update: Boolean(this.patch) });
          if (this.patch && mock.failUpdate) return Promise.resolve({ data:null,error:new Error("denied") }).then(resolve,reject);
          let found = (this.table === "tasks" ? mock.tasks : mock.rows).filter(r => this.filters.every(f => f(r)));
          if (this.patch) found.forEach(r => Object.assign(r,this.patch));
          if (this.bounds) found = found.slice(this.bounds[0], this.bounds[1]+1);
          const data = this.single ? (found[0] ? {...found[0]} : null) : found.map(r => ({...r}));
          return Promise.resolve({ data,error:null }).then(resolve,reject);
        } catch(e) { return Promise.reject(e).then(resolve,reject); }
      }
    }
    export const supabase = { from(table) { return new Query(table); }, removeChannel() {} };
  `);
  const authUrl = asModule(mockSource + "export const useAuthStore = { getState: () => ({user:mock.user}) };");
  const badgeUrl = asModule(mockSource + "export const announceNotificationsChanged = () => { mock.changes++; };");
  const zustandUrl = asModule(`
    export const create = init => {
      let state; const get=()=>state; const set=update=>{ state={...state,...(typeof update==="function"?update(state):update)}; };
      state=init(set,get); return {getState:get};
    };
  `);
  const presentationSrc = fs.readFileSync(path.join(root,"lib/notifications/presentation.ts"),"utf8")
    .replace('"../modules/dashboardModules"',JSON.stringify(pathToFileURL(path.join(root,"lib/modules/dashboardModules.ts")).href));
  const presentationUrl = asModule(stripTypeScriptTypes(presentationSrc));
  const source = fs.readFileSync(path.join(root,"store/notificationStore.ts"),"utf8")
    .replace('"zustand"',JSON.stringify(zustandUrl))
    .replace('"@/lib/supabase/client"',JSON.stringify(dbUrl))
    .replace('"./authStore"',JSON.stringify(authUrl))
    .replace('"@/lib/notifications/appBadge"',JSON.stringify(badgeUrl))
    .replace('"@/lib/notifications/presentation"',JSON.stringify(presentationUrl));
  const module = await import(asModule(stripTypeScriptTypes(source)));
  return { mock, state: module.useNotificationStore.getState, cleanup: () => delete globalThis[mockKey] };
}

function row(id, type, extras={}) {
  return {id:String(id),user_id:"fred",type,title:"Test",message:"Message",read:false,created_at:"2026-01-01T00:00:00Z",...extras};
}

test("unread inbox pages past 1,000, separates history and counts on the correct modules", async () => {
  const taskId = "12345678-1234-1234-1234-123456789abc";
  const {mock,state,cleanup} = await setup([
    ...Array.from({length:1001},(_,i)=>row(i,"task_pro")),
    row("perso","deadline",{ref_key:"deadline-"+taskId}),
    row("courrier","courrier"), row("global","summary"),
    row("old","email",{read:true}), row("other","task_pro",{user_id:"other"}),
  ], [{id:taskId,user_id:"fred",type:"perso"}]);
  try {
    await state().fetchNotifications();
    assert.equal(state().unreadCount,1004);
    assert.equal(state().moduleCounts.pro,1001);
    assert.equal(state().moduleCounts.perso,1);
    assert.equal(state().moduleCounts.courrier,1);
    assert.equal(state().moduleCounts.general,1);
    assert.ok(mock.calls.filter(c=>c.table==="notifications"&&c.range).length>5);
    await state().fetchHistory();
    assert.equal(state().history.length,1);
    assert.equal(state().history[0].id,"old");
    assert.equal(state().unreadCount,1004);
  } finally { cleanup(); }
});

test("reading is persisted before counters decrease and undo restores the unread card", async () => {
  const {mock,state,cleanup} = await setup([row("1","task_pro"),row("2","courrier")]);
  try {
    await state().fetchNotifications();
    mock.failUpdate=true;
    assert.equal(await state().markAsRead("1"),false);
    assert.equal(state().unreadCount,2);
    mock.failUpdate=false;
    assert.equal(await state().markAsRead("1"),true);
    assert.equal(mock.rows[0].read,true);
    assert.equal(state().unreadCount,1);
    assert.equal(state().moduleCounts.pro,0);
    assert.equal(state().notifications.some(n=>n.id==="1"),false);
    await state().fetchHistory();
    assert.equal(state().history[0].id,"1");
    assert.equal(await state().markAsUnread("1"),true);
    assert.equal(mock.rows[0].read,false);
    assert.equal(state().unreadCount,2);
    assert.equal(state().moduleCounts.pro,1);
    assert.equal(state().history.length,0);
    assert.ok(mock.changes >= 2);
  } finally { cleanup(); }
});

test("account change clears data and global mark all preserves read history", async () => {
  const {mock,state,cleanup} = await setup([row("1","task_pro"),row("2","courrier"),row("3","emails",{user_id:"other"})]);
  try {
    await state().fetchNotifications();
    assert.equal(await state().markAllAsRead(),true);
    await state().fetchNotifications();
    assert.equal(state().unreadCount,0);
    await state().fetchHistory();
    assert.equal(state().history.length,2);
    assert.equal(mock.rows[2].read,false);
    mock.user={id:"other"};
    state().setAccount("other");
    assert.equal(state().history.length,0);
    assert.equal(state().unreadCount,0);
    await state().fetchNotifications();
    assert.equal(state().unreadCount,1);
    assert.equal(state().notifications[0].id,"3");
  } finally { cleanup(); }
});
