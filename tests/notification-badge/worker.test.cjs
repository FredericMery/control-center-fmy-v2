const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const workerSource = fs.readFileSync(path.join(__dirname, "../../public/sw.js"), "utf8");

function makeWorker(saved = new Map(), badging = true) {
  const handlers = new Map();
  const badgeCalls = [];
  const notifications = [];
  const messages = [];
  const lifecycle = [];
  const navigator = badging ? {
    setAppBadge: async (count) => { badgeCalls.push(count); },
    clearAppBadge: async () => { badgeCalls.push(0); },
  } : {};
  const self = {
    skipWaiting: async () => { lifecycle.push('install'); },
    location: { origin: "https://example.test" }, navigator,
    addEventListener: (name, fn) => handlers.set(name, fn),
    registration: { showNotification: async (title, options) => notifications.push({ title, options }) },
    clients: { claim: async () => { lifecycle.push('activate'); }, matchAll: async () => [{ postMessage: (data) => messages.push(data) }] },
  };
  const caches = { open: async () => ({
    match: async (key) => saved.get(key)?.clone(),
    put: async (key, response) => { saved.set(key, response.clone()); },
  }) };
  vm.runInNewContext(workerSource, { self, caches, URL, Response, console });
  const dispatch = async (type, data) => {
    const promises = [];
    handlers.get(type)({
      data: type === "push" ? { json: () => data } : data,
      waitUntil: (promise) => promises.push(promise),
    });
    await Promise.all(promises);
  };
  const sync = (userId, count, updatedAt) => dispatch("message", {
    type: "control-center:badge-sync", userId, count, updatedAt,
  });
  const push = (userId, count, updatedAt, extras = {}) => dispatch("push", {
    title: "Test", message: "Message", badgeCount: count, badgeUserId: userId, badgeUpdatedAt: updatedAt, ...extras,
  });
  return { sync, push, dispatch, badgeCalls, notifications, messages, lifecycle };
}

test("unread count is absolute and persists across service worker restarts", async () => {
  const cache = new Map();
  const first = makeWorker(cache);
  await first.sync("fred", 5, 1000);
  assert.deepEqual(first.badgeCalls, [5]);
  const restarted = makeWorker(cache);
  await restarted.push("fred", 6, 2000);
  await restarted.push("fred", 6, 2000);
  assert.deepEqual(restarted.badgeCalls, [6, 6]);
  assert.equal(restarted.notifications.length, 2);
});

test("clears at zero and ignores older pushes or a different signed-in user", async () => {
  const w = makeWorker();
  await w.sync("fred", 5, 1000);
  await w.push("fred", 6, 2000);
  await w.sync("fred", 0, 3000);
  await w.push("fred", 6, 2000);
  await w.push("other", 99, 4000);
  assert.deepEqual(w.badgeCalls, [5, 6, 0]);
  await w.sync(null, 0, 5000);
  await w.push("fred", 9, 6000);
  assert.deepEqual(w.badgeCalls, [5, 6, 0, 0]);
});

test("legacy and English pushes preserve the badge and notification actions", async () => {
  const w = makeWorker();
  await w.sync("fred", 3, 1000);
  await w.dispatch("push", { kind: "english", title: "English", message: "Session", actionToken: "test" });
  assert.deepEqual(w.badgeCalls, [3]);
  assert.equal(w.notifications[0].options.actions.length, 4);
  await w.push("fred", -1, 2000);
  assert.deepEqual(w.badgeCalls, [3]);
});

test("unsupported badge API does not prevent notification display", async () => {
  const w = makeWorker(new Map(), false);
  await w.sync("fred", 2, 1000);
  await w.push("fred", 3, 2000);
  assert.equal(w.notifications.length, 1);
  assert.deepEqual(w.badgeCalls, []);
});

test("standalone worker installs and claims root clients without precache or network", async () => {
  const w = makeWorker();
  await w.dispatch("install");
  await w.dispatch("activate");
  assert.deepEqual(w.lifecycle, ["install", "activate"]);
  assert.doesNotMatch(workerSource, /importScripts\s*\(|precacheAndRoute/);
});
