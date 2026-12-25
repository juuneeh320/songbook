import { SCRIPT_URL } from "../config.js";
import { parseSong } from "./parse-song.js";
import { renderSong, escapeHtml as esc, matches } from "./render-song.js";
import { createNotes, localDate } from "./notes.js";
import { openSongsDb } from "./songs-db.js";
import { syncSongs, postToScript } from "./sync.js";
import { createWakeLock } from "./wake-lock.js";
import { KEYS, toLetters } from "./letters.js";

const REFUSED = "The password has changed. Ask the song owner for the new one. Your saved songs still work.";
const SIZES = [16, 20, 24, 28, 34, 40];
const main = document.getElementById("main");
const prefs = {
  get: (k, fallback = "") => localStorage.getItem(k) ?? fallback,
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const notes = createNotes(localStorage);
const unsaved = new Map();
const dbReady = openSongsDb();
let syncing = null, query = "", openNote = null, openSong = null;

const wake = createWakeLock({ navigator, document, onState(state) {
  const el = document.getElementById("wake");
  if (el) el.textContent = state === "refused" ? "The screen may lock. Check your phone's Auto-Lock setting." : "";
} });

const systemDark = matchMedia("(prefers-color-scheme: dark)");
const theme = () => prefs.get("theme") || (systemDark.matches ? "dark" : "light");
function applyLook() {
  document.documentElement.dataset.theme = theme();
  document.documentElement.style.setProperty("--size", prefs.get("size", "20") + "px");
  for (const b of document.querySelectorAll("[data-theme-button]")) {
    b.textContent = theme() === "dark" ? "☀" : "☾";
    b.setAttribute("aria-label", theme() === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }
}
systemDark.addEventListener("change", applyLook);
const themeButton = '<button type="button" data-theme-button></button>';

function screen(html) {
  main.innerHTML = html;
  applyLook();
}
const on = (id, event, fn) => document.getElementById(id)?.addEventListener(event, fn);
main.addEventListener("click", (e) => {
  if (!e.target.closest("[data-theme-button]")) return;
  prefs.set("theme", theme() === "dark" ? "light" : "dark");
  applyLook();
});

const niceDate = (iso) => new Date(iso + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const niceTime = (ms) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const installHelp = "<p><strong>iPhone:</strong> in Safari tap Share, then Add to Home Screen. Open Songbook from the new icon.</p><p><strong>Android:</strong> in Chrome tap the menu, then Install app or Add to Home screen.</p>";
const state = () => { try { return JSON.parse(prefs.get("lastSync", "{}")); } catch { return {}; } };

// One update at a time; an open song is never redrawn.
function update(code = prefs.get("code"), onProgress = () => {}) {
  if (!code) return Promise.resolve(null);
  syncing ??= (async () => {
    const result = await syncSongs({
      post: (body) => postToScript(SCRIPT_URL, body), db: await dbReady, code,
      onProgress: (done, total) => { onProgress(done, total); const s = document.getElementById("status"); if (s) s.textContent = `${done} of ${total} songs`; },
    });
    const last = state();
    if (result.status === "ok") prefs.set("lastSync", JSON.stringify({ ...result, at: Date.now() }));
    else prefs.set("lastSync", JSON.stringify({ ...last, status: result.status }));
    return result;
  })().finally(() => { syncing = null; if (prefs.get("code") && route()[0] === "songs") showSongs(); });
  return syncing;
}

// Only a tap on Update swaps in a new app version, so it never changes by itself mid-service.
async function newVersion() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return;
  await reg.update().catch(() => {});
  const worker = reg.installing ?? reg.waiting;
  if (!worker) return;
  const step = async () => {
    if (worker.state === "installed") worker.postMessage("skip");
    if (worker.state !== "activated") return;
    await syncing;
    if (!unsaved.size) location.reload(); // never drop a note that could not be saved
  };
  worker.addEventListener("statechange", step);
  step();
}

function showSetup() {
  if (!installed() && !sessionStorage.getItem("continued")) {
    screen(`<header><div class="bar"><h1>Add Songbook to your home screen</h1>${themeButton}</div></header>${installHelp}<button type="button" id="continue">Continue in browser</button>`);
    return on("continue", "click", () => { sessionStorage.setItem("continued", "1"); showSetup(); });
  }
  screen(`<header><div class="bar"><h1>Songbook</h1>${themeButton}</div></header>
    <form id="form" class="stack"><label for="code">Enter the team password</label>
    <input id="code" autocomplete="off" autocapitalize="none" spellcheck="false" required>
    <button id="go">Get songs</button></form><p id="status" role="status"></p>`);
  on("form", "submit", async (e) => {
    e.preventDefault();
    const code = document.getElementById("code").value.trim();
    const status = document.getElementById("status"), go = document.getElementById("go");
    if (!SCRIPT_URL) return void (status.textContent = "This app is not connected to the songs yet.");
    go.disabled = true;
    status.textContent = "Getting songs…";
    const result = await update(code);
    go.disabled = false;
    if (result?.status === "ok") {
      prefs.set("code", code);
      navigator.storage?.persist?.();
      return showSongs();
    }
    status.textContent = result?.status === "bad-code" ? "That password did not work. Check it and try again."
      : result?.status === "offline" ? "No connection. Try again." : "The songs are not ready. Try again shortly.";
  });
}

async function showSongs() {
  if (!prefs.get("code")) return showSetup();
  const songs = (await (await dbReady).all()).sort((a, b) => a.title.localeCompare(b.title));
  if (route()[0] !== "songs") return;
  const last = state();
  const problems = [
    last.status === "bad-code" ? `${REFUSED} <button type="button" id="newcode">Enter new password</button>` : "",
    last.status === "offline" ? "No connection. Your saved songs still work." : "",
    last.status === "error" ? "Could not update. Your saved songs still work." : "",
    last.stale ? "The song folder has not been checked for over an hour." : "",
    last.failed?.length ? `Not updated: ${esc(last.failed.join(", "))}` : "",
  ].filter(Boolean);
  const typing = document.activeElement?.id === "search";
  screen(`<header><div class="bar"><h1>Songs</h1><button type="button" id="update">${syncing ? "Updating…" : "Update"}</button>${themeButton}</div>
    <input id="search" type="search" placeholder="Search songs" aria-label="Search songs" value="${esc(query)}"></header>
    ${problems.map((p) => `<p class="warn">${p}</p>`).join("")}
    <ul class="list" id="list"></ul>
    <p class="small" id="status" role="status">${last.at ? "Updated " + niceTime(last.at) : ""}</p>
    <details><summary>Menu</summary><div class="stack">${installHelp}<button type="button" id="signout">Sign out</button></div></details>`);
  const list = () => {
    const found = songs.filter((s) => matches(s.title, query));
    document.getElementById("list").innerHTML = found.map((s) => `<li><a class="item" href="#/song/${encodeURIComponent(s.id)}">${esc(s.title)}</a></li>`).join("")
      || `<li>${songs.length ? "No songs match." : "No songs yet. Tap Update."}</li>`;
  };
  list();
  const search = document.getElementById("search");
  if (typing) { search.focus(); search.setSelectionRange(query.length, query.length); }
  search.addEventListener("input", () => { query = search.value; list(); });
  on("update", "click", (e) => { e.target.textContent = "Updating…"; update(); newVersion(); });
  on("newcode", "click", () => { localStorage.removeItem("code"); showSetup(); });
  on("signout", "click", async () => {
    if (!confirm("Sign out? Songs are removed from this phone. Your notes are kept.")) return;
    await syncing; // an update still running would put songs back
    await (await dbReady).clear();
    localStorage.removeItem("code");
    localStorage.removeItem("lastSync");
    showSetup();
  });
}

// A long chord may hang over the words that follow it; it only pushes them apart if it would hit the next chord or the edge.
function fitChords(body) {
  const chords = [...body.querySelectorAll(".seg .ch:not(:empty)")];
  for (const c of chords) c.classList.remove("free");
  chords.forEach((c, i) => {
    c.classList.add("free");
    const text = document.createRange();
    text.selectNodeContents(c);
    const mine = text.getBoundingClientRect();
    const next = chords[i + 1];
    let limit = c.closest(".row").getBoundingClientRect().right;
    if (next && next.closest(".row") === c.closest(".row")) {
      const box = next.getBoundingClientRect();
      if (Math.abs(box.top - mine.top) < mine.height / 2) limit = Math.min(limit, box.left - 6);
    }
    if (mine.right > limit) c.classList.remove("free");
  });
}

function fitColumns() {
  const body = document.getElementById("song");
  if (!body) return;
  body.classList.remove("two");
  fitChords(body);
  if (innerWidth < 900) return;
  const room = innerHeight - body.getBoundingClientRect().top - scrollY - 72;
  if (body.scrollHeight <= room) return;
  body.classList.add("two");
  fitChords(body);
  if (body.scrollHeight > room) { body.classList.remove("two"); fitChords(body); }
}
addEventListener("resize", fitColumns);

function drawSong() {
  const { song, id } = openSong;
  const view = prefs.get("view", "both");
  const letters = prefs.get("letters") === "on";
  const major = KEYS.includes(song.key) ? song.key : "";
  const key = prefs.get("key:" + id, major);
  const body = document.getElementById("song");
  body.className = "view-" + view;
  body.innerHTML = renderSong(song, view, letters && key ? (c) => toLetters(c, key) : undefined);
  for (const b of main.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === view);
  for (const b of main.querySelectorAll("[data-size]")) b.setAttribute("aria-pressed", b.dataset.size === prefs.get("size", "20"));
  for (const b of main.querySelectorAll("[data-letters]")) b.setAttribute("aria-pressed", (b.dataset.letters === "on") === letters);
  for (const b of main.querySelectorAll("[data-key]")) b.setAttribute("aria-pressed", b.dataset.key === key);
  document.getElementById("keys").hidden = !letters;
  document.documentElement.style.setProperty("--head", main.querySelector("header").offsetHeight + "px");
  fitColumns();
}

async function showSong(id) {
  const stored = await (await dbReady).get(id);
  if (route()[1] !== id) return;
  if (!stored) return void (location.hash = "#/songs");
  const song = parseSong(stored.title, stored.html);
  openSong = { id, song };
  const choice = (attr, value, label = value) => `<button type="button" data-${attr}="${value}">${label}</button>`;
  screen(`<header><div class="bar"><a class="back" href="#/songs" aria-label="Back to songs">‹</a><h1>${esc(song.title)}</h1>
      <button type="button" id="aa" aria-expanded="false" aria-controls="panel">Aa</button>${themeButton}</div>
    <div class="small">${esc([song.keyLine, song.subtitle].filter(Boolean).join(" · "))}</div>
    <div class="switch" role="group" aria-label="Show">${choice("view", "both", "Both")}${choice("view", "chords", "Chords")}${choice("view", "lyrics", "Lyrics")}</div>
    <div id="panel" hidden><div class="options" role="group" aria-label="Text size">${SIZES.map((s) => choice("size", s)).join("")}</div>
      <div class="options" role="group" aria-label="Chords as">${choice("letters", "off", "Numbers")}${choice("letters", "on", "Letters")}</div>
      <div class="options" role="group" aria-label="Key" id="keys">${KEYS.map((k) => choice("key", k)).join("")}</div></div>
    <div class="small" id="wake" role="status"></div></header>
    <div id="song"></div>`);
  drawSong();
  wake.enable();
  on("aa", "click", (e) => {
    const panel = document.getElementById("panel");
    panel.hidden = !panel.hidden;
    e.currentTarget.setAttribute("aria-expanded", !panel.hidden);
  });
}

main.addEventListener("click", (e) => {
  const b = e.target.closest("[data-view],[data-size],[data-letters],[data-key]");
  if (!b || !openSong) return;
  const { view, size, letters, key } = b.dataset;
  // Keep the section at the top of the screen in place while the layout changes.
  const edge = main.querySelector("header").offsetHeight;
  const top = [...main.querySelectorAll("#song section")].find((s) => s.getBoundingClientRect().bottom > edge + 8);
  const scrolled = scrollY > 0;
  if (view) prefs.set("view", view);
  if (size) prefs.set("size", size);
  if (letters) prefs.set("letters", letters);
  if (key) prefs.set("key:" + openSong.id, key);
  applyLook();
  drawSong();
  if (scrolled && top) main.querySelector(`#song section[data-i="${top.dataset.i}"]`)?.scrollIntoView();
});

function showNotes() {
  const { upcoming, past } = notes.list(localDate(new Date()));
  const items = (dates) => dates.map((d) => `<li><a class="item" href="#/note/${d}">${esc(niceDate(d))}</a></li>`).join("");
  screen(`<header><div class="bar"><h1>Notes</h1>${themeButton}</div></header>
    <form id="new" class="stack"><label for="date">New date</label><input type="date" id="date" required value="${localDate(new Date())}"><button>+ Open this date</button></form>
    ${upcoming.length ? `<h2>Upcoming</h2><ul class="list">${items(upcoming)}</ul>` : ""}
    ${past.length ? `<h2>Past</h2><ul class="list">${items(past)}</ul>` : ""}
    <p class="small">Notes stay on this phone only. Removing the app erases them.</p>`);
  on("new", "submit", (e) => { e.preventDefault(); location.hash = "#/note/" + document.getElementById("date").value; });
}

function showNote(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void (location.hash = "#/notes");
  openNote = date;
  screen(`<header><div class="bar"><a class="back" href="#/notes" aria-label="Back to notes">‹</a><h1>${esc(niceDate(date))}</h1>${themeButton}</div>
    <div class="small" id="saved" role="status"></div></header>
    <textarea id="text" aria-label="Notes or line-up" placeholder="Type anything: songs, keys, singers, notes…"></textarea>
    <details><summary>Change date</summary><form id="change" class="stack"><input type="date" id="to" aria-label="New date" required value="${date}"><button>Move to this date</button><p id="moved" role="alert"></p></form></details>`);
  const text = document.getElementById("text"), saved = document.getElementById("saved");
  const failed = "Not saved. Copy your text before closing.";
  text.value = unsaved.get(date) ?? notes.get(date);
  if (unsaved.has(date)) saved.textContent = failed;
  text.addEventListener("input", () => {
    const ok = notes.save(date, text.value);
    if (ok) unsaved.delete(date); else unsaved.set(date, text.value);
    saved.textContent = ok ? "Saved" : failed;
  });
  on("change", "submit", (e) => {
    e.preventDefault();
    const to = document.getElementById("to").value;
    const result = unsaved.has(date) ? "failed" : notes.changeDate(date, to);
    if (result === "ok") location.hash = "#/note/" + to;
    else document.getElementById("moved").textContent = result === "taken" ? "That date already has a page." : failed;
  });
}

function route() {
  const [, name = "songs", arg = ""] = location.hash.split("/");
  return [name, decodeURIComponent(arg)];
}

function show() {
  const [name, arg] = route();
  if (openNote && !unsaved.has(openNote)) notes.leave(openNote);
  openNote = openSong = null;
  if (name !== "song") wake.disable();
  for (const a of document.querySelectorAll("nav a")) {
    const current = a.hash.startsWith("#/note") === name.startsWith("note");
    if (current) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  scrollTo(0, 0);
  if (name === "song") showSong(arg);
  else if (name === "notes") showNotes();
  else if (name === "note") showNote(arg);
  else showSongs();
}

addEventListener("hashchange", show);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") update(); });
show();
update();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
