import { randomClip, type Clip, type TapeInfo } from "./library";
import { LOUDEST, type Player } from "./player";
import { sign, type Line } from "./osd";
import type { Screen } from "./screen";
import { sound } from "./sound";

export type Power = "vtr" | "off" | "camera";
type Transport = "stopped" | "threading" | "searching" | "playing" | "paused";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clock = (s: number) => [s / 3600, (s / 60) % 60, s % 60].map((n, i) => String(Math.floor(n)).padStart(i ? 2 : 1, "0")).join(":");
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const dateCode = (year: number, month: number, day: number) => `${MONTHS[month]}.${String(day).padStart(2, " ")} ${year}`;

/** The first clips of a tape that play always show a person or an animal. */
const OPENING = 3;

/** The rules of the machine: what each control does, and what it refuses to do. */
export class Deck {
  power: Power = "off";
  tape: TapeInfo | null = null;
  transport: Transport = "stopped";
  recording = false;
  lcdOpen = false;
  doorBusy = false;
  zoom = 0;
  clip: Clip | null = null;
  reelSpeed = 0;
  onChange = () => {};
  onPictureWanted = () => {};

  private history: Clip[] = [];
  private position = -1;
  /** Clips of this tape that would not play. */
  private failed = 0;
  private job = 0;
  /** Seconds of tape past the heads since it was put in. */
  private counter = 0;
  private ticked = performance.now();
  private level = 0;
  private volumeUntil = 0;
  private zoomShown = 0;
  private zoomUntil = 0;
  /** Stays up while the tape winds on to the next clip. */
  private stamp = "";
  private notice = "";
  private noticeUntil = 0;
  private booted = false;
  private revealAt = 0;

  constructor(private screen: Screen, private player: Player) {
    player.onPlaying = () => {
      if (this.transport !== "searching") return;
      const job = this.job;
      setTimeout(() => {
        if (job !== this.job || this.transport !== "searching") return;
        this.transport = "playing";
        this.reelSpeed = 1;
        sound.motor(1);
        sound.snow(false);
        this.onChange();
      }, Math.max(0, this.revealAt - performance.now()));
    };
    player.onEnded = () => { if (this.transport === "playing") void this.seek(1, false); };
    player.onFail = () => { if (this.transport === "searching") { this.failed++; void this.seek(1, false); } };
  }

  get showingVideo() {
    return (this.transport === "playing" || this.transport === "paused") && this.power === "vtr" && this.lcdOpen;
  }

  private say(text: string, ms = 1800) {
    this.notice = text;
    this.noticeUntil = performance.now() + ms;
  }

  private halt() {
    this.job++;
    this.player.halt();
    this.reelSpeed = 0;
    sound.motor(0);
    sound.snow(false);
  }

  async setPower(p: Power) {
    if (p === this.power) return;
    if (this.recording) this.stopRecording();
    if (this.transport !== "stopped") sound.relay();
    this.halt();
    this.transport = "stopped";
    this.power = p;
    this.booted = false;
    this.onChange();
    if (p === "off") return;
    if (p === "vtr") this.player.prepare().catch(() => this.say("NO SIGNAL", 6000));
    const job = this.job;
    await wait(420);
    if (job !== this.job && this.power !== p) return;
    this.booted = true;
    sound.beep();
    this.onChange();
  }

  setLcd(open: boolean) {
    if (open === this.lcdOpen) return;
    this.lcdOpen = open;
    // Closing the panel stops the tape rather than leaving sound playing unseen.
    if (!open && this.transport === "playing") this.pause();
    this.onChange();
  }

  /** Resolves once the machine has started up and the panel is open. */
  async whenReady() {
    for (let i = 0; i < 60 && !(this.booted && this.lcdOpen); i++) await wait(100);
  }

  /** True when the transport can take a command now. */
  private usable() {
    if (this.power !== "vtr" || !this.booted || this.doorBusy) return false;
    if (!this.tape) { this.say("NO TAPE"); sound.beep(3); return false; }
    return true;
  }

  async play() {
    if (this.power === "off") return;
    if (!this.usable()) return;
    if (this.transport === "playing") return this.pause();
    if (this.transport === "paused") {
      sound.relay();
      sound.motor(1);
      this.reelSpeed = 1;
      this.transport = "playing";
      this.player.resume();
      this.onPictureWanted();
      return this.onChange();
    }
    if (this.transport !== "stopped") return;
    // The tape has to be pulled round the drum before there is a picture.
    this.transport = "threading";
    const job = ++this.job;
    sound.servo(0.75, 150, 210);
    this.reelSpeed = 0.5;
    this.onPictureWanted();
    this.onChange();
    await wait(780);
    if (job !== this.job) return;
    sound.relay();
    if (this.position >= 0) await this.load(this.history[this.position], 700);
    else await this.seek(1, false);
  }

  private pause() {
    this.player.pause();
    this.transport = "paused";
    this.reelSpeed = 0;
    sound.relay();
    sound.motor(0);
    this.onChange();
  }

  /** A clip on show stands still where it is; anything else winds down to the blue screen. */
  stop() {
    if (this.power !== "vtr" || this.transport === "stopped" || this.transport === "paused") return;
    if (this.transport === "playing") return this.pause();
    this.halt();
    sound.relay();
    this.transport = "stopped";
    this.onChange();
  }

  /** FF and REW wind the tape to the next or previous clip. */
  async seek(direction: 1 | -1, byHand = true) {
    if (!this.usable() || !this.tape) return;
    if (byHand && this.transport === "threading") return;
    if (direction < 0 && this.position <= 0) { this.say("START OF TAPE"); sound.beep(2); return; }
    const job = ++this.job;
    this.player.halt();
    this.transport = "searching";
    if (byHand) { sound.relay(); this.onPictureWanted(); }
    this.reelSpeed = byHand ? 7 * direction : 1;
    sound.motor(byHand ? 6 : 1);
    sound.snow(true);
    this.clip = null;
    this.onChange();
    let next: Clip;
    try {
      if (this.position + direction < this.history.length) next = this.history[this.position + direction];
      else {
        next = await randomClip(this.tape.key, new Set(this.history.map((c) => c.videoId)), this.history.length - this.failed < OPENING);
        if (job !== this.job) return;
        this.history.push(next);
      }
    } catch {
      this.stop();
      this.say("TAPE ERROR", 4000);
      return;
    }
    this.position += direction;
    if (byHand) {
      // The clip is fetched while the tape is still winding, to save the wait.
      setTimeout(() => {
        if (job !== this.job) return;
        sound.relay();
        this.reelSpeed = 1;
        sound.motor(1);
      }, 1000);
    }
    await this.load(next, byHand ? 1500 : 900, byHand);
  }

  private async load(clip: Clip, minimumSnow: number, winding = false) {
    this.transport = "searching";
    if (!winding) { this.reelSpeed = 1; sound.motor(1); }
    sound.snow(true);
    this.clip = clip;
    this.revealAt = performance.now() + minimumSnow;
    this.onChange();
    try {
      await this.player.play(clip.videoId);
    } catch {
      this.stop();
      this.say("NO SIGNAL", 6000);
    }
  }

  record() {
    if (this.power === "vtr") return this.say("TURN DIAL TO CAMERA");
    if (this.power !== "camera" || !this.booted || this.doorBusy) return;
    if (!this.tape) { this.say("NO TAPE"); sound.beep(3); return; }
    if (this.recording) return this.stopRecording();
    this.recording = true;
    this.reelSpeed = 1;
    setTimeout(() => { if (this.recording) { sound.relay(); sound.motor(1); } }, 160);
    sound.beep();
    this.onChange();
  }

  private stopRecording() {
    this.recording = false;
    this.reelSpeed = 0;
    sound.motor(0);
    sound.relay();
    sound.beep(2);
    this.onChange();
  }

  volume(by: number) {
    if (this.power !== "vtr" || !this.booted) return;
    this.level = this.player.changeVolume(by) / LOUDEST;
    this.volumeUntil = performance.now() + 1800;
    if (by > 0 && this.player.onOrOff) this.say("USE DEVICE VOLUME");
  }

  /** Tape leaves the machine; returns what was inside. */
  unload() {
    if (this.recording) this.stopRecording();
    if (this.transport !== "stopped") { this.halt(); this.transport = "stopped"; }
    const t = this.tape;
    this.tape = null;
    this.history = [];
    this.position = -1;
    this.failed = 0;
    this.stamp = "";
    this.clip = null;
    this.onChange();
    return t;
  }

  insert(t: TapeInfo) {
    this.tape = t;
    this.counter = 0;
    this.onChange();
  }

  update() {
    // By the clock, not by frames: tape and sound run on when the page is slow or hidden.
    const now = performance.now(), dt = (now - this.ticked) / 1000;
    this.ticked = now;
    if (this.recording || this.transport === "playing") this.counter += dt;
    else if (this.transport === "searching" && Math.abs(this.reelSpeed) > 1) this.counter = Math.max(0, this.counter + this.reelSpeed * 11 * dt);
    this.draw();
  }

  /** Only what the real machine shows, where it shows it. What the clip is called belongs on the paper below. */
  private draw() {
    const now = performance.now(), s = this.screen, LAST = 10;
    if (this.power === "off" || !this.booted) { s.picture = "off"; return s.print([]); }
    const lines: Line[] = [{ col: 0, row: LAST - 1, s: sign("▣"), align: "right" }];
    if (!this.tape && now % 1000 < 600) lines.push({ col: 0, row: 5, s: `${sign("▤")} ${sign("▲")}`, align: "center" });
    // The volume scale has row 7 to itself.
    if (now < this.noticeUntil) lines.push({ col: 0, row: now < this.volumeUntil ? 4 : 7, s: this.notice, align: "center" });
    else if (this.showingVideo && this.player.mutedByBrowser) lines.push({ col: 0, row: 7, s: "TAP FOR SOUND", align: "center" });
    if (now < this.volumeUntil) {
      const level = Math.round(this.level * 10);
      lines.push({ col: 0, row: LAST - 3, s: "VOL" }, { col: 0, row: LAST - 2, s: sign("|".repeat(level) + "·".repeat(10 - level)) });
    }
    /** What the transport is doing, with the counter under it. */
    const status = (mode: string, room: number, red = false) => {
      lines.push({ col: 0, row: 0, s: mode, align: "right", red });
      if (this.tape) lines.push({ col: room, row: 0, s: sign("8"), align: "right" }, { col: 0, row: 1, s: clock(this.counter), align: "right" });
    };

    if (this.power === "camera") {
      s.picture = "camera";
      const d = new Date(), hour = d.getHours();
      status(this.recording ? "REC" : "STBY", 5);
      if (this.recording) lines.push({ col: 3, row: 0, s: sign("●"), align: "right", red: true });
      lines.push({ col: 0, row: LAST, s: dateCode(d.getFullYear(), d.getMonth(), d.getDate()) }, { col: 0, row: LAST, s: `${hour % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`, align: "right" });
      // The zoom scale comes up only while the lens is moving.
      if (Math.abs(this.zoom - this.zoomShown) > 0.001) { this.zoomShown = this.zoom; this.zoomUntil = now + 1500; }
      if (now < this.zoomUntil) lines.push({ col: 0, row: 0, s: "W", bar: this.zoom }, { col: 5.4, row: 0, s: "T" });
      return s.print(lines);
    }

    s.picture = this.transport === "searching" || ((this.transport === "playing" || this.transport === "paused") && !this.player.clean) ? "snow" : "blue";
    const winding = this.reelSpeed > 1 ? "▶▶" : this.reelSpeed < 0 ? "◀◀" : "▶";
    if (this.tape) status(sign({ stopped: "■", threading: "▶", searching: winding, playing: "▶", paused: "❙" }[this.transport]), 3);
    if (this.clip) {
      const [y, m, d] = this.clip.publishedAt.slice(0, 10).split("-").map(Number);
      this.stamp = dateCode(y, m - 1, d);
    }
    if (this.stamp) lines.push({ col: 0, row: LAST, s: this.stamp });
    s.print(lines);
  }
}
