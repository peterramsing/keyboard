// Profile actions and the demo emulator's pad presses. No keyboard needed.
// usage: node --test tools/test-profile-sync.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ctx = vm.createContext({ setTimeout, clearTimeout, TextEncoder, TextDecoder, console });
for (const f of ["web/w909-protocol.js", "web/w909-keys.js", "web/w909-mock.js"]) {
  vm.runInContext(readFileSync(path.join(root, f), "utf8").replace(/^const (\w+) =/m, "globalThis.$1 ="), ctx);
}
const { W909, W909Keys: K, W909Mock } = ctx;

const KNOB = 34; // factory: profile cycle
const KEY_1 = 40; // factory: a plain key

test("profileAfter says which profile a key action switches to", () => {
  assert.equal(K.profileAfter([0x09, 0x03, 0x00, 0], 0), 1); // cycle
  assert.equal(K.profileAfter([0x09, 0x03, 0x00, 0], 1), 0);
  assert.equal(K.profileAfter([0x09, 0x01, 0x00, 0], 0), 1); // next
  assert.equal(K.profileAfter([0x09, 0x02, 0x00, 0], 0), 1); // previous (two profiles, so it wraps)
  assert.equal(K.profileAfter([0x09, 0x04, 0x00, 0], 1), 0); // Profile 1
  assert.equal(K.profileAfter([0x09, 0x04, 0x01, 0], 0), 1); // Profile 2
});

test("profileAfter is null for actions that don't touch the profile", () => {
  assert.equal(K.profileAfter([0x02, 0x04, 0, 0], 0), null); // a key
  assert.equal(K.profileAfter([0x07, 0x01, 0, 0], 0), null); // LED mode cycle
  assert.equal(K.profileAfter([0, 0, 0, 0], 0), null);
  assert.equal(K.profileAfter(undefined, 0), null);
});

async function demo() {
  const hid = W909Mock.create();
  const dev = new W909.Device(hid, () => {});
  const seen = [];
  dev.onKeys((held) => seen.push(Array.from(held)));
  return { hid, dev, seen };
}

test("pressing the knob in the emulator streams the press and cycles the profile, like the pad", async () => {
  const { hid, dev, seen } = await demo();
  const before = await dev.readProfile();
  await hid.press(KNOB);
  assert.deepEqual(seen, [[KNOB], []]);
  assert.equal(await dev.readProfile(), 1 - before);
  await hid.press(KNOB);
  assert.equal(await dev.readProfile(), before);
});

test("pressing a plain key in the emulator leaves the profile alone", async () => {
  const { hid, dev, seen } = await demo();
  const before = await dev.readProfile();
  await hid.press(KEY_1);
  assert.deepEqual(seen, [[KEY_1], []]);
  assert.equal(await dev.readProfile(), before);
});

test("the emulator remembers the last device it made, so the demo page can be driven", () => {
  const hid = W909Mock.create();
  assert.equal(W909Mock.last, hid);
});
