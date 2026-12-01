// Checks that the UI exposes every physical control at the right matrix index. No keyboard needed.
// usage: node --test tools/test-layout.mjs   (W909_WEB=<dir> tests another copy of web/)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const web = process.env.W909_WEB || path.join(root, "web");
const read = (f) => readFileSync(path.join(web, f), "utf8");

const ctx = {};
vm.runInNewContext(read("w909-keys.js") + "\nthis.W909Keys = W909Keys;", ctx);
const html = read("index.html");
const app = read("app.js");
const board3d = read("w909-board3d.js");

// Key slots in index.html, plus the caps buildBoard() adds from LAYOUT in app.js.
const htmlSlots = [...html.matchAll(/<button class="slot ([^"]*)" data-key="(\d+)"/g)].map((m) => ({ cls: m[1], index: Number(m[2]) }));
const layoutBlock = app.match(/const LAYOUT = \{([\s\S]*?)\n {2}\};/)[1];
const layoutIndexes = [...layoutBlock.matchAll(/\[(\d+), "/g)].map((m) => Number(m[1]));
const uiIndexes = [...htmlSlots.map((s) => s.index), ...layoutIndexes];

test("every factory-programmed matrix index has a slot in the UI", () => {
  // Array.from copies out of the vm realm, so deepEqual compares like with like.
  const missing = Array.from(ctx.W909Keys.FACTORY.keys, ([i]) => i).filter((i) => !uiIndexes.includes(i));
  assert.deepEqual(missing, []);
});

test("no matrix index has two slots", () => {
  const dupes = uiIndexes.filter((i, n) => uiIndexes.indexOf(i) !== n);
  assert.deepEqual(dupes, []);
});

test("the knob press is matrix index 34 (factory: profile cycle)", () => {
  const knob = htmlSlots.find((s) => s.cls.split(" ").includes("knob-cap"));
  assert.equal(knob?.index, 34);
  const factory = new Map(ctx.W909Keys.FACTORY.keys);
  assert.equal(ctx.W909Keys.describe(Uint8Array.from([...factory.get(34), 0, 0, 0].slice(0, 4))).label, "Profile cycle");
});

test("the RGB switch on the underside is matrix index 2 (factory: LED mode cycle)", () => {
  assert.match(html, /data-key="2" data-name="RGB switch"/);
  const factory = new Map(ctx.W909Keys.FACTORY.keys);
  assert.equal(ctx.W909Keys.describe(Uint8Array.from([...factory.get(2), 0, 0, 0].slice(0, 4))).label, "LED mode cycle");
});

test("the 3D board puts the knob on the same index as the 2D board", () => {
  const sel = board3d.match(/knobEl = special\('\[data-key="(\d+)"\]'\)/);
  assert.equal(Number(sel?.[1]), 34);
});
