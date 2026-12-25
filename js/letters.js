import { isChord } from "./parse-song.js";

export const KEYS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const LETTERS = "CDEFGAB";
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii"];
const shift = (mark) => (/[b♭]/.test(mark) ? -1 : /[#♯]/.test(mark) ? 1 : 0);

function note(key, degree, mark) {
  const root = LETTERS.indexOf(key[0]);
  const letter = (root + degree) % 7;
  const pitch = NATURAL[root] + shift(key.slice(1)) + NATURAL[degree] + shift(mark);
  const off = ((pitch - NATURAL[letter] + 18) % 12) - 6;
  return LETTERS[letter] + (off < 0 ? "b".repeat(-off) : "#".repeat(off));
}

function part(text, key, bass) {
  const m = /^([b#♭♯]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/.exec(text);
  if (!m) return text;
  const [, mark, numeral, quality] = m;
  const minor = !bass && numeral === numeral.toLowerCase() && !/^(m(?!aj)|dim|°|ø)/.test(quality);
  return note(key, ROMAN.indexOf(numeral.toLowerCase()), mark) + (minor ? "m" : "") + quality;
}

export function toLetters(text, key) {
  if (!KEYS.includes(key)) return text;
  return text.replace(/[^\s()|,\-–—]+/g, (token) =>
    isChord(token) ? token.split("/").map((p, i) => part(p, key, i > 0)).join("/") : token);
}
