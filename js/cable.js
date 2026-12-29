// Drawings for the piano on the cable, by the designer. No words inside, so they fit every language.
import { icon } from './icons.js';

const box = (x, y, w, h, round, colour) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${round}" style="fill: var(--${colour})"/>`;
const cord = (d, colour, width, more = '') => `<path d="${d}" fill="none" style="stroke: var(--${colour})" stroke-width="${width}" stroke-linecap="round"${more}/>`;
// The square socket at the back of the piano, USB type B: two corners cut off at the top.
const socket = (x, y, z, lit) => `${box(x - z * 0.72, y - z * 0.72, z * 1.44, z * 1.44, z * 0.3, lit)}<path d="M${x - z * 0.42} ${y + z * 0.42}v${-z * 0.56}l${z * 0.22} ${-z * 0.26}h${z * 0.4}l${z * 0.22} ${z * 0.26}v${z * 0.56}z" style="fill: var(--ink)"/>`;
const round = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" style="fill: var(--piano)"/><circle cx="${x}" cy="${y}" r="${r * 0.55}" style="fill: var(--ink)"/>`;

// The back of the piano with its lit socket, and the cable up to the phone. found: the piano is there.
export function plugged(found = false) {
  const w = 402, h = 372, cx = w / 2, top = h - 104, sx = cx - 118, sy = top + 54, lit = found ? 'good' : 'main', way = `M${cx + 42} ${top - 40}v34c0 60 -22 60 -80 60H${sx + 20}`;
  const phone = found ? `<g transform="translate(${cx + 10} ${top - 156})" style="color: var(--ink)">${icon('ok', 64, 2.6)}</g>`
    : [0, 1, 2, 3].map((i) => box(cx + 2 + i * 21, top - 158, 18, 68, 4, 'text')).join('') + [0, 1].map((i) => box(cx + 16 + i * 21, top - 158, 11, 40, 3, 'ink')).join('');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${found ? 'The piano is connected to the phone' : 'The cable goes from the square socket at the back of the piano to the phone'}">
    ${box(-400, -400, w + 800, h + 400, 0, 'wall')}<circle cx="${cx}" cy="${top - 88}" r="150" style="fill: var(--wall-light)"/>${box(-400, top, w + 800, 104, 0, 'piano-edge')}${box(-400, top, w + 800, 10, 0, 'piano')}
    ${cord(way, 'ink', 17, ' opacity=".35"')}${cord(way, lit, 9)}${socket(sx, sy, 38, lit)}${box(sx + 26, sy - 14, 34, 28, 7, 'text')}${round(cx + 104, sy, 16)}${round(cx + 150, sy, 16)}
    ${box(cx - 16, top - 212, 116, 176, 20, 'ink')}${box(cx - 8, top - 204, 100, 160, 13, found ? 'good' : 'sound')}${box(cx + 29, top - 38, 26, 22, 6, 'text')}${phone}</svg>`;
}

const pic = (inner) => `<svg viewBox="0 0 108 84" width="108" height="84" aria-hidden="true">${box(0, 0, 108, 84, 0, 'back')}${inner}</svg>`;
const sign = (d, x, y, width) => `<path d="${d}" transform="translate(${x} ${y})" fill="none" style="stroke: var(--ink)" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const CABLE_PICTURES = {
  get: pic(`${box(30, 6, 48, 72, 10, 'line')}${box(37, 20, 34, 34, 9, 'main')}${sign('M12 4v11M7 10.5l5 5 5-5M5.5 20h13', 42, 25, 2.8)}${box(40, 62, 28, 6, 3, 'dim')}`),
  open: pic(`${box(8, 24, 92, 36, 18, 'main')}${sign('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3.4 3 3.4 15 0 18M12 3c-3.4 3-3.4 15 0 18', 17, 30, 2)}${box(49, 38.5, 38, 7, 3.5, 'ink')}`),
  cable: pic(`${box(0, 52, 108, 32, 0, 'line')}${cord('M78 44v8c0 16-6 16-18 16H36', 'main', 5)}${socket(26, 68, 15, 'main')}${box(62, 6, 32, 38, 7, 'text')}`),
};
