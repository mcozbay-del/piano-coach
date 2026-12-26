// The screen where a player compares the notes with the printed page, one bar
// at a time, and corrects what was read wrongly.

import { noteName, spellingOf, barStart } from './songs.js';
import { suggestFingers, tidy } from './score/song.js';
import { notesIn, barLength, usualLength, canLast, setBarLength, insertBar, removeBar, gaps, shift, addNote, TIMES, nextTime } from './score/fix.js';

const LENGTHS = [0.125, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const USUAL = [2, 3, 4]; // time signatures offered first
const HANDS = { R: 'right hand', L: 'left hand' };
export const beats = (v) => {
  const known = { 0.125: '⅛', 0.25: '¼', 0.333: '⅓', 0.5: '½', 0.667: '⅔', 0.75: '¾' }, whole = Math.floor(v + 0.001), part = known[Math.round((v - whole) * 1000) / 1000];
  const text = part ? `${whole || ''}${part}` : String(Math.round(v * 100) / 100);
  return `${text} ${v > 1 ? 'beats' : 'beat'}`;
};

// Counted the way a player counts: a bar starts at beat 1.
const beatName = (at) => beats(at + 1).replace(/ beats?$/, '');

export const unsureBars = (song) => song.sheet.flatMap((b, i) => (b.doubtful ? [i] : []));

// panel: where to draw. pages: drawings of the PDF, or null when the file is gone.
export function review(panel, song, pages, { style, play, onChange, onDone, again = null, bar: first = null }) {
  let bar = first ?? unsureBars(song)[0] ?? 0, chosen = null, drawing = 0, rare = false, adding = false, together = false, place = null, time = null;
  const name = (p) => noteName(p, style, spellingOf(song));
  const inBar = () => notesIn(song, bar);
  const picture = song.kind === 'picture', open = () => song.sheet.flatMap((b, i) => (b.same ? [] : [i])); // a picture is compared bar by bar
  panel.innerHTML = `
    <h2>Compare with the page</h2>
    <p id="rv-where"></p>
    <div class="sheet-view" id="rv-view"><canvas></canvas><div id="rv-marks"></div></div>
    <div class="actions tight"><button data-do="prev">‹ Bar before</button><button data-do="hear">Hear it</button><button data-do="next">Next bar ›</button></div>
    <div id="rv-note" class="field"></div>
    <div class="actions stay">${picture ? '<button class="main" data-do="same">Same as the page</button><button data-do="done">Finish later</button>' : '<button data-do="unsure"></button><button class="main" data-do="done">Done</button>'}</div>`;
  const $ = (s) => panel.querySelector(s), view = $('#rv-view'), canvas = view.querySelector('canvas'), marks = $('#rv-marks');

  function about(box) {
    const line = song.sheet.filter((b) => b.line === box.line).length, rest = open().length;
    return [
      box.lost && !inBar().length ? 'I lost this bar. Put its notes in, or play it from the page.' : box.doubtful ? 'I am not sure I read this one right.' : '',
      `Line ${box.line + 1}: ${line} ${line === 1 ? 'bar' : 'bars'}.`, rest ? `${rest} left to compare.` : 'All compared.',
    ].filter(Boolean).join(' ');
  }

  function describe() {
    const box = song.sheet[bar], notes = inBar(), left = unsureBars(song);
    $('#rv-where').textContent = `Bar ${bar + 1} of ${song.bars}. ${picture ? about(box) : box.doubtful ? 'I am not sure I read this one right.' : 'Blue is the right hand, orange the left.'}`;
    $('[data-do=prev]').disabled = bar === 0;
    $('[data-do=next]').disabled = bar === song.bars - 1;
    const jump = $('[data-do=unsure]');
    if (jump) {
      jump.hidden = !left.length;
      jump.textContent = box.doubtful ? 'This bar is right' : `Next unsure bar (${left.length})`;
    } else $('[data-do=same]').textContent = box.same && !open().length ? 'Done' : 'Same as the page';
    const area = $('#rv-note');
    view.classList.toggle('adding', adding);
    if (time) {
      area.innerHTML = `<div class="label">Time signature</div>${rare ? `<div class="steppers"><div class="stepper"><button data-do="less" aria-label="Fewer beats">−</button><output>${TIMES[time]}</output><button data-do="more" aria-label="More beats">+</button></div></div>`
        : `<div class="seg">${USUAL.map((t) => `<button data-do="usual" data-beats="${t}" aria-pressed="${t === time}">${TIMES[t]}</button>`).join('')}<button data-do="rare">Other</button></div>`}
        <p class="note">I read the page again with it.${song.touched ? ' Your corrections to this song are lost.' : ''}</p>
        <div class="actions tight"><button data-do="stop">Cancel</button>${bar ? '<button data-do="from">From this bar</button>' : ''}<button data-do="whole">Whole song</button></div>`;
      return;
    }
    if (adding) { area.innerHTML = '<p class="note">Tap the page where the missing note is printed.</p><div class="actions tight"><button data-do="stop">Cancel</button></div>'; return; }
    if (!chosen) {
      const usual = usualLength(song, bar), mine = barLength(song, bar), holes = box.rests || box.doubtful ? gaps(song, bar) : [];
      const facts = holes.map((g) => `${g.hand === 'R' ? 'Right' : 'Left'} hand: ${beats(g.length)} empty from beat ${beatName(g.at)}.`);
      if (Math.abs(usual - mine) > 0.01) facts.unshift(`This bar lasts ${beats(mine)}, the bars around it ${beats(usual)}.`);
      area.innerHTML = `<p class="note">${notes.length ? 'If a note is wrong, tap it to correct it.' : 'I found no notes in this bar.'}</p>
        ${facts.length ? `<ul class="facts small">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''}
        <div class="actions tight"><button data-do="add">Add a note</button>${Math.abs(usual - mine) > 0.01 && canLast(song, bar, usual) ? `<button data-do="length">Make it ${beats(usual)}</button>` : ''}${again ? '<button data-do="time">Time signature</button>' : ''}${picture ? `<button data-do="insert">A bar is missing after this</button>${notes.length ? '' : '<button data-do="drop">Remove this bar</button>'}` : ''}</div>`;
      return;
    }
    area.innerHTML = `<div class="label">${name(chosen.pitch)}, ${HANDS[chosen.hand]}, ${chosen.grace ? 'a quick grace note' : `from beat ${beatName(chosen.start - barStart(song, bar))}, ${beats(chosen.dur)}`}</div>
      <div class="fixes"><button data-do="down">Lower</button><button data-do="up">Higher</button><button data-do="earlier">Earlier</button><button data-do="later">Later</button>
      ${chosen.grace ? '' : '<button data-do="shorter">Shorter</button><button data-do="longer">Longer</button>'}<button data-do="hand">Other hand</button><button data-do="remove">Remove</button></div>
      <label class="check"><input type="checkbox" data-do="together"${together ? ' checked' : ''}> Earlier and Later also move the notes after it</label>`;
  }

  async function draw() {
    const mine = ++drawing, box = song.sheet[bar], notes = inBar().filter((n) => n.page === box.page);
    describe();
    const sheet = pages && await pages.page(box.page).catch(() => null);
    if (mine !== drawing || !panel.contains(view)) return;
    view.hidden = !sheet;
    if (!sheet) return;
    const pad = 8, x0 = box.x0 - pad, x1 = box.x1 + pad;
    const y0 = Math.min(box.y0, ...notes.map((n) => n.y - 12)) - 6, y1 = Math.max(box.y1, ...notes.map((n) => n.y + 12)) + 6;
    // A narrow bar is not blown up beyond a comfortable size.
    const room = view.clientWidth, zoom = Math.min(room / (x1 - x0), 3.2, (innerHeight * 0.42) / (y1 - y0)), s = pages.scale;
    const w = (x1 - x0) * zoom, h = (y1 - y0) * zoom, d = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    for (const el of [canvas, marks]) { el.style.width = `${w}px`; el.style.height = `${h}px`; }
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(sheet, x0 * s, y0 * s, (x1 - x0) * s, (y1 - y0) * s, 0, 0, canvas.width, canvas.height);
    place = (x, y) => ({ x: x0 + x / zoom, y: y0 + y / zoom });
    const size = Math.max(9, Math.min(13, zoom * 4.6));
    marks.replaceChildren(...notes.map((n) => {
      const tag = document.createElement('button');
      tag.className = `mark ${n.hand}${n === chosen ? ' on' : ''}`;
      tag.textContent = name(n.pitch);
      tag.setAttribute('aria-label', `${name(n.pitch)}, ${HANDS[n.hand]}`);
      Object.assign(tag.style, { left: `${(n.x - x0) * zoom}px`, top: `${(n.y - y0) * zoom}px`, fontSize: `${size}px` });
      tag.note = n;
      return tag;
    }));
  }

  function changed() {
    song.touched = true;
    song.notes = tidy(song.notes);
    song.hasLeft = song.notes.some((n) => n.hand === 'L');
    suggestFingers(song.notes);
    if (!song.notes.includes(chosen)) chosen = null;
    onChange();
    draw();
  }
  const go = (to) => { bar = Math.max(0, Math.min(song.bars - 1, to)); chosen = null; adding = false; time = null; draw(); };
  const add = (spot) => { adding = false; chosen = addNote(song, bar, spot); play([chosen], chosen.start); changed(); };

  // Fingers are wider than notes: take the note nearest to the touch.
  marks.onclick = (e) => {
    const at = marks.getBoundingClientRect();
    if (adding) { add(place(e.clientX - at.x, e.clientY - at.y)); return; }
    const near = [...marks.children].map((m) => {
      const r = m.getBoundingClientRect();
      return { m, d: Math.hypot(r.x + r.width / 2 - (e.clientX || r.x), r.y + r.height / 2 - (e.clientY || r.y)) };
    }).sort((a, b) => a.d - b.d)[0];
    const hit = e.detail === 0 ? e.target.note : at.width && near?.d < 44 ? near.m.note : null;
    chosen = hit === chosen ? null : hit;
    if (chosen) play([chosen], chosen.start);
    draw();
  };
  panel.onclick = (e) => {
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (!what) return;
    if (what === 'prev') go(bar - 1);
    if (what === 'next') go(bar + 1);
    if (what === 'hear') play(inBar(), barStart(song, bar));
    if (what === 'done') onDone();
    if (what === 'add') { if (view.hidden) add(null); else { adding = true; describe(); } }
    if (what === 'stop') { adding = false; time = null; describe(); }
    if (what === 'time') { time = nextTime(song.times?.findLast(([b]) => b <= bar)?.[1] ?? song.beatsPerBar, 0); rare = !USUAL.includes(time); describe(); }
    if (what === 'usual') { time = Number(e.target.closest('[data-beats]').dataset.beats); describe(); }
    if (what === 'rare') { rare = true; describe(); }
    if (what === 'less' || what === 'more') { time = nextTime(time, what === 'more' ? 1 : -1); describe(); }
    if (what === 'whole' || what === 'from') {
      const times = what === 'whole' ? [[0, time]] : [...(song.times || []).filter(([b]) => b < bar), [bar, time]];
      time = null;
      again(times).then(() => { bar = Math.min(bar, song.bars - 1); chosen = null; draw(); });
    }
    if (what === 'same') {
      const box = song.sheet[bar];
      if (box.same && !open().length) { onDone(); return; }
      box.same = true; box.doubtful = false;
      onChange();
      const rest = open();
      if (!rest.length) { chosen = null; describe(); return; }
      go(rest.find((b) => b > bar) ?? rest[0]);
      if (inBar().length) play(inBar(), barStart(song, bar));
    }
    if (what === 'insert') { insertBar(song, bar); bar++; changed(); }
    if (what === 'drop' && removeBar(song, bar)) { bar = Math.min(bar, song.bars - 1); changed(); }
    if (what === 'length') { setBarLength(song, bar, usualLength(song, bar)); changed(); }
    if (what === 'together') together = e.target.checked;
    if (what === 'unsure') {
      if (song.sheet[bar].doubtful) { song.sheet[bar].doubtful = false; onChange(); }
      const left = unsureBars(song);
      if (left.length) go(left.find((b) => b > bar) ?? left[0]); else describe();
    }
    if (!chosen) return;
    if (what === 'down' || what === 'up') {
      chosen.pitch = Math.max(21, Math.min(108, chosen.pitch + (what === 'up' ? 1 : -1)));
      delete chosen.written;
      play([chosen], chosen.start); changed();
    }
    if (what === 'shorter' || what === 'longer') {
      const next = what === 'longer' ? LENGTHS.find((l) => l > chosen.dur + 0.01) : LENGTHS.findLast((l) => l < chosen.dur - 0.01);
      if (next) { chosen.dur = Math.round(next * 1000) / 1000; changed(); }
    }
    if (what === 'earlier' || what === 'later') { if (shift(song, chosen, what === 'later', together)) changed(); }
    if (what === 'hand') { chosen.hand = chosen.hand === 'R' ? 'L' : 'R'; changed(); }
    if (what === 'remove') { song.notes = song.notes.filter((n) => n !== chosen); changed(); }
  };
  draw();
}
