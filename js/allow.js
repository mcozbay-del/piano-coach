// Small pictures of the phone for the steps that give the microphone back. Grey is what stands around,
// cream is where to tap. They hold no words, so they fit every language.
const line = (x, y, w, h = 7, colour = 'dim') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" style="fill: var(--${colour})"/>`;
const pic = (inner) => `<svg viewBox="0 0 108 84" width="108" height="84" aria-hidden="true"><rect width="108" height="84" style="fill: var(--back)"/>${inner}</svg>`;
const box = (x, y, w, h, round, colour) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${round}" style="fill: var(--${colour})"/>`;
const drawn = (d, colour, width, more = '') => `<path d="${d}" fill="none" style="stroke: var(--${colour})" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
const mic = (x, y, size) => drawn('M12 4a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3', 'text', 2.4, ` transform="translate(${x} ${y}) scale(${size})"`);
const tick = (x, y, size) => drawn('M5 12.5l5 5L19 7', 'ink', 3.6, ` transform="translate(${x} ${y}) scale(${size})"`);

export const STEP_PICTURES = {
  // the bar with the address, its left button lit
  address: pic(`${line(16, 14, 60)}${line(16, 28, 44)}${box(8, 46, 92, 28, 14, 'line')}<circle cx="24" cy="60" r="16" fill="none" style="stroke: var(--main)" stroke-width="3" opacity=".45"/><circle cx="24" cy="60" r="11" style="fill: var(--main)"/><rect x="18.5" y="54" width="11" height="7" rx="2" fill="none" style="stroke: var(--ink)" stroke-width="2"/>${drawn('M18.5 65h11', 'ink', 2.4)}${line(46, 56.5, 38)}`),
  // the menu that opens, one line lit
  menu: pic(`${box(16, 8, 76, 68, 12, 'line')}${line(28, 18, 40)}${box(21, 32, 66, 20, 8, 'main')}${line(28, 38.5, 34, 7, 'ink')}<circle cx="77" cy="42" r="4.5" fill="none" style="stroke: var(--ink)" stroke-width="2.6"/>${line(28, 61, 46)}`),
  // the line of the microphone, switched to allowed
  allow: pic(`${box(8, 20, 92, 44, 12, 'line')}${mic(14, 28, 1.17)}${line(44, 38.5, 16)}${box(66, 29, 28, 26, 13, 'main')}${tick(69.5, 31.5, 0.88)}`),
  // the app is pushed up and away
  close: pic(`${box(33, 22, 42, 56, 9, 'line')}${mic(42, 38, 1)}${drawn('M54 32V7M45 15l9-9 9 9', 'main', 4.5)}`),
  // the question of the phone, the button for yes lit
  question: pic(`${box(14, 8, 80, 68, 14, 'line')}${mic(42, 10, 1)}${line(32, 38, 44, 6)}${box(21, 52, 29, 17, 8.5, 'dim')}${box(56, 52, 31, 17, 8.5, 'main')}${tick(63, 52, 0.7)}`),
};
