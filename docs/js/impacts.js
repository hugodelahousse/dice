// Single impacts trimmed from Joseph Sardin's "Two dice on wooden table"
// (CC0), https://bigsoundbank.com/2-des-sur-table-en-bois-s0581.html
// Each slot has a little silence at both ends. Keep one file for slow links.
const slot = .06;
const voices = { slate: 0, crystal: 3, brass: 6, silver: 9, oak: 12 };
const tableStart = 15;
export const hasVoice = name => Object.hasOwn(voices, name);

let recording;
export function impactAudio(url = new URL('../audio/dice.wav', import.meta.url)) {
  return recording ??= fetch(url)
    .then(res => {
      if (!res.ok) throw new Error('Could not load dice sounds');
      return res.arrayBuffer();
    }).catch(err => { recording = null; throw err; });
}

export function impactClips(voice, src) {
  return [0, 1, 2].map(i => {
    const n = voices[voice] + i;
    return { src, start: n * slot, end: (n + 1) * slot };
  });
}

// Foundry handles its own table surface, volume, secret rolls and panning.
export class PreviewSounds {
  last = -1;
  volume = .35;
  constructor(url) { this.url = url; }
  enable() {
    if (!window.AudioContext || !this.volume) return;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    // decodeAudioData transfers its input. Keep the original for exporting.
    this.loading ??= impactAudio(this.url).then(data => this.ctx.decodeAudioData(data.slice(0)))
      .then(buffer => { this.buffer = buffer; })
      .catch(() => { this.loading = null; });
  }
  dispose() {
    this.volume = 0;
    this.ctx?.close().catch(() => {});
  }
  play(voice, strength, table) {
    const ctx = this.ctx;
    if (!this.volume || !hasVoice(voice) || !this.buffer || ctx.state !== 'running' || strength < .18) return;
    // One contact can produce multiple physics callbacks. Filter the chatter
    // without turning several dice landing together into a regular rhythm.
    if (ctx.currentTime - this.last < .022) return;
    this.last = ctx.currentTime;
    const first = table ? tableStart : voices[voice], count = table ? 6 : 3;
    let index = first + Math.floor(Math.random()*count);
    if (index === this.previous) index = first + (index - first + 1) % count;
    this.previous = index;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = this.buffer;
    gain.gain.value = this.volume * strength ** 1.35 * (table ? .7 : .95);
    src.connect(gain).connect(ctx.destination);
    src.start(0, index * slot, slot);
  }
}
