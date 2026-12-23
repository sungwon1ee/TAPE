/**
 * What the machine does to the hand holding it. Everything felt lies on one timeline: knocks that land
 * and rattle, and textures (hinge teeth, gears, reels, rails) worked out from how the part really moves.
 * Motors in phones only know on and off, so strength is made with time: longer strokes feel heavier, and
 * how close they come together is the speed. Android gets the whole timeline; an iPhone only has the tick
 * of a switch, so there each stroke is one tick, and from iOS 26.5 on only while a finger moves on the glass
 * (and once when it lifts).
 */
type Voice = "hit" | "hinge" | "servo" | "rails" | "wind" | "zoom";
type Pulse = { from: number; to: number; voice: Voice; tooth?: number };
/** At `t` seconds: ms from one stroke to the next, and how much of that is felt. */
type Texture = (t: number) => [gap: number, duty: number];

const TOUCH = matchMedia("(pointer: coarse)").matches;
const ANDROID = TOUCH && "vibrate" in navigator;
const IPHONE = TOUCH && !ANDROID && "switch" in HTMLInputElement.prototype;
const FELT = ANDROID || IPHONE;

/** Strokes closer than this run together into one flat buzz. */
const CLOSEST = 25;
const LONGEST_PATTERN = 90;

let pulses: Pulse[] = [];
let timer = 0;

/** No two knocks of a real machine are the same. */
const about = (ms: number, spread = 0.12) => ms * (1 + (Math.random() * 2 - 1) * spread);
const mix = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));

// ---------------------------------------------------------------- getting it to the hand
/** A switch nobody sees. Safari ticks when one flips. */
function makeSwitch() {
  const el = Object.assign(document.createElement("input"), { type: "checkbox", tabIndex: -1 });
  el.setAttribute("switch", "");
  el.setAttribute("aria-hidden", "true");
  return el;
}

/** The switch under the finger: when it was touched, which way it lies, and since when it owes a tick. */
const finger = { down: -1, on: false, owes: -1e9, x: 0, y: 0 };
/** Safari only follows a finger on a switch once it has rested there this long. */
const FOLLOWS = 210;

/**
 * On an iPhone script may not cause a tick, but a finger dragging a switch may, each time the thumb changes
 * sides. So an unseen switch lies over `canvas` and takes the touches, and when a tick is due it is moved
 * from one side of the finger to the other. Everything else about the touch is passed on to the canvas.
 */
export function feelThrough(canvas: HTMLElement) {
  if (!IPHONE) return;
  const el = makeSwitch();
  el.id = "touch";
  canvas.after(el);
  const lie = () => {
    // Several widths away, so that no movement of the finger itself can flip it.
    el.style.translate = finger.down < 0 ? "" : `${finger.on ? -300 : 300}%`;
    el.getBoundingClientRect(); // Safari looks where it is right after this
  };
  el.addEventListener("touchstart", (e) => {
    if (e.targetTouches.length > 1) return;
    Object.assign(finger, { down: performance.now(), on: el.checked, owes: -1e9, x: e.touches[0].clientX, y: e.touches[0].clientY });
  }, { passive: true });
  el.addEventListener("touchmove", () => {
    const now = performance.now();
    if (now - finger.down > FOLLOWS && now - finger.owes < 90) {
      finger.on = !finger.on;
      finger.owes = -1e9;
    }
    lie();
  }, { passive: true });
  const up = (e: TouchEvent) => {
    if (e.targetTouches.length) return;
    finger.down = -1;
    lie();
    // Letting go presses the switch, which ticks. That is right for a key, but not at the end of a drag.
    const t = e.changedTouches[0];
    if (Math.hypot(t.clientX - finger.x, t.clientY - finger.y) < 10) return;
    el.disabled = true;
    setTimeout(() => { el.disabled = false; });
  };
  el.addEventListener("touchend", up, { passive: true });
  el.addEventListener("touchcancel", up, { passive: true });

  let lifted: PointerEvent | undefined;
  const pass = (e: PointerEvent) => {
    e.stopPropagation();
    canvas.dispatchEvent(new PointerEvent(e.type, e));
  };
  el.addEventListener("pointerdown", (e) => {
    lifted = undefined;
    canvas.setPointerCapture(e.pointerId); // once the finger moves, the canvas gets the pointer itself
    pass(e);
  });
  for (const type of ["pointermove", "pointerup", "pointercancel"] as const) el.addEventListener(type, pass);
  canvas.addEventListener("pointerup", (e) => { lifted = e; });
  // Its own click comes after every touch and does not say where it was.
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    if (lifted) canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: lifted.clientX, clientY: lifted.clientY }));
    lifted = undefined;
  });
}

let knob: HTMLLabelElement | undefined;
let lastTick = 0;
function tick() {
  const now = performance.now();
  if (now - lastTick < CLOSEST) return;
  lastTick = now;
  if (finger.down >= 0 && now - finger.down > FOLLOWS) { finger.owes = now; return; }
  // Up to iOS 26.4 a switch also ticks when script presses its label, for a second after a touch.
  if (!knob) {
    knob = document.createElement("label");
    knob.setAttribute("aria-hidden", "true");
    knob.style.cssText = "position:fixed;left:-99px;opacity:0;pointer-events:none";
    knob.append(makeSwitch());
    document.body.append(knob);
  }
  knob.click();
}

/** A new call to vibrate() cuts off the last one, so everything still to come is sent again as one pattern. */
function send() {
  clearTimeout(timer);
  const now = performance.now();
  // A knock drowns the hum around it, or it would be lost in it.
  const hits = pulses.filter((p) => p.voice === "hit");
  pulses = pulses
    .filter((p) => p.to > now + 1 && (p.voice === "hit" || !hits.some((h) => p.from < h.to + 20 && p.to > h.from - 12)))
    .sort((a, b) => a.from - b.from);
  if (document.hidden) return;

  if (IPHONE) {
    while (pulses.length && pulses[0].from <= now + 2) {
      const p = pulses.shift()!;
      if (p.voice === "hinge") lastTooth = { index: p.tooth!, at: p.from };
      tick();
    }
    if (pulses.length) timer = setTimeout(send, pulses[0].from - now);
    return;
  }
  const pattern: number[] = [];
  let at = 0;
  for (const p of pulses) {
    const from = Math.max(0, Math.round(p.from - now)), to = Math.round(p.to - now);
    if (to <= at) continue;
    if (pattern.length >= LONGEST_PATTERN) { timer = setTimeout(send, Math.max(0, at - 5)); break; }
    if (!pattern.length) pattern.push(...(from > 2 ? [0, from, to - from] : [to]));
    else if (from <= at) pattern[pattern.length - 1] += to - at;
    else pattern.push(from - at, to - from);
    at = to;
  }
  navigator.vibrate(pattern);
}

/** Puts new strokes in place of what a voice still had to come; the stroke under way finishes. */
function replace(voice: Voice, next: Pulse[]) {
  const now = performance.now();
  pulses = pulses.filter((p) => p.voice !== voice || p.from <= now);
  pulses.push(...next);
  send();
}

// ---------------------------------------------------------------- knocks
/** `beats` alternates on and off in ms, `delay` is when the first one lands. */
function hit(beats: number[], delay = 0) {
  if (!FELT) return;
  let at = performance.now() + delay;
  beats.forEach((ms, i) => {
    const long = about(ms);
    if (i % 2 === 0) pulses.push({ from: at, to: at + long, voice: "hit" });
    at += long;
  });
  send();
}

// ---------------------------------------------------------------- textures
function weave(voice: Voice, texture: Texture, start: number, from: number, to: number) {
  const out: Pulse[] = [];
  let t = from;
  while (t < to) {
    const [gap, duty] = texture(t), at = start + t * 1000;
    out.push({ from: at, to: at + Math.max(5, about(gap * duty)), voice });
    t += Math.max(CLOSEST, about(gap, 0.07)) / 1000;
  }
  return { out, t };
}

/** Something that runs until it is told to stop, woven a little ahead of time. */
const running = new Map<Voice, number>();
function run(voice: Voice, texture: Texture, longest: number) {
  if (!FELT || running.has(voice)) return;
  const start = performance.now();
  let woven = 0;
  const more = () => {
    const t = (performance.now() - start) / 1000;
    if (t > longest) return halt(voice);
    const next = weave(voice, texture, start, Math.max(woven, t), t + 1.2);
    woven = next.t;
    pulses.push(...next.out);
    send();
  };
  running.set(voice, setInterval(more, 700));
  more();
}

/** It loses speed over a few last turns instead of being cut off. */
function halt(voice: Voice) {
  if (!running.has(voice)) return;
  clearInterval(running.get(voice));
  running.delete(voice);
  let at = performance.now() + 30;
  replace(voice, [[10, 44], [8, 66], [6, 0]].map(([on, gap]) => {
    const p = { from: at, to: at + on, voice };
    at += on + gap;
    return p;
  }));
}

/** Angle between two teeth of the friction hinge, in radians. An iPhone's short tick needs more of them to run together. */
const TOOTH = IPHONE ? 0.045 : 0.075;
let lastTooth = { index: NaN, at: -1e9 };

export const haptics = {
  keyDown: () => hit([14]),
  keyUp: () => hit([7]),
  /** Two stages, like the button itself: the slack, then the contact. */
  recDown: () => hit([9, 23, 26]),
  recUp: () => hit([12]),
  /** Two teeth of the ratchet, then it drops into place. */
  dial: () => hit([7, 19, 8, 21, 22, 30, 6]),
  detent: () => hit([8]),
  latchOpen: () => hit([18, 30, 8]),
  latchClose: () => hit([34, 26, 10, 34, 6]),
  /** The catch lets go and the spring throws the tape up. */
  cassette: () => hit([20, 40, 12]),
  clunk: (delay: number) => hit([48, 24, 16, 34, 8], delay * 1000),
  /** Put down on wood: it lands, tips, and lies still. */
  setDown: () => hit([22, 44, 11, 30, 6]),
  relay: () => hit([13]),
  /** The door falls open on its spring and swings back a little. */
  doorDrop: () => hit([14, 150, 7], 170),

  /**
   * The hinge from `angle` to `goal`, closing in on it at `rate` per second. The whole swing is known the
   * moment it starts, so each tooth is laid where it will pass: a run of them at first, the last ones one by one.
   */
  hinge(angle: number, goal: number, rate: number) {
    if (!FELT) return;
    const now = performance.now(), way = Math.sign(goal - angle), out: Pulse[] = [];
    for (const p of pulses) if (p.voice === "hinge" && p.from <= now && p.from > lastTooth.at) lastTooth = { index: p.tooth!, at: p.from };
    let last = lastTooth.at;
    for (let i = way > 0 ? Math.floor(angle / TOOTH) + 1 : Math.ceil(angle / TOOTH) - 1; way && (goal - i * TOOTH) * way > 0.004 && i > 0; i += way) {
      const left = (goal - i * TOOTH) / (goal - angle);
      const at = now - (Math.log(left) / rate) * 1000;
      // Too fast to tell apart: the finger skips over some. Nor is one tooth felt twice.
      if (at - last < CLOSEST || (i === lastTooth.index && at - last < 120)) continue;
      // Slow teeth catch harder than ones it flies over.
      out.push({ from: at, to: at + about(mix(8, 13, (at - last - CLOSEST) / 70), 0.18), voice: "hinge", tooth: i });
      last = at;
    }
    replace("hinge", out);
  },

  /** The loading gears: they pick up speed, labour unevenly under the load and run down. */
  servo(seconds: number) {
    if (!FELT) return;
    const start = performance.now();
    replace("servo", weave("servo", (t) => {
      const speed = Math.min(1, t / 0.14, (seconds - t) / 0.16);
      return [mix(74, 31, speed), mix(0.16, 0.36 + 0.09 * Math.sin(t * 23), speed)];
    }, start, 0, seconds).out);
  },

  /** A cassette rubbing along the rails of the holder. Pulled out it gathers speed; pushed in it runs evenly. */
  rails(seconds: number, delay = 0, gathering = false) {
    if (!FELT) return;
    const start = performance.now() + delay * 1000;
    replace("rails", weave("rails", (t) => [gathering ? mix(68, 27, t / seconds) : about(36, 0.25), about(0.2, 0.3)], start, 0, seconds).out);
  },

  /** FF and REW: the reels spin up, and every turn of them has a heavy side. */
  wind(on: boolean) {
    if (on) run("wind", (t) => [mix(80, 29, t / 0.4), mix(0.18, 0.34 + 0.12 * Math.sin(t * 27), t / 0.3)], 8);
    else halt("wind");
  },

  /** The little zoom motor, only while the lens really moves. */
  zoom(speed: number) {
    if (speed > 0) run("zoom", () => [mix(52, 32, speed), 0.2], 8);
    else halt("zoom");
  },
};

if (FELT) document.addEventListener("visibilitychange", () => { if (document.hidden) { pulses = []; send(); } });
