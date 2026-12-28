const { test } = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

const script = "https://example.test/sw.js?v=badge-3";
const moduleUrl = pathToFileURL(path.join(__dirname, "../../lib/notifications/serviceWorker.ts")).href;
let serial = 0;
async function withContainer(container, run) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: container } });
  globalThis.window = { location: { origin: "https://example.test" } };
  try { await run(await import(moduleUrl + "?test=" + (++serial))); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
    delete globalThis.window;
  }
}

test("explicit root registration shares concurrent calls and requires the new active worker", async () => {
  let calls = 0;
  const registration = { active: { scriptURL: "https://example.test/sw.js", state: "activated" } };
  await withContainer({ register: async (url, options) => {
    calls++;
    assert.equal(url, "/sw.js?v=badge-3");
    assert.deepEqual(options, { scope: "/", updateViaCache: "none" });
    setTimeout(() => { registration.active = { scriptURL: script, state: "activated" }; }, 10);
    return registration;
  } }, async ({ getReadyServiceWorker }) => {
    const first = getReadyServiceWorker(), second = getReadyServiceWorker();
    assert.equal(first, second);
    assert.equal(await first, registration);
    assert.equal(calls, 1);
    assert.equal(registration.active.scriptURL, script);
  });
});

test("registration failure gives a meaningful error and next attempt can succeed", async () => {
  let calls = 0;
  const registration = { active: { scriptURL: script, state: "activated" } };
  await withContainer({ register: async () => {
    if (++calls === 1) throw new TypeError("fetch failed");
    return registration;
  } }, async ({ getReadyServiceWorker }) => {
    await assert.rejects(getReadyServiceWorker(), /Inscription.*TypeError/);
    assert.equal(await getReadyServiceWorker(), registration);
    assert.equal(calls, 2);
  });
});
