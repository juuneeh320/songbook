// shortcut: not a general HTML parser, only for Google's machine-made export; use DOMParser if the source changes.
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…" };
const ACCENTS = { acute: "\u0301", grave: "\u0300", circ: "\u0302", uml: "\u0308", tilde: "\u0303", cedil: "\u0327", ring: "\u030A" };

function decode(s) {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n === 160 ? " " : n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    const accent = /^([a-z])(acute|grave|circ|uml|tilde|cedil|ring)$/i.exec(e);
    if (accent) return (accent[1] + ACCENTS[accent[2].toLowerCase()]).normalize("NFC");
    return NAMED[e] ?? all;
  }).replace(/\u00ad/g, "").replace(/\u00a0/g, " ");
}

function declarations(css) {
  const out = {};
  for (const d of css.split(";")) {
    const i = d.indexOf(":");
    if (i > 0) out[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim().replace(/\s*!important$/, "");
  }
  return out;
}

const points = (v) => (v ? parseFloat(v) * (v.endsWith("px") ? 0.75 : 1) || 0 : 0);

function apply(style, css) {
  const s = { ...style };
  const set = (key, prop, map = (v) => v) => { if (css[prop] && css[prop] !== "inherit") s[key] = map(css[prop]); };
  set("bold", "font-weight", (v) => v === "bold" || Number(v) >= 600);
  set("color", "color", (v) => v.toLowerCase());
  set("font", "font-family", (v) => v.split(",")[0].replace(/["']/g, "").trim());
  set("sizePt", "font-size", points);
  set("vertical", "vertical-align", (v) => (v === "sub" || v === "super" ? v : ""));
  set("align", "text-align");
  set("margin", "margin-left", points);
  set("indent", "text-indent", points);
  return s;
}

const VOID = new Set(["br", "hr", "img", "meta", "link", "input"]);
const BLOCK = /^(p|li|h[1-6]|div)$/;
const BASE = { bold: false, color: "#000000", font: "Arial", sizePt: 11, vertical: "", align: "left", margin: 0, indent: 0 };

export function htmlToLines(html) {
  const sheet = {};
  for (const [, css] of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      for (const sel of selectors.split(",")) {
        const name = /^\s*\.([\w-]+)\s*$/.exec(sel)?.[1];
        if (name) sheet[name] = { ...sheet[name], ...declarations(body) };
      }
    }
  }
  const body = html.replace(/<(style|script|title)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<![^>]*>/gi, "");
  const lines = [];
  const stack = [{ tag: "", style: BASE }];
  let line = null, tables = 0;
  const open = (style) => {
    line = { runs: [], indentPt: style.margin + style.indent, unsafe: tables > 0 || !["left", "start", "justify"].includes(style.align) };
    lines.push(line);
  };
  for (const [token] of body.matchAll(/<[^>]*>|[^<]+/g)) {
    const style = stack.at(-1).style;
    if (token[0] !== "<") {
      const text = decode(token.replace(/[\r\n]+/g, " "));
      if (!line) { if (!text.trim()) continue; open(style); }
      if (text.includes("\t")) line.unsafe = true;
      line.runs.push({ text, bold: style.bold, color: style.color, font: style.font, sizePt: style.sizePt, vertical: style.vertical });
      continue;
    }
    const m = /^<(\/?)([a-z0-9]+)/i.exec(token);
    if (!m) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      if (tag === "table") tables--;
      if (BLOCK.test(tag)) line = null;
      const i = stack.findLastIndex((e) => e.tag === tag);
      if (i > 0) stack.length = i;
      continue;
    }
    if (tag === "br") { open(style); continue; }
    if (VOID.has(tag) || token.endsWith("/>")) continue;
    if (tag === "table") { tables++; line = null; }
    let next = style;
    for (const c of (/\sclass="([^"]*)"/i.exec(token)?.[1] ?? "").split(/\s+/)) if (sheet[c]) next = apply(next, sheet[c]);
    const inline = /\sstyle="([^"]*)"/i.exec(token)?.[1];
    if (inline) next = apply(next, declarations(decode(inline)));
    if (/^(b|strong)$/.test(tag)) next = { ...next, bold: true };
    stack.push({ tag, style: next });
    if (BLOCK.test(tag)) open(next);
  }
  return lines;
}

export const lineText = (line) => line.runs.map((r) => r.text).join("");
