// Unit tests for web/w909-keycaps.js (no keyboard needed).
// usage: node --test tools/test-keycaps.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ctx = vm.createContext({});
vm.runInContext(readFileSync(path.join(root, "web/w909-keycaps.js"), "utf8") + "\nthis.W909Keycaps = W909Keycaps;", ctx);
const C = ctx.W909Keycaps;
const plain = (o) => JSON.parse(JSON.stringify(o)); // vm objects have another realm's prototypes

const INDEXES = [40, 32, 1, 26];

test("clean keeps valid legends and colors for known keys", () => {
  const got = C.clean({ 40: { legend: "A", color: "#7C3AED" }, 32: { color: "light" }, 1: { legend: "" } }, INDEXES);
  assert.deepEqual(plain(got), { 40: { legend: "A", color: "#7c3aed" }, 32: { color: "light" }, 1: { legend: "" } });
});

test("clean drops unknown keys, bad colors and junk", () => {
  const got = C.clean({ 99: { legend: "X" }, 32: { color: "purple" }, 1: { color: "#12345" }, 26: "nope", 40: { legend: 5 } }, INDEXES);
  assert.deepEqual(plain(got), {});
  assert.deepEqual(plain(C.clean(null, INDEXES)), {});
  assert.deepEqual(plain(C.clean("x", INDEXES)), {});
});

test("clean trims legends and caps them at MAX_LEGEND characters", () => {
  const got = C.clean({ 40: { legend: "  Hello world  " }, 32: { legend: "🎹🎹🎹🎹🎹🎹🎹🎹🎹🎹" } }, INDEXES);
  assert.equal(got[40].legend, "Hello wo");
  assert.equal([...got[32].legend].length, C.MAX_LEGEND);
});

test("resolve applies an override on top of the factory keycap", () => {
  assert.deepEqual(plain(C.resolve({ legend: "1", color: "orange" }, undefined)), { legend: "1", color: "orange" });
  assert.deepEqual(plain(C.resolve({ legend: "1", color: "orange" }, { legend: "Esc" })), { legend: "Esc", color: "orange" });
  assert.deepEqual(plain(C.resolve({ legend: "1", color: "orange" }, { color: "#000000" })), { legend: "1", color: "#000000" });
});

test("paint returns the real keycap colors for presets", () => {
  assert.deepEqual(plain(C.paint("orange")), { base: "#e07c12", ink: "#4f3c2c" });
  assert.deepEqual(plain(C.paint("dark")), { base: "#252629", ink: "#f3f3f3" });
  assert.deepEqual(plain(C.paint("light")), { base: "#8c8d90", ink: "#ffffff" });
});

test("paint picks readable ink for custom colors", () => {
  assert.equal(C.paint("#ffffff").ink, C.INK_DARK);
  assert.equal(C.paint("#ffe066").ink, C.INK_DARK);  // pale yellow
  assert.equal(C.paint("#000000").ink, C.INK_LIGHT);
  assert.equal(C.paint("#1e3a8a").ink, C.INK_LIGHT); // navy
  assert.equal(C.paint("#7c3aed").base, "#7c3aed");
});

test("paint falls back to dark for anything unknown", () => {
  assert.deepEqual(plain(C.paint("nope")), plain(C.paint("dark")));
});

test("load and save round-trip through storage and survive broken storage", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  C.save(storage, { 40: { legend: "A" } });
  assert.deepEqual(plain(C.load(storage, INDEXES)), { 40: { legend: "A" } });

  mem.set(C.STORAGE_KEY, "{not json");
  assert.deepEqual(plain(C.load(storage, INDEXES)), {});

  const throwing = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.deepEqual(plain(C.load(throwing, INDEXES)), {});
  assert.doesNotThrow(() => C.save(throwing, { 40: { legend: "A" } }));
});

test("the spare caps from the box are presets too", () => {
  assert.deepEqual(plain(C.paint("syntax")), { base: "#1e1c1b", ink: "#fabf46" }); // yellow print on black
  for (const c of ["black", "yellow", "red", "green"]) assert.ok(Object.hasOwn(C.PRESETS, c), c);
  assert.equal(C.paint("red").ink, "#ffffff");
  assert.equal(C.paint("yellow").ink, C.INK_DARK);
});

test("every spare cap survives clean() unchanged", () => {
  assert.ok(C.SPARE_CAPS.length >= 6);
  for (const s of C.SPARE_CAPS) {
    assert.ok(s.name, "has a name");
    const cap = { legend: s.legend, color: s.color };
    assert.deepEqual(plain(C.clean({ 40: cap }, INDEXES)[40]), cap, s.name);
  }
});

test("the Ship it! spare cap is white with red print and fits the legend limit", () => {
  assert.deepEqual(plain(C.paint("shipit")), { base: "#ecebe8", ink: "#e0452b" });
  const s = C.SPARE_CAPS.find((x) => x.name === "Ship it!");
  assert.ok(s, "listed");
  assert.equal(s.legend, "SHIP IT!");
  assert.equal(s.color, "shipit");
});

test("letter caps A, E and S are there, and white is a cap color", () => {
  assert.deepEqual(plain(C.paint("white")), { base: "#ecebe8", ink: C.INK_DARK });
  assert.ok(C.SWATCHES.includes("white"));
  const pick = (n) => plain(C.SPARE_CAPS.find((x) => x.name === n));
  assert.deepEqual(pick("A"), { name: "A", legend: "A", color: "yellow" });
  assert.deepEqual(pick("E"), { name: "E", legend: "E", color: "yellow" });
  assert.deepEqual(pick("S"), { name: "S", legend: "S", color: "white" });
});

test("spare caps list the specials first, then letters A to Z", () => {
  const names = plain(C.SPARE_CAPS).map((s) => s.name);
  assert.deepEqual(names.slice(0, 3), ["Syntax.", "Ship it!", "Escape"]);
  const letters = names.slice(3);
  assert.deepEqual(letters, [...letters].sort());
  assert.ok(letters.every((n) => /^[A-Z]$/.test(n)));
});
