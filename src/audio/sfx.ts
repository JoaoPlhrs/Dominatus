// Sons sintetizados com WebAudio (nenhum arquivo externo): pedra, sino e
// tambor graves, curtos e discretos.
type Sfx = 'click' | 'build' | 'built' | 'alarm' | 'won' | 'lost' | 'diplo' | 'error';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let volume = 0.5;

export function configureAudio(on: boolean, vol: number): void {
  enabled = on;
  volume = vol;
  if (master) master.gain.value = vol * 0.5;
}

function ensure(): AudioContext | null {
  if (!enabled) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume * 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType, gain: number): void {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime + start);
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(master!);
  o.start(c.currentTime + start);
  o.stop(c.currentTime + start + dur + 0.05);
}

function clack(start: number, gain: number, pitch = 2400): void {
  // estalo de pedra: ruído curto filtrado
  const c = ctx!;
  const len = Math.floor(c.sampleRate * 0.05);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = pitch;
  f.Q.value = 3;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master!);
  src.start(c.currentTime + start);
}

export function play(s: Sfx): void {
  if (!ensure()) return;
  switch (s) {
    case 'click': clack(0, 0.35, 3200); break;
    case 'build': clack(0, 0.4, 1800); clack(0.07, 0.3, 2200); break;
    case 'built': tone(660, 0, 0.5, 'sine', 0.18); tone(990, 0.08, 0.6, 'sine', 0.1); break;
    case 'alarm': tone(196, 0, 0.35, 'triangle', 0.3); tone(185, 0.38, 0.45, 'triangle', 0.3); break;
    case 'won': for (let i = 0; i < 6; i++) clack(i * 0.045, 0.32, 1600 + i * 260); tone(523, 0.25, 0.5, 'sine', 0.12); break;
    case 'lost': tone(147, 0, 0.6, 'sine', 0.3); clack(0.05, 0.25, 900); break;
    case 'diplo': tone(587, 0, 0.25, 'sine', 0.12); tone(784, 0.12, 0.35, 'sine', 0.1); break;
    case 'error': tone(220, 0, 0.15, 'square', 0.06); break;
  }
}
