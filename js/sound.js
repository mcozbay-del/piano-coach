// Piano sound for demos and accompaniment, plus the metronome click.
// Samples: Salamander Grand Piano by Alexander Holm, CC BY 3.0.

const NAMES = { C: 0, Ds: 3, Fs: 6, A: 9 };

export class Sound {
  constructor() {
    this.context = null;
    this.buffers = new Map();
    this.voices = new Map();
    this.quietAt = 0; // when the last sound we made will have died away, in ms
  }

  // Must be called from a tap, or iPhone keeps the audio locked.
  async unlock() {
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      this.context = new Context({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.master.gain.value = 0.9;
      const limiter = this.context.createDynamicsCompressor();
      this.master.connect(limiter).connect(this.context.destination);
      this.setSession('playback'); // keeps sounding with the ring switch on silent
    }
    if (this.context.state !== 'running') await this.context.resume().catch(() => {});
    this.loading ??= this.load();
  }

  setSession(type) {
    try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* older iOS */ }
  }

  async load() {
    const jobs = [];
    for (let octave = 1; octave <= 6; octave++) {
      for (const [name, step] of Object.entries(NAMES)) {
        jobs.push((async () => {
          const response = await fetch(new URL(`../samples/${name}${octave}.mp3`, import.meta.url));
          if (!response.ok) throw new Error(`Sample ${name}${octave}: ${response.status}`);
          const data = await response.arrayBuffer();
          const buffer = await new Promise((ok, no) => this.context.decodeAudioData(data, ok, no));
          this.buffers.set(12 * (octave + 1) + step, buffer);
        })());
      }
    }
    const results = await Promise.allSettled(jobs);
    if (results.some((r) => r.status === 'rejected')) this.loading = null; // try again on the next tap
  }

  play(pitch, seconds = 0.6, volume = 0.7) {
    const c = this.context;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    this.quietAt = Math.max(this.quietAt, performance.now() + seconds * 1000 + 700);
    this.stop(pitch);
    const gain = c.createGain();
    gain.connect(this.master);
    let node;
    if (this.buffers.size) {
      const base = [...this.buffers.keys()].reduce((a, b) => (Math.abs(b - pitch) < Math.abs(a - pitch) ? b : a));
      node = c.createBufferSource();
      node.buffer = this.buffers.get(base);
      node.playbackRate.value = 2 ** ((pitch - base) / 12);
      gain.gain.value = volume;
    } else {
      node = c.createOscillator();
      node.type = 'triangle';
      node.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      gain.gain.setValueAtTime(volume * 0.4, now);
      gain.gain.setTargetAtTime(0.001, now, 0.5);
    }
    node.connect(gain);
    node.start(now);
    const voice = { node, gain };
    this.voices.set(pitch, voice);
    voice.timer = setTimeout(() => this.release(pitch, voice), seconds * 1000);
  }

  release(pitch, voice) {
    const now = this.context.currentTime;
    clearTimeout(voice.timer);
    voice.gain.gain.setTargetAtTime(0, now, 0.08);
    voice.node.stop(now + 0.6);
    if (this.voices.get(pitch) === voice) this.voices.delete(pitch);
  }

  stop(pitch) {
    const voice = this.voices.get(pitch);
    if (voice) this.release(pitch, voice);
  }

  stopAll() {
    for (const pitch of [...this.voices.keys()]) this.stop(pitch);
    this.quietAt = Math.min(this.quietAt, performance.now() + 700);
  }

  click(strong) {
    const c = this.context;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime, osc = c.createOscillator(), gain = c.createGain();
    osc.frequency.value = strong ? 1600 : 1100;
    gain.gain.setValueAtTime(strong ? 0.35 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}
