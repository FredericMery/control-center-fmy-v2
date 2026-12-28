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
