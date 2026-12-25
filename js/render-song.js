export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const matches = (title, query) => fold(title).includes(fold(query.trim()));

const seg = (chord, lyric, chordText) =>
  `<span class="seg"><span class="ch">${chord === null ? "" : escapeHtml(chordText(chord))}</span><span class="ly">${escapeHtml(lyric)}</span></span>`;

function pairHtml({ chords, lyric }, chordText) {
  let html = "", end = 0;
  for (const [, space, word] of lyric.matchAll(/(\s*)(\S+)/g)) {
    const start = end + space.length;
    end = start + word.length;
    const here = chords.filter((c) => c.at >= start && c.at < end);
    let inner = "", from = 0, chord = null;
    for (const c of here) {
      const at = c.at - start;
      if (at > from || chord !== null) inner += seg(chord, word.slice(from, at), chordText);
      from = at;
      chord = c.text;
    }
    inner += seg(chord, word.slice(from), chordText);
    html += escapeHtml(space) + `<span class="word">${inner}</span>`;
  }
  const after = chords.filter((c) => c.at >= lyric.length).map((c) => seg(c.text, "", chordText)).join("");
  return `<div class="row">${html}${after}</div>`;
}

const chordsHtml = (list, chordText) =>
  `<div class="row group">${list.map((c) => `<span class="ch">${escapeHtml(chordText(c))}</span>`).join(" ")}</div>`;
const lyricHtml = (lyric) => `<div class="row">${escapeHtml(lyric.replace(/\s+/g, " "))}</div>`;
const note = (text) => `<p class="note">${text}</p>`;
// "*" and "N.C." are cues for the combined view only.
const bare = (text) => text.replace(/\*|(?<![A-Za-z])N\.?C\.?(?![A-Za-z])/g, "").trim();

export function renderSong(song, view, chordText = (s) => s) {
  return song.sections.map((section, i) => {
    let body = "", has = false;
    for (const row of section.rows) {
      if (row.type === "original" && (view === "both" || bare(row.lines.join("\n")))) {
        has = true;
        body += `<div class="original"><pre>${escapeHtml(view === "both" ? row.lines.join("\n") : bare(row.lines.join("\n")))}</pre>${note("Shown as in the original")}</div>`;
      } else if (row.type === "original") {
        continue;
      } else if (row.type === "gap") {
        body += '<div class="gap"></div>';
      } else if (view === "chords") {
        const list = (row.type === "pair" ? row.chords.map((c) => c.text) : row.chords)?.map(bare).filter(Boolean);
        if (list?.length) { has = true; body += chordsHtml(list, chordText); }
      } else if (view === "lyrics") {
        const words = row.lyric && bare(row.lyric);
        if (words) { has = true; body += lyricHtml(words); }
      } else {
        has = true;
        body += row.type === "pair" ? pairHtml(row, chordText) : row.type === "chords" ? chordsHtml(row.chords, chordText) : lyricHtml(row.lyric);
      }
    }
    if (!has && section.name && view !== "both") body = note(view === "chords" ? "No chords written" : "No lyrics written");
    const heading = section.name ? `<h2>${escapeHtml(section.name)}</h2>` : "";
    return `<section data-i="${i}">${heading}${body}</section>`;
  }).join("");
}
