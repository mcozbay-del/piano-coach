// Draws a cover for every song from its name, so 535 songs get a picture without a single image file.
// cover(song) -> { svg, near } : svg fills its box; near is the dark colour for the strip under the title.
// The same song always gets the same cover. Decoration only: the svg is hidden from screen readers.

const PALETTES = {
  night: { sky: '#2B4A70', far: '#3B6A94', mid: '#5E97B8', near: '#18314B', light: '#F5E2AE' },
  pine: { sky: '#23625D', far: '#337F70', mid: '#66AB8E', near: '#123C3E', light: '#F6E7BC' },
  brick: { sky: '#A04A42', far: '#C2694F', mid: '#E39A6C', near: '#56262F', light: '#F9E1B8' },
  plum: { sky: '#5A4175', far: '#7E5C95', mid: '#B18AB8', near: '#33264E', light: '#F7D8BA' },
  ochre: { sky: '#B3742F', far: '#D09544', mid: '#EABD72', near: '#59361F', light: '#FCEFCD' },
  rose: { sky: '#9C4D66', far: '#C37283', mid: '#E4A5A2', near: '#552A41', light: '#FCE7D5' },
};
const NAMES = Object.keys(PALETTES);

const hash = (text) => { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
const dice = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const n = (v) => Math.round(v * 10) / 10;
const disc = (x, y, r, fill) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"></circle>`;
const shape = (d, fill) => `<path d="${d}" fill="${fill}"></path>`;
const box = (x, y, w, h, fill, r = 0) => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}"></rect>`;
const hill = (y, lift, fill, shift = 0) => shape(`M-20 ${n(y)}C${n(30 + shift)} ${n(y - lift)} ${n(70 + shift)} ${n(y - lift)} 110 ${n(y)}S${n(190 + shift)} ${n(y + lift * 0.6)} 220 ${n(y - lift * 0.3)}V200H-20Z`, fill);
const stars = (r, p, count) => Array.from({ length: count }, () => disc(r() * 200, 20 + r() * 80, 0.9 + r() * 1.3, p.light)).join('');

// The part that matters sits between y 50 and y 150, because wide boxes cut off the top and bottom.
const SCENES = {
  moon: (r, p) => { const x = 50 + r() * 100; return stars(r, p, 14) + disc(x, 80, 25, p.light) + disc(x + 11, 74, 22, p.sky) + hill(128, 26, p.far, r() * 30) + hill(144, 18, p.mid, -r() * 40) + hill(158, 12, p.near); },
  sea: (r, p) => { const x = 60 + r() * 80; let s = disc(x, 92, 33, p.light); for (let i = 0; i < 5; i++) { const y = 98 + i * 15, o = r() * 30; let d = `M${n(-40 + o)} ${y}`; for (let k = 0; k < 7; k++) d += 'q10 -9 20 0t20 0'; s += shape(`${d}V200H-40Z`, [p.mid, p.far, p.mid, p.far, p.near][i]); } return s; },
  pines: (r, p) => { const tree = (x, y, h, fill) => [0, 1, 2].map((i) => { const w = h * (0.2 + i * 0.1), t = y - h + i * h * 0.24; return shape(`M${n(x)} ${n(t)}L${n(x + w)} ${n(t + h * 0.42)}H${n(x - w)}Z`, fill); }).join(''); let s = stars(r, p, 26) + disc(150, 72, 15, p.light) + hill(136, 14, p.far); for (const x of [18, 58, 104, 178]) s += tree(x + r() * 12, 146, 50 + r() * 26, x % 4 ? p.mid : p.far); return s + hill(150, 8, p.light) + tree(82, 158, 66, p.near) + tree(140, 162, 52, p.near); },
  house: (r, p) => stars(r, p, 24) + disc(46, 74, 13, p.light) + hill(140, 16, p.far) + box(88, 104, 58, 46, p.near) + shape('M80 106L117 74L154 106Z', p.mid) + box(132, 76, 9, 20, p.mid) + box(98, 116, 14, 15, p.light, 2) + box(122, 116, 14, 15, p.light, 2) + hill(150, 6, p.light) ,
  star: (r, p) => { let s = '', turn = r() * 20; for (let i = 0; i < 12; i++) { const a = (turn + i * 30) * Math.PI / 180, b = a + 0.13, c = a - 0.13, R = i % 2 ? 92 : 130; s += shape(`M100 100L${n(100 + R * Math.cos(b))} ${n(100 + R * Math.sin(b))}L${n(100 + R * Math.cos(c))} ${n(100 + R * Math.sin(c))}Z`, i % 2 ? p.mid : p.far); } let d = ''; for (let i = 0; i < 10; i++) { const a = (i * 36 - 90) * Math.PI / 180, R = i % 2 ? 17 : 41; d += `${i ? 'L' : 'M'}${n(100 + R * Math.cos(a))} ${n(100 + R * Math.sin(a))}`; } return s + disc(100, 100, 50, p.near) + shape(`${d}Z`, p.light); },
  arches: (r, p) => { let s = disc(100, 78, 20, p.light); const arch = (x, y, w, fill) => shape(`M${n(x - w)} 200V${y}a${w} ${w} 0 0 1 ${w * 2} 0V200Z`, fill); for (const x of [10, 190]) s += arch(x, 88, 52, p.far) + arch(x, 94, 37, p.mid) + arch(x, 100, 22, p.near); return s + arch(100, 126, 40, p.far) + arch(100, 130, 28, p.mid) + arch(100, 134, 15, p.near); },
  sun: (r, p) => { let s = ''; for (let i = 0; i < 9; i++) { const a = Math.PI + (i + 0.15) * Math.PI / 9, b = a + Math.PI / 9 * 0.6; s += shape(`M100 138L${n(100 + 190 * Math.cos(a))} ${n(138 + 190 * Math.sin(a))}L${n(100 + 190 * Math.cos(b))} ${n(138 + 190 * Math.sin(b))}Z`, i % 2 ? p.far : p.mid); } return s + disc(100, 138, 47, p.light) + hill(142, 8, p.near, r() * 40); },
  petals: (r, p) => { const flower = (x, y, R, fill, eye) => { let s = ''; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + r(); s += disc(x + R * 0.62 * Math.cos(i * Math.PI / 3 + 0.4), y + R * 0.62 * Math.sin(i * Math.PI / 3 + 0.4), R * 0.44, fill); } return s + disc(x, y, R * 0.36, eye); }; return flower(52, 82, 40, p.mid, p.light) + flower(150, 74, 30, p.light, p.sky) + flower(112, 134, 44, p.far, p.light) + flower(28, 146, 26, p.light, p.far) + flower(182, 140, 30, p.mid, p.near); },
  tiles: (r, p) => { const c = [p.far, p.mid, p.near, p.light]; let s = ''; for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) { const X = x * 40, Y = y * 40, f = c[Math.floor(r() * 4)]; const k = Math.floor(r() * 5); s += [`M${X} ${Y}h40a40 40 0 0 1 -40 40Z`, `M${X + 40} ${Y}v40a40 40 0 0 1 -40 -40Z`, `M${X} ${Y + 40}v-40a40 40 0 0 1 40 40Z`, `M${X} ${Y + 20}a20 20 0 0 1 40 0a20 20 0 0 1 -40 0Z`, ''][k] ? shape([`M${X} ${Y}h40a40 40 0 0 1 -40 40Z`, `M${X + 40} ${Y}v40a40 40 0 0 1 -40 -40Z`, `M${X} ${Y + 40}v-40a40 40 0 0 1 40 40Z`, `M${X} ${Y + 20}a20 20 0 0 1 40 0a20 20 0 0 1 -40 0Z`][k], f) : ''; } return s; },
  keys: (r, p) => { let s = disc(100, 78, 34, p.light); const lit = Math.floor(r() * 3) + 2; for (let i = 0; i < 9; i++) s += box(i * 23 - 3, 104, 21, 110, i === lit || i === lit + 2 ? p.mid : p.light, 3); for (const i of [1, 2, 4, 5, 6, 8]) s += box(i * 23 - 11, 104, 14, 44, p.near, 2); return s; },
};

export function sceneOf(song) {
  const t = `${song.title} ${song.by} ${song.group || ''}`.toLowerCase(), pick = (list) => list[hash(song.id) % list.length];
  if (song.christmas || /christmas/.test(t)) return pick(['pines', 'house', 'star']);
  if (/satie/.test(t)) return 'arches';
  if (/nocturne|moon|lune|lullaby|night|berceuse/.test(t)) return 'moon';
  if (/étude|etude|exercise|warm-up|five keys/.test(t)) return 'keys';
  if (/march|sousa|joplin|rag/.test(t)) return 'sun';
  if (/bach|fugue|invention|scarlatti/.test(t)) return 'tiles';
  if (/waltz|valse|minuet|mazurka/.test(t)) return 'petals';
  return pick(['sea', 'petals', 'sun', 'moon', 'arches', 'tiles']);
}

// The songs on the first screens are chosen by hand, so that neighbours never look alike.
const CHOSEN = {
  gnossienne: ['arches', 'brick'], 'first-five': ['keys', 'plum'], wewish: ['pines', 'pine'], deck: ['house', 'ochre'], jingle: ['star', 'brick'], silent: ['house', 'night'],
  ode: ['sun', 'rose'], twinkle: ['moon', 'plum'], minuet: ['petals', 'pine'], elise: ['sea', 'night'], prelude: ['tiles', 'ochre'],
};

export function cover(song, { scene = CHOSEN[song.id]?.[0] || sceneOf(song), palette = CHOSEN[song.id]?.[1] || null } = {}) {
  const p = PALETTES[palette || NAMES[hash(`${song.id}*`) % NAMES.length]];
  return { near: p.near, svg: `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" style="display:block" aria-hidden="true"><rect width="200" height="200" fill="${p.sky}"></rect>${SCENES[scene](dice(hash(song.id)), p)}</svg>` };
}
