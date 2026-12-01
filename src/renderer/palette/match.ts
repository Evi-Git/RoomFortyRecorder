/**
 * [RoomFortyRecorder] Matching for the Ctrl+K palette. Pure, so it's unit
 * tested (src/__tests__/renderer/palette-match.test.ts).
 *
 * Case and accents don't matter and apostrophes are dropped, so "kithix"
 * finds Kith'ix and "ulatek" finds Ula'tek. Every word the person typed has
 * to match. A word that starts a word of the title ranks best, then one
 * inside the title, then the same two for a keyword.
 */

export type Range = [start: number, end: number];

export type Match = {
  /** Higher is better. */
  score: number;
  /** Characters of the title to highlight (merged, in order). */
  ranges: Range[];
  /** The keyword that carried the match when the title alone didn't. */
  keyword?: string;
};

const DROPPED = /['’‘`ʼ]/;

/** Lower-case, accents and apostrophes removed; `map[i]` = the source index of char i. */
export const fold = (text: string) => {
  let out = '';
  const map: number[] = [];
  let i = 0;
  for (const ch of text) {
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!DROPPED.test(ch)) {
      for (const c of base.toLowerCase()) {
        out += c;
        map.push(i);
      }
    }
    i += ch.length;
  }
  return { text: out, map };
};

const isWordStart = (text: string, at: number) =>
  at === 0 || /[^a-z0-9]/.test(text[at - 1]);

/** Where `word` is in `text`: the best place, and whether it starts a word. */
const find = (text: string, word: string) => {
  let from = 0;
  let inside = -1;
  for (;;) {
    const at = text.indexOf(word, from);
    if (at < 0) return inside < 0 ? null : { at: inside, start: false };
    if (isWordStart(text, at)) return { at, start: true };
    if (inside < 0) inside = at;
    from = at + 1;
  }
};

const words = (query: string) =>
  fold(query)
    .text.split(/[^a-z0-9À-￿]+/)
    .filter(Boolean);

const merge = (ranges: Range[]): Range[] => {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Range[] = [];
  sorted.forEach(([s, e]) => {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  });
  return out;
};

/** The match of `query` against a title and keywords, or null. */
export const matchItem = (
  query: string,
  title: string,
  keywords: string[] = [],
): Match | null => {
  const typed = words(query);
  if (!typed.length) return { score: 0, ranges: [] };
  const t = fold(title);
  const kws = keywords.map((k) => ({ raw: k, ...fold(k) }));
  let score = 0;
  let keyword: string | undefined;
  const ranges: Range[] = [];
  for (const word of typed) {
    const inTitle = find(t.text, word);
    if (inTitle) {
      score += inTitle.start ? (inTitle.at === 0 ? 120 : 100) : 60;
      const end = inTitle.at + word.length - 1;
      ranges.push([t.map[inTitle.at], t.map[end] + 1]);
      continue;
    }
    let best: { score: number; raw: string } | null = null;
    for (const k of kws) {
      const found = find(k.text, word);
      if (!found) continue;
      const s = found.start ? 40 : 20;
      if (!best || s > best.score) best = { score: s, raw: k.raw };
    }
    if (!best) return null;
    score += best.score;
    keyword ??= best.raw;
  }
  return { score: score / typed.length, ranges: merge(ranges), keyword };
};
