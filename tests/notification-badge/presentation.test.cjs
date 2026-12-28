const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { stripTypeScriptTypes } = require("node:module");
const { pathToFileURL } = require("node:url");
const modulePath = path.join(__dirname, "../../lib/modules/dashboardModules.ts");
const source = fs.readFileSync(path.join(__dirname, "../../lib/notifications/presentation.ts"), "utf8")
  .replace('"../modules/dashboardModules"', JSON.stringify(pathToFileURL(modulePath).href));
const mod = import("data:text/javascript;base64," + Buffer.from(stripTypeScriptTypes(source)).toString("base64"));
const id = "12345678-1234-1234-1234-123456789abc";
const task = { type: "deadline", title: "Tâche en retard", message: "Dossier confidentiel", ref_key: "deadline-" + id, moduleHint: "pro" };

test("reuse the official nine pastel themes and module icons", async () => {
  const m = await mod;
  const colors = {pro:"#A7BDEB",perso:"#EAB7C7",memoire:"#B6D1A5",expenses:"#E8CF9A",planning:"#A8D9D0",courrier:"#CDBDEC",emails:"#E9BCAA",reunions:"#A9D4EF",english:"#DDB4E4"};
  for (const [module, accent] of Object.entries(colors)) {
    const theme = m.moduleTheme(module);
    assert.equal(theme.accent, accent);
    assert.ok(fs.existsSync(path.join(__dirname, "../../public", theme.icon)));
    const debug = m.describeNotice({ type: "debug", title: "Test", message: "Test", ref_key: "app-badge-test-123-" + module });
    assert.equal(debug.module, module);
    assert.ok(debug.href.startsWith("/dashboard/"));
  }
});

test("discreet mode hides content and retains authenticated exact task link", async () => {
  const m = await mod;
  const discrete = m.presentPush([task], "discreet");
  assert.equal(discrete.title, "Control Center");
  assert.doesNotMatch(discrete.message, /confidentiel/);
  assert.equal(discrete.url, "/dashboard/tasks?type=pro&focus=" + id);
  assert.equal(discrete.icon, "/icon-192.png");
  const detailed = m.presentPush([task], "detailed");
  assert.match(detailed.title, /Pro/);
  assert.match(detailed.message, /confidentiel/);
  assert.equal(detailed.url, discrete.url);
  assert.equal(detailed.icon, "/notification-icons/pro.png");
});

test("task classification respects actual task type and falls back without a reference", async () => {
  const m = await mod;
  const original = { ...task, moduleHint: undefined };
  assert.equal(m.describeNotice(original, "perso").href, "/dashboard/tasks?type=perso&focus=" + id);
  assert.equal(m.describeNotice(original).href, m.NOTIFICATION_CENTER);
  assert.equal(m.describeNotice({ type: "__proto__", title: "x", message: "x" }).module, "general");
  assert.equal(m.describeNotice({ type: "alias_review", title: "x", message: "x" }).module, "emails");
  assert.equal(m.describeNotice({ type: "reunion_followup", title: "x", message: "x" }).module, "reunions");
});

test("batch notifications open center, unknown privacy mode is discreet", async () => {
  const m = await mod;
  assert.equal(m.normalizeMode(undefined), "discreet");
  assert.equal(m.normalizeMode("anything"), "discreet");
  assert.equal(m.presentPush([task, { ...task, moduleHint: "perso" }], "detailed").url, m.NOTIFICATION_CENTER);
});

test("per-module markers count only unique unread notifications for the active account", async () => {
  const m = await mod;
  const taskId = "12345678-1234-1234-1234-123456789abc";
  const personalId = "22345678-1234-1234-1234-123456789abc";
  const notice = (id, type, extras = {}) => ({ id, user_id: "fred", read: false, type, title: "Test", message: "Test", ...extras });
  const rows = [
    notice("1", "deadline", { ref_key: "deadline-" + taskId }),
    notice("2", "task_pro"),
    notice("3", "deadline", { ref_key: "deadline-" + personalId }),
    notice("4", "courrier"),
    notice("5", "summary"),
    notice("6", "email", { read: true }),
    notice("7", "reunion", { user_id: "other" }),
    notice("1", "deadline", { ref_key: "deadline-" + taskId }),
  ];
  const types = { [taskId]: "pro", [personalId]: "perso" };
  const counted = m.countUnreadByModule(rows, "fred", types);
  assert.equal(counted.total, 5);
  assert.equal(counted.byModule.pro, 2);
  assert.equal(counted.byModule.perso, 1);
  assert.equal(counted.byModule.courrier, 1);
  assert.equal(counted.byModule.general, 1);
  assert.equal(counted.byModule.emails, 0);
  assert.equal(Object.values(counted.byModule).reduce((a,b) => a+b, 0), counted.total);
  const read = m.countUnreadByModule(rows.map(n => n.id === "4" ? { ...n, read: true } : n), "fred", types);
  assert.equal(read.total, 4);
  assert.equal(read.byModule.courrier, 0);
  assert.equal(m.countUnreadByModule(rows, null, types).total, 0);
});

test("unknown task classification remains general and reassigns without duplicating count", async () => {
  const m = await mod;
  const rows = [{ ...task, id: "1", user_id: "fred", read: false, moduleHint: undefined }];
  const unknown = m.countUnreadByModule(rows, "fred", {});
  assert.equal(unknown.byModule.general, 1);
  const reassigned = m.countUnreadByModule(rows, "fred", { [id]: "perso" });
  assert.equal(reassigned.byModule.general, 0);
  assert.equal(reassigned.byModule.perso, 1);
  assert.equal(reassigned.total, 1);
});
