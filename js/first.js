// Drawings for the first time the microphone is set: the phone on the piano, and which key to press.
import { icon } from './icons.js';
import { isBlack } from './songs.js';

const box = (x, y, w, h, round, colour, more = '') => `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" rx="${round}" style="fill: var(--${colour})"${more}/>`;

// The phone leans on the piano, and the sound of the piano goes to it. heard: it got there.
// heard 'ask': the phone asks whether it may listen.
export function leaning(heard = false) {
  const ask = heard === 'ask';
  if (ask) heard = false;
  const w = 402, h = 372, top = h - 92, key = w / 14, cx = w / 2, colour = heard ? 'good' : 'main';
  const keys = Array.from({ length: 14 }, (_, i) => box(i * key + 1, top + 26, key - 2, 80, 5, 'key-white')).join('')
    + Array.from({ length: 14 }, (_, i) => ([0, 1, 3, 4, 5].includes(i % 7) ? box((i + 1) * key - key * 0.31, top + 26, key * 0.62, 40, 4, 'key-black') : '')).join('');
  const waves = [-1, 1].map((side) => [38, 62, 86].map((r, i) => {
    const x = cx + side * 155, y = top - 14, at = (d) => `${(x + r * Math.cos((d * Math.PI) / 180)).toFixed(1)} ${(y + r * Math.sin((d * Math.PI) / 180)).toFixed(1)}`;
    return `<path d="M${at(side < 0 ? -80 : 190)}A${r} ${r} 0 0 1 ${at(side < 0 ? -10 : 260)}" fill="none" style="stroke: var(--${colour})" stroke-width="7" stroke-linecap="round" opacity="${1 - i * 0.25}"/>`;
  }).join('')).join('');
  const round = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" style="fill: var(--${fill})"/>`;
  const speakers = [cx - 155, cx + 155].map((x) => round(x, top - 14, 26, 'piano-edge') + round(x, top - 14, 15, 'sound') + round(x, top - 14, 5, 'piano-edge')).join('');
  return `<svg class="leaning" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${ask ? 'The phone asks for the microphone' : heard ? 'The phone hears the piano' : 'The phone leans on the piano and hears it'}">
    ${box(-400, -400, w + 800, h + 400, 0, 'wall')}${round(cx, top - 100, 150, 'wall-light')}${box(-400, top - 50, w + 800, 80, 0, 'piano')}${box(-400, top + 14, w + 800, 14, 0, 'piano-edge')}${speakers}${ask ? '' : waves}
    ${box(cx - 54, top - 208, 108, 212, 20, 'ink')}${box(cx - 46, top - 200, 92, 196, 13, ask ? 'sound' : colour)}
    ${ask ? `${box(cx - 39, top - 158, 78, 104, 14, 'ink')}<g transform="translate(${cx - 20} ${top - 152})" style="color: var(--text)">${icon('mic', 40, 2.2)}</g>${box(cx - 26, top - 108, 52, 6, 3, 'dim')}${box(cx - 31, top - 90, 62, 26, 13, 'main')}<g transform="translate(${cx - 11} ${top - 88})" style="color: var(--ink)">${icon('ok', 22, 3.4)}</g>`
    : `<g transform="translate(${cx - 32} ${top - 134})" style="color: var(--ink)">${icon(heard ? 'ok' : 'mic', 64, 2)}</g>`}
    ${box(cx - 74, top + 2, 148, 12, 6, 'piano-edge')}${keys}</svg>`;
}

// The whole piano small, so that the key can be found on the real one. lit: the key to press, or null.
export function wholePiano(lit) {
  const k = 370 / 52, from = lit - (lit % 12), whites = [], blacks = [];
  for (let p = 21; p <= 108; p++) {
    if (isBlack(p)) blacks.push(box(whites.length * k - k * 0.3, 0, k * 0.6, 20, 0, 'ink'));
    else whites.push(box(whites.length * k + 0.5, 0, k - 1, 34, 1.5, p === lit ? 'main' : lit && p >= from && p < from + 12 ? 'text' : 'key-far'));
  }
  return `<svg viewBox="0 0 370 34" aria-hidden="true">${whites.join('')}${blacks.join('')}</svg>`;
}

// The octave around that key, large and with names.
export function nearKeys(lit, name) {
  const w = 370, h = 220, k = w / 7, low = lit ? lit - (lit % 12) : 60;
  const whites = [0, 2, 4, 5, 7, 9, 11].map((p, i) => {
    const on = low + p === lit;
    return `${box(i * k + 1.5, 0, k - 3, h, 9, on ? 'main' : 'key-grey')}<text x="${((i + 0.5) * k).toFixed(1)}" y="${h - 18}" text-anchor="middle"${on ? ' class="on"' : ''} data-as-is>${name(low + p)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" ${lit ? `role="img" aria-label="Play ${name(lit)}"` : 'aria-hidden="true"'}>${whites}${[1, 2, 4, 5, 6].map((i) => box(i * k - k * 0.31, 0, k * 0.62, h * 0.56, 6, 'ink')).join('')}</svg>`;
}

// heard: true or false for each key so far.
export function rings(heard, all, waiting = true) {
  return `<div class="rings" role="img" aria-label="Heard: ${heard.filter(Boolean).length} of ${all}">${Array.from({ length: all }, (_, i) => `<span class="${heard[i] ? 'on' : waiting && i === heard.length ? 'now' : ''}">${heard[i] ? icon('ok', 26, 3.4) : ''}</span>`).join('')}</div>`;
}
