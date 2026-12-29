// Finds songs by title, composer or another name. Forgives typing mistakes,
// missing accents and Turkish letters.

import { NL_SEARCH, NL_TITLES } from './dutch.js';

export function fold(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ß/g, 'ss')
    .replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Other spellings of composers, among them the Turkish ones.
const COMPOSERS = [
  ['tchaikovsky', 'caykovski cajkovskij tschaikowski'], ['chopin', 'sopen'], ['beethoven', 'betoven bethoven betofen'], ['rachmaninoff', 'rahmaninov rachmaninov'],
  ['handel', 'haendel'], ['mussorgsky', 'musorgski moussorgsky'], ['schubert', 'subert'], ['schumann', 'suman'], ['j s bach', 'johann sebastian bah'], ['c p e bach', 'carl philipp emanuel'],
  ['mozart', 'wolfgang amadeus'], ['vivaldi', 'viavaldi'], ['scriabin', 'skriabin'], ['rimsky korsakov', 'nikolai rimski'], ['debussy', 'debusi'], ['liszt', 'list'],
];
// Words that say nothing about which song it is.
const EMPTY = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'for', 'and', 'by', 'op', 'no', 'song', 'piano', 'sheet', 'music', 'notes', 'nota', 'notasi', 'notalari', 'piyano', 'sarkisi', 'sarki', 'sarkilari', 'sarkilar', 'songs', 'muzik', 'muzikleri', 'parcalari', 'eserleri', 'pieces', 've', 'icin', 'van', 'het', 'de', 'een', 'en', 'voor', 'liedje', 'liedjes', 'lied', 'noten', 'bladmuziek', 'pianomuziek']);

// Typing mistakes between two words, counted up to a limit. Two swapped letters count as one.
function mistakes(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = null, row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row; row = next;
  }
  return row[b.length];
}

function wordScore(word, target) {
  if (word === target) return 1;
  if (/^\d+$/.test(word)) return 0;
  if (target.startsWith(word)) return 0.75 + 0.2 * (word.length / target.length);
  if (word.length >= 4 && target.includes(word)) return 0.6;
  const allowed = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (!allowed || word[0] !== target[0] && word.length < 6) return 0;
  // The end may still be missing while somebody types.
  const wrong = Math.min(mistakes(word, target, allowed), ...[0, 1].map((more) => (target.length > word.length + more ? mistakes(word, target.slice(0, word.length + more), allowed) + 0.3 : 9)));
  return wrong <= allowed + 0.3 ? 0.55 - wrong * 0.1 : 0;
}

export function prepare(entry) {
  const by = fold(entry.by || ''), more = COMPOSERS.filter(([name]) => by.includes(name)).map(([, v]) => v).join(' ');
  const title = fold(entry.title), also = fold(`${entry.also || ''} ${NL_TITLES[entry.title] || NL_TITLES[entry.title.replace(/ \(.*/, '')] || ''} ${NL_SEARCH.filter(([part]) => entry.title.includes(part)).map(([, more]) => more).join(' ')}`);
  const kind = entry.christmas || entry.group === 'Christmas songs' ? 'christmas xmas noel yilbasi weihnachten navidad kerst kerstmis kerstliedjes' : '';
  return { entry, joined: `${title} ${also}`.replaceAll(' ', ''), parts: [[title.split(' '), 1], [also.split(' '), 0.92], [`${by} ${more}`.split(' '), 0.7], [kind.split(' '), 0.5]] };
}

// The best matches first. Every word has to be found somewhere.
export function search(prepared, query) {
  const all = fold(query).split(' ').filter(Boolean), words = all.filter((w) => !EMPTY.has(w)), use = words.length ? words : all;
  if (!use.length) return [];
  const joined = all.join(''), found = [];
  for (const p of prepared) {
    let sum = 0, missing = 0;
    for (const w of use) {
      let best = 0;
      for (const [targets, weight] of p.parts) for (const t of targets) if (t) best = Math.max(best, wordScore(w, t) * weight);
      if (!best) missing++;
      sum += best;
    }
    let score = missing ? 0 : sum / use.length;
    if (joined.length >= 4 && p.joined.includes(joined)) score = Math.max(score, 0.8);
    if (score > 0.25) found.push({ entry: p.entry, score: score - p.parts[0][0].length * 0.004 + (p.entry.known || p.entry.group ? 0.05 : 0) });
  }
  return found.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title)).map((f) => f.entry);
}
