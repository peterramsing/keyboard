// Checks in ?demo that a write always lands in the profile the page shows, even when the pad switches profile.
// Needs Chrome and web/ served (python3 -m http.server 8909 in web/). No keyboard needed.
// usage: node tools/demo-profile-sync.mjs [--url http://localhost:8909] [--record out.mp4] [--chrome <path>]
// --record also saves a captioned video of the run (needs ffmpeg).
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const URL_ = arg("--url", "http://localhost:8909");
const RECORD = arg("--record", null);
const CHROME = arg("--chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
const PORT = 9300 + Math.floor(Math.random() * 500);

const tmp = mkdtempSync(path.join(os.tmpdir(), "w909-demo-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${tmp}/profile`,
  "--window-size=1280,860", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
try {
  let targets;
  for (let n = 0; n < 50 && !targets; n++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(200); }
  }
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  const frames = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description);
    if (d.method === "Page.screencastFrame") {
      frames.push({ data: d.params.data, t: d.params.metadata.timestamp });
      send("Page.screencastFrameAck", { sessionId: d.params.sessionId });
    }
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };

  // In-page helpers: a caption bar for the video, and direct reads of the emulated pad (bypassing the page).
  const HELPERS = `
    window.caption = (text) => {
      let c = document.getElementById("demo-caption");
      if (!c) {
        c = Object.assign(document.createElement("div"), { id: "demo-caption" });
        c.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:14px 20px;font:600 20px system-ui;" +
          "background:#fabf46;color:#000;text-align:center";
        document.body.append(c);
      }
      c.textContent = text;
    };
    window.raw = async (bytes) => { const h = W909Mock.last; await h.sendFeatureReport(6, Uint8Array.from(bytes));
      return new Uint8Array((await h.receiveFeatureReport(6)).buffer).slice(9); };
    window.padProfile = async () => (await raw([0, 1, 0x82, 0, 2, 0, 0, 1]))[0];
    window.keyIn = async (profile, index) => {
      const was = await padProfile();
      await raw([0, 1, 0x02, 0, 2, 0, 0, 1, profile]);
      const v = Array.from((await raw([0, 1, 0x84, 0, 0, (index * 4) & 0xff, (index * 4) >> 8, 4])).slice(0, 4));
      await raw([0, 1, 0x02, 0, 2, 0, 0, 1, was]);
      return v.join(",");
    };
    window.lightIn = async (profile) => {
      const was = await padProfile();
      await raw([0, 1, 0x02, 0, 2, 0, 0, 1, profile]);
      const header = Array.from((await raw([0, 1, 0x89, 0, 0, 0, 0, 3])).slice(0, 3));
      const constant = Array.from((await raw([0, 1, 0x89, 0, 0, 25, 0, 25])).slice(0, 25));
      await raw([0, 1, 0x02, 0, 2, 0, 0, 1, was]);
      return JSON.stringify({ header, constant });
    };
    window.shownProfile = () => [...document.querySelectorAll("#profiles button")].findIndex((b) => b.classList.contains("on"));
    window.toastText = () => (document.getElementById("toast").hidden ? "" : document.getElementById("toast").textContent);
    window.setKey = async (index, hid) => {
      document.querySelector('.slot[data-key="' + index + '"]').click();
      await new Promise((r) => setTimeout(r, 300));
      document.querySelector('#ed-tabs [data-tab="key"]').click();
      const s = document.getElementById("ed-key"); s.value = String(hid); s.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
      const shown = shownProfile();
      document.getElementById("ed-apply").click();
      return shown;
    };`;

  const open = async () => {
    await send("Page.navigate", { url: `${URL_}/?demo` });
    await sleep(2000);
    await ev(`localStorage.setItem("w909-3d", "0")`); // the 2D board shows the knob press clearly
    await send("Page.reload");
    await sleep(2000);
    await ev(HELPERS);
  };

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await open();
  if (RECORD) await send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 1280, maxHeight: 860 });

  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok, detail });
  const P = (i) => `Profile ${i + 1}`;
  const Z = "2,29,0,0"; // key action: the Z key (HID 0x1d)
  const X = "2,27,0,0"; // the X key (HID 0x1b)

  // 1. The knob cycles the profile on the pad. Does the page follow?
  await ev(`caption("The page shows ${P(1)}. Press the knob on the pad (factory action: profile cycle)…")`);
  await sleep(2500);
  await ev(`W909Mock.last.press(34)`);
  await sleep(1500);
  let shown = await ev(`shownProfile()`), pad = await ev(`padProfile()`);
  await ev(`caption("After the knob press, the pad is on ${P(pad)}. The page shows ${P(shown)}.")`);
  check("page follows a profile switch on the pad", shown === pad, { shown, pad });
  await sleep(3000);

  // 2. Change a key right after. It must land in the profile the page showed when Apply was clicked.
  await ev(`caption("Change key 1 to Z and click Apply…")`);
  await sleep(1500);
  const shownAtApply = await ev(`setKey(40, 0x1d)`);
  await sleep(1500);
  const where = [await ev(`keyIn(0, 40)`), await ev(`keyIn(1, 40)`)].map((v) => v === Z);
  const landed = where.indexOf(true);
  await ev(`caption(${JSON.stringify(landed === shownAtApply
    ? `Z was saved to ${P(landed)}, the profile the page showed.`
    : `Z was saved to ${P(landed)}, but the page showed ${P(shownAtApply)} when Apply was clicked.`)})`);
  check("an edit lands in the profile the page showed", landed === shownAtApply && where.filter(Boolean).length === 1, { shownAtApply, where });
  await sleep(4000);

  // 3. The pad switches without the page seeing a press (e.g. it happened while the page was closed or busy).
  await open();
  await ev(`raw([0, 1, 0x02, 0, 2, 0, 0, 1, 1 - shownProfile()])`); // switch behind the page's back
  const before = [await ev(`keyIn(0, 41)`), await ev(`keyIn(1, 41)`)];
  await ev(`caption("The pad switched profile without the page seeing it. Change key 7 to X and click Apply…")`);
  await sleep(2500);
  const shownAtApply3 = await ev(`setKey(41, 0x1b)`);
  await sleep(1500);
  const after = [await ev(`keyIn(0, 41)`), await ev(`keyIn(1, 41)`)];
  const changed = [0, 1].filter((p) => after[p] !== before[p]);
  const toast = await ev(`toastText()`);
  shown = await ev(`shownProfile()`); pad = await ev(`padProfile()`);
  await ev(`caption(${JSON.stringify(changed.length && changed[0] !== shownAtApply3
    ? `X was saved to ${P(changed[0])}, but the page showed ${P(shownAtApply3)} when Apply was clicked.`
    : changed.length ? `X was saved to ${P(changed[0])}, the profile the page showed.`
    : `Nothing was written. The page now shows ${P(shown)}: "${toast}"`)})`);
  check("no write lands in a profile the page wasn't showing", changed.every((p) => p === shownAtApply3), { shownAtApply3, changed, toast });
  check("after a missed switch the page shows the pad's profile", shown === pad, { shown, pad });
  await sleep(4000);
  if (RECORD) await send("Page.stopScreencast");

  // 4. (not recorded) A light show is running when the knob switches profile: neither profile's lighting may change.
  await open();
  const lightBefore = [await ev(`lightIn(0)`), await ev(`lightIn(1)`)];
  await ev(`document.querySelector('#shows button[data-show="0"]').click()`);
  await sleep(1500);
  await ev(`W909Mock.last.press(34)`);
  await sleep(2500);
  const lightAfter = [await ev(`lightIn(0)`), await ev(`lightIn(1)`)];
  check("a light show leaves both profiles' lighting as it found it", lightBefore.every((l, i) => l === lightAfter[i]),
    { changed: [0, 1].filter((i) => lightBefore[i] !== lightAfter[i]) });
  check("the show stops when the pad switches profile", await ev(`document.getElementById("show-stop").hidden`), {});
  check("no uncaught errors", errors.length === 0, errors);

  if (RECORD) {
    const dir = path.join(tmp, "frames");
    execFileSync("mkdir", ["-p", dir]);
    let list = "";
    frames.forEach((f, i) => {
      const file = path.join(dir, `${String(i).padStart(5, "0")}.jpg`);
      writeFileSync(file, Buffer.from(f.data, "base64"));
      const dur = i + 1 < frames.length ? frames[i + 1].t - f.t : 2;
      list += `file '${file}'\nduration ${Math.max(dur, 0.04).toFixed(3)}\n`;
    });
    list += `file '${path.join(dir, `${String(frames.length - 1).padStart(5, "0")}.jpg`)}'\n`;
    writeFileSync(path.join(dir, "list.txt"), list);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"),
      "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-movflags", "+faststart", RECORD]);
    console.log(`video: ${RECORD} (${frames.length} frames)`);
  }

  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}${r.ok ? "" : " " + JSON.stringify(r.detail)}`);
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
} finally {
  ws?.close();
  chrome.kill();
  await sleep(300);
  rmSync(tmp, { recursive: true, force: true });
}
