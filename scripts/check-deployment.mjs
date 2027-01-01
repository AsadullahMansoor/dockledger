// Node 24. Exercise the same client state transitions as the review desk against live API routes.
import assert from "node:assert/strict";
import { runDemo, resetDemo } from "../app/demo.ts";
const base = new URL(process.argv[2]);
const storage = new Map();
globalThis.sessionStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, v),
  removeItem: (k) => storage.delete(k),
};
const transport = globalThis.fetch;
globalThis.fetch = async (path, options) => {
  const r = await transport(new URL(path, base), options);
  console.log(options?.method || "GET", path, r.status);
  if (!r.ok) console.error((await r.clone().text()).slice(0, 180));
  return r;
};
const html = await (await fetch("/")).text();
assert.match(html, /Interactive demo/);
const d = await runDemo("/desk");
assert.equal(d.products.length, 200);
assert.equal(d.inbox[0].state, "review");
const msg = {
  customer: "C02",
  id: "demo-check",
  body: "3 cases Cape ahi",
  channel: "text",
};
const parsed = await runDemo("/messages", msg);
assert.equal(parsed.state, "review");
assert.equal(parsed.draft.lines[0].candidates.length, 3);
const decision = {
  intent: "new",
  lines: [{ sku: "DL004", unit: "case", qty: 3, source: 0 }],
  target: null,
  version: null,
};
const r = await runDemo("/messages/demo-check/approve", decision);
assert.equal(r.state, "posted", r.error);
assert.equal((await runDemo("/messages", msg)).state, "posted");
assert.equal((await runDemo("/desk")).receipts.length, 1);
assert.equal(
  (await runDemo("/messages", { ...msg, id: "again" })).draft.lines[0].sku,
  "DL004",
);
assert.equal(
  (await runDemo("/messages", { ...msg, id: "another", customer: "C03" }))
    .state,
  "review",
);
await runDemo("/messages/another/reject", {});
await runDemo("/messages", {
  ...msg,
  id: "stop",
  body: "cancel PO-demo-check",
});
const cancelled = await runDemo("/messages/stop/approve", {
  intent: "cancel",
  lines: [],
  target: "PO-demo-check",
  version: 1,
});
assert.equal(cancelled.state, "posted", cancelled.error);
assert.equal(
  (await runDemo("/desk")).orders.find((o) => o.id === "PO-demo-check")
    .cancelled,
  true,
);
resetDemo();
assert.equal((await runDemo("/desk")).receipts.length, 0);
console.log(
  "Passed: isolated session, parse, review, receipt, replay, alias, reject, cancel, reset",
);
