// Everything that can tell the app which key was played comes through here:
// MIDI (cable or Bluetooth), the microphone, and the keys on the screen.
//
// Listeners get:
//   { type: 'on',  pitch, lag, sure, chords, source }
//   { type: 'off', pitch, source }
//   { type: 'status' }   when the active source changed

import { PitchTracker } from './pitch.js';

// Virtual ports that exist without any instrument attached.
const VIRTUAL = /through|network|session|iac/i;
const MIC_DELAY = 0.03; // typical time from air to page, in seconds

export class Input {
  constructor(sound) {
    this.sound = sound;
    this.listeners = new Set();
    this.source = 'screen'; // 'midi' | 'mic' | 'screen'
    this.midi = null;
    this.midiHeard = false;
    this.device = '';
    this.mic = null;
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
    if (!this.midi) {
      this.midi = await navigator.requestMIDIAccess({ sysex: false });
      this.midi.onstatechange = () => this.bindMidi();
    }
    this.bindMidi();
    return this.device;
  }

  bindMidi() {
    let found = '';
    for (const port of this.midi.inputs.values()) {
      if (port.state === 'disconnected') continue;
      port.onmidimessage = (e) => this.onMidi(e, port);
      if (!VIRTUAL.test(port.name || '')) found = port.name || 'Your piano';
    }
    const before = this.device;
    this.device = found;
    if (found && this.source !== 'midi') this.use('midi');
    else if (!found && before && this.source === 'midi') { this.midiHeard = false; this.use('screen'); this.send({ type: 'lost', device: before }); }
    else if (found !== before) this.send({ type: 'status' });
  }

  onMidi(e, port) {
    const [status, pitch, velocity] = e.data;
    const kind = status & 0xf0;
    if (kind !== 0x90 && kind !== 0x80) return;
    if (this.source !== 'midi') { this.device ||= port.name || 'Your piano'; this.use('midi'); }
    this.midiHeard = true;
    this.lastHeard = performance.now();
    if (kind === 0x90 && velocity > 0) {
      const lag = e.timeStamp ? Math.max(0, Math.min(0.2, (performance.now() - e.timeStamp) / 1000)) : 0;
      this.send({ type: 'on', pitch, lag, sure: true, chords: true, source: 'midi' });
    } else {
      this.send({ type: 'off', pitch, source: 'midi' });
    }
  }

  // Throws the browser's own error (NotAllowedError, NotFoundError, ...).
  async startMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    if (this.mic) { this.use('mic'); return; }
    this.sound.setSession('play-and-record');
    let stream;
    try {
      // Phone calls need this processing. For music it destroys the notes.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await this.sound.unlock();
      const context = this.sound.context;
      if (!this.workletReady) { await context.audioWorklet.addModule('js/mic-worklet.js'); this.workletReady = true; }
      const from = context.createMediaStreamSource(stream);
      const tap = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 1 });
      const silent = context.createGain();
      silent.gain.value = 0;
      from.connect(tap).connect(silent).connect(context.destination);
      const tracker = new PitchTracker(context.sampleRate);
      tracker.care = this.care;
      tap.port.onmessage = (e) => this.onAudio(e.data);
      stream.getAudioTracks()[0].onended = () => { this.stopMic(); this.source = 'screen'; this.send({ type: 'lost', device: 'The microphone' }); this.send({ type: 'status' }); };
      this.peak = 0;
      this.mic = { stream, from, tap, silent, tracker };
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      this.sound.setSession('playback');
      throw error;
    }
    this.lastHeard = performance.now();
    this.use('mic');
  }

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
      this.send({ type: 'on', pitch: e.midi, lag: e.lag + MIC_DELAY, sure: e.type === 'note', struck: !e.voice && (e.midi != null || e.tonal > 0.75), chords: false, sound: e.voice ? null : e.sound, source: 'mic' });
    }
  }

  stopMic() {
    if (!this.mic) return;
    const { stream, from, tap, silent } = this.mic;
    this.mic = null;
    this.recording = null;
    this.level = 0;
    stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    from.disconnect(); tap.disconnect(); silent.disconnect();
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
