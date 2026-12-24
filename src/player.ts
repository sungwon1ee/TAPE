import * as THREE from "three";
import { CSS3DObject } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import { mobile } from "./rendering";

/** The LCD is 640 x 480; the footage reaches a little past it, so no edge can peek in while the view moves. */
/** Old clips differ wildly in loudness and YouTube does not say by how much, so there is a ceiling. */
export const LOUDEST = 85;

/** iPhones and iPads stop a clip whose sound comes on without a touch. */
const TOUCH_FIRST = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** On iPhones and iPads the page cannot set how loud a clip is, only whether it is heard: there this springs back to 1. */
const probe = document.createElement("audio");
probe.volume = 0.5;

const W = 680, H = 510;
/** Room above and below the footage where YouTube puts its title and logo. */
const MARGIN = 130;
/**
 * The player is laid out this many times larger and shown smaller, which shrinks YouTube's own buttons with it.
 * Not on phones: at three pixels to the point that takes so much memory that Safari kills the page as a clip starts.
 */
const SHRINK = mobile ? 1 : 3;

/** `clip` sets how tall the player must be, `spread` how much wider than its footage a boxed-in clip is. */
type Shape = { clip: number; footage: number; spread: number; tone?: [number, number, number] };

async function measure(id: string): Promise<Shape> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  await Promise.race([img.decode(), new Promise((_, no) => setTimeout(no, 2500))]);
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, w, h).data;
  const lit = (px: number, py: number) => Math.max(d[(py * w + px) * 4], d[(py * w + px) * 4 + 1], d[(py * w + px) * 4 + 2]) > 22;
  const column = (px: number) => { let n = 0; for (let y = 0; y < h; y++) n += +lit(px, y); return n > h * 0.04; };
  const row = (py: number) => { let n = 0; for (let px = 0; px < w; px++) n += +lit(px, py); return n > w * 0.04; };
  const tone: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (const k of [0, 1, 2]) tone[k] += d[i + k] / 255 / (d.length / 4);
  let side = 0, top = 0;
  while (side < w / 2 && !column(side) && !column(w - 1 - side)) side++;
  while (top < h / 2 && !row(top) && !row(h - 1 - top)) top++;
  // Night scenes also have black edges, so only believe shapes that cameras make.
  const wide = 1 - (side * 2) / w, tall = 1 - (top * 2) / h;
  const near = (v: number, list: number[]) => list.find((t) => Math.abs(v - t) < 0.02) ?? 1;
  const ch = near(tall, [0.5625, 0.75, 0.889]);
  // Bars on all four sides are burnt into a wide clip; bars at the sides alone mean it is upright.
  const boxed = ch < 1 && Math.abs(wide - 0.75) < 0.02;
  const cw = boxed ? 0.75 : ch < 1 ? 1 : near(wide, [0.4219, 0.5, 0.5625, 0.75]);
  return { clip: boxed || cw === 1 ? 4 / 3 : cw * (4 / 3), footage: (cw / ch) * (4 / 3), spread: boxed ? 1 / 0.75 : 1, tone };
}

/**
 * The real YouTube player, placed in 3D exactly behind the LCD, which becomes a
 * hole in the canvas while a clip plays. The player is made taller than the clip
 * and enlarged until the footage alone covers the LCD, so titles and the logo
 * fall outside the panel.
 */
export class Player {
  readonly object: CSS3DObject;
  onPlaying = () => {};
  onEnded = () => {};
  onFail = () => {};
  private yt?: YT.Player;
  private ready?: Promise<YT.Player>;
  private watchdog = 0;
  private turn = 0;
  private volume = 70;
  private fade = 0;
  private shapes = new Map<string, Promise<Shape>>();
  /** True once only footage is on show, with none of YouTube's own buttons. */
  clean = false;
  /** Roughly the colour of the light coming off the clip. */
  readonly tone = new THREE.Color(0.4, 0.4, 0.4);
  private fresh = false;
  private held: number | null = null;
  private settle = 0;
  private guard = 0;
  /** Paused while YouTube's buttons were still up: the clip freezes once they are gone. */
  private freezeNext = false;
  /** Asked to carry on from a standing picture, and not moving yet. */
  private resuming = false;
  private size?: [number, number];
  private unmuted = -Infinity;
  /** Clips run without sound until the viewer touches the page. */
  private silent = TOUCH_FIRST;

  constructor() {
    addEventListener("click", () => {
      if (!this.mutedByBrowser) return;
      this.silent = false;
      this.fadeIn(500);
    });
    addEventListener("resize", () => this.fit());
    // A phone stops the clip when the page goes out of sight.
    document.addEventListener("visibilitychange", () => { if (!document.hidden && (this.fresh || this.resuming)) this.yt?.playVideo?.(); });
    const box = document.createElement("div");
    box.className = "tube";
    box.append(document.createElement("div"));
    this.object = new CSS3DObject(box);
  }

  /** True while a clip is running that the next touch gives its sound. */
  get mutedByBrowser() { return this.silent && this.clean && this.held === null && this.volume > 0; }

  prepare() {
    return (this.ready ??= new Promise<YT.Player>((resolve, reject) => {
      const start = () => {
        this.yt = new YT.Player(this.object.element.firstElementChild as HTMLElement, {
          width: W,
          height: H + MARGIN * 2,
          playerVars: { controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => resolve(this.yt!),
            onStateChange: ({ data }) => {
              if (data === YT.PlayerState.PLAYING) this.started();
              if (data === YT.PlayerState.PAUSED) this.stopped();
              if (data === YT.PlayerState.ENDED && this.held === null && !this.fresh) { this.quit(); this.onEnded(); }
            },
            onError: () => { this.quit(); this.onFail(); },
          },
        });
      };
      if (window.YT?.Player) return start();
      (window as unknown as { onYouTubeIframeAPIReady: () => void }).onYouTubeIframeAPIReady = start;
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = () => reject(new Error("YouTube is unreachable"));
      document.head.append(s);
    }));
  }

  /**
   * On an iPhone on its side YouTube moves its picture over by the width of the notch and cuts off
   * the other end. Laid out larger and shown smaller, that costs so much less that it fits in what
   * reaches past the LCD on both sides.
   */
  private fit() {
    if (!this.yt || !this.size) return;
    const notch = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--notch")) || 0, k = notch ? Math.max(2, SHRINK) : SHRINK;
    this.yt.setSize(Math.round(this.size[0] * k), Math.round(this.size[1] * k));
    const style = this.yt.getIframe().style;
    style.scale = `${1 / k}`;
    style.translate = `calc(-50% - ${notch / k / 2}px) -50%`;
  }

  /**
   * Finds the footage inside the black bars of the 4:3 thumbnail. YouTube fits
   * the thumbnail the way the player fits the clip, bars burnt into the clip included.
   */
  private shape(id: string) {
    let s = this.shapes.get(id);
    if (!s) this.shapes.set(id, (s = measure(id).catch(() => ({ clip: 4 / 3, footage: 16 / 9, spread: 1 }))));
    return s;
  }

  async play(id: string) {
    const turn = ++this.turn;
    this.quit();
    const [yt, { clip, footage, spread, tone }] = await Promise.all([this.prepare(), this.shape(id)]);
    if (turn !== this.turn) return;
    if (tone) this.tone.setRGB(...tone, THREE.SRGBColorSpace).multiplyScalar(2.2);
    // Enlarge until the footage covers the whole panel, a hair over so no edge shows.
    const w = Math.max(W, H * footage) * spread * 1.015;
    this.size = [w, w / clip + MARGIN * 2];
    this.fit();
    yt.setVolume(this.volume);
    yt.mute();
    this.fresh = true;
    yt.loadVideoById(id);
    this.watchdog = window.setTimeout(() => this.onFail(), 10000);
  }

  /**
   * YouTube shows its own buttons for almost four seconds after a clip starts or
   * jumps. That time runs unseen, slowly, so hardly any of the clip is missed.
   */
  private started() {
    clearTimeout(this.watchdog);
    if (this.resuming) {
      this.resuming = false;
      this.fadeIn(500);
      return this.watchEnd();
    }
    if (!this.fresh) return;
    this.fresh = false;
    this.yt!.setPlaybackRate(0.25);
    const turn = this.turn;
    this.settle = window.setTimeout(() => {
      if (turn !== this.turn) return;
      this.yt!.setPlaybackRate(1);
      this.clean = true;
      if (this.freezeNext) return this.freeze();
      this.fadeIn(2500);
      this.onPlaying();
      this.watchEnd();
    }, 4000);
  }

  /** Leaves just before the end, ahead of YouTube's wall of suggestions. */
  private watchEnd() {
    clearInterval(this.guard);
    this.guard = window.setInterval(() => {
      const left = this.yt!.getDuration() - this.yt!.getCurrentTime();
      if (this.held === null && this.yt!.getDuration() > 0 && left < 0.35) { this.quit(); this.yt!.mute(); this.onEnded(); }
    }, 100);
  }

  /** The browser, not the viewer, stopped the clip: carry on without sound rather than show a frozen frame. */
  private stopped() {
    if (!this.clean || this.held !== null || this.resuming) return;
    if (!TOUCH_FIRST && performance.now() - this.unmuted > 1500) return;
    this.quit();
    this.silent = true;
    this.fresh = true;
    this.yt!.mute();
    this.yt!.playVideo();
  }

  /** Sound swells up instead of jumping in, which leaves time to turn a loud clip down. */
  private fadeIn(ms: number) {
    clearInterval(this.fade);
    if (this.volume === 0 || this.silent) return;
    const yt = this.yt!, since = performance.now();
    yt.setVolume(Math.round(this.volume * 0.1));
    yt.unMute();
    this.unmuted = since;
    this.fade = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - since) / ms);
      yt.setVolume(Math.round(this.volume * (0.1 + 0.9 * t * t)));
      if (t === 1) clearInterval(this.fade);
    }, 80);
  }

  private quit() {
    clearInterval(this.fade);
    clearTimeout(this.watchdog);
    clearTimeout(this.settle);
    clearInterval(this.guard);
    this.freezeNext = false;
    this.resuming = false;
    this.held = null;
    this.clean = false;
  }

  /** Stops the clip for good. */
  halt() { this.turn++; this.quit(); this.fresh = false; this.yt?.pauseVideo?.(); }

  /** Leaves the picture standing on the frame it had reached. */
  pause() {
    if (this.clean) this.freeze();
    else this.freezeNext = true;
  }

  private freeze() {
    clearInterval(this.fade);
    clearInterval(this.guard);
    this.freezeNext = false;
    this.resuming = false;
    this.held = this.yt!.getCurrentTime();
    this.yt!.mute();
    this.yt!.pauseVideo();
  }

  /**
   * Carries on in plain sight from the frame it stood on. YouTube puts a pause sign in the middle
   * for a few seconds, but hiding that behind snow looked as if the clip was loading all over again.
   */
  resume() {
    if (!this.yt) return;
    if (this.freezeNext) { this.freezeNext = false; return; }
    if (this.held === null) return;
    this.held = null;
    this.resuming = true;
    this.yt.playVideo();
  }

  time() { return this.held ?? this.yt?.getCurrentTime?.() ?? 0; }

  /** True where only the device's own keys set the loudness. */
  get onOrOff() { return probe.volume !== 0.5; }

  changeVolume(by: number) {
    this.volume = this.onOrOff ? (by > 0 ? LOUDEST : 0) : Math.max(0, Math.min(LOUDEST, this.volume + by));
    clearInterval(this.fade);
    this.yt?.setVolume?.(this.volume);
    if (this.volume === 0) this.yt?.mute?.();
    else if (!this.silent && this.clean && this.held === null) this.yt?.unMute?.();
    return this.volume;
  }
}
