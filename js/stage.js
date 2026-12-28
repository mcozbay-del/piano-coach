// Draws the falling notes and the keyboard, and turns touches into keys.

import { say as translate } from './words.js';
import { barStart, isBlack, noteName, spellingOf } from './songs.js';

// The colours and the font come from css/app.css, so that one place sets the whole look.
const FROM = {
  R: 'right', L: 'left', good: 'good', bad: 'bad', unsure: 'unsure', back: 'back', lane: 'lane', line: 'grid', text: 'text', main: 'main', dim: 'bar-name', ink: 'ink',
  white: 'key-white', black: 'key-black', whiteDown: 'key-white-down', blackDown: 'key-black-down', edge: 'key-edge', keyName: 'key-name', keyNameC: 'key-name-c',
};
// The sheet has paper of its own, light under dark notes.
const PAPER_FROM = { paper: 'sheet', next: 'sheet-next', line: 'sheet-line', ledger: 'sheet-ledger', ink: 'sheet-ink', dim: 'sheet-dim', now: 'sheet-now', good: 'sheet-good', bad: 'sheet-bad', unsure: 'sheet-unsure' };
const COLORS = {}, PAPER = { font: 'Piano Coach Notes' };
let FONT = 'system-ui, sans-serif';
function readLook() {
  const look = getComputedStyle(document.documentElement);
  for (const [name, variable] of Object.entries(FROM)) COLORS[name] = look.getPropertyValue(`--${variable}`).trim();
  for (const [name, variable] of Object.entries(PAPER_FROM)) PAPER[name] = look.getPropertyValue(`--${variable}`).trim();
  FONT = PAPER.words = look.getPropertyValue('--font').trim() || FONT;
}

const NARROW = 30; // white keys thinner than this have no room for a name of their own

export class Stage {
  constructor(canvas, input) {
    readLook();
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.input = input;
    this.names = 'letters';
    this.flashes = [];
    this.down = new Map(); // pitch -> 'plain' | 'good' | 'bad'
    this.touches = new Map();
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.setRange(60, 76);
    this.view = 0;
    this.looking = this.held = null; // a beat: the paper stands still there after the song, and a finger moves it
    this.paper = null; // the sheet of music, in place of the falling notes: see setPaper
    this.wrong = []; // keys pressed that the song doesn't have here, for the sheet
    this.lit = new Map();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    canvas.addEventListener('pointerdown', (e) => this.touch(e, true));
    canvas.addEventListener('pointermove', (e) => { if (this.held != null || this.touches.has(e.pointerId)) this.touch(e, true); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(t, (e) => this.touch(e, false));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setSong(session) {
    this.session = session;
    this.spelling = spellingOf(session.song);
    this.view = session.pos;
    this.looking = this.held = null;
    this.flashes = [];
    this.down.clear();
    const notes = session.mode === 'listen' ? session.others : session.steps.flatMap((s) => s.notes);
    const pitches = notes.map((n) => n.pitch);
    this.setRange(Math.min(...pitches), Math.max(...pitches));
  }

  // sheet: what engrave() in js/sheet.js made of this session's song. keys: the keyboard stays below, for playing on the phone.
  setPaper(sheet, draw = null, keys = false) {
    this.paper = sheet ? { sheet, ...draw, keys, own: new Set([...this.session.steps.flatMap((s) => s.notes), ...this.session.graces]) } : null;
    this.wrong = [];
    this.moment = null;
    this.layout();
  }

  // Shows at least two octaves, starting on a C or F so that the pattern of
  // black keys looks like a piano the player can recognise.
  setRange(low, high) {
    let from = low, to = high;
    while (![0, 5].includes(from % 12)) from--;
    while (![4, 11].includes(to % 12)) to++;
    const whites = () => { let n = 0; for (let p = from; p <= to; p++) if (!isBlack(p)) n++; return n; };
    while (whites() < 10) { to++; while (![4, 11].includes(to % 12)) to++; }
    this.low = from; this.high = to;
    this.layout();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * d);
    this.canvas.height = Math.round(r.height * d);
    this.g.setTransform(d, 0, 0, d, 0, 0);
    this.layout();
  }

  layout() {
    if (!this.w) return;
    this.keys = new Map();
    const whites = [];
    for (let p = this.low; p <= this.high; p++) if (!isBlack(p)) whites.push(p);
    const w = this.w / whites.length;
    this.whiteWidth = w;
    if (this.paper) this.keyHeight = this.paper.keys ? Math.min(110, this.h * 0.36) : 0;
    else this.keyHeight = Math.min(this.h * 0.36, Math.max(96, Math.min(190, w * 4.6)));
    this.top = this.h - this.keyHeight;
    whites.forEach((p, i) => this.keys.set(p, { x: i * w, w, black: false }));
    for (let p = this.low; p <= this.high; p++) {
      if (!isBlack(p)) continue;
      const left = this.keys.get(p - 1);
      if (left) this.keys.set(p, { x: left.x + w - w * 0.31, w: w * 0.62, black: true });
    }
  }

  keyAt(x, y) {
    if (y < this.top) return null;
    const inBlack = y < this.top + this.keyHeight * 0.62;
    let white = null;
    for (const [p, k] of this.keys) {
      if (x < k.x || x >= k.x + k.w) continue;
      if (k.black) { if (inBlack) return p; } else white = p;
    }
    return white;
  }

  touch(e, isDown) {
    if (this.session?.mode === 'listen') return; // the app plays: a tap stops it and starts it again
    if (this.paper && this.looking != null) {
      if (!isDown) { this.held = null; return; }
      const { xAt, sheet } = this.paper, wide = (xAt(sheet, this.looking + 0.5) - xAt(sheet, this.looking - 0.5)) * this.space;
      if (this.held != null) this.looking = Math.max(this.session.steps[0]?.start ?? 0, Math.min(this.session.steps.at(-1)?.start ?? 0, this.looking - (e.clientX - this.held) / Math.max(12, wide)));
      this.held = e.clientX;
      return;
    }
    const r = this.canvas.getBoundingClientRect();
    const was = this.touches.get(e.pointerId);
    const now = isDown ? this.keyAt(e.clientX - r.left, e.clientY - r.top) : null;
    if (was === now) return;
    if (was != null) this.input.screenOff(was);
    if (now != null) { this.touches.set(e.pointerId, now); this.input.screenOn(now); }
    else this.touches.delete(e.pointerId);
  }

  press(pitch, look = 'plain') { this.down.set(pitch, look); }
  lift(pitch) { this.down.delete(pitch); }
  flash(pitch, look, ms = 700) { this.flashes.push({ pitch, look, from: performance.now(), ms }); }

  draw(dt) {
    const { g, w, h, top, session } = this;
    if (!w || !h) return;
    const now = performance.now();
    this.flashes = this.flashes.filter((f) => now - f.from < f.ms);
    if (this.paper) { this.drawPaper(now); return; }
    g.fillStyle = COLORS.back;
    g.fillRect(0, 0, w, h);
    // Guide lines at every C and F, to match the gaps between black keys.
    for (const [p, k] of this.keys) {
      if (k.black) { g.fillStyle = COLORS.lane; g.fillRect(k.x, 0, k.w, top); }
      if (p % 12 === 0) { g.fillStyle = COLORS.line; g.fillRect(k.x - 0.5, 0, 1, top); }
    }
    if (session) {
      // Glide instead of jumping when the player is ahead of the song.
      const gap = session.pos - this.view;
      this.view = gap < -0.5 || gap > 6 ? session.pos : this.view + gap * Math.min(1, dt * 18);
      this.lit = this.keysToPress();
      this.drawColumns();
      this.drawNotes(now);
    }
    this.drawKeys(now);
  }

  drawPaper(now) {
    const { session, paper, top, w } = this, waits = session.mode === 'wait', step = session.current();
    // Waiting, the paper stands still and glides to the next notes once these are right.
    const to = this.looking ?? (waits ? step?.start ?? session.steps.at(-1)?.start ?? 0 : session.pos);
    if (!this.moment || (this.looking == null && !waits) || (this.still.matches && this.looking != null) || Math.abs(to - this.moment.to) > 12) this.moment = { from: to, to, at: now };
    // Right: its sign stays at the line for a moment, unless the player is already further on.
    else if (to !== this.moment.to) this.moment = { from: this.beat, to, at: this.looking != null || now < this.moment.at ? now : now + 300 };
    const t = Math.max(0, Math.min(1, (now - this.moment.at) / 250));
    this.beat = this.moment.from + (this.moment.to - this.moment.from) * t * t * (3 - 2 * t);
    if (this.held != null) this.beat = to;
    this.wrong = this.wrong.filter((k) => (waits ? k.step === step : now - k.at < 1200));
    const rows = w < top && top > 400 ? 2 : 1, inset = parseFloat(getComputedStyle(this.canvas).paddingLeft) || 0;
    if (this.still.matches && t > 0) this.beat = to;
    this.space = paper.sizeAt(paper.sheet, top / rows, 12, this.beat);
    paper.drawSheet(this.g, paper.sheet, { x: 0, y: 0, w, h: top }, { size: this.space, beat: this.beat, look: (n) => this.lookOf(n), wrong: this.wrong, inset, rows, at: w < top ? 0.42 : 0.34, colors: PAPER });
    if (paper.keys) { this.lit = new Map(); this.drawKeys(now); }
  }

  // The staff where a player looks for a key: the one it lies closest to, or in between the hand that was asked.
  staffFor(pitch, asked) {
    const { hands, bars } = this.paper.sheet, bar = bars.findLast((b) => b.start <= this.beat + 0.02) || bars[0];
    if (hands.length < 2) return hands[0];
    const [r, l] = ['R', 'L'].map((h) => Math.abs(pitch - (bar.clef[h] === 'G' ? 71 : 50)));
    return Math.abs(r - l) < 4 && asked ? asked : r <= l ? 'R' : 'L';
  }

  // What became of a note, for the sheet. A skipped note was not played, so it is neither right nor wrong.
  lookOf(note) {
    const { session, paper } = this;
    if (session.mode === 'listen') return '';
    if (!paper.own.has(note)) return 'dim';
    const mark = session.state.get(note);
    if (!mark) return session.mode === 'wait' && session.current()?.notes.includes(note) && session.current().held.has(note.pitch) ? 'good' : '';
    if (mark.unchecked || mark.skipped) return 'open';
    return mark.status === 'hit' ? 'good' : 'bad';
  }

  // The keys to press now, with the note each belongs to.
  keysToPress() {
    const { session } = this;
    const lit = new Map();
    if (!session.finished) {
      if (session.mode === 'wait') {
        for (const n of session.current()?.notes ?? []) lit.set(n.pitch, n);
      } else {
        const pool = session.mode === 'listen' ? session.others : session.steps.flatMap((s) => s.notes);
        for (const n of pool) {
          const until = session.mode === 'listen' ? n.start + n.dur * 0.9 : n.start + 0.15;
          const lead = session.mode === 'listen' ? 0 : 0.45 * session.beatsPerSecond;
          if (session.pos >= n.start - lead && session.pos < until && session.state.get(n)?.status !== 'hit') lit.set(n.pitch, n);
        }
      }
    }
    return lit;
  }

  // A faint column leads the eye from the note to its key.
  drawColumns() {
    const { g, top } = this;
    g.globalAlpha = 0.14;
    for (const [p, n] of this.lit) { const k = this.keys.get(p); if (k) { g.fillStyle = COLORS[n.hand]; g.fillRect(k.x, 0, k.w, top); } }
    g.globalAlpha = 1;
  }

  drawNotes() {
    const { g, w, top, session } = this;
    const beats = Math.max(3, Math.min(5, (session.song.bpm * session.speed * 3.6) / 60)); // stays put when the song changes its speed
    const scale = top / beats;
    const y = (beat) => top - (beat - this.view) * scale;
    g.textAlign = 'left'; g.textBaseline = 'bottom';
    g.font = `600 12px ${FONT}`;
    for (let bar = session.from; bar <= session.to; bar++) {
      const at = y(barStart(session.song, bar));
      if (at < 0 || at > top) continue;
      g.fillStyle = COLORS.line; g.fillRect(0, at, w, 1);
      if (bar < session.to) { g.fillStyle = COLORS.dim; g.fillText(translate(`Bar ${bar + 1}${session.song.sheet?.[bar]?.doubtful ? ', not sure' : ''}`), 6, at - 3); }
    }
    const wanted = new Set(session.mode === 'wait' ? session.current()?.notes : []);
    const mine = session.steps.flatMap((s) => s.notes);
    const all = [...session.graces.map((n) => [n, true]), ...session.others.map((n) => [n, false]), ...mine.map((n) => [n, true])];
    const named = new Map(); // key -> the upper edge of the last name on it
    for (const [n, own] of all) {
      const key = this.keys.get(n.pitch);
      const bottom = y(n.start), height = n.grace ? 15 : Math.max(20, n.dur * scale - 4);
      if (!key || bottom < 0 || bottom - height > top) continue;
      const st = session.state.get(n);
      const main = own || session.mode === 'listen';
      const missed = st?.status === 'missed', open = !missed && st?.unchecked, hit = !missed && !open && st?.status === 'hit';
      const color = missed ? COLORS.bad : hit ? COLORS.good : COLORS[n.hand];
      const thinNote = key.w - 3 < 16; // too thin for a white border: here the coming notes are dimmed instead
      const thin = n.grace ? key.w * 0.18 : 0;
      const x = key.x + 1.5 + thin, width = key.w - 3 - thin * 2, y0 = bottom - height;
      g.save();
      g.beginPath(); g.rect(0, 0, w, top); g.clip();
      g.globalAlpha = main ? (hit ? 0.55 : wanted.has(n) || missed || open || !wanted.size ? 1 : thinNote ? 0.6 : 0.85) : 0.22;
      // Right hand round, left hand square with a dark line on top, so the hands differ without colour.
      g.beginPath(); g.roundRect(x, y0, width, height, n.hand === 'L' ? Math.min(3, width / 4) : Math.min(16, width / 2, height / 2));
      if (open) { g.strokeStyle = COLORS.unsure; g.lineWidth = 2; g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]); } else {
        g.fillStyle = color; g.fill();
        if (wanted.has(n) && !thinNote) { g.strokeStyle = COLORS.text; g.lineWidth = 3; g.stroke(); }
        if (n.hand === 'L' && !n.grace && height > 14) { const before = g.globalAlpha; g.globalAlpha = before * 0.6; g.fillStyle = COLORS.ink; g.beginPath(); g.roundRect(x + width * 0.15, y0 + 5, width * 0.7, 3, 1.5); g.fill(); g.globalAlpha = before; }
      }
      if (main && !n.grace) {
        g.fillStyle = open ? COLORS.unsure : COLORS.ink; g.textAlign = 'center'; g.textBaseline = 'bottom';
        const size = Math.min(20, Math.max(12, key.w * 0.55)), base = bottom - Math.max(0, Math.min(n.hand === 'R' && width > 12 ? 5 : 3, (height - size) / 2)), low = Math.min(base, top - 5), mark = missed ? '✕' : open ? '?' : hit ? '✓' : '';
        const name = this.names === 'off' ? '' : noteName(n.pitch, this.names, this.spelling), beside = mine.filter((m) => m !== n && Math.abs(m.start - n.start) < 0.3).map((m) => m.pitch);
        g.font = `800 ${size}px ${FONT}`;
        // The sign stays above the keyboard as long as any of the note shows. Where the note is too low for it, it takes the note's colour.
        if (mark) { if (low - size < y0) { g.globalAlpha = 1; if (!open) g.fillStyle = color; } g.fillText(mark, x + width / 2, low); }
        else {
          // The name first, the finger above it when there is room. Without room for a name, the finger alone.
          if (!hit) g.globalAlpha = Math.max(0.9, g.globalAlpha);
          const free = !(base > named.get(n.pitch)); // the same key again so soon: one name is enough
          const used = name && height > 17 && free ? this.label(name, x + width / 2, base, width - 2, size, color, beside, 11) : 0, above = used ? base - used - 5 : base;
          if (used) named.set(n.pitch, base - used - 2);
          if (n.finger && free && (!used || above - size >= y0)) this.label(String(n.finger), x + width / 2, above, thinNote ? 1 : width - 1, size, color, beside);
        }
      }
      g.restore();
    }
  }

  fit(text, width, size) {
    const actual = this.g.measureText(text).width;
    if (actual > width) this.g.font = `700 ${Math.max(8, (size * width) / actual)}px ${FONT}`;
  }

  // A name that would be too small inside its narrow bar or key gets a label of its own, as wide as its neighbours allow.
  // least: below this size nothing is drawn, and the answer is 0.
  label(text, x, base, room, size, color, beside, least = 8) {
    const { g } = this, big = 15;
    g.font = `700 ${size}px ${FONT}`;
    if (!text || size * Math.min(1, room / g.measureText(text).width) >= 12) { this.fit(text, room, size); g.fillText(text, x, base); return size; }
    const near = beside.map((p) => this.keys.get(p)).filter(Boolean).map((k) => Math.abs(k.x + k.w / 2 - x)).filter((d) => d > 1);
    g.font = `700 ${big}px ${FONT}`;
    const full = g.measureText(text).width + 6, wide = Math.max(room, Math.min(full, ...near.map((d) => d - 1))), high = (big * wide) / full;
    if (Math.min(big, high) < least) return 0;
    const at = Math.max(wide / 2, Math.min(this.w - wide / 2, x));
    g.fillStyle = color;
    g.beginPath(); g.roundRect(at - wide / 2, base - big - 1, wide, big + 3, 4); g.fill();
    g.fillStyle = COLORS.ink;
    g.font = `700 ${Math.max(8, Math.min(big, high))}px ${FONT}`;
    g.fillText(text, at, base);
    return big;
  }

  drawKeys(now) {
    const { g, top, keyHeight } = this;
    const lit = this.lit;
    const tags = [], marks = []; // drawn after all keys, and the names of narrow keys after the white ones
    const wide = []; // names of the keys to press, drawn over their neighbours
    const paint = (p, k) => {
      const height = k.black ? keyHeight * 0.62 : keyHeight;
      const n = lit.get(p);
      const flash = this.flashes.findLast((f) => f.pitch === p);
      const look = flash?.look || this.down.get(p);
      let fill = k.black ? COLORS.black : COLORS.white;
      if (n) fill = COLORS[n.hand];
      if (look === 'plain' && !n) fill = k.black ? COLORS.blackDown : COLORS.whiteDown;
      if (look === 'good') fill = COLORS.good;
      if (look === 'bad') fill = COLORS.bad;
      const open = look === 'unsure';
      if (open) fill = k.black ? COLORS.black : COLORS.white; // never a filled colour: nobody knows
      g.fillStyle = fill;
      g.beginPath(); g.roundRect(k.x + 0.75, top, k.w - 1.5, height - 1, [0, 0, 6, 6]); g.fill();
      if (k.black) { g.strokeStyle = COLORS.edge; g.lineWidth = n || look ? 2.5 : 1; g.stroke(); }
      if (open) { g.save(); g.beginPath(); g.roundRect(k.x + 3, top + 3, k.w - 6, height - 7, 4); g.strokeStyle = k.black ? COLORS.unsure : COLORS.ink; g.lineWidth = 2; g.setLineDash([5, 4]); g.stroke(); g.restore(); }
      const cx = k.x + k.w / 2, base = top + height - 8;
      const size = Math.min(22, Math.max(12, k.w * 0.56)), narrow = this.whiteWidth < NARROW, low = keyHeight < 110;
      if (n && !look && !k.black) { g.strokeStyle = COLORS.ink; g.lineWidth = Math.min(4, Math.max(1.5, k.w * 0.11)); g.beginPath(); g.roundRect(k.x + g.lineWidth / 2, top + 1, k.w - g.lineWidth, height - 4, [0, 0, 6, 6]); g.stroke(); } // the hand colours alone are weak next to white
      g.textAlign = 'center'; g.textBaseline = 'bottom';
      const mark = { good: '✓', bad: '✕', unsure: '?' }[look] || '', on = open && k.black ? COLORS.unsure : COLORS.ink;
      if (mark || n) {
        const name = this.names === 'off' || narrow ? '' : noteName(p, this.names, this.spelling), second = mark || n?.finger;
        g.fillStyle = on; g.font = `800 ${size}px ${FONT}`;
        if (n && !look) wide.push([name, cx, base, k.w - 3, size, fill, [...lit.keys()].filter((q) => q !== p)]);
        else if (name) { this.fit(name, k.w - 3, size); g.fillText(name, cx, base); }
        if (second && !narrow && k.w >= 26) {
          // The same ring as in the card. It grows once when the key was right.
          const age = flash?.look === 'good' ? (now - flash.from) / 260 : 1, big = low ? 19 : Math.min(24, k.w * 0.72), full = big * 0.68, r = full * (age < 1 && !this.still.matches ? 1 + 0.35 * Math.sin(Math.PI * age) : 1), at = base - (name ? size : 0) - full - (low ? 1 : 5);
          g.fillStyle = COLORS.ink; g.beginPath(); g.arc(cx, at, r, 0, 7); g.fill();
          g.fillStyle = open ? COLORS.unsure : fill; g.textBaseline = 'middle'; g.font = `800 ${big}px ${FONT}`; g.fillText(second, cx, at + 1.5);
        } else if (narrow) { const text = second || (this.names === 'off' ? '' : noteName(p, this.names, this.spelling)); if (text) tags.push([text, cx, base + 3, fill, open]); } // wider than its key
        else if (second) { g.font = `800 ${size * 1.1}px ${FONT}`; g.fillText(second, cx, base - (name ? size + 5 : 0)); }
      } else if (!k.black && this.names !== 'off' && (p % 12 === 0 || !narrow) && !this.paper) {
        g.fillStyle = p % 12 === 0 ? COLORS.keyNameC : COLORS.keyName;
        const small = Math.min(14, Math.max(11, k.w * 0.5)), name = noteName(p, this.names, this.spelling);
        g.font = `700 ${small}px ${FONT}`; if (narrow) { if (g.measureText(name).width < k.w) marks.push([name, cx, base, g.font]); } else { this.fit(name, k.w - 3, small); g.fillText(name, cx, base); }
      }
      if (p === 60) { g.fillStyle = n || look ? COLORS.ink : COLORS.keyNameC; g.beginPath(); g.arc(cx, top + keyHeight * 0.68, 3.5, 0, 7); g.fill(); }
    };
    for (const [p, k] of this.keys) if (!k.black) paint(p, k);
    g.fillStyle = COLORS.keyNameC; g.textAlign = 'center'; g.textBaseline = 'bottom';
    for (const [text, x, base, font] of marks) { g.font = font; g.fillText(text, x, base); }
    for (const [p, k] of this.keys) if (k.black) paint(p, k);
    const placed = [];
    for (const [text, x, under, color, open] of tags.sort((a, b) => a[1] - b[1])) {
      g.font = `800 22px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'bottom';
      const width = g.measureText(text).width + 6, at = Math.max(width / 2, Math.min(this.w - width / 2, x));
      let base = under;
      while (placed.some((q) => Math.abs(q.at - at) < (q.width + width) / 2 + 1 && Math.abs(q.base - base) < 25)) base -= 25; // one above the other where keys are close
      placed.push({ at, width, base });
      g.fillStyle = open ? COLORS.ink : color; g.beginPath(); g.roundRect(at - width / 2, base - 24, width, 24, 5); g.fill();
      g.strokeStyle = COLORS.ink; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = open ? COLORS.unsure : COLORS.ink; g.fillText(text, at, base);
    }
    g.fillStyle = COLORS.ink; g.textAlign = 'center'; g.textBaseline = 'bottom';
    for (const l of wide) this.label(...l);
    g.fillStyle = COLORS.main; g.fillRect(0, top - 3, this.w, 3);
  }
}
