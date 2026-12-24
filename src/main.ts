import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS3DRenderer } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import gsap from "gsap";
import { loadFonts, paperTile } from "./art";
import { Camcorder, type PartName } from "./camcorder";
import { makeCassette } from "./cassette";
import { poster } from "./poster";
import { Deck, type Power } from "./deck";
import { follow, plan, type Route } from "./route";
import { Film } from "./film";
import { lacquer, ground } from "./finish";
import { lightRoom, loadCamera, partShare } from "./bounce";
import { TAPES, type TapeInfo } from "./library";
import { Player } from "./player";
import { Screen } from "./screen";
import { feelThrough, haptics } from "./haptics";
import { sound } from "./sound";
import { softShadows } from "./shadow";
import { Spring } from "./spring";
import { Glass } from "./glass";
import { bareWalls, ROOM, surface } from "./room";
import { mobile, RenderScale, trackMotion } from "./rendering";
import { roomScene, Sun } from "./sun";
import { daylight } from "./window";
import { BodyReflections } from "./reflections";

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const stage = $("#stage");
const { degToRad, clamp } = THREE.MathUtils;

/** Moves the loading bar to `from`. Until the next call it creeps on towards `to`. In index.html, where it runs before the engine is here. */
declare const wound: (from: number, to: number) => void;
/** Lets the page draw, and the bar move, between two long stretches of work. */
const breathe = () => new Promise((r) => setTimeout(r));
wound(0.3, 0.4);

// Only the lettering painted into the 3D textures needs fonts before drawing.
const fonts = loadFonts();

// ---------------------------------------------------------------- renderers
const css = new CSS3DRenderer();
stage.append(css.domElement);
// Film already multisamples the 3D scene. The canvas only receives a full-screen quad.
const renderer = new THREE.WebGLRenderer({ alpha: true, depth: false });
softShadows(renderer);
renderer.debug.checkShaderErrors = import.meta.env.DEV; // asking makes the page wait for every shader
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.domElement.setAttribute("aria-label", "3D 캠코더. 버튼을 눌러 조작하세요.");
stage.append(renderer.domElement);
feelThrough(renderer.domElement);
const film = new Film(renderer);

const scene = new THREE.Scene();
// tick() updates world matrices once for all views, including the feed and cube reflections.
scene.matrixWorldAutoUpdate = false;
scene.background = new THREE.Color("#e2d4b4");
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(roomScene(), 0.02).texture;
pmrem.dispose();
scene.environmentIntensity = 1.28;
const cssScene = new THREE.Scene();
const FOV = 28;
const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 520);

// ---------------------------------------------------------------- set
const FLOOR = -3.96;
// Walls and paper take less of the room's bounce than the machine, which keeps the leaf shadows deep.
const dim = (part: THREE.Object3D) => part.traverse((o) => {
  if (o instanceof THREE.Mesh) Object.assign(o.material, { envMap: scene.environment, envMapIntensity: 0.4 });
});
let refreshScene = true, reflected = -1, lensSeen = false;
function roomChanged() {
  refreshScene = true;
  reflected = -1;
  lensSeen = false;
}
renderer.domElement.addEventListener("webglcontextrestored", roomChanged);
const sweep = surface("wall", 124, 220, [2.4, 4.3], roomChanged);
sweep.material.color.set("#eef0f2").multiplyScalar(1.5);
sweep.position.set(2, 60, -30.2);
// The grain runs along the desk, from left to right. Pointing at the viewer it is squashed by perspective into swirls.
const desk = surface("oak", 180, 180, [6.4, 6.4], roomChanged, Math.PI / 2);
let posterUp = () => {}, roomBuilt = () => {};
const hung = new Promise<void>((done) => { posterUp = done; });
const built = new Promise<void>((done) => { roomBuilt = done; });
const wall = poster(async (print) => {
  dim(print);
  lightRoom(print);
  await built; // its shaders depend on every lamp in the room
  await film.prepare(scene, camera, print);
}, () => { roomChanged(); posterUp(); });
lacquer(desk);
desk.rotation.x = -Math.PI / 2;
desk.position.set(0, FLOOR, 40);
const plain = bareWalls(sweep.material);
scene.add(sweep, desk, plain);
[sweep, desk, plain].forEach(dim);
// Let the machine and paper fill depth before shading the large surfaces behind them.
sweep.renderOrder = desk.renderOrder = plain.renderOrder = 1;

// Late sun through a window, and the blue-grey daylight that fills its shadows.
const sun = new Sun();
scene.add(sun.light, sun.light.target, sun.dust, new THREE.HemisphereLight("#dde2ea", "#e0d3ba", 0.65));

// ---------------------------------------------------------------- machine
const screen = new Screen();
await fonts;
const cam = new Camcorder(screen.material);
wound(0.45, 0.5);
await breathe();
scene.add(cam.group);
const glass = new Glass(Camcorder.SCREEN_W, Camcorder.SCREEN_H, Camcorder.PANE, sun.light, sun.cookie, screen.osd, screen.blank);
cam.hole.frustumCulled = false;
cam.hole.material = glass.window;
cam.screen.add(glass.sheet);
glass.sheet.position.z = 0.003;
cam.anchors.screen.add(glass.border);
glass.border.position.set(-Camcorder.PANE.x, -Camcorder.PANE.y, 0.005);
// The picture lights the rim, the keys and whatever stands near the panel.
const spill = new THREE.PointLight("#ffffff", 0, 16, 2);
// It follows the panel in tick(), because a part of the camcorder would go out whenever the room is photographed without it.
scene.add(spill);
const player = new Player();
cssScene.add(player.object);
player.object.scale.setScalar(Camcorder.SCREEN_W / 640);
const deck = new Deck(screen, player);

const lensCamera = new THREE.PerspectiveCamera(50, 4 / 3, 0.5, 200);
const lensSpring = new Spring(50, 60, 14);

const spots: [number, number, number][] = [[-16.5, 9, 0.25], [-1.5, 13, -0.1], [7.5, 12, 0.09], [15.5, 6.5, -0.2], [17, -3.5, 0.14]];
const cassettes = TAPES.map((info, i) => {
  const node = makeCassette(info, i);
  const [x, z, r] = spots[i];
  const home = { p: new THREE.Vector3(x, FLOOR + 0.59, z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, r)) };
  node.position.copy(home.p);
  node.quaternion.copy(home.q);
  node.traverse((o) => (o.userData.tape = i));
  scene.add(node);
  return { info, node, home, desk: home, moving: false };
});
cassettes[0].node.visible = false;
deck.insert(TAPES[0]);

// Compile the off-screen materials together, including the LCD and the hidden sides of the tapes.
// The poster can finish independently even if the thumbnail server is slow.
const bodyReflections = new BodyReflections(cassettes.map(c => c.node), sun.light);
const hiddenInRoom = [cam.group, sun.dust, spill];
lightRoom(cam.group, "camera");
lightRoom(desk, "desk");
ground(desk, cassettes.map(c => c.node));
lightRoom(scene);
const pictures = new Promise<void>((done) => { THREE.DefaultLoadingManager.onLoad = done; });
Promise.all([pictures, hung]).then(() => loadCamera(cam)).then(() => {
  const seen = document.body.classList.contains("ready");
  refreshScene = true;
  gsap.to(partShare, { value: 1, duration: seen ? 1.2 : 0, onUpdate: () => { refreshScene = true; } });
}).catch((error) => console.warn("Using room light only", error));
scene.add(wall);
roomBuilt();
wound(0.5, 0.65);
await Promise.all([film.prepare(scene, camera), film.prepare(scene, camera, daylight(1)), film.preparePasses(), sun.prepare(renderer), hung]);
{
  const all = new THREE.PerspectiveCamera(60, 1, 1, 520);
  all.position.set(0, 20, 86);
  all.updateMatrixWorld();
  scene.updateMatrixWorld();
  await film.warm(scene, all, sun.light, (share) => wound(0.65 + share * 0.3, 0.65 + share * 0.3));
}

// ---------------------------------------------------------------- viewpoints
type View = "home" | "screen" | "door";
const orbit = new OrbitControls(camera, renderer.domElement);
Object.assign(orbit, { enableDamping: true, dampingFactor: 0.07, enablePan: false, minDistance: 14, maxDistance: 120, maxPolarAngle: degToRad(94), minPolarAngle: degToRad(25) });
let view: View = "home";

const portrait = () => camera.aspect < 1;

/** Tapes line up here, facing the viewer, whenever it is time to choose one. */
const PICK_FROM = new THREE.Vector3(0.3, 0.85, 0.7).normalize();
const pickYaw = Math.atan2(PICK_FROM.x, PICK_FROM.z);
function trayPose(i: number) {
  const right = new THREE.Vector3(Math.cos(pickYaw), 0, -Math.sin(pickYaw));
  const near = new THREE.Vector3(Math.sin(pickYaw), 0, Math.cos(pickYaw));
  const [col, row] = portrait() ? [(i % 2) * 8.7 - 4.35, Math.floor(i / 2) * 6.4 + 14.5] : [(i % 2) * 8.7 + 16.5, Math.floor(i / 2) * 6.4 - 1.5];
  const p = right.multiplyScalar(col).addScaledVector(near, row).setY(FLOOR + 0.59);
  return { p, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, pickYaw)) };
}

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => new THREE.Vector3(x, y, z))));

/** Pulls the camera back along `from` until every point fits, clear of the controls below. */
function frame(points: THREE.Vector3[], from: THREE.Vector3, margin: { side: number; top: number; bottom: number }): [THREE.Vector3, THREE.Vector3] {
  const back = from.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
  const up = back.clone().cross(right);
  const tan = Math.tan(degToRad(FOV / 2));
  const flat = points.map((p) => [p.dot(right), p.dot(up), p.dot(back)]);
  const mid = [0, 1, 2].map((k) => (Math.min(...flat.map((q) => q[k])) + Math.max(...flat.map((q) => q[k]))) / 2);
  const useX = tan * camera.aspect * (1 - margin.side * 2), useY = tan * (1 - margin.top - margin.bottom);
  const d = Math.max(...flat.map(([x, y, z]) => z - mid[2] + Math.max(Math.abs(x - mid[0]) / useX, Math.abs(y - mid[1]) / useY)));
  const target = right.multiplyScalar(mid[0]).addScaledVector(up, mid[1] + (margin.top - margin.bottom) * d * tan).addScaledVector(back, mid[2]);
  return [target.clone().addScaledVector(back, d), target];
}

function viewpoint(v: View): [THREE.Vector3, THREE.Vector3] {
  const tall = portrait();
  if (v === "screen") {
    // Work out where the open panel faces even if it is still swinging.
    const angle = cam.lcd.rotation.y;
    cam.lcd.rotation.y = -Camcorder.LCD_OPEN;
    cam.group.updateMatrixWorld(true);
    const corners = box(-4.4, 4.4, -4.0, 3.0, 0, 0.1).map((p) => cam.anchors.screen.localToWorld(p));
    const out = new THREE.Vector3(0, 0.04, 1).transformDirection(cam.anchors.screen.matrixWorld);
    cam.lcd.rotation.y = angle;
    return frame(corners, out, tall ? { side: 0.03, top: 0.1, bottom: 0.2 } : { side: 0.08, top: 0.07, bottom: 0.13 });
  }
  if (v === "door") {
    const tapes = TAPES.flatMap((_, i) => {
      const { p } = trayPose(i);
      return box(p.x - 3.5, p.x + 3.5, p.y, p.y + 0.6, p.z - 3.5, p.z + 3.5);
    });
    return frame([...box(-2.5, 8.5, FLOOR, 5.5, -7, 7), ...tapes], PICK_FROM, { side: 0.04, top: 0.05, bottom: tall ? 0.15 : 0.12 });
  }
  return tall
    // With the panel shut the camcorder itself takes the middle; open, there has to be room for both.
    ? frame(lcdGoal > 0.35 ? box(-12.2, 4.6, FLOOR, 5, 0, 7.5) : box(-8.1, 6.3, FLOOR, 5, 0, 7.5), new THREE.Vector3(-0.2, 0.13, 1), { side: 0.03, top: 0.44, bottom: 0.2 })
    : frame([...box(-14, 14, FLOOR, 5, 0, 6), new THREE.Vector3(0, FLOOR, 13)], new THREE.Vector3(-0.2, 0.12, 1), { side: 0.1, top: 0.36, bottom: 0.06 });
}

/**
 * The walls are solid. Going round to the front, the camera comes closer instead of
 * passing through the poster, and returns to the distance the viewer chose (`reach`)
 * once there is room again. `shown` is the distance it really had in the last frame.
 */
const WALL_GAP = 3;
let reach = 0, shown = 0;
const arm = new THREE.Vector3();
function stepBack() {
  const now = arm.subVectors(camera.position, orbit.target).length();
  // Between frames only the wheel or a pinch changes the distance. Moving in counts from what is on screen.
  reach = !shown || now < shown - 1e-3 ? now : Math.min(orbit.maxDistance, reach * (now / shown));
  camera.position.copy(orbit.target).addScaledVector(arm, reach / now);
}
function stayInRoom() {
  arm.subVectors(camera.position, orbit.target);
  let k = 1;
  for (const a of ["x", "y", "z"] as const) {
    if (a === "y" && arm.y < 0) continue; // the desk has its own rule
    // On a narrow window the opening view stands behind the wall at the viewer's back, which is not drawn from there.
    const far = a === "z" ? Math.max(ROOM.max.z - WALL_GAP, homeZ) : ROOM.max[a] - WALL_GAP;
    const wall = arm[a] < 0 ? ROOM.min[a] + WALL_GAP : far;
    if (arm[a]) k = Math.min(k, (wall - orbit.target[a]) / arm[a]);
  }
  if (k < 1) camera.position.copy(orbit.target).addScaledVector(arm, k);
}
let homeZ = 0, homeReach = 0;

/** How much closer than comfortable a wall has pushed the camera, 0 to 0.45. */
let tight = 0;
const MIDDLE = new THREE.Vector3(0, -0.6, -3);
/** Pushed close, the view widens and turns to the camcorder itself, so it still fits in the picture. */
function aim(dt: number) {
  const goal = shown ? clamp(1 - shown / Math.min(reach, homeReach), 0, 0.45) : 0;
  tight += (goal - tight) * (1 - Math.exp(-dt * 9));
  if (tight < 1e-4) tight = 0;
  const fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(degToRad(FOV / 2)) / (1 - tight)));
  if (fov !== camera.fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.lookAt(arm.copy(orbit.target).lerp(MIDDLE, Math.min(1, tight / 0.3)));
}

function look(v: View, duration = 1.05) {
  const from = view;
  view = v;
  if ((from === "door") !== (v === "door")) layTapes(v === "door", duration);
  document.body.dataset.view = v;
  const [p, t] = viewpoint(v);
  if (v === "home") { homeZ = p.z; homeReach = p.distanceTo(t); }
  gsap.killTweensOf([camera.position, orbit.target]);
  orbit.enabled = false;
  orbit.enableRotate = orbit.enableZoom = v !== "screen"; // hold still to watch
  gsap.to(camera.position, { x: p.x, y: p.y, z: p.z, duration, ease: "power3.inOut" });
  gsap.to(orbit.target, { x: t.x, y: t.y, z: t.z, duration, ease: "power3.inOut", onComplete: () => { orbit.enabled = true; } });
  refresh();
}
/** Moves the loose tapes between their casual spots and the tidy row, as one hand would: some slide, some hop over. */
function layTapes(tray: boolean, duration: number) {
  cassettes.forEach((c, i) => {
    c.home = tray ? trayPose(i) : c.desk;
    if (c.node.visible) return;
    c.node.position.copy(c.home.p);
    c.node.quaternion.copy(c.home.q);
  });
  const loose = cassettes.filter((c) => c.node.visible && !c.moving);
  if (duration < 0.1) return loose.forEach((c) => { still(c.node); c.node.position.copy(c.home.p); c.node.quaternion.copy(c.home.q); });
  plan(loose.map((c) => ({ a: poseOf(c.node), b: c.home })), duration * 0.9).forEach((r, i) => void travel(loose[i].node, r));
}

/** Opening the panel wakes the camera, as it does on later Handycams. */
async function openToWatch() {
  swingLcd(true);
  if (deck.power !== "vtr") setPower("vtr");
  look("screen");
}

deck.onPictureWanted = () => { if (view !== "screen" && deck.lcdOpen) look("screen"); };

// ---------------------------------------------------------------- moving parts
const nudge = { pitch: new Spring(0, 420, 17), yaw: new Spring(0, 420, 17), sink: new Spring(0, 700, 26) };
/** The whole camera gives a little under the finger, which is most of the feel. */
function push(point: THREE.Vector3, normal: THREE.Vector3, force: number) {
  const f = normal.clone().multiplyScalar(-force);
  nudge.pitch.v += (point.y * f.z - point.z * f.y) * 0.02;
  nudge.yaw.v += (point.z * f.x - point.x * f.z) * 0.02;
  nudge.sink.v += f.y * 0.12;
}

let lcdAngle = 0, lcdGoal = 0, lcdVelocity = 0, lcdTick = 0, lcdHeld = false;
/** The swing the hand was last told about. */
let feltSwing = { goal: 0, held: false, at: 0 };
function swingLcd(open: boolean) {
  lcdGoal = open ? Camcorder.LCD_OPEN : 0;
  if (view === "home" && portrait()) look("home");
  if (!lcdHeld) feelSwing(performance.now()); // at once: iPhones only tick for what a touch sets off directly
}
const lcdRate = () => (lcdHeld ? 22 : 7.5);
function feelSwing(now: number) {
  feltSwing = { goal: lcdGoal, held: lcdHeld, at: now };
  haptics.hinge(lcdAngle, lcdGoal, lcdRate());
}

const dialAngle: Record<Power, number> = { vtr: degToRad(40), off: 0, camera: degToRad(-40) };
const dialSpring = new Spring(0, 620, 26);
function setPower(next: Power) {
  if (next === deck.power) return;
  dialSpring.target = dialAngle[next];
  sound.dialDetent();
  setTimeout(() => void deck.setPower(next), 70);
}
function turnDial(step: -1 | 1) {
  const order: Power[] = ["vtr", "off", "camera"];
  const i = order.indexOf(deck.power);
  setPower(order[i + step] ?? order[i - step]);
}

let doorAngle = 0;
const doorSpring = new Spring(0, 260, 19);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function moveDoor(open: boolean) {
  if (open) {
    sound.servo(0.55, 190, 150);
    await pause(380);
    sound.latch(true);
    haptics.doorDrop();
    doorSpring.target = Camcorder.DOOR_OPEN;
    await pause(480);
  } else {
    doorSpring.target = 0;
    await pause(150);
    sound.latch(false);
    push(new THREE.Vector3(3, 0, 0), new THREE.Vector3(1, 0, 0), 2.6);
    await pause(200);
    sound.servo(0.8, 160, 220);
    await pause(820);
  }
}

const poseOf = (o: THREE.Object3D) => ({ p: o.position.clone(), q: o.quaternion.clone() });

/** Stops whatever is moving a cassette: the newest move wins. */
function still(node: THREE.Object3D) {
  gsap.killTweensOf(node.position);
  (node.userData.trip as gsap.core.Tween | undefined)?.kill();
}

/** Carries a cassette along its route in one continuous sweep. */
function travel(node: THREE.Object3D, r: Route) {
  still(node);
  const clock = { t: 0 }, all = r.delay + r.time;
  return new Promise<void>((done) => {
    node.userData.trip = gsap.to(clock, { t: all, duration: all, ease: "none", onUpdate: () => follow(r, clock.t, node.position, node.quaternion), onComplete: done });
  });
}

/** Runs a cassette along the rails of the holder to `y` above its seat. */
const slide = (node: THREE.Object3D, y: number, duration: number, ease: string) =>
  new Promise<void>((done) => { gsap.to(node.position, { y: SEAT.y + y, duration, ease, onComplete: done }); });

// The cassette rides in a holder on the inside of the door, so while it is
// seated it belongs to the door and swings with it.
const SEAT = new THREE.Vector3(...Camcorder.SEAT);
const CLEAR = SEAT.clone().setY(SEAT.y + 5.8); // held just above the holder
const SEATED = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));

function seat(c: (typeof cassettes)[number]) {
  gsap.killTweensOf(c.node.position);
  cam.door.add(c.node);
  c.node.position.copy(SEAT);
  c.node.quaternion.copy(SEATED);
  c.node.visible = c.moving = true;
}

/** Out of sight inside the closed camera, ready to come back to the desk. */
function stow(c: (typeof cassettes)[number]) {
  c.node.visible = c.moving = false;
  scene.add(c.node);
  c.node.position.copy(c.home.p);
  c.node.quaternion.copy(c.home.q);
}

/** Tapes lying about, which one being carried has to miss. */
const others = (c: (typeof cassettes)[number]) => cassettes.filter((o) => o !== c && o.node.visible).map((o) => o.home);
const railUp = (length: number) => new THREE.Vector3(0, length, 0).transformDirection(cam.door.matrixWorld).multiplyScalar(length);

async function takeOut(c: (typeof cassettes)[number]) {
  // The catch lets go and it springs up, then the hand draws it out and away without stopping.
  sound.cassette();
  haptics.rails(0.42, 0.15, true);
  doorSpring.v += 0.7;
  await slide(c.node, 0.55, 0.08, "power3.out");
  await pause(70);
  await slide(c.node, CLEAR.y - SEAT.y, 0.42, "power1.in");
  scene.attach(c.node);
  const [route] = plan([{ a: poseOf(c.node), b: c.home, out: railUp(4), ease: (t) => Math.sin((t * Math.PI) / 2) }], 0.8, others(c));
  await travel(c.node, route);
  c.moving = false;
  sound.setDown();
}

async function putIn(c: (typeof cassettes)[number]) {
  c.moving = true;
  cam.door.updateWorldMatrix(true, false);
  const above = { p: cam.door.localToWorld(CLEAR.clone()), q: cam.door.getWorldQuaternion(new THREE.Quaternion()).multiply(SEATED) };
  // It meets the rails already moving along them, and runs down until the catch stops it.
  const [route] = plan([{ a: poseOf(c.node), b: above, into: railUp(3), ease: (t) => 1 - Math.cos((t * Math.PI) / 2) }], 0.75, others(c));
  await travel(c.node, route);
  cam.door.attach(c.node);
  haptics.rails(0.27);
  await slide(c.node, 0.6, 0.27, "none");
  // The thumb draws back a little, then drives it home.
  sound.clunk(0.17);
  await slide(c.node, 0.78, 0.12, "sine.out");
  await slide(c.node, -0.07, 0.05, "power2.in");
  doorSpring.v += 1.9;
  nudge.yaw.v -= 11;
  nudge.pitch.v += 7;
  await slide(c.node, 0, 0.12, "power2.out");
  await pause(280);
}

/** Eject, swap and close as one unbroken mechanical sequence. */
async function changeTape(next: TapeInfo | null) {
  if (deck.doorBusy) return;
  deck.doorBusy = true;
  refresh();
  const laid = pause(view === "door" ? 0 : 1250);
  if (view !== "door") look("door", 0.9);
  try {
    const out = deck.unload();
    const old = out && cassettes[TAPES.indexOf(out)];
    if (old) seat(old); // it comes into view with the door
    if (doorSpring.target === 0) await moveDoor(true);
    if (old) await takeOut(old);
    if (!next) return;
    const c = cassettes[TAPES.indexOf(next)];
    await laid; // the others have to be out of the way first
    await putIn(c);
    await moveDoor(false);
    stow(c);
    deck.insert(next);
  } finally {
    deck.doorBusy = false;
    refresh();
  }
  if (!next) return;
  if (deck.power === "camera") return look("home");
  // Whoever picks a tape wants to watch it, so carry on without more buttons.
  await openToWatch();
  await deck.whenReady();
  if (deck.tape === next && deck.transport === "stopped") void deck.play();
}

// ---------------------------------------------------------------- hands
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
type Hit = { part?: PartName; tape?: number; hit: THREE.Intersection };

function under(e: { clientX: number; clientY: number }): Hit | null {
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const things = [cam.group, ...cassettes.filter((c) => c.node.visible).map((c) => c.node)];
  const hit = ray.intersectObjects(things, true).find((h) => h.object.visible);
  if (!hit) return null;
  return { part: hit.object.userData.part, tape: hit.object.userData.tape, hit };
}

/** A fingertip is wider than the keys look on a phone: a near miss counts as the key beside it. */
function reachFor(e: PointerEvent): Hit | null {
  const h = under(e);
  if (e.pointerType !== "touch" || h?.tape !== undefined || (h?.part && h.part !== "lcd" && h.part !== "door")) return h;
  for (const r of [8, 15]) for (const [x, y] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const near = under({ clientX: e.clientX + x * r, clientY: e.clientY + y * r });
    if (near?.part && near.part !== "lcd" && near.part !== "door") return near;
  }
  return h;
}

let downAt: [number, number] | null = null;
let tapeAt: [tape: number, x: number, y: number] | null = null;
let hovered = -1;
/** The part a note or the pointer is about to use. */
let wanted: string | null = null;
const peek = { lcd: new Spring(0, 260, 32), door: new Spring(0, 260, 32) };
/** The part and its note answer together, whichever of them the pointer is on. */
function want(part: string | null) {
  if (part === "door") part = "eject";
  if (part === wanted) return;
  wanted = part;
  for (const { note, el } of callouts) el.classList.toggle("up", note.at === part);
}
/** The tape under the pointer rises off the desk. */
function hover(h: Hit | null) {
  want(h?.part ?? null);
  const tape = deck.doorBusy ? -1 : h?.tape ?? -1;
  if (tape !== hovered) {
    const lift = (i: number, up: number) => {
      const c = cassettes[i];
      if (c && !c.moving && c.node.visible) gsap.to(c.node.position, { y: c.home.p.y + up, duration: 0.22, ease: "power2.out" });
    };
    lift(hovered, 0);
    lift(tape, 0.9);
    hovered = tape;
  }
}

let held: { name: PartName; x: number; lastX: number; dragged: boolean; screen: boolean; bias: number } | null = null;

function pressDown(name: PartName, bias = 0) {
  const b = cam.buttons[name];
  b.spring.target = name === "zoom" ? bias : 1;
  if (name === "rec") { sound.recDown(); setTimeout(() => deck.record(), 45); }
  else if (name === "zoom") { haptics.detent(); sound.hingeTick(1); }
  else if (name === "dial") turnDial(bias < 0 ? -1 : 1);
  else {
    sound.keyDown();
    if (name === "play") void deck.play();
    if (name === "stop") deck.stop();
    if (name === "ff") void deck.seek(1);
    if (name === "rew") void deck.seek(-1);
    if (name === "volUp") deck.volume(10);
    if (name === "volDown") deck.volume(-10);
    if (name === "eject") void changeTape(null);
  }
}

function letGo(name: PartName) {
  cam.buttons[name].spring.target = 0;
  if (name === "rec") sound.recUp();
  else if (name !== "zoom" && name !== "dial") sound.keyUp();
}

renderer.domElement.addEventListener("pointerdown", (e) => {
  sound.unlock();
  if (e.button !== 0) return;
  const h = reachFor(e);
  tapeAt = null;
  downAt = h && (h.part || h.tape !== undefined) ? null : [e.clientX, e.clientY];
  if (!h) return;
  // Chosen when the finger lifts, so that a drag that happens to start on a tape only turns the view.
  if (h.tape !== undefined) { tapeAt = [h.tape, e.clientX, e.clientY]; return; }
  if (!h.part) return;
  e.stopImmediatePropagation(); // the finger is on a control, so the view stays put
  renderer.domElement.setPointerCapture(e.pointerId);
  const local = cam.buttons[h.part].node.parent!.worldToLocal(h.hit.point.clone()).sub(cam.buttons[h.part].rest);
  // How far along the rocker the finger lands sets how fast it zooms.
  const bias = h.part === "zoom" ? clamp(local.z / 0.8, -1, 1) : h.part === "dial" ? local.x : 0;
  held = { name: h.part, x: e.clientX, lastX: e.clientX, dragged: false, screen: h.hit.object === cam.screen || h.hit.object === cam.hole, bias };
  if (h.part === "lcd" || h.part === "door") return;
  const n = h.hit.face!.normal.clone();
  if (h.hit.object instanceof THREE.InstancedMesh && h.hit.instanceId !== undefined) {
    const instance = new THREE.Matrix4();
    h.hit.object.getMatrixAt(h.hit.instanceId, instance);
    n.transformDirection(instance);
  }
  n.transformDirection(h.hit.object.matrixWorld);
  push(h.hit.point, n, h.part === "rec" ? 2.4 : 1.3);
  pressDown(h.part, bias);
}, { capture: true });

renderer.domElement.addEventListener("pointermove", (e) => {
  if (!held) {
    const h = e.buttons ? null : under(e);
    hover(h);
    renderer.domElement.style.cursor = h?.part === "lcd" ? "grab" : h && (h.part || h.tape !== undefined) ? "pointer" : view === "home" ? "" : "zoom-out"; // the paper steps back
    return;
  }
  if (held.name !== "lcd") return;
  if (Math.abs(e.clientX - held.x) > 6) held.dragged = lcdHeld = true;
  if (held.dragged) {
    renderer.domElement.style.cursor = "grabbing";
    lcdGoal = clamp(lcdGoal - (e.clientX - held.lastX) * 0.0085, 0, Camcorder.LCD_OPEN);
  }
  held.lastX = e.clientX;
});

function release() {
  if (!held) return;
  const h = held;
  held = null;
  lcdHeld = false;
  if (h.name === "lcd") {
    if (h.dragged) {
      if (lcdGoal < 0.35) swingLcd(false);
      else if (lcdGoal > 1.1) void (deck.power === "camera" ? swingLcd(true) : openToWatch());
    } else if (!deck.lcdOpen) void (deck.power === "camera" ? swingLcd(true) : openToWatch());
    else if (h.screen && player.mutedByBrowser) return; // this touch is for the sound
    else if (h.screen || view !== "screen") look(view === "screen" ? "home" : "screen");
  } else if (h.name === "door") {
    if (doorSpring.target > 0 && !deck.doorBusy) void moveDoor(false);
    else if (doorSpring.target === 0) look("door");
  } else letGo(h.name);
}
renderer.domElement.addEventListener("pointerup", release);
renderer.domElement.addEventListener("pointercancel", release);
renderer.domElement.addEventListener("pointerleave", () => { if (!held) hover(null); });
// A plain click on the paper steps back to the whole scene.
renderer.domElement.addEventListener("click", (e) => {
  if (tapeAt && Math.hypot(e.clientX - tapeAt[1], e.clientY - tapeAt[2]) < 10) void changeTape(TAPES[tapeAt[0]]);
  tapeAt = null;
  if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5 && view !== "home" && !deck.doorBusy && !player.mutedByBrowser) look("home");
  downAt = null;
});

const keys: Record<string, PartName> = { " ": "play", ArrowRight: "ff", ArrowLeft: "rew", s: "stop", r: "rec", e: "eject", ArrowUp: "volUp", ArrowDown: "volDown" };
addEventListener("keydown", (e) => {
  if (intro.open || e.repeat || e.metaKey || e.ctrlKey || e.target instanceof HTMLButtonElement) return;
  sound.unlock();
  if (e.key === "Escape") return look("home");
  if (e.key === "l") return void (lcdGoal < 0.8 ? openToWatch() : swingLcd(false));
  if (e.key === "[" || e.key === "]") return turnDial(e.key === "[" ? -1 : 1);
  const tape = TAPES[Number(e.key) - 1];
  if (tape) return void (tape !== deck.tape && changeTape(tape));
  const name = keys[e.key];
  if (!name) return;
  e.preventDefault();
  pressDown(name);
});
addEventListener("keyup", (e) => { if (keys[e.key] && !(e.target instanceof HTMLButtonElement)) { if (cam.buttons[keys[e.key]].spring.target) letGo(keys[e.key]); } });

// ---------------------------------------------------------------- what this place is
const intro = $<HTMLDialogElement>("#intro");
document.documentElement.style.setProperty("--grain", paperTile());
$("#about").addEventListener("click", () => intro.showModal());
intro.addEventListener("close", () => sound.unlock());

// ---------------------------------------------------------------- notes around the camera
/** A slip of paper by each part, cut in one piece with the point that touches it. */
type Note = { at: string; text: () => string; side: -1 | 1; dy: number; when: () => boolean; go: () => void };
const watching = () => deck.lcdOpen && deck.power === "vtr";
const notes: Note[] = [
  { at: "lcd", text: () => "화면 열기", side: -1, dy: 74, when: () => !deck.lcdOpen, go: () => void openToWatch() },
  { at: "play", text: () => (deck.transport === "playing" ? "일시정지" : "재생"), side: -1, dy: 80, when: watching, go: () => void deck.play() },
  { at: "eject", text: () => "테이프 바꾸기", side: 1, dy: -95, when: () => true, go: () => look("door") },
];
const span = (name: string, ...inside: Node[]) => {
  const el = document.createElement("span");
  el.className = name;
  el.append(...inside);
  return el;
};
const callouts = notes.map((note) => {
  const el = document.createElement("button"), paper = span("cutting"), word = span("word"), snip = span("snip", paper, word);
  el.append(snip);
  el.addEventListener("click", () => { sound.unlock(); want(null); note.go(); });
  el.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") want(note.at); });
  el.addEventListener("pointerleave", () => want(null));
  $("#callouts").append(el);
  return { note, el, snip, paper, word };
});

let notesChanged = true;
document.fonts.addEventListener("loadingdone", () => { notesChanged = true; });
const v3 = new THREE.Vector3();
function onScreen(part: THREE.Object3D): Point {
  part.getWorldPosition(v3).project(camera);
  return [(v3.x * 0.5 + 0.5) * innerWidth, (-v3.y * 0.5 + 0.5) * (innerHeight + BLEED.top + BLEED.bottom) - BLEED.top];
}
function placeCallouts() {
  const behind = camera.position.z < 0 ? -1 : 1, placed: [number, number, number][] = [];
  const reach = clamp(innerWidth * 0.1, 24, 150), k = clamp(innerHeight / 900, 0.6, portrait() ? 1.3 : 1);
  for (const { note, el, snip, paper, word } of callouts) {
    const on = view === "home" && note.when() && !deck.doorBusy;
    el.hidden = !on;
    if (!on) continue;
    const text = note.text();
    if (word.textContent !== text) word.textContent = text;
    const touching = onScreen(cam.anchors[note.at]);
    // The words stay under the pointer while the part comes ajar. Only the point goes with it.
    const lcd = cam.lcd.rotation.y, door = cam.door.rotation.z;
    cam.lcd.rotation.y = -lcdAngle;
    cam.door.rotation.z = -doorAngle;
    const [x, y] = onScreen(cam.anchors[note.at]);
    cam.lcd.rotation.y = lcd;
    cam.door.rotation.z = door;
    cam.anchors[note.at].updateWorldMatrix(true, false);
    const w = el.offsetWidth, h = el.offsetHeight;
    // Stay inside the window however narrow it is.
    const left = clamp(note.side * behind < 0 ? x - reach - w : x + reach, 8, innerWidth - w - 8);
    // On a phone the tape note goes above the poster, clear of the title.
    let ty = y + note.dy * k * (portrait() && note.at === "eject" ? 1.95 : 1);
    // Seen from the back or side the notes can meet; slide one above the other.
    for (const [l, r, at] of placed) if (left < r + 8 && left + w > l - 8 && Math.abs(ty - at) < 44) ty = at - 44;
    placed.push([left, left + w, ty]);
    const top = ty - h / 2, tip: Point = [touching[0] - left, touching[1] - top];
    el.style.transform = `translate(${left}px, ${top}px)`;
    // Lifted, it turns about the tip, so the point never leaves its part.
    snip.style.transformOrigin = `${tip[0]}px ${tip[1]}px`;
    snip.style.setProperty("--raised", `rotate(${left + w / 2 < x ? 0.5 : -0.5}deg) scale(1.015)`);
    cut(paper, w, h, tip);
  }
}

type Point = [number, number];
/** Straight snips around the words, running out into a point at `tip`. Everything counts from the corner of the label. */
function cut(paper: HTMLElement, w: number, h: number, tip: Point) {
  const mid = h / 2, below = tip[1] > mid, root = 10;
  const top: Point[] = [[0, h * 0.09], [w * 0.62, 0], [w, h * 0.07]], bottom: Point[] = [[w * 0.98, h * 0.93], [w * 0.41, h], [w * 0.02, h * 0.94]];
  const right: Point[] = [], left: Point[] = [];
  // The point grows from the edge that shows it widest. From the side, a tip almost straight above would leave only a thread.
  const aside = Math.max(tip[0] - w, -tip[0]), beyond = below ? tip[1] - h : -tip[1];
  const sideways = aside > 0 && aside / Math.hypot(aside, tip[1] - mid) > beyond / Math.hypot(beyond, tip[0] - w * (below ? 0.56 : 0.45));
  if (sideways && tip[0] > w) right.push([w * 0.994, mid - root], tip, [w * 0.986, mid + root]);
  else if (sideways) left.push([w * 0.013, mid + root], tip, [w * 0.007, mid - root]);
  else if (below) bottom.splice(1, 0, [w * 0.56 + root, h * 0.98], tip, [w * 0.56 - root, h * 0.985]);
  else top.splice(1, 0, [w * 0.45 - root, h * 0.03], tip, [w * 0.45 + root, h * 0.02]);
  const line = [...top, ...right, ...bottom, ...left];
  const x0 = Math.min(0, tip[0]), y0 = Math.min(0, tip[1]);
  Object.assign(paper.style, {
    left: `${x0}px`, top: `${y0}px`, width: `${Math.max(w, tip[0]) - x0}px`, height: `${Math.max(h, tip[1]) - y0}px`,
    clipPath: `polygon(${line.map(([a, b]) => `${(a - x0).toFixed(1)}px ${(b - y0).toFixed(1)}px`).join(",")})`,
  });
}

$("#hint").addEventListener("click", () => {
  sound.unlock();
  if (!deck.tape) look("door");
  else void deck.play();
});

function hint() {
  if (deck.doorBusy) return "";
  if (view === "door") return "보고 싶은 테이프를 고르세요";
  if (view === "screen") {
    if (!deck.tape) return "테이프가 없어요. 고르러 가기";
    if (deck.power === "vtr" && (deck.transport === "stopped" || deck.transport === "paused")) return "▶ 재생";
  }
  return "";
}

function refresh() {
  notesChanged = true;
  cam.tally.emissiveIntensity = deck.recording ? 5 : 0;
  cam.powerLamp.emissiveIntensity = deck.power === "off" ? 0 : 3;
  const note = $<HTMLButtonElement>("#hint"), advice = hint();
  note.hidden = !advice;
  $("#hint .cutting").textContent = advice;
  note.disabled = view !== "screen"; // elsewhere it is only advice
  const slip = $<HTMLAnchorElement>("#slip");
  slip.hidden = !(deck.clip && deck.transport === "playing");
  if (deck.clip) {
    slip.href = `https://www.youtube.com/watch?v=${deck.clip.videoId}`;
    $("#slip .cutting").replaceChildren(...[deck.clip.title, `${deck.clip.publishedAt.slice(0, 10).replaceAll("-", ".")} · ${deck.clip.channelTitle}`, "YouTube에서 보기 ↗"].map((t) => Object.assign(document.createElement("span"), { textContent: t })));
  }
}
deck.onChange = refresh;

// ---------------------------------------------------------------- frame
/** How far the picture runs on behind Safari's bars on an iPhone or iPad, in CSS pixels. The framing ignores it. */
declare const edges: () => { top: number; bottom: number }; // in index.html, which needs it before the engine is here
const BLEED = edges();
const turnBleed = () => { Object.assign(BLEED, edges()); };
/** The same view without the bleed, for the player behind the canvas. */
const plainView = new THREE.PerspectiveCamera();
function renderPlayer() {
  plainView.copy(camera);
  plainView.clearViewOffset();
  css.render(cssScene, plainView);
}
const settle = () => { if (scrollY !== BLEED.top) scrollTo(0, BLEED.top); };
if (BLEED.top) {
  addEventListener("scroll", settle);
  // The page is only ever scrolled to that one place. The sheet may still scroll inside itself.
  addEventListener("touchmove", (e) => {
    if ((e.target as Element).id === "touch") return; // it does not scroll, and has to follow the finger
    if (!(intro.scrollHeight > intro.clientHeight && intro.contains(e.target as Node)) && e.cancelable) e.preventDefault();
  }, { passive: false });
}

const scale = new RenderScale();
function sizeFilm() {
  const ratio = renderer.getPixelRatio();
  const density = Math.min(ratio, Math.max(1, ratio * scale.value));
  film.setSize(innerWidth, innerHeight + BLEED.top + BLEED.bottom, innerHeight, density);
}

function resize() {
  turnBleed();
  const w = innerWidth, h = innerHeight, all = h + BLEED.top + BLEED.bottom;
  camera.aspect = w / h;
  if (BLEED.top) camera.setViewOffset(w, h, 0, -BLEED.top, w, all);
  camera.updateProjectionMatrix();
  // Keep the full 2x image on phones and ordinary windows. Bound the cost on tablets and large displays.
  const pixelBudget = mobile ? 1_700_000 : 4_200_000;
  const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(pixelBudget / (w * all)));
  renderer.setDrawingBufferSize(w, all, ratio);
  renderer.domElement.style.width = `${w}px`;
  renderer.domElement.style.height = `${all}px`;
  refreshScene = true;
  sizeFilm();
  css.setSize(w, h);
  if (BLEED.top) {
    document.documentElement.style.setProperty("--above", `${BLEED.top}px`);
    stage.style.height = `${all}px`;
    css.domElement.style.top = `${BLEED.top}px`;
    document.documentElement.style.setProperty("--below", `${BLEED.bottom}px`);
    document.documentElement.style.setProperty("--set", `${all}px`);
    settle();
  }
  // A tall window gets a smaller poster, hung a little higher, so the title still fits.
  const size = portrait() ? 0.4 : 1;
  wall.scale.setScalar(size);
  wall.position.set(portrait() ? 5.9 - size * 7.6 : 0, portrait() ? 3.4 - 3.55 * (1 - size) : 0, -30.1 * (1 - size));
  if (view === "door") layTapes(true, 0.01);
  const [p, t] = viewpoint(view);
  if (view === "home") { homeZ = p.z; homeReach = p.distanceTo(t); }
  shown = 0;
  gsap.killTweensOf([camera.position, orbit.target]);
  camera.position.copy(p);
  orbit.target.copy(t);
  orbit.enabled = true;
}
addEventListener("resize", resize);

/** How squarely the viewer looks into the camcorder's own lens: 1 is straight in. */
const facingLens = () => {
  cam.group.worldToLocal(sharpAt.copy(camera.position)).sub(cam.lens.position);
  return -sharpAt.z / sharpAt.length();
};
/** The lens stays focused on the camcorder, or on its panel while watching. */
const sharpAt = new THREE.Vector3();
function focusDistance(dt: number) {
  const from = facingLens() > 0.3 ? cam.lensGlass.mesh : view === "screen" ? cam.anchors.screen : view === "door" ? cam.anchors.eject : cam.anchors.rec;
  from.getWorldPosition(sharpAt).applyMatrix4(camera.matrixWorldInverse);
  focusSpring += (-sharpAt.z - focusSpring) * (1 - Math.exp(-9 * dt));
  return focusSpring;
}
let focusSpring = 50;

const timer = new THREE.Timer();
let warm = false;
// The sun is fixed. Only a moving caster changes its shadow, never a change of viewpoint.
// The two little spools turn inside their housing without changing its silhouette.
const movedParts = trackMotion([cam.group, cam.zoomRing, ...cam.interactive, ...cassettes.map(c => c.node)]);
const movedCamera = trackMotion([camera]);
let drawn = 0, lastFrame = -Infinity, lastFeed = -Infinity, lastFov = 0;
function tick(now: number) {
  timer.update(now);
  const elapsed = timer.getDelta();
  const dt = Math.min(elapsed, 0.1);
  // Reallocating the 3D buffers invalidates AO only.
  const rescaled = renderer.getPixelRatio() > 1 && scale.sample(elapsed, drawn);
  if (rescaled) sizeFilm();

  // LCD: a stiff friction hinge that follows the hand and clicks at both ends.
  const before = lcdAngle;
  // Under the finger the swing changes all the time, but the motor needs a moment for each stroke.
  if ((lcdGoal !== feltSwing.goal || lcdHeld !== feltSwing.held) && (!lcdHeld || now - feltSwing.at > 30)) feelSwing(now);
  lcdAngle += (lcdGoal - lcdAngle) * (1 - Math.exp(-dt * lcdRate()));
  if (Math.abs(lcdGoal - lcdAngle) < 0.002) lcdAngle = lcdGoal;
  lcdVelocity = Math.abs(lcdAngle - before) / Math.max(dt, 0.001);
  lcdTick += Math.abs(lcdAngle - before);
  if (lcdTick > 0.075) { lcdTick = 0; sound.hingeTick(lcdVelocity * 0.35); }
  if (before > 0.03 && lcdAngle <= 0.03) { sound.latch(false); push(new THREE.Vector3(-3, 0, 0), new THREE.Vector3(-1, 0, 0), 2); }
  if (before <= 0.03 && lcdAngle > 0.03) sound.latch(true);
  deck.setLcd(lcdAngle > 0.9);
  if (view === "screen" && lcdGoal === 0 && !lcdHeld) look("home");
  // Whatever a note is about comes ajar by a finger's width.
  const ajar = view === "home" && !deck.doorBusy && !held;
  peek.lcd.target = ajar && wanted === "lcd" && lcdGoal === 0 ? 0.035 : 0;
  peek.door.target = ajar && wanted === "eject" && doorSpring.target === 0 ? 0.025 : 0;
  cam.lcd.rotation.y = -Math.max(0, lcdAngle + peek.lcd.step(dt));

  dialSpring.step(dt);
  cam.dial.rotation.z = dialSpring.x;
  doorAngle = Math.max(0, doorSpring.step(dt));
  cam.door.rotation.z = -Math.max(0, doorAngle + peek.door.step(dt));
  cam.update(dt);
  cam.group.rotation.x = nudge.pitch.step(dt) * 0.02;
  cam.group.rotation.y = nudge.yaw.step(dt) * 0.02;
  cam.group.position.y = Math.min(0, nudge.sink.step(dt) * 0.02);
  for (const r of cam.reels) r.rotation.x -= deck.reelSpeed * dt * 2.4;

  // Zoom runs only while the rocker is held, at the speed it is pushed.
  const zoomed = deck.zoom;
  if (held?.name === "zoom" && deck.power === "camera") deck.zoom = clamp(deck.zoom - held.bias * Math.abs(held.bias) * dt * 0.55, 0, 1);
  haptics.zoom(deck.zoom === zoomed ? 0 : Math.abs(held?.bias ?? 0));
  lensSpring.target = 50 * Math.pow(0.16, deck.zoom);
  lensCamera.fov = clamp(lensSpring.step(dt), 6, 55);
  cam.turnZoomRing(deck.zoom * 1.7);

  deck.update();
  const video = deck.showingVideo && player.clean;
  screen.update(now / 1000, dt, video);
  // Drawn once at the very start, so its shader is ready and the first clip does not stutter in.
  cam.hole.visible = video || !warm;
  warm = true;
  glass.window.uniforms.time.value = (now / 1000) % 1000;
  cam.screen.visible = !video;

  if (orbit.enabled) {
    stepBack();
    orbit.update();
    stayInRoom();
    // The desk is solid: the camera can rest on it but never sink through.
    if (camera.position.y < FLOOR + 2.2) camera.position.y = FLOOR + 2.2;
    shown = camera.position.distanceTo(orbit.target);
  }
  else shown = 0;
  aim(dt);
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  cam.anchors.screen.localToWorld(spill.position.set(0, 0, 1.6));
  spill.updateMatrixWorld();
  const partsChanged = movedParts();
  const viewChanged = movedCamera() || Math.abs(camera.fov - lastFov) > 0.0001;
  const moving = partsChanged || viewChanged || !orbit.enabled || held || deck.doorBusy;
  // Keep input, springs, sound and the video clock at their own rates. Only limit idle scenery.
  const idleInterval = 1000 / (intro.open ? 12 : 30);
  if (!refreshScene && !rescaled && !moving && now - lastFrame < idleInterval - 1) { drawn = 0; return; }
  drawn++;
  const frameTime = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  lastFov = camera.fov;
  sun.render(renderer, now, refreshScene);

  if (screen.picture === "camera" && deck.lcdOpen && now - lastFeed >= 1000 / 30 - 1) {
    lastFeed = now;
    cam.lens.getWorldPosition(lensCamera.position);
    lensCamera.rotation.set(cam.group.rotation.x + 0.03, cam.group.rotation.y, 0);
    lensCamera.updateProjectionMatrix();
    renderer.setRenderTarget(screen.feed);
    renderer.render(scene, lensCamera);
    renderer.setRenderTarget(null);
  }
  // Capture the room after the panel settles or a surface finishes loading.
  if (lcdAngle === lcdGoal && lcdAngle !== reflected && lcdAngle > 0.3) {
    reflected = lcdAngle;
    glass.capture(renderer, scene, cam.anchors.screen.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, 1).transformDirection(cam.anchors.screen.matrixWorld), hiddenInRoom);
  }
  // Likewise the lens, photographed when the viewer comes round to the front.
  const front = facingLens() > 0;
  if (front && !lensSeen) cam.lensGlass.capture(renderer, scene, hiddenInRoom);
  lensSeen = front;
  spill.color.lerp(video ? player.tone : screen.tone, 1 - Math.exp(-5 * frameTime));
  spill.intensity += ((deck.lcdOpen && (video || screen.picture !== "off") ? 5 : 0) - spill.intensity) * (1 - Math.exp(-6.3 * frameTime));
  const focus = focusDistance(frameTime);
  sun.update(now / 1000, focus, film.height);
  // Cube captures hide the camera. Only refresh shadow depth after it is back in the scene.
  sun.light.shadow.needsUpdate = refreshScene || partsChanged;
  const poseChanged = refreshScene || partsChanged || viewChanged;
  film.render(scene, camera, now / 1000, focus, sun, rescaled || poseChanged || (view !== "screen" && deck.reelSpeed !== 0));
  // The first capture needs the sun shadow map from the main view.
  bodyReflections.update(renderer, scene, hiddenInRoom, now, refreshScene);
  refreshScene = false;
  // The player also has to be in the page while it loads, behind the opaque canvas.
  if (deck.power === "vtr" && (poseChanged || notesChanged)) {
    cam.anchors.screen.getWorldPosition(player.object.position);
    cam.anchors.screen.getWorldQuaternion(player.object.quaternion);
    renderPlayer();
  }
  if (poseChanged || notesChanged) {
    placeCallouts();
    notesChanged = false;
  }
}

resize();
renderPlayer(); // attaches the player's element before YouTube needs it
look("home", 0.01);
refresh();
renderer.setAnimationLoop(tick);
// Take the sheet away only once the room behind it is really drawn.
for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
await film.drawn();
wound(1, 1);
document.body.classList.add("ready");
setTimeout(() => $("#loading").remove(), 1000);
if (import.meta.env.DEV) Object.assign(window, { unseen: { deck, player, cam, camera, swingLcd, turnDial, look, gsap, changeTape, renderer } });
