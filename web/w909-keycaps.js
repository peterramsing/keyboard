// Custom keycaps: what's printed on each cap and its color, for people who've swapped caps around.
// Purely visual: the keyboard has no memory for this, so it lives in the browser (localStorage) and in backup files.
// Only changed caps are stored, as { [matrix index]: { legend?, color? } }. A color is a preset name or "#rrggbb".
const W909Keycaps = (() => {
  const STORAGE_KEY = "w909-keycaps";
  const MAX_LEGEND = 8;
  const INK_DARK = "#2b2b2b", INK_LIGHT = "#f3f3f3";
  // The pad's real keycap colors (base) and their legend ink, shared with the 3D board.
  const PRESETS = {
    orange: { base: "#e07c12", ink: "#4f3c2c" },
    dark: { base: "#252629", ink: "#f3f3f3" },
    light: { base: "#8c8d90", ink: "#ffffff" },
  };
  const HEX = /^#[0-9a-f]{6}$/i;

  const isColor = (c) => typeof c === "string" && (Object.hasOwn(PRESETS, c) || HEX.test(c));

  // WCAG relative luminance of "#rrggbb".
  function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.substr(i, 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

  // { base, ink } for a preset name or "#rrggbb"; ink is whichever legend color reads better.
  function paint(color) {
    if (Object.hasOwn(PRESETS, color)) return { ...PRESETS[color] };
    if (!HEX.test(color || "")) return { ...PRESETS.dark };
    const base = color.toLowerCase(), l = luminance(base);
    const ink = contrast(l, luminance(INK_DARK)) >= contrast(l, luminance(INK_LIGHT)) ? INK_DARK : INK_LIGHT;
    return { base, ink };
  }

  // Keeps only well-formed entries for the given matrix indexes (data from storage or a backup file is untrusted).
  function clean(raw, indexes) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const i of indexes) {
      const e = raw[i];
      if (!e || typeof e !== "object") continue;
      const cap = {};
      if (typeof e.legend === "string") cap.legend = [...e.legend.trim()].slice(0, MAX_LEGEND).join("");
      if (isColor(e.color)) cap.color = HEX.test(e.color) ? e.color.toLowerCase() : e.color;
      if (Object.keys(cap).length) out[i] = cap;
    }
    return out;
  }

  // The keycap to show: the factory { legend, color } with any override on top.
  const resolve = (factory, override) => ({ ...factory, ...(override || {}) });

  function load(storage, indexes) {
    try { return clean(JSON.parse(storage.getItem(STORAGE_KEY) || "{}"), indexes); } catch { return {}; }
  }

  function save(storage, caps) {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(caps)); } catch {}
  }

  return { STORAGE_KEY, MAX_LEGEND, INK_DARK, INK_LIGHT, PRESETS, paint, clean, resolve, load, save };
})();
