/**
 * Procedural ambience beds synthesized with the Web Audio API (filtered noise + LFOs).
 * They are timing / mood placeholders, not recordings.
 */
export interface AmbientSoundDef {
  id: string;
  name: string;
}

export const AMBIENT_SOUNDS: AmbientSoundDef[] = [
  { id: 'room-tone', name: 'Room tone' },
  { id: 'wind', name: 'Wind' },
  { id: 'rain', name: 'Rain' },
  { id: 'ocean', name: 'Ocean surf' },
  { id: 'city', name: 'City traffic rumble' },
  { id: 'forest', name: 'Forest air' },
  { id: 'hum', name: 'Electrical hum (sci-fi)' },
  { id: 'drone', name: 'Low drone (horror)' }
];

function noiseBuffer(ctx: BaseAudioContext, seconds = 4, brown = false): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
  }
  return buf;
}

/** Builds the node graph for an ambience into `out`. Returns a stop function. */
export function buildAmbience(ctx: AudioContext, id: string, out: AudioNode): () => void {
  const nodes: AudioScheduledSourceNode[] = [];
  const src = (brown: boolean) => {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer(ctx, 5, brown);
    s.loop = true;
    nodes.push(s);
    return s;
  };
  const lfo = (freq: number, depth: number, target: AudioParam) => {
    const o = ctx.createOscillator();
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    nodes.push(o);
  };
  const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };
  const gain = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  switch (id) {
    case 'wind': {
      const f = filter('bandpass', 500, 1.2);
      const g = gain(0.5);
      src(false).connect(f).connect(g).connect(out);
      lfo(0.13, 300, f.frequency);
      lfo(0.07, 0.3, g.gain);
      break;
    }
    case 'rain': {
      const f = filter('highpass', 1200);
      const g = gain(0.35);
      src(false).connect(f).connect(g).connect(out);
      const f2 = filter('lowpass', 400);
      src(true).connect(f2).connect(gain(0.4)).connect(out);
      break;
    }
    case 'ocean': {
      const f = filter('lowpass', 700);
      const g = gain(0.4);
      src(false).connect(f).connect(g).connect(out);
      lfo(0.09, 0.35, g.gain);
      lfo(0.09, 400, f.frequency);
      break;
    }
    case 'city': {
      const f = filter('lowpass', 250);
      src(true).connect(f).connect(gain(0.9)).connect(out);
      const f2 = filter('bandpass', 900, 0.5);
      const g2 = gain(0.06);
      src(false).connect(f2).connect(g2).connect(out);
      lfo(0.2, 0.04, g2.gain);
      break;
    }
    case 'forest': {
      const f = filter('bandpass', 2500, 0.6);
      const g = gain(0.08);
      src(false).connect(f).connect(g).connect(out);
      lfo(0.05, 0.05, g.gain);
      break;
    }
    case 'hum': {
      for (const [fr, v] of [
        [50, 0.15],
        [100, 0.08],
        [150, 0.04]
      ]) {
        const o = ctx.createOscillator();
        o.frequency.value = fr;
        o.connect(gain(v)).connect(out);
        nodes.push(o);
      }
      src(false).connect(filter('highpass', 6000)).connect(gain(0.01)).connect(out);
      break;
    }
    case 'drone': {
      for (const fr of [43, 43.6, 64.5]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = fr;
        const f = filter('lowpass', 180);
        const g = gain(0.08);
        o.connect(f).connect(g).connect(out);
        lfo(0.05 + fr * 0.001, 60, f.frequency);
        nodes.push(o);
      }
      break;
    }
    default: {
      // room tone
      src(true).connect(filter('lowpass', 300)).connect(gain(0.35)).connect(out);
      src(false).connect(filter('bandpass', 3000, 0.3)).connect(gain(0.008)).connect(out);
    }
  }
  for (const n of nodes) n.start();
  return () => {
    for (const n of nodes) {
      try {
        n.stop();
        n.disconnect();
      } catch {
        /* already stopped */
      }
    }
  };
}
