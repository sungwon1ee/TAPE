import { haptics } from "./haptics";

/**
 * Real recordings listed in public/sounds/manifest.json play when there are any
 * for a sound; the rest is synthesised. A plastic click is a tiny noise burst
 * exciting a few short resonances; pressing and letting go must never match.
 */
type SampleName = "keyDown" | "keyUp" | "recDown" | "recUp" | "dial" | "latchOpen" | "latchClose"
  | "cassette" | "setDown" | "relay" | "servo" | "motorPlay" | "motorWind";
type Manifest = Partial<Record<SampleName, { files: string[]; gain?: number }>>;
type Mode = [frequency: number, decay: number, gain: number];

/** Seconds into a recording at which it is loudest. */
function peakOf(b: AudioBuffer) {
  const d = b.getChannelData(0);
  let at = 0;
  for (let i = 1; i < d.length; i++) if (Math.abs(d[i]) > Math.abs(d[at])) at = i;
  return at / b.sampleRate;
}

class Sound {
  private ctx?: AudioContext;
  private out!: AudioNode;
  private noise!: AudioBuffer;
  private motorNodes?: { osc: OscillatorNode; whine: OscillatorNode; hiss: BiquadFilterNode; gain: GainNode };
  private hissGain?: GainNode;
  private samples = new Map<SampleName, { buffers: AudioBuffer[]; peaks: number[]; gain: number; last: number }>();
  private loop?: { name: SampleName; src: AudioBufferSourceNode; gain: GainNode };

  /** Browsers only allow audio after a gesture, so this runs on the first press. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext({ latencyHint: "interactive" }));
    const master = ctx.createDynamicsCompressor();
    master.threshold.value = -12;
    master.ratio.value = 3;
    master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // A short, dull room so the clicks sit on a desk instead of in a vacuum.
    const ir = ctx.createBuffer(2, ctx.sampleRate * 0.22, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const r = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < r.length; i++) {
        low += ((Math.random() * 2 - 1) - low) * 0.35;
        r[i] = low * Math.exp(-i / (ctx.sampleRate * 0.035));
      }
    }
    const room = ctx.createConvolver();
    room.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    const bus = ctx.createGain();
    bus.gain.value = 0.45; // overall level of the machine, apart from the clips
    bus.connect(master);
    bus.connect(room).connect(wet).connect(master);
    this.out = bus;
    void this.loadSamples(ctx);
  }

  private async loadSamples(ctx: AudioContext) {
    const res = await fetch(`${import.meta.env.BASE_URL}sounds/manifest.json`).catch(() => null);
    if (!res?.ok || !res.headers.get("content-type")?.includes("json")) return;
    const list = (await res.json()) as Manifest;
    await Promise.all(Object.entries(list).map(async ([name, { files, gain = 1 }]) => {
      const buffers = await Promise.all(files.map(async (f) => ctx.decodeAudioData(await (await fetch(`${import.meta.env.BASE_URL}sounds/${f}`)).arrayBuffer())));
      if (buffers.length) this.samples.set(name as SampleName, { buffers, peaks: buffers.map(peakOf), gain, last: -1 });
    })).catch((e) => console.warn("Some recorded sounds could not be loaded", e));
  }

  /**
   * Plays a recorded take, never the same one twice running. False when there is none.
   * With `level`, `delay` is when its loudest moment falls, so that it can land on an impact.
   */
  private take(name: SampleName, delay = 0, duration?: number, level?: number) {
    const s = this.samples.get(name), ctx = this.ctx;
    if (!s || !ctx) return false;
    let i = Math.floor(Math.random() * s.buffers.length);
    if (i === s.last) i = (i + 1) % s.buffers.length;
    s.last = i;
    const src = ctx.createBufferSource();
    src.buffer = s.buffers[i];
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.04;
    const g = ctx.createGain();
    const t = Math.max(ctx.currentTime, ctx.currentTime + delay - (level ? s.peaks[i] : 0));
    g.gain.setValueAtTime(s.gain * (level ?? 1) * (0.92 + Math.random() * 0.16), t);
    if (duration) g.gain.setTargetAtTime(0, t + duration, 0.04);
    src.connect(g).connect(this.out);
    src.start(t);
    if (duration) src.stop(t + duration + 0.3);
    return true;
  }

  /** Cross-fades between recorded transport loops. */
  private runLoop(name: SampleName | null) {
    const ctx = this.ctx!;
    if (this.loop?.name === name) return;
    if (this.loop) {
      this.loop.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      this.loop.src.stop(ctx.currentTime + 0.5);
      this.loop = undefined;
    }
    const s = name && this.samples.get(name);
    if (!name || !s) return;
    const src = ctx.createBufferSource();
    src.buffer = s.buffers[0];
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.setTargetAtTime(s.gain, ctx.currentTime, 0.07);
    src.connect(gain).connect(this.out);
    src.start();
    this.loop = { name, src, gain };
  }

  private strike(modes: Mode[], burst: { f: number; q: number; decay: number; gain: number }, delay = 0, level = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const vary = 1 + (Math.random() - 0.5) * 0.05;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = burst.f * vary;
    bp.Q.value = burst.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(burst.gain * level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + burst.decay);
    src.connect(bp).connect(g).connect(this.out);
    src.start(t, Math.random() * 1.5, burst.decay + 0.02);
    for (const [f, decay, gain] of modes) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f * vary * 1.04, t);
      o.frequency.exponentialRampToValueAtTime(f * vary, t + decay * 0.4);
      const a = ctx.createGain();
      a.gain.setValueAtTime(gain * level, t);
      a.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(a).connect(this.out);
      o.start(t);
      o.stop(t + decay + 0.01);
    }
  }

  // Small rubber-domed keys on the LCD frame.
  keyDown() { haptics.keyDown(); if (this.take("keyDown")) return; this.strike([[2350, 0.016, 0.1], [980, 0.024, 0.12], [240, 0.03, 0.16]], { f: 3800, q: 0.9, decay: 0.012, gain: 0.5 }); }
  keyUp() { haptics.keyUp(); if (this.take("keyUp")) return; this.strike([[3100, 0.011, 0.06], [1450, 0.014, 0.05]], { f: 5200, q: 1.1, decay: 0.008, gain: 0.26 }); }

  // The START/STOP button: a deep two-stage press with body behind it.
  recDown() {
    haptics.recDown();
    if (this.take("recDown")) return;
    this.strike([[190, 0.05, 0.22]], { f: 900, q: 0.7, decay: 0.02, gain: 0.2 });
    this.strike([[1650, 0.022, 0.17], [720, 0.038, 0.2], [155, 0.06, 0.3]], { f: 2700, q: 0.8, decay: 0.016, gain: 0.8 }, 0.032);
  }
  recUp() { haptics.recUp(); if (this.take("recUp")) return; this.strike([[2250, 0.015, 0.11], [1100, 0.022, 0.1], [260, 0.03, 0.1]], { f: 3900, q: 0.9, decay: 0.012, gain: 0.42 }); }

  dialDetent() {
    haptics.dial();
    if (this.take("dial")) return;
    this.strike([[2900, 0.012, 0.09], [1250, 0.02, 0.1]], { f: 4300, q: 1.2, decay: 0.009, gain: 0.34 });
    this.strike([[1800, 0.02, 0.17], [640, 0.034, 0.22], [210, 0.04, 0.2]], { f: 3000, q: 0.9, decay: 0.014, gain: 0.7 }, 0.055);
  }

  /** Heard tooth by tooth; the hand gets the whole swing from haptics.hinge(). */
  hingeTick(speed: number) { this.strike([[420 + Math.random() * 120, 0.018, 0.025]], { f: 1300 + Math.random() * 500, q: 3, decay: 0.025, gain: 0.07 }, 0, Math.min(1.6, 0.4 + speed)); }
  latch(open: boolean) {
    if (open) haptics.latchOpen(); else haptics.latchClose();
    if (this.take(open ? "latchOpen" : "latchClose")) return;
    if (open) this.strike([[1500, 0.02, 0.12], [520, 0.035, 0.18]], { f: 2600, q: 0.8, decay: 0.014, gain: 0.55 });
    else {
      this.strike([[880, 0.03, 0.2], [340, 0.05, 0.28], [130, 0.07, 0.35]], { f: 1700, q: 0.6, decay: 0.022, gain: 0.9 });
      this.strike([[2100, 0.014, 0.08]], { f: 3600, q: 1, decay: 0.01, gain: 0.3 }, 0.024);
    }
  }

  cassette() {
    haptics.cassette();
    if (this.take("cassette")) return;
    this.strike([[610, 0.04, 0.2], [300, 0.05, 0.22]], { f: 1500, q: 0.7, decay: 0.03, gain: 0.6 });
    this.strike([[1300, 0.02, 0.12], [420, 0.04, 0.16]], { f: 2300, q: 0.8, decay: 0.018, gain: 0.5 }, 0.09);
  }
  /** A cassette driven home `delay` seconds from now: the mechanism, the catch and the weight behind it, all on one instant. */
  clunk(delay: number) {
    haptics.clunk(delay);
    if (!this.take("cassette", delay, undefined, 1.45)) this.strike([[610, 0.04, 0.2], [300, 0.05, 0.22]], { f: 1500, q: 0.7, decay: 0.03, gain: 0.6 }, delay);
    this.take("latchClose", delay, undefined, 0.8);
    this.strike([[88, 0.11, 0.34], [172, 0.07, 0.2]], { f: 620, q: 0.6, decay: 0.03, gain: 0.25 }, delay);
  }
  setDown() { haptics.setDown(); if (this.take("setDown")) return; this.strike([[380, 0.04, 0.12], [170, 0.06, 0.2]], { f: 800, q: 0.6, decay: 0.035, gain: 0.35 }); }

  /** Solenoid pulling the pinch roller in, or letting it go. */
  relay() { haptics.relay(); if (this.take("relay")) return; this.strike([[1050, 0.022, 0.13], [460, 0.035, 0.15]], { f: 1900, q: 0.9, decay: 0.016, gain: 0.5 }); }

  beep(times = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    for (let i = 0; i < times; i++) {
      const t = ctx.currentTime + 0.05 + i * 0.16;
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.value = 2048;
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 3600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.035, t + 0.004);
      g.gain.setValueAtTime(0.035, t + 0.075);
      g.gain.linearRampToValueAtTime(0, t + 0.085);
      o.connect(lp).connect(g).connect(this.out);
      o.start(t);
      o.stop(t + 0.1);
    }
  }

  /** Geared loading mechanism: a whine whose pitch follows the load, plus teeth. */
  servo(duration: number, from = 170, to = 230) {
    haptics.servo(duration);
    const ctx = this.ctx;
    if (!ctx || this.take("servo", 0, duration)) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(from * 0.5, t);
    o.frequency.exponentialRampToValueAtTime(from, t + 0.07);
    o.frequency.linearRampToValueAtTime(to, t + duration * 0.8);
    o.frequency.exponentialRampToValueAtTime(from * 0.4, t + duration);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1100;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.085, t + 0.05);
    g.gain.setValueAtTime(0.085, t + duration - 0.08);
    g.gain.linearRampToValueAtTime(0, t + duration);
    o.connect(bp).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + duration + 0.02);
    for (let k = 0; k < duration / 0.045; k++)
      this.strike([], { f: 2400 + (k % 3) * 300, q: 2.5, decay: 0.012, gain: 0.07 }, k * 0.045);
  }

  /** Continuous transport: 0 stops, 1 is play speed, about 6 is shuttle. */
  motor(speed: number) {
    // Winding is felt; at play speed the machine is too smooth for that, and it would spoil the clip.
    haptics.wind(speed > 2);
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.samples.has("motorPlay") && this.samples.has("motorWind"))
      return this.runLoop(speed === 0 ? null : speed > 2 ? "motorWind" : "motorPlay");
    if (!this.motorNodes) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.out);
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      const whine = ctx.createOscillator();
      whine.type = "sawtooth";
      const wg = ctx.createGain();
      wg.gain.value = 0.12;
      const wf = ctx.createBiquadFilter();
      wf.type = "bandpass";
      wf.frequency.value = 1500;
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const hiss = ctx.createBiquadFilter();
      hiss.type = "bandpass";
      hiss.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.value = 0.5;
      osc.connect(gain);
      whine.connect(wf).connect(wg).connect(gain);
      n.connect(hiss).connect(ng).connect(gain);
      osc.start(); whine.start(); n.start();
      this.motorNodes = { osc, whine, hiss, gain };
    }
    const { osc, whine, hiss, gain } = this.motorNodes;
    const t = ctx.currentTime, glide = 0.14;
    const s = Math.max(0.15, speed);
    osc.frequency.setTargetAtTime(62 + 26 * s, t, glide);
    whine.frequency.setTargetAtTime(210 + 135 * s, t, glide);
    hiss.frequency.setTargetAtTime(500 + 330 * s, t, glide);
    gain.gain.setTargetAtTime(speed === 0 ? 0 : 0.012 + 0.016 * Math.min(s, 6), t, speed === 0 ? 0.09 : 0.07);
  }

  /** Untuned-tape hiss while the picture is only snow. */
  snow(on: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.hissGain) {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = 1800;
      this.hissGain = ctx.createGain();
      this.hissGain.gain.value = 0;
      // Roll off the top too: static lasts several seconds and must not sting.
      const soft = ctx.createBiquadFilter();
      soft.type = "lowpass";
      soft.frequency.value = 5000;
      n.connect(f).connect(soft).connect(this.hissGain).connect(this.out);
      n.start();
    }
    this.hissGain.gain.setTargetAtTime(on ? 0.006 : 0, ctx.currentTime, on ? 0.15 : 0.05);
  }
}

export const sound = new Sound();
