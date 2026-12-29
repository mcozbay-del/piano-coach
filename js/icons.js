// The signs of the app, drawn as lines so that they take the colour of the text around them.

const PATHS = {
  back: 'M15 5l-7 7 7 7', play: 'M8 5l11 7-11 7z', pause: 'M9 5v14M15 5v14', gear: 'M9.9 3.0L14.1 3.0L14.4 5.5L14.9 5.7L16.9 4.2L19.8 7.1L18.3 9.1L18.5 9.6L21.0 9.9L21.0 14.1L18.5 14.4L18.3 14.9L19.8 16.9L16.9 19.8L14.9 18.3L14.4 18.5L14.1 21.0L9.9 21.0L9.6 18.5L9.1 18.3L7.1 19.8L4.2 16.9L5.7 14.9L5.5 14.4L3.0 14.1L3.0 9.9L5.5 9.6L5.7 9.1L4.2 7.1L7.1 4.2L9.1 5.7L9.6 5.5ZM12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 0 0 0-5.6z', home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z',
  find: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20', add: 'M12 5v14M5 12h14', mine: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0a2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0a2.5 2.5 0 0 1 5 0z',
  mic: 'M12 4a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3', ear: 'M5 10v4h3l5 4V6l-5 4zM16.5 9a4 4 0 0 1 0 6',
  hand: 'M8 12V6.5a1.5 1.5 0 0 1 3 0V11V4.5a1.5 1.5 0 0 1 3 0V11V6.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-11 3l-2.5-4.5a1.5 1.5 0 0 1 2.5-1.5l2 2',
  clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM12 8v4l3 2', ok: 'M5 12.5l5 5L19 7', no: 'M6 6l12 12M18 6L6 18', ask: 'M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.1-1.5 2.3M12 18.5v.1', again: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5', more: 'M5 12v.1M12 12v.1M19 12v.1',
  cam: 'M4 8h4l1.5-2h5L16 8h4v11H4zM12 10.5a3 3 0 1 0 0 6a3 3 0 0 0 0-6z', pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', wave: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4', cable: 'M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4', phone: 'M7 3h10v18H7zM11 18h2',
  keys: 'M4 5h16v14H4zM9.3 5v14M14.7 5v14M8 5v8h2.6V5M13.4 5v8H16V5', notes: 'M3 6h18M3 10h18M3 14h18M3 18h18M14 5v11M14 16a2.5 2 0 1 1-5 0a2.5 2 0 0 1 5 0',
  skip: 'M6 5l9 7-9 7zM18 5v14', barback: 'M18 5l-9 7 9 7zM6 5v14', down: 'M5 9l7 7 7-7', next: 'M9 5l7 7-7 7', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
};
export const icon = (name, size = 24, width = 2.4) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${name === 'play' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"></path></svg>`;
// In the page itself: <i data-icon="mic"></i>
export function drawIcons(root) { root.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon, el.dataset.size || 24); }); }
