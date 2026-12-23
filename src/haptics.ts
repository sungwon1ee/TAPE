/**
 * What the machine does to the hand holding it. Motors in phones only know on and off, so weight is
 * made with time: a light key is one short tick, a heavy catch a long knock with a rattle after it.
 * Android gets these patterns; iPhones only have the tick of a switch, so there each knock is one tick.
 */
type Pulse = { from: number; to: number; hum: boolean };

const ANDROID = "vibrate" in navigator && matchMedia("(pointer: coarse)").matches;
const IPHONE = !ANDROID && matchMedia("(pointer: coarse)").matches && "switch" in HTMLInputElement.prototype;

let pulses: Pulse[] = [];
let lastTick = 0, lastDetent = 0;

let knob: HTMLLabelElement | undefined;
/** Safari ticks when a switch flips. Newer versions of iOS may ignore one that no finger touched. */
function tick() {
  const now = performance.now();
  if (now - lastTick < 28) return;
  lastTick = now;
  if (!knob) {
    knob = document.createElement("label");
    knob.setAttribute("aria-hidden", "true");
    knob.style.cssText = "position:fixed;left:-99px;opacity:0;pointer-events:none";
    const input = Object.assign(document.createElement("input"), { type: "checkbox", tabIndex: -1 });
    input.setAttribute("switch", "");
    knob.append(input);
    document.body.append(knob);
  }
  knob.click();
}

/** A new call to vibrate() cuts off the last one, so everything still to come is sent again as one pattern. */
function send() {
  const now = performance.now();
  pulses = pulses.filter((p) => p.to > now + 1).sort((a, b) => a.from - b.from);
  const pattern: number[] = [];
  let at = now;
  for (const p of pulses) {
    const from = Math.max(p.from, now);
    if (!pattern.length) pattern.push(...(from - now > 2 ? [0, from - now] : []), p.to - from);
    else if (from <= at + 1) pattern[pattern.length - 1] += Math.max(0, p.to - at);
    else pattern.push(from - at, p.to - from);
    at = Math.max(at, p.to);
    if (pattern.length > 90) break;
  }
  navigator.vibrate(pattern.map(Math.round));
}

/** `beats` alternates on and off in ms, `delay` is when the first one lands. */
function feel(beats: number[], delay = 0, hum = false) {
  if (IPHONE) {
    if (hum) return;
    if (delay < 5) tick(); else setTimeout(tick, delay);
    return;
  }
  if (!ANDROID) return;
  let at = performance.now() + delay;
  beats.forEach((ms, i) => {
    if (i % 2 === 0) pulses.push({ from: at, to: at + ms, hum });
    at += ms;
  });
  send();
}

export const haptics = {
  keyDown: () => feel([14]),
  keyUp: () => feel([7]),
  /** Two stages, like the button itself: the slack, then the contact. */
  recDown: () => feel([9, 23, 26]),
  recUp: () => feel([12]),
  dial: () => feel([8, 45, 20]),
  /** The friction hinge, tooth by tooth. */
  detent() {
    const now = performance.now();
    if (now - lastDetent < 45) return;
    lastDetent = now;
    feel([8]);
  },
  latchOpen: () => feel([18, 30, 8]),
  latchClose: () => feel([34, 26, 10]),
  cassette: () => feel([20, 60, 12]),
  clunk: (delay: number) => feel([48, 24, 16, 34, 8], delay * 1000),
  setDown: () => feel([22, 40, 7]),
  relay: () => feel([13]),
  /** A small motor running: `strength` is how much of each turn is felt. */
  motor(seconds: number, strength = 0.35) {
    const turn = 34, on = turn * strength;
    feel(Array.from({ length: Math.min(80, Math.round((seconds * 1000) / turn) * 2 - 1) }, (_, i) => (i % 2 ? turn - on : on)), 0, true);
  },
  motorOff() {
    if (!ANDROID || !pulses.some((p) => p.hum)) return;
    pulses = pulses.filter((p) => !p.hum);
    send();
  },
};
