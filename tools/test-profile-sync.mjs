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

test("profileAfter works from either profile and takes the Uint8Array the page passes", () => {
  assert.equal(K.profileAfter([0x09, 0x01, 0x00, 0], 1), 0);
  assert.equal(K.profileAfter([0x09, 0x02, 0x00, 0], 1), 0);
  assert.equal(K.profileAfter([0x09, 0x04, 0x00, 0], 0), 0); // already there
  assert.equal(K.profileAfter(Uint8Array.from([0x09, 0x03, 0x00, 0]), 0), 1);
});

test("profileAfter is null for unknown profile subcodes", () => {
  for (const v of [[0x09, 0x00, 0, 0], [0x09, 0x05, 0, 0], [0x09, 0x04, 0x02, 0]]) assert.equal(K.profileAfter(v, 0), null, String(v));
  assert.equal(K.profileAfter(null, 0), null);
});

test("profileAfter is null for actions that don't touch the profile", () => {
  assert.equal(K.profileAfter([0x02, 0x04, 0, 0], 0), null); // a key
  assert.equal(K.profileAfter([0x07, 0x01, 0, 0], 0), null); // LED mode cycle
  assert.equal(K.profileAfter([0, 0, 0, 0], 0), null);
  assert.equal(K.profileAfter(undefined, 0), null);
});

async function demo(pid) {
  const hid = W909Mock.create(pid);
  const dev = new W909.Device(hid, () => {});
  const seen = [];
  dev.onKeys((held) => seen.push(Array.from(held)));
  return { hid, dev, seen };
}

test("pressing the knob in the emulator streams the press and cycles the profile, like the pad", async () => {
  const { hid, dev, seen } = await demo();
  const before = await dev.readProfile();
  await hid.press(KNOB, 0);
  assert.deepEqual(seen, [[KNOB], []]);
  assert.equal(await dev.readProfile(), 1 - before);
  await hid.press(KNOB, 0);
  assert.equal(await dev.readProfile(), before);
});

test("pressing a plain key in the emulator leaves the profile alone", async () => {
  const { hid, dev, seen } = await demo();
  const before = await dev.readProfile();
  await hid.press(KEY_1, 0);
  assert.deepEqual(seen, [[KEY_1], []]);
  assert.equal(await dev.readProfile(), before);
});

test("the emulator remembers the last device it made, so the demo page can be driven", () => {
  const hid = W909Mock.create();
  assert.equal(W909Mock.last, hid);
});

test("the emulator keeps macros per profile, like the firmware", async () => {
  const { dev } = await demo();
  const events = Uint8Array.from([4, 0x04, 0x84]); // a, release a (any bytes will do)
  await dev.setProfile(0);
  await dev.writeMacro(3, 1, events);
  await dev.setProfile(1);
  assert.equal((await dev.readMacro(3)).events.length, 0, "profile 2 doesn't see profile 1's macro");
  await dev.setProfile(0);
  assert.equal((await dev.readMacro(3)).events.length, events.length);
});

test("the emulated 2.4G receiver answers reads but ignores writes, like the real one", async () => {
  const { dev } = await demo(0x4101);
  const before = Array.from(await dev.readKey(KEY_1));
  const profile = await dev.readProfile();
  await dev.writeKey(KEY_1, [2, 0x1d, 0, 0]);
  await dev.setProfile(1 - profile);
  assert.deepEqual(Array.from(await dev.readKey(KEY_1)), before);
  assert.equal(await dev.readProfile(), profile);
});

test("overlapping presses report every key still held", async () => {
  const { hid, seen } = await demo();
  const long = hid.press(KEY_1, 60);
  await new Promise((r) => setTimeout(r, 10));
  await hid.press(KNOB, 10);
  await long;
  assert.deepEqual(seen, [[KEY_1], [KEY_1, KNOB].sort((a, b) => a - b), [KEY_1], []]);
});
