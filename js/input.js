// Everything that can tell the app which key was played comes through here:
// MIDI (cable or Bluetooth), the microphone, and the keys on the screen.
//
// Listeners get:
//   { type: 'on',  pitch, lag, sure, chords, source }
//   { type: 'off', pitch, source }
//   { type: 'status' }   when the active source changed
//   { type: 'lost', device, source }

import { PitchTracker } from './pitch.js';

const MIC_DELAY = 0.03; // typical time from air to page, in seconds

export class Input {
  constructor(sound) {
    this.sound = sound;
    this.listeners = new Set();
    this.source = 'screen'; // 'midi' | 'mic' | 'screen'
    this.midi = null;
    this.device = ''; // the name of the piano, '' while there is none
    this.known = ''; // the name of a port that was seen to go with the cable, see bindMidi
    this.portId = undefined;
    this.held = new Map(); // key -> the port it came from, and when
    this.mic = null; // the open microphone: stream, track and the nodes behind it
    this.hadMic = false;
    this.doubt = false; // another app was in front, so the microphone has to prove itself
    this.blockAt = 0; // when sound last came in
    this.soundAt = 0; // the same, but more than plain zeros
    this.recording = null;
    this.level = 0;
    this.peak = 0; // the highest sample since startMic, before anything is done to it
    this.lastHeard = performance.now();
    this.care = 1; // see tune.js
    this.recording = null;
    this.muted = false; // true while the app itself is playing
  }

  listen(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  send(event) { for (const fn of [...this.listeners]) fn(event); }
  get hasMidi() { return typeof navigator.requestMIDIAccess === 'function'; }

  use(source) {
    if (source !== 'mic') this.stopMic();
    if (this.source === source) return;
    this.source = source;
    this.send({ type: 'status' });
  }

  async startMidi() {
    if (!this.hasMidi) throw new Error('unsupported');
    if (!this.midi || !this.device) await this.openMidi();
    // Not every browser tells when a piano is plugged in, so look for it from time to time.
    this.looking ??= setInterval(() => { if (!document.hidden) this.lookAgain(); }, 2000);
    return this.device;
  }

  async openMidi() {
    const from = performance.now(), midi = await navigator.requestMIDIAccess({ sysex: false }), old = this.midi;
    // Two slow answers in a row: somebody is being asked each time, so stop asking. One can be the phone starting up.
    this.slowMidi = performance.now() - from > 500 ? (this.slowMidi || 0) + 1 : 0;
    if (old && old !== midi) { // the old list must not send the same keys a second time. Before the new one: they may share their handlers
      old.onstatechange = null;
      for (const port of old.inputs.values()) port.onmidimessage = null;
    }
    this.midi = midi;
    midi.onstatechange = () => { if (this.midi === midi) this.bindMidi(); };
    this.bindMidi();
  }

  async lookAgain() {
    if (this.asking) return;
    this.asking = true;
    try { if (this.device || this.slowMidi > 1) this.bindMidi(); else await this.openMidi(); } catch { /* the next look may work */ } finally { this.asking = false; }
  }

  // Starts without a question where that is possible: the browser allows it already, or it is one that was made for this.
  async findMidi(before) {
    if (!this.hasMidi) return;
    let state = '';
    try { state = (await navigator.permissions.query({ name: 'midi' })).state; } catch { /* it does not say */ }
    if (state === 'granted' || (state !== 'denied' && (before || this.madeForMidi))) await this.startMidi().catch(() => {});
  }

  get ports() { return [...(this.midi?.inputs.values() || [])].map((port) => port.name || '?'); }

  // An iPhone browser that can read a piano exists only for that purpose.
  get madeForMidi() { return this.hasMidi && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)); }

  // A port in the list is no proof of a piano: phones and browsers offer ports of their own with nothing attached.
  // Proof is a message from it, or a name that was seen to go with the cable before.
  bindMidi() {
    const ports = [...this.midi.inputs.values()].filter((port) => port.state !== 'disconnected');
    for (const port of ports) port.onmidimessage = (e) => this.onMidi(e, port);
    const before = this.device, now = before ? ports.find((port) => port.id === this.portId) || ports.find((port) => port.name === before) : ports.find((port) => port.name && port.name === this.known);
    if (now) { this.found(now); return; }
    if (!before) return;
    this.device = '';
    this.portId = undefined;
    this.held.clear();
    this.known = before;
    if (this.source === 'midi') { this.use('screen'); this.send({ type: 'lost', device: before, source: 'midi' }); }
  }

  found(port) {
    const before = this.device;
    this.portId = port.id;
    this.device = port.name || 'Your piano';
    if (!before) this.use('midi'); // a piano that was there already does not push the microphone aside
    else if (this.device !== before) this.send({ type: 'status' });
  }

  // One packet can hold a whole chord, and 0x90 can stand once for several keys.
  onMidi(e, port) {
    const data = e.data;
    // Only a key, or the "still here" that many pianos send all the time, says that there is a piano. A clock does not.
    if (!this.device && ([...data].includes(0xfe) || ((data[0] & 0xf0) === 0x90 && data[2] > 0))) this.found(port);
    for (let i = 0, status = 0; i < data.length;) {
      if (data[i] >= 0xf8) { i++; continue; } // the clock and "still here"
      if (data[i] & 0x80) status = data[i++];
      if (!status || status >= 0xf0) { i++; continue; }
      const kind = status & 0xf0, size = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
      if (i + size > data.length) return;
      if (kind === 0x90 || kind === 0x80) this.onKey(data[i], kind === 0x90 && data[i + 1] > 0, e.timeStamp, port);
      i += size;
    }
  }

  onKey(pitch, down, time, port) {
    const now = performance.now(), held = this.held.get(pitch);
    // The same piano can appear twice in the list. Then each key comes twice, once from each.
    if (down ? held && held.port !== port.id && now - held.at < 60 : held?.port !== port.id) return;
    if (down) this.held.set(pitch, { port: port.id, at: now }); else this.held.delete(pitch);
    if (this.source !== 'midi') { this.found(port); this.use('midi'); }
    this.lastHeard = now;
    if (!down) { this.send({ type: 'off', pitch, source: 'midi' }); return; }
    const lag = (now - time) / 1000; // some browsers count the time from elsewhere, and then it says nothing
    this.send({ type: 'on', pitch, lag: lag > 0 && lag < 0.25 ? lag : 0, sure: true, chords: true, source: 'midi' });
  }

  // Throws the browser's own error (NotAllowedError, NotFoundError, ...).
  // Also the way back to a microphone that fell silent: one that still works is kept, a dead one is replaced.
  startMic() {
    this.starting ??= this.openMic().finally(() => { this.starting = null; });
    return this.starting;
  }

  async openMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    if (this.mic && await this.micWorks()) { this.use('mic'); return; }
    const again = Boolean(this.mic) || this.hadMic;
    this.dropMic();
    this.sound.setSession('play-and-record');
    let stream;
    try {
      // Phone calls need this processing. For music it destroys the notes.
      stream = await this.askForMic(this.hadMic ? 15000 : 25000); // the first time somebody has to read the question
      if (again) this.sound.build(); // on an iPhone the old context can stay deaf to a new microphone
      await this.sound.unlock();
      const context = this.sound.context;
      if (!context.hasTap) { await context.audioWorklet.addModule('js/mic-worklet.js'); context.hasTap = true; }
      const from = context.createMediaStreamSource(stream);
      const tap = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 1 });
      const silent = context.createGain();
      silent.gain.value = 0;
      from.connect(tap).connect(silent).connect(context.destination);
      const tracker = new PitchTracker(context.sampleRate);
      tracker.care = this.care;
      const track = stream.getAudioTracks()[0], mic = { stream, track, context, from, tap, silent, tracker };
      tap.port.onmessage = (e) => { if (this.mic === mic) this.onAudio(e.data); };
      // The phone took the microphone away, for a call or because another app is in front.
      track.onended = () => { if (this.mic === mic) this.send({ type: 'lost', device: 'The microphone', source: 'mic' }); };
      track.onmute = () => { this.doubt = true; };
      this.peak = 0;
      this.mic = mic;
      this.hadMic = true;
      this.doubt = false;
      this.blockAt = performance.now();
      if (!await this.nextBlock(2000)) throw new Error('silent');
    } catch (error) {
      if (this.mic) this.dropMic(); else stream?.getTracks().forEach((t) => t.stop());
      this.sound.setSession('playback');
      throw error;
    }
    this.lastHeard = performance.now();
    this.use('mic');
  }

  async askForMic(ms) {
    let timer, late = false;
    const asked = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    asked.then((stream) => { if (late) stream.getTracks().forEach((t) => t.stop()); }, () => {});
    try {
      return await Promise.race([asked, new Promise((_, no) => { timer = setTimeout(() => { late = true; no(new Error('no answer')); }, ms); })]);
    } finally { clearTimeout(timer); }
  }

  // Resolves true as soon as sound arrives. real: it must also be more than plain zeros, which no microphone gives for long.
  nextBlock(ms, real = false) {
    return new Promise((done) => {
      const timer = setTimeout(() => { this.waiting = null; done(false); }, ms);
      this.waiting = (samples) => { if (real && !samples.some((v) => v)) return; clearTimeout(timer); this.waiting = null; done(true); };
    });
  }

  async micWorks() {
    const { track, context } = this.mic;
    if (track.readyState !== 'live' || track.muted || context !== this.sound.context || !await this.sound.wake()) return false;
    const works = await this.nextBlock(1200, this.doubt);
    if (works) this.doubt = false;
    return works;
  }

  // The microphone is on, but nothing has come from it for a while.
  get micStalled() { return this.source === 'mic' && !this.starting && (!this.mic || performance.now() - this.blockAt > 2500); }

  setCare(care) { this.care = care; if (this.mic) this.mic.tracker.care = care; }

  // Keeps what the microphone gives, untouched, with what was heard in it. Resolves after so many seconds.
  record(seconds) {
    const { stream, tracker } = this.mic, rate = tracker.sampleRate;
    return new Promise((done) => {
      this.recording = {
        chunks: [], left: seconds * rate, at: 0, events: [],
        done: (r) => {
          const samples = new Float32Array(r.at);
          let at = 0;
          for (const c of r.chunks) { samples.set(c, at); at += c.length; }
          done({ samples, rate, facts: { rate, applied: { ...stream.getAudioTracks()[0]?.getSettings?.(), deviceId: undefined, groupId: undefined }, care: this.care, peak: this.peak, noise: this.noise, events: r.events, browser: navigator.userAgent } });
        },
      };
    });
  }

  onAudio(samples) {
    if (!this.mic) return;
    if (!this.mic.track.muted) this.blockAt = performance.now(); // a muted one sends zeros
    if (samples.some((v) => v)) this.soundAt = this.blockAt;
    this.waiting?.(samples);
    for (const v of samples) if (Math.abs(v) > this.peak) this.peak = Math.abs(v);
    const events = this.mic.tracker.push(samples);
    this.level = this.mic.tracker.level;
    this.noise = this.mic.tracker.noise;
    const r = this.recording;
    if (r) {
      r.chunks.push(samples);
      r.at += samples.length;
      for (const e of events) r.events.push({ at: +(r.at / this.mic.tracker.sampleRate - e.lag).toFixed(3), type: e.type, midi: e.midi, voice: e.voice, sure: e.confidence && +e.confidence.toFixed(2) });
      if ((r.left -= samples.length) <= 0) { this.recording = null; r.done(r); }
    }
    // Never judge our own speaker.
    if (this.muted || performance.now() < this.sound.quietAt) return;
    for (const e of events) {
      if (e.type === 'bump') { this.send({ type: 'maybe', lag: e.lag + MIC_DELAY, sound: e.sound }); continue; }
      this.lastHeard = performance.now();
      this.send({ type: 'on', pitch: e.midi, lag: e.lag + MIC_DELAY, sure: e.type === 'note', struck: !e.voice && (e.midi != null || e.tonal > 0.75), chords: false, sound: e.sound, voice: e.voice, soft: Boolean(e.soft), source: 'mic' });
    }
  }

  dropMic() {
    if (!this.mic) return;
    const { stream, track, from, tap, silent } = this.mic;
    this.mic = null;
    this.recording = null;
    this.level = 0;
    track.onended = track.onmute = null;
    stream.getTracks().forEach((t) => t.stop());
    from.disconnect(); tap.disconnect(); silent.disconnect();
  }

  stopMic() {
    if (!this.mic) return;
    this.dropMic();
    this.sound.setSession('playback');
  }

  screenOn(pitch) {
    this.sound.play(pitch, 1.2);
    this.send({ type: 'on', pitch, lag: 0, sure: true, chords: true, source: 'screen' });
  }
  screenOff(pitch) {
    this.sound.stop(pitch);
    this.send({ type: 'off', pitch, source: 'screen' });
  }
}
