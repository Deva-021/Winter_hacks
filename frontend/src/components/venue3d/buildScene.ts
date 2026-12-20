/**
 * buildScene — the real-time 3D winter wedding hall (Three.js / WebGL).
 *
 * One instance renders the whole glasshouse celebration:
 *   • marble floor with warm-zone / draught-corridor lighting, stage with a
 *     gold arch and drapes, tall arched "glasshouse" windows with falling snow,
 *     chandeliers and warm fairy lights
 *   • every venue table (round + rect) dressed with cloth, gold chargers,
 *     candles, flowers and chairs — seated guests are stylised figures with
 *     skin/hair tones and clothing colours by group (elderly, wheelchair, VIP,
 *     children, adults, household palette)
 *   • winter comfort layer: patio heaters with glowing cores along the warm
 *     zone, blowing snow and drifting cold air in the draught corridor
 *   • orbit / zoom / pan camera with cinematic presets and gentle auto-orbit
 *   • raycasting: hover tooltip for guests & tables, click a guest to explain,
 *     search spotlight (dims the room, lights golden rings on matches)
 *
 * Everything is instanced so 400–1000 guests stay fluid. Three.js is loaded
 * only on pages that mount Venue3D (dynamic import in Venue3D.tsx).
 */
import { aisle } from "@/lib/aisle";
import { palette } from "@/lib/thermal";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Guest, SeatingPlan, VenueTable } from "@/lib/types";
import {
  FLOWER_PALETTE, HAIR_PALETTE, SKIN_PALETTE, guestClothColor, hashString,
  rectTableLength, seatSlots,
} from "@/lib/venue3d";

export interface HoverInfo {
  title: string;
  sub: string;
}

export interface VenueSceneOptions {
  tables: VenueTable[];
  plan?: SeatingPlan | null;
  guests?: Guest[];
  /** Preview mode (venue editor / solution page): no plan, no guest clicks. */
  preview?: boolean;
  onGuestClick?: (guestId: string) => void;
  /** Click a table to open its table-information card (works in preview too). */
  onTableClick?: (tableId: string) => void;
  onHover?: (info: HoverInfo | null, x: number, y: number) => void;
}

export type VenueViewName = "overview" | "stage" | "warm" | "top" | "cinematic" | "balcony" | "arrival";
/** Graphics quality: auto picks balanced; fast turns off shadows and extra effects. */
export type VenueQuality = "auto" | "balanced" | "cinematic" | "fast";

export interface VenueSceneController {
  route: (tableId:string) => number | null;
  zoom: (factor:number) => void;
  setView: (name: VenueViewName) => void;
  setSelected: (guestId: string | null) => void;
  setSelectedTable: (tableId: string | null) => void;
  /** Move the camera to one table and show its ring. */
  focusTable: (tableId: string) => void;
  setSearch: (query: string) => void;
  setQuality: (q: VenueQuality) => void;
  setAutoRotate: (on: boolean) => void;
  setLabels: (on: boolean) => void;
  setThermal: (on: boolean) => void;
  dispose: () => void;
}

/* ------------------------------ constants ------------------------------- */

/** Metres per SVG floor-plan unit. */
const S = 0.0145;
const WARM_X_SVG = 1850;
const DRAUGHT_X_SVG = 520;
const ENTRANCE_Y_SVG = 800;

const CLOTH_ROUND_R = 0.86;
const CLOTH_ROUND_H = 0.76;
const SEAT_Y = 0.50;
const TORSO_Y = 0.80;
const HEAD_Y = 1.25;

/* ------------------------------- helpers -------------------------------- */

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function placed(
  geo: THREE.BufferGeometry,
  x = 0, y = 0, z = 0,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  const g = geo.clone();
  if (rx || ry || rz) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  return g;
}

/* ------------------------------ textures -------------------------------- */

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g, w, h) => {
    const rad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    rad.addColorStop(0, "rgba(255,255,255,1)");
    rad.addColorStop(0.28, "rgba(255,255,255,0.62)");
    rad.addColorStop(0.6, "rgba(255,255,255,0.16)");
    rad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rad;
    g.fillRect(0, 0, w, h);
  });
}

function floorTexture(CW: number, CH: number, wallHeating: boolean): THREE.CanvasTexture {
  return canvasTexture(2048, Math.round((2048 * CH) / CW), (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#e8dcc6");
    bg.addColorStop(0.5, "#efe5d1");
    bg.addColorStop(1, "#e0d2b8");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    // marble veins
    const rnd = seeded(11);
    for (let i = 0; i < 90; i++) {
      g.beginPath();
      let x = rnd() * w, y = rnd() * h;
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.35) * 260;
        y += (rnd() - 0.5) * 130;
        g.lineTo(x, y);
      }
      g.strokeStyle = `rgba(146,124,92,${0.025 + rnd() * 0.05})`;
      g.lineWidth = 1 + rnd() * 2.4;
      g.stroke();
    }

    // polished stone tile grid
    const tile = w / 26;
    g.strokeStyle = "rgba(150,128,95,0.10)";
    g.lineWidth = 1.6;
    for (let x = tile; x < w; x += tile) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    for (let y = tile; y < h; y += tile) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }

    const dw = (DRAUGHT_X_SVG / CW) * w;
    const wx = wallHeating ? (WARM_X_SVG / CW) * w : w;

    // draught corridor (cold wash from the entrance side)
    const cold = g.createLinearGradient(0, 0, dw, 0);
    cold.addColorStop(0, "rgba(48,104,158,0.62)");
    cold.addColorStop(0.55, "rgba(86,138,180,0.3)");
    cold.addColorStop(1, "rgba(120,160,190,0)");
    g.fillStyle = cold;
    g.fillRect(0, 0, dw, h);

    // warm zone (amber wash near the heaters)
    const warm = g.createLinearGradient(wx, 0, w, 0);
    warm.addColorStop(0, "rgba(236,146,52,0)");
    warm.addColorStop(0.42, "rgba(238,152,62,0.34)");
    warm.addColorStop(1, "rgba(246,164,66,0.6)");
    g.fillStyle = warm;
    g.fillRect(wx, 0, w - wx, h);

    // zone boundary markers
    g.setLineDash([14, 16]);
    g.lineWidth = 3.2;
    g.strokeStyle = "rgba(62,108,146,0.55)";
    g.beginPath(); g.moveTo(dw, 0); g.lineTo(dw, h); g.stroke();
    g.strokeStyle = "rgba(188,128,48,0.6)";
    g.beginPath(); g.moveTo(wx, 0); g.lineTo(wx, h); g.stroke();
    g.setLineDash([]);

    // chandelier light pools
    for (const fx of [0.26, 0.5, 0.74]) {
      const px = w * fx, py = h * 0.52, rr = w * 0.2;
      const rad = g.createRadialGradient(px, py, 8, px, py, rr);
      rad.addColorStop(0, "rgba(255,206,142,0.22)");
      rad.addColorStop(1, "rgba(255,206,142,0)");
      g.fillStyle = rad;
      g.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }

    // stage glow at the back
    const st = g.createRadialGradient(w * 0.5, 0, 10, w * 0.5, 0, w * 0.3);
    st.addColorStop(0, "rgba(255,196,130,0.3)");
    st.addColorStop(1, "rgba(255,196,130,0)");
    g.fillStyle = st;
    g.fillRect(w * 0.18, 0, w * 0.64, w * 0.3);
  });
}

function windowTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 512, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#0a1c30");
    sky.addColorStop(0.55, "#123650");
    sky.addColorStop(1, "#2a5f83");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    // distant snowy pines
    const rnd = seeded(23);
    g.fillStyle = "rgba(6,18,22,0.85)";
    for (let i = 0; i < 9; i++) {
      const bx = rnd() * w, bw = 24 + rnd() * 34, bh = 80 + rnd() * 130;
      g.beginPath();
      g.moveTo(bx, h);
      g.lineTo(bx + bw / 2, h - bh);
      g.lineTo(bx + bw, h);
      g.closePath();
      g.fill();
    }
    // snow ground
    const snow = g.createLinearGradient(0, h - 46, 0, h);
    snow.addColorStop(0, "rgba(190,220,240,0)");
    snow.addColorStop(1, "rgba(205,230,248,0.85)");
    g.fillStyle = snow;
    g.fillRect(0, h - 46, w, 46);
    // stars + snowflakes
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(235,245,255,${0.25 + rnd() * 0.65})`;
      const r = 0.6 + rnd() * 1.7;
      g.beginPath();
      g.arc(rnd() * w, rnd() * (h - 60), r, 0, Math.PI * 2);
      g.fill();
    }
    // warm lantern bokeh outside
    for (let i = 0; i < 7; i++) {
      const bx = rnd() * w, by = h * 0.45 + rnd() * h * 0.4;
      const rad = g.createRadialGradient(bx, by, 0, bx, by, 22);
      rad.addColorStop(0, "rgba(255,196,120,0.75)");
      rad.addColorStop(1, "rgba(255,196,120,0)");
      g.fillStyle = rad;
      g.beginPath(); g.arc(bx, by, 22, 0, Math.PI * 2); g.fill();
    }
  });
}

function curtainTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#3d1220";
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x++) {
      const fold = 0.5 + 0.5 * Math.sin((x / w) * Math.PI * 16);
      const shade = 0.5 + 0.5 * Math.sin((x / w) * Math.PI * 16 + 0.9);
      g.fillStyle = `rgba(120,42,62,${(fold * 0.34).toFixed(3)})`;
      g.fillRect(x, 0, 1, h);
      g.fillStyle = `rgba(18,4,10,${(shade * 0.42).toFixed(3)})`;
      g.fillRect(x, 0, 1, h);
    }
    // gold valance
    const gold = g.createLinearGradient(0, 0, 0, 64);
    gold.addColorStop(0, "#d9b46d");
    gold.addColorStop(1, "#8a6a2c");
    g.fillStyle = gold;
    g.fillRect(0, 0, w, 52);
    g.fillStyle = "rgba(40,20,8,0.35)";
    g.fillRect(0, 52, w, 6);
    // scalloped swags
    g.fillStyle = "#c9a25a";
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.arc((i + 0.5) * (w / 8), 56, w / 16, 0, Math.PI);
      g.fill();
    }
  });
}

function draughtRibbonTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 512, (g, w, h) => {
    const rnd = seeded(41);
    for (let i = 0; i < 34; i++) {
      const x0 = rnd() * w, y0 = rnd() * h, len = 90 + rnd() * 170;
      const grad = g.createLinearGradient(x0, y0, x0 + len, y0 + 40);
      grad.addColorStop(0, "rgba(190,225,255,0)");
      grad.addColorStop(0.5, `rgba(190,225,255,${(0.12 + rnd() * 0.2).toFixed(2)})`);
      grad.addColorStop(1, "rgba(190,225,255,0)");
      g.strokeStyle = grad;
      g.lineWidth = 2 + rnd() * 3;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + len * 0.5, y0 - 18, x0 + len, y0 + 40);
      g.stroke();
    }
  });
}

/* ---------------------------- scene factory ----------------------------- */

/** Software WebGL (SwiftShader / llvmpipe) — skip shadows and heavy AA. */
function detectLowPower(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

export function createVenueScene(container: HTMLElement, opts: VenueSceneOptions): VenueSceneController {
  const { tables, plan, guests = [], preview = false } = opts;
  const reducedMotion = typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------ geometry ------------------------------ */
  const CW = Math.max(2400, ...tables.map((t) => t.x + 260));
  const CH = Math.max(1600, ...tables.map((t) => t.y + 260));
  const W = CW * S;
  const D = CH * S;
  const toX = (x: number) => (x - CW / 2) * S;
  const toZ = (y: number) => (y - CH / 2) * S;
  const warmX = toX(WARM_X_SVG);
  const draughtW = DRAUGHT_X_SVG * S;
  const entranceZ = toZ(ENTRANCE_Y_SVG);
  const stageZ = -D / 2 + 2.0;
  const WALL_H = 7.4;

  /* ------------------------------ renderer ------------------------------ */
  const lowPower = detectLowPower();
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !lowPower, alpha: false, powerPreference: "high-performance",
    });
  } catch {
    // WebGL unavailable — let the caller fall back to the 2D floor plan.
    throw new Error("WebGL is not available");
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 1 : 1.6));
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = !lowPower;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.touchAction = "none";
  canvas.setAttribute("aria-label", "Interactive 3D view of the wedding hall");
  canvas.setAttribute("role", "img");
  container.appendChild(canvas);

  /* ------------------------------ quality ------------------------------- */
  let quality: VenueQuality = "auto";
  /** Extra effects that the "fast" quality level hides. */
  const detailObjects: THREE.Object3D[] = [];

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#050b09");
  scene.fog = new THREE.Fog("#050b09", Math.max(42, D * 2.2), Math.max(120, D * 5.6));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.28;
  roomEnv.dispose?.();

  const camera = new THREE.PerspectiveCamera(40, Math.max(0.2, container.clientWidth / Math.max(1, container.clientHeight)), 0.1, 240);
  camera.position.set(0, 18, 22);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.rotateSpeed = 0.62;
  controls.zoomSpeed = 0.85;
  controls.panSpeed = 0.8;
  controls.minDistance = 4;
  controls.maxDistance = Math.max(64, D * 3.4, W*3.5);
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = 1.44;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.32;

  const textures: THREE.Texture[] = [];
  const disposables: { dispose: () => void }[] = [];
  const addTex = <T extends THREE.Texture>(t: T): T => { textures.push(t); return t; };
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };

  const glow = addTex(glowTexture());

  const makeMat = (color: THREE.ColorRepresentation, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    track(new THREE.MeshStandardMaterial({ color, roughness: 0.68, metalness: 0.05, ...extra }));

  /* ------------------------------- lights ------------------------------- */
  scene.add(new THREE.HemisphereLight(0x9fbad3, 0x2c1d10, 0.46));

  const moon = new THREE.DirectionalLight(0xc4daf0, 1.12);
  moon.position.set(-W * 0.32, 15, -D * 0.36);
  moon.castShadow = !lowPower;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  const sr = Math.max(W, D) * 0.62;
  sc.left = -sr; sc.right = sr; sc.top = sr; sc.bottom = -sr;
  sc.near = 1; sc.far = 70;
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.035;
  moon.target.position.set(0, 0, 0);
  scene.add(moon, moon.target);

  const chandelierXs = [-W * 0.22, 0, W * 0.22];
  chandelierXs.forEach((x, i) => {
    if (i === 1) return; // dark centre + two warm pools keeps light count low
    const pl = new THREE.PointLight(0xffc482, 92, 34, 2);
    pl.position.set(x, 5.6, 0);
    scene.add(pl);
  });

  const stageSpot = new THREE.SpotLight(0xffd2a4, 130, 24, Math.PI / 5.2, 0.85, 1.5);
  stageSpot.position.set(0, 7.0, stageZ + 3.4);
  stageSpot.target.position.set(0, 1.7, stageZ);
  scene.add(stageSpot, stageSpot.target);

  /* -------------------------------- floor ------------------------------- */
  const wallHeating = tables.some(t => t.zone === "warm" && !t.wheelchairAccessible && t.x > WARM_X_SVG);
  const floorMap = addTex(floorTexture(CW, CH, wallHeating));
  floorMap.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const floorGeo = track(new THREE.PlaneGeometry(W + 0.6, D + 0.6));
  const floor = new THREE.Mesh(floorGeo, track(new THREE.MeshStandardMaterial({
    map: floorMap, roughness: 0.52, metalness: 0.08,
  })));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const base = new THREE.Mesh(
    track(new THREE.PlaneGeometry(W + 46, D + 46)),
    track(new THREE.MeshStandardMaterial({ color: 0x050b09, roughness: 1 })),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = -0.03;
  scene.add(base);

  /* -------------------------------- walls ------------------------------- */
  const wallMat = makeMat(0x805c42, { roughness: 0.75, metalness: 0.02 });
  const goldMat = makeMat(0xc9a25a, { roughness: 0.32, metalness: 0.82 });
  const goldStripe = makeMat(0x9c7c3c, { roughness: 0.4, metalness: 0.7 });

  // walls are static boxes — keep a tiny local helper
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, cast = false) => {
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };

  // Twin cornices and ivory panelling. Leave the entrance clear.
  const ivory = makeMat(0xf2daba, {roughness:.62});
  for (const side of [-1,1]) {
    const edge=side*(W/2-.045);
    for (const y of [5.9,6.2,7.1]) box(.16,.07,D,edge,y,0,goldMat);
    for(let i=0;i<8;i++){
      const z=D*((i+.5)/8-.5);
      if(side===-1 && Math.abs(z-entranceZ)<1.95+D/16) continue;
      box(.045,4.28,D/8-.26,edge,3.39,z,ivory);
      for(const sign of [-1,1]) box(.06,4.28,.05,edge,3.39,z+sign*(D/16-.13),goldStripe);
    }
  }
  // back wall + trim
  box(W + 0.7, WALL_H + 0.3, 0.32, 0, (WALL_H + 0.3) / 2, -D / 2 - 0.16, wallMat);
  box(W + 0.7, 0.13, 0.07, 0, 1.04, -D / 2 + 0.02, goldStripe);
  // right wall
  box(0.36, WALL_H + 0.3, D + 0.7, W / 2 + 0.18, (WALL_H + 0.3) / 2, 0, wallMat);
  box(0.07, 0.13, D + 0.5, W / 2 - 0.02, 1.04, 0, goldStripe);
  // left wall with a REAL doorway opening (2 × entHalf wide, 3.4 m tall)
  const entHalf = 1.95;
  const doorTop = 3.4;
  const zFront = -D / 2 - 0.35;
  const zBack = D / 2 + 0.35;
  const segA = (entranceZ - entHalf) - zFront;
  const segB = zBack - (entranceZ + entHalf);
  box(0.32, WALL_H + 0.3, segA, -W / 2 - 0.16, (WALL_H + 0.3) / 2, zFront + segA / 2, wallMat);
  box(0.32, WALL_H + 0.3, segB, -W / 2 - 0.16, (WALL_H + 0.3) / 2, zBack - segB / 2, wallMat);
  const headH = WALL_H + 0.3 - doorTop;
  box(0.32, headH, entHalf * 2, -W / 2 - 0.16, doorTop + headH / 2, entranceZ, wallMat);
  box(0.07, 0.13, segA, -W / 2 + 0.03, 1.04, zFront + segA / 2, goldStripe);
  box(0.07, 0.13, segB, -W / 2 + 0.03, 1.04, zBack - segB / 2, goldStripe);
  // pilasters on the warm (right) wall
  for (let i = -2; i <= 2; i++) {
    const z = (i / 2.5) * (D / 2 - 0.9);
    box(0.52, WALL_H, 0.34, W / 2 - 0.2, WALL_H / 2, z, makeMat(0xf1dcbc, { roughness: 0.8 }));
    box(0.58, 0.12, 0.4, W / 2 - 0.2, 4.9, z, goldStripe);
  }
  /* --------------------- arched glasshouse windows ---------------------- */
  const winMap = addTex(windowTexture());
  const winMat = track(new THREE.MeshBasicMaterial({ map: winMap }));
  const winW = Math.min(3.1, W * 0.105);
  const winH = 4.5;
  const winY = 1.55;
  for (let i = -2; i <= 2; i++) {
    const x = (i / 2.3) * (W / 2 - winW * 0.95);
    const z = -D / 2 + 0.025;
    // rectangular glass
    const pane = new THREE.Mesh(track(new THREE.PlaneGeometry(winW, winH)), winMat);
    pane.position.set(x, winY + winH / 2, z);
    scene.add(pane);
    // arched top
    const arch = new THREE.Mesh(track(new THREE.CircleGeometry(winW / 2, 28, 0, Math.PI)), winMat);
    arch.position.set(x, winY + winH, z);
    scene.add(arch);
    // gold frame + mullions
    const fm = goldStripe;
    box(0.07, winH, 0.07, x - winW / 2, winY + winH / 2, z + 0.03, fm);
    box(0.07, winH, 0.07, x + winW / 2, winY + winH / 2, z + 0.03, fm);
    box(winW + 0.14, 0.08, 0.08, x, winY, z + 0.03, fm);
    for (const k of [-0.25, 0, 0.25]) {
      box(0.035, winH + winW / 2, 0.05, x + k * winW, winY + (winH + winW / 2) / 2, z + 0.035, fm);
    }
    for (const yy of [winY + winH * 0.33, winY + winH * 0.66]) {
      box(winW, 0.035, 0.05, x, yy, z + 0.035, fm);
    }
    // arch ring
    const ring = new THREE.Mesh(
      track(new THREE.TorusGeometry(winW / 2, 0.035, 6, 28, Math.PI)),
      fm,
    );
    ring.position.set(x, winY + winH, z + 0.03);
    scene.add(ring);
  }

  /* ------------------------- entrance cold glow ------------------------- */
  const doorGlowMap = addTex(canvasTexture(64, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#081827");
    gr.addColorStop(0.55, "#1d4767");
    gr.addColorStop(1, "#5c93bd");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }));
  const doorGlow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(entHalf * 2, 3.4)),
    track(new THREE.MeshBasicMaterial({ map: doorGlowMap })),
  );
  doorGlow.position.set(-W / 2 - 0.62, 1.75, entranceZ);
  doorGlow.rotation.y = Math.PI / 2;
  scene.add(doorGlow);
  // cold light spilling across the entrance threshold
  const threshold = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.6, entHalf * 2)),
    track(new THREE.MeshBasicMaterial({
      map: doorGlowMap, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })),
  );
  threshold.rotation.x = -Math.PI / 2;
  threshold.position.set(-W / 2 + 0.9, 0.02, entranceZ);
  scene.add(threshold);
  // door posts
  box(0.18, 3.6, 0.18, -W / 2 + 0.04, 1.8, entranceZ - entHalf, goldMat);
  box(0.18, 3.6, 0.18, -W / 2 + 0.04, 1.8, entranceZ + entHalf, goldMat);
  box(0.2, 0.2, entHalf * 2 + 0.36, -W / 2 + 0.04, 3.62, entranceZ, goldMat);

  const coldLight = new THREE.PointLight(0x7fb6e2, 34, 16, 2);
  coldLight.position.set(-W / 2 + 1.3, 1.7, entranceZ);
  scene.add(coldLight);
  detailObjects.push(doorGlow, threshold);

  // sconces on the warm wall
  const sconceGlows: THREE.Sprite[] = [];
  for (const f of [-0.28, 0, 0.28]) {
    const z = D * f;
    const s = new THREE.Sprite(track(new THREE.SpriteMaterial({
      map: glow, color: 0xffb668, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })));
    s.position.set(W / 2 - 0.5, 3.0, z);
    s.scale.setScalar(2.4);
    scene.add(s);
    sconceGlows.push(s);
  }

  /* -------------------------------- stage ------------------------------- */
  const stageW = 7.2;
  const stageD = 2.7;
  const stageTop = 0.45;
  const stageMat = makeMat(0x2a1a12, { roughness: 0.55, metalness: 0.12 });
  box(stageW, stageTop, stageD, 0, stageTop / 2, stageZ, stageMat, true);
  box(stageW + 0.06, 0.07, 0.08, 0, stageTop - 0.02, stageZ + stageD / 2 + 0.02, goldMat);

  // curtain backdrop
  const curtainMap = addTex(curtainTexture());
  const curtain = new THREE.Mesh(
    track(new THREE.PlaneGeometry(stageW - 0.5, 4.6)),
    track(new THREE.MeshStandardMaterial({ map: curtainMap, roughness: 0.9, metalness: 0 })),
  );
  curtain.position.set(0, stageTop + 2.3, stageZ - stageD / 2 + 0.14);
  scene.add(curtain);
  // soft side drapes
  for (const sx of [-1, 1]) {
    const drape = new THREE.Mesh(
      track(new THREE.PlaneGeometry(1.4, 4.4)),
      track(new THREE.MeshStandardMaterial({ color: 0x4a1826, roughness: 0.95, side: THREE.DoubleSide })),
    );
    drape.position.set(sx * (stageW / 2 - 0.2), stageTop + 2.2, stageZ - stageD / 2 + 0.55);
    drape.rotation.y = -sx * 0.7;
    scene.add(drape);
  }

  // gold mandap arch + flower clusters
  const archR = 1.82;
  const arch = new THREE.Mesh(track(new THREE.TorusGeometry(archR, 0.07, 12, 56, Math.PI)), goldMat);
  arch.position.set(0, stageTop, stageZ + 0.15);
  arch.castShadow = true;
  scene.add(arch);
  const archFootL = arch.position.clone(); archFootL.x = -archR;
  const archFootR = arch.position.clone(); archFootR.x = archR;
  for (const foot of [archFootL, archFootR]) {
    box(0.24, 1.2, 0.24, foot.x, stageTop + 0.6, foot.z, goldMat);
  }

  /* --------------------- window light shafts (cold) --------------------- */
  // Moonlight slants in from the back windows. Soft additive planes give the
  // room a cinematic, film-like depth at almost no cost.
  {
    const shaftMap = addTex(canvasTexture(128, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "rgba(190,225,255,0.85)");
      gr.addColorStop(0.45, "rgba(160,205,245,0.28)");
      gr.addColorStop(1, "rgba(140,190,235,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      // fade the sides so the beam has no hard edges
      g.globalCompositeOperation = "destination-in";
      const side = g.createLinearGradient(0, 0, w, 0);
      side.addColorStop(0, "rgba(0,0,0,0)");
      side.addColorStop(0.25, "rgba(0,0,0,1)");
      side.addColorStop(0.75, "rgba(0,0,0,1)");
      side.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = side;
      g.fillRect(0, 0, w, h);
    }));
    const shaftMat = track(new THREE.MeshBasicMaterial({
      map: shaftMap, transparent: true, opacity: 0.16, toneMapped: false,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    const sx0 = Math.min(3.1, W * 0.105);
    for (let i = -2; i <= 2; i++) {
      const x = (i / 2.3) * (W / 2 - sx0 * 0.95) * 0.86;
      const shaft = new THREE.Mesh(track(new THREE.PlaneGeometry(sx0 * 1.25, 7.5)), shaftMat);
      shaft.position.set(x - 0.6, 3.1, -D / 2 + 2.9);
      shaft.rotation.set(-0.62, 0, 0.12);
      shaft.renderOrder = 3;
      scene.add(shaft);
      detailObjects.push(shaft);
    }
  }

  /* ---------------------- instanced builders ---------------------------- */
  interface InstItem {
    x: number; y?: number; z: number;
    ry?: number; rx?: number; rz?: number;
    sx?: number; sy?: number; sz?: number;
    color?: THREE.ColorRepresentation;
  }
  const instanced = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    items: InstItem[],
    cast = true,
    receive = false,
  ): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    let anyColor = false;
    items.forEach((it, i) => {
      d.position.set(it.x, it.y ?? 0, it.z);
      d.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0);
      d.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      if (it.color !== undefined) {
        c.set(it.color);
        m.setColorAt(i, c);
        anyColor = true;
      }
    });
    m.count = items.length;
    m.instanceMatrix.needsUpdate = true;
    if (anyColor && m.instanceColor) m.instanceColor.needsUpdate = true;
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.frustumCulled = false;
    return m;
  };
  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, items: InstItem[], cast = true, receive = false) => {
    const mesh = instanced(geo, mat, items, cast, receive);
    scene.add(mesh);
    return mesh;
  };

  /* --------------------- glasshouse roof + trusses ---------------------- */
  // Iron-and-glass conservatory roof: cross beams, rafters to a ridge and
  // Hide the roof for overhead views so guests remain visible.
  const roof = new THREE.Group();
  scene.add(roof);
  {
    const roofMat = makeMat(0x2c3d32, { roughness: 0.4, metalness: 0.6 });
    const ridgeY = WALL_H + 1.5;
    const slope = Math.hypot(W / 2, ridgeY - WALL_H);
    const angle = Math.atan2(ridgeY - WALL_H, W / 2);
    const beamItems: InstItem[] = [];
    const nTruss = Math.max(5, Math.round(D / 3.2));
    for (let i = 0; i <= nTruss; i++) {
      const z = -D / 2 + (i / nTruss) * D;
      // slim tie beam across the hall at wall-top height
      beamItems.push({ x: 0, y: WALL_H - 0.02, z, sx: W + 0.3, sy: 0.05, sz: 0.065 });
      // rafters up to the ridge on both sides
      beamItems.push({ x: -W / 4, y: (WALL_H + ridgeY) / 2, z, sx: slope, sy: 0.05, sz: 0.065, rz: angle });
      beamItems.push({ x: W / 4, y: (WALL_H + ridgeY) / 2, z, sx: slope, sy: 0.05, sz: 0.065, rz: -angle });
      // king post from tie beam to ridge
      beamItems.push({ x: 0, y: (WALL_H + ridgeY) / 2, z, sx: 0.045, sy: ridgeY - WALL_H, sz: 0.055 });
    }
    // ridge + two purlins along the hall
    beamItems.push({ x: 0, y: ridgeY, z: 0, sx: 0.12, sy: 0.12, sz: D + 0.4 });
    for (const px of [-W * 0.27, W * 0.27]) {
      const py = WALL_H + (ridgeY - WALL_H) * (1 - Math.abs(px) / (W / 2));
      beamItems.push({ x: px, y: py, z: 0, sx: 0.065, sy: 0.065, sz: D + 0.2 });
    }
    roof.add(addMesh(track(new THREE.BoxGeometry(1, 1, 1)), roofMat, beamItems, false));
    // faint glass sheen between the rafters
    const glass = new THREE.Mesh(
      track(new THREE.PlaneGeometry(W + 0.4, D + 0.4)),
      track(new THREE.MeshBasicMaterial({
        color: 0x9fc6e6, transparent: true, opacity: 0.045,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      })),
    );
    glass.rotation.x = -Math.PI / 2;
    glass.position.set(0, ridgeY - 0.06, 0);
    glass.renderOrder = 2;
    roof.add(glass);
    detailObjects.push(glass);
  }


  /* ---------------------- shared geometries/materials ------------------- */
  // chairs (local space: sitter faces -Z, backrest at +Z)
  const chairFrameGeo = track(mergeGeometries([
    placed(new THREE.BoxGeometry(0.40, 0.40, 0.045), 0, 0.74, 0.20),
    placed(new THREE.BoxGeometry(0.44, 0.065, 0.07), 0, 0.955, 0.205),
    placed(new THREE.BoxGeometry(0.035, 0.47, 0.035), -0.185, 0.235, -0.185),
    placed(new THREE.BoxGeometry(0.035, 0.47, 0.035), 0.185, 0.235, -0.185),
    placed(new THREE.BoxGeometry(0.035, 0.94, 0.035), -0.185, 0.47, 0.195),
    placed(new THREE.BoxGeometry(0.035, 0.94, 0.035), 0.185, 0.47, 0.195),
    placed(new THREE.BoxGeometry(0.035, 0.035, 0.40), -0.185, 0.16, 0),
    placed(new THREE.BoxGeometry(0.035, 0.035, 0.40), 0.185, 0.16, 0),
  ])!);
  const chairSeatGeo = track(new THREE.BoxGeometry(0.43, 0.06, 0.43).translate(0, 0.475, 0));
  const chairFrameMat = track(new THREE.MeshStandardMaterial({ color: 0xb08d4c, roughness: 0.36, metalness: 0.72 }));
  const chairSeatMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }));

  // tables
  const roundClothGeo = track(mergeGeometries([
    new THREE.CylinderGeometry(0.84, 0.93, CLOTH_ROUND_H, 30).translate(0, CLOTH_ROUND_H / 2, 0),
    new THREE.CylinderGeometry(0.875, 0.875, 0.035, 30).translate(0, CLOTH_ROUND_H + 0.02, 0),
  ])!);
  const rectClothGeo = track(new THREE.BoxGeometry(1, CLOTH_ROUND_H, 1.06).translate(0, CLOTH_ROUND_H / 2, 0));
  const clothMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 }));
  const plateGeo = track(new THREE.CylinderGeometry(0.15, 0.125, 0.016, 18));
  const plateMat = track(new THREE.MeshStandardMaterial({ color: 0xd8b56a, roughness: 0.3, metalness: 0.85 }));

  // centerpieces
  const vaseGeo = track(new THREE.CylinderGeometry(0.05, 0.075, 0.22, 10));
  const vaseMat = track(new THREE.MeshStandardMaterial({ color: 0xc9a25a, roughness: 0.3, metalness: 0.8 }));
  const candleGeo = track(new THREE.SphereGeometry(0.042, 10, 8));
  const candleMat = track(new THREE.MeshStandardMaterial({
    color: 0xfff0c8, emissive: 0xffc36b, emissiveIntensity: 2.6, roughness: 0.4,
  }));
  const flowerGeo = track(new THREE.SphereGeometry(0.082, 8, 6));
  const flowerMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, flatShading: true }));

  // guests
  const torsoGeo = track(new THREE.CapsuleGeometry(0.165, 0.30, 4, 12));
  const torsoMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0 }));
  const headGeo = track(new THREE.SphereGeometry(0.112, 16, 12));
  const headMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 }));
  const hairGeo = track(new THREE.SphereGeometry(0.117, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52));
  const hairMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }));
  const wheelchairGeo = track(mergeGeometries([
    placed(new THREE.BoxGeometry(0.44, 0.05, 0.42), 0, 0.47, 0),
    placed(new THREE.BoxGeometry(0.44, 0.46, 0.05), 0, 0.75, 0.21),
    placed(new THREE.BoxGeometry(0.38, 0.05, 0.05), 0, 1.02, 0.21),
    placed(new THREE.TorusGeometry(0.30, 0.035, 8, 22), -0.30, 0.32, 0.03, 0, Math.PI / 2, 0),
    placed(new THREE.TorusGeometry(0.30, 0.035, 8, 22), 0.30, 0.32, 0.03, 0, Math.PI / 2, 0),
    placed(new THREE.TorusGeometry(0.095, 0.028, 8, 16), -0.21, 0.11, -0.3, 0, Math.PI / 2, 0),
    placed(new THREE.TorusGeometry(0.095, 0.028, 8, 16), 0.21, 0.11, -0.3, 0, Math.PI / 2, 0),
    placed(new THREE.BoxGeometry(0.34, 0.03, 0.14), 0, 0.16, -0.4),
  ])!);
  const wheelchairMat = track(new THREE.MeshStandardMaterial({ color: 0x24231f, roughness: 0.42, metalness: 0.55 }));

  /* --------------------------- build table data ------------------------- */
  const seatsByTable: Record<string, string[]> = {};
  if (plan) {
    for (const [gid, tid] of Object.entries(plan.assignments)) {
      (seatsByTable[tid] ||= []).push(gid);
    }
  }
  const guestById: Record<string, Guest> = {};
  guests.forEach((g) => { guestById[g.guestId] = g; });

  const chairFrameItems: InstItem[] = [];
  const chairSeatItems: InstItem[] = [];
  const roundClothItems: InstItem[] = [];
  const rectClothItems: InstItem[] = [];
  const plateItems: InstItem[] = [];
  const vaseItems: InstItem[] = [];
  const candleItems: InstItem[] = [];
  const flowerItems: InstItem[] = [];
  const candleGlowSprites: THREE.Sprite[] = [];
  const accessibleRings: InstItem[] = [];
  const tableNameByGuest: Record<string, string> = {};
  const roundTableIds: string[] = [];
  const rectTableIds: string[] = [];
  /** World-space centre + ring size of every table (for selection + camera). */
  const tableCenters: Record<string, { x: number; z: number; sx: number; sz: number }> = {};

  const torsoItems: InstItem[] = [];
  const headItems: InstItem[] = [];
  const hairItems: InstItem[] = [];
  const wheelItems: InstItem[] = [];
  const guestIds: string[] = [];
  const guestNameLower: string[] = [];
  const baseColors: THREE.Color[] = [];
  const skinColors: THREE.Color[] = [];
  const hairColors: THREE.Color[] = [];
  const guestPos: Record<string, { x: number; z: number }> = {};

  const rnd = seeded(97);

  tables.forEach((t) => {
    const cx = toX(t.x);
    const cz = toZ(t.y);
    const isRound = t.shape !== "rect";
    const len = rectTableLength(t.capacity);
    const slots = seatSlots(t, cx, cz);
    const seats = plan ? (seatsByTable[t.tableId] || []) : [];
    tableCenters[t.tableId] = {
      x: cx, z: cz,
      sx: isRound ? 1.55 : len / 2 + 0.42,
      sz: isRound ? 1.55 : 1.1,
    };

    if (isRound) {
      roundClothItems.push({ x: cx, z: cz, color: t.zone === "warm" ? 0xf6ecd2 : 0xf2e9d8 });
      roundTableIds.push(t.tableId);
    } else {
      rectClothItems.push({ x: cx, z: cz, sx: len, sy: 1, sz: 1, color: 0xf6efdf });
      rectTableIds.push(t.tableId);
    }

    // table decor: candles, vase, flowers
    const centerSpots = isRound
      ? [{ x: cx, z: cz }]
      : [
          { x: cx - Math.min(len * 0.24, 1.15), z: cz },
          { x: cx + Math.min(len * 0.24, 1.15), z: cz },
        ];
    centerSpots.forEach((spot) => {
      vaseItems.push({ x: spot.x, y: CLOTH_ROUND_H + 0.13, z: spot.z });
      candleItems.push({ x: spot.x, y: CLOTH_ROUND_H + 0.32, z: spot.z });
      const nFl = 5;
      for (let k = 0; k < nFl; k++) {
        const a = (k / nFl) * Math.PI * 2 + rnd() * 0.6;
        const rr = 0.12 + rnd() * 0.07;
        flowerItems.push({
          x: spot.x + Math.cos(a) * rr,
          y: CLOTH_ROUND_H + 0.23 + rnd() * 0.05,
          z: spot.z + Math.sin(a) * rr,
          color: FLOWER_PALETTE[Math.floor(rnd() * FLOWER_PALETTE.length)],
          sx: 0.8 + rnd() * 0.5, sy: 0.7 + rnd() * 0.4, sz: 0.8 + rnd() * 0.5,
        });
      }
      const sprite = new THREE.Sprite(track(new THREE.SpriteMaterial({
        map: glow, color: 0xffc98c, transparent: true, opacity: 0.62,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      })));
      sprite.position.set(spot.x, CLOTH_ROUND_H + 0.36, spot.z);
      sprite.scale.setScalar(1.15);
      scene.add(sprite);
      candleGlowSprites.push(sprite);
    });

    if (t.wheelchairAccessible) {
      accessibleRings.push({ x: cx, z: cz, y: 0.035 });
    }

    // walk seats: chairs, plates and seated guests
    const seated = seats.length;
    // skip plate/chair count above 16 to keep visuals calm on very large tables
    slots.forEach((slot, i) => {
      const gid = i < seated ? seats[i] : null;
      const guest = gid ? guestById[gid] : undefined;
      const isWheel = !!guest?.wheelchair;

      if (i < Math.min(t.capacity, 16)) {
        plateItems.push({ x: slot.px, y: CLOTH_ROUND_H + 0.035, z: slot.pz });
      }

      if (!isWheel) {
        if (i < Math.min(t.capacity, 18)) {
          chairFrameItems.push({ x: slot.x, z: slot.z, ry: slot.yaw });
          chairSeatItems.push({
            x: slot.x, z: slot.z, ry: slot.yaw,
            color: t.zone === "warm" ? 0xf6e3bd : t.zone === "draught" ? 0xe6e3d8 : 0xf1e6cf,
          });
        }
      } else {
        wheelItems.push({ x: slot.x, z: slot.z, ry: slot.yaw });
      }

      if (!gid || !guest) return;
      tableNameByGuest[gid] = t.name;

      // colours by group (same palette rules as the tested helper)
      const hh = hashString(guest.householdId || guest.name);
      const clothCol = guestClothColor(guest);

      const skin = new THREE.Color(SKIN_PALETTE[hh % SKIN_PALETTE.length]);
      const hairCol = new THREE.Color(
        guest.ageGroup === "elderly" && hh % 3 !== 0
          ? (hh % 2 ? "#C9C4BC" : "#A9A49C")
          : HAIR_PALETTE[hh % HAIR_PALETTE.length],
      );

      const gx = slot.gx;
      const gz = slot.gz;
      guestPos[gid] = { x: gx, z: gz };
      guestIds.push(gid);
      guestNameLower.push((guest.name || "").toLowerCase());
      baseColors.push(new THREE.Color(clothCol));
      skinColors.push(skin);
      hairColors.push(hairCol);

      const item: InstItem = {
        x: gx, z: gz, ry: slot.yaw,
        y: isWheel ? TORSO_Y + 0.02 : TORSO_Y,
      };
      torsoItems.push({ ...item, sx: 1.08, sy: 1, sz: 0.86 });
      headItems.push({ x: gx, y: HEAD_Y, z: gz, ry: slot.yaw });
      hairItems.push({ x: gx, y: HEAD_Y + 0.025, z: gz, ry: slot.yaw, rx: 0.3 });
    });
  });

  /* --------------------------- table name labels ------------------------ */
  // Small floating name tags. They make it easy to find "Table 16" without
  // knowing the floor plan. Toggle with the Labels button in the viewer.
  const labelGroup = new THREE.Group();
  labelGroup.visible = false;
  {
    const labelMats: THREE.SpriteMaterial[] = [];
    for (const t of tables) {
      const c = tableCenters[t.tableId];
      if (!c) continue;
      const tex = addTex(canvasTexture(320, 80, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.fillStyle = "rgba(7,16,12,0.82)";
        const r = 26;
        g.beginPath();
        g.moveTo(r, 4); g.lineTo(w - r, 4); g.quadraticCurveTo(w - 4, 4, w - 4, r);
        g.lineTo(w - 4, h - r); g.quadraticCurveTo(w - 4, h - 4, w - r, h - 4);
        g.lineTo(r, h - 4); g.quadraticCurveTo(4, h - 4, 4, h - r);
        g.lineTo(4, r); g.quadraticCurveTo(4, 4, r, 4); g.closePath(); g.fill();
        g.strokeStyle = "rgba(214,178,106,0.85)";
        g.lineWidth = 3;
        g.stroke();
        g.fillStyle = "#f4ead6";
        g.font = "600 40px Georgia, serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        const label = t.name.length > 18 ? `${t.name.slice(0, 17)}…` : t.name;
        g.fillText(label + " · " + (plan ? (seatsByTable[t.tableId]?.length ?? 0)+"/" : "") + t.capacity, w / 2, h / 2 + 2, w-22);
      }));
      const mat = track(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
      }));
      const sp = new THREE.Sprite(mat);
      sp.position.set(c.x, 1.72, c.z);
      sp.scale.set(2.2, 0.55, 1);
      sp.renderOrder = 7;
      labelMats.push(mat);
      labelGroup.add(sp);
    }
    scene.add(labelGroup);
  }

  // instanced furniture
  addMesh(chairFrameGeo, chairFrameMat, chairFrameItems);
  addMesh(chairSeatGeo, chairSeatMat, chairSeatItems);
  addMesh(roundClothGeo, clothMat, roundClothItems, true, true);
  addMesh(rectClothGeo, clothMat, rectClothItems, true, true);
  addMesh(plateGeo, plateMat, plateItems, false);
  addMesh(vaseGeo, vaseMat, vaseItems, true);
  addMesh(candleGeo, candleMat, candleItems, false);
  addMesh(flowerGeo, flowerMat, flowerItems, false);

  // Zone badges use the table data, including overrides and extended halls.
  const thermalItems = tables.map(t => {
    const c = tableCenters[t.tableId];
    return {x:c.x, y:0.055, z:c.z, sx:c.sx, sz:c.sz, color:palette[t.zone]};
  });
  const halos = addMesh(track(new THREE.RingGeometry(.97, 1.18, 48).rotateX(-Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({toneMapped:false, side:THREE.DoubleSide})), thermalItems, false);
  const wash = addMesh(track(new THREE.CircleGeometry(.97,48).rotateX(-Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({transparent:true, opacity:.6, depthWrite:false, toneMapped:false})),
    thermalItems,false);
  halos.visible = wash.visible = false;
  // accessible-table floor rings
  if (accessibleRings.length) {
    const ringGeo = track(new THREE.TorusGeometry(1.42, 0.04, 6, 44).rotateX(Math.PI / 2));
    addMesh(ringGeo, track(new THREE.MeshBasicMaterial({
      color: 0x4fb488, transparent: true, opacity: 0.62, toneMapped: false, depthWrite: false,
    })), accessibleRings, false);
  }

  // guests
  const torsoMesh = addMesh(torsoGeo, torsoMat, torsoItems);
  const headMesh = addMesh(headGeo, headMat, headItems);
  const hairMesh = addMesh(hairGeo, hairMat, hairItems);
  const wheelMesh = wheelItems.length ? addMesh(wheelchairGeo, wheelchairMat, wheelItems) : null;
  // write per-instance colours now that buffers exist
  guestIds.forEach((_, i) => {
    torsoMesh.setColorAt(i, baseColors[i]);
    headMesh.setColorAt(i, skinColors[i]);
    hairMesh.setColorAt(i, hairColors[i]);
  });
  if (torsoMesh.instanceColor) torsoMesh.instanceColor.needsUpdate = true;
  if (headMesh.instanceColor) headMesh.instanceColor.needsUpdate = true;
  if (hairMesh.instanceColor) hairMesh.instanceColor.needsUpdate = true;

  /* --------------------------- stage flowers --------------------------- */
  {
    const archFlowers: InstItem[] = [];
    const fr = seeded(53);
    for (let i = 0; i < 92; i++) {
      const a = 0.06 + (i / 91) * (Math.PI - 0.12);
      const rr = archR + (fr() - 0.5) * 0.16;
      archFlowers.push({
        x: Math.cos(a) * rr,
        y: stageTop + Math.sin(a) * rr + (fr() - 0.5) * 0.1,
        z: stageZ + 0.15 + (fr() - 0.5) * 0.16,
        color: FLOWER_PALETTE[Math.floor(fr() * FLOWER_PALETTE.length)],
        sx: 0.9 + fr() * 0.9, sy: 0.8 + fr() * 0.7, sz: 0.9 + fr() * 0.8,
      });
    }
    // flower columns at the arch feet
    for (const sx of [-archR, archR]) {
      for (let i = 0; i < 30; i++) {
        const tt = i / 29;
        const a = tt * 9 + fr() * 2;
        archFlowers.push({
          x: sx + Math.cos(a) * 0.19 * (1 - tt * 0.3),
          y: stageTop + 0.1 + tt * 1.75,
          z: stageZ + 0.15 + Math.sin(a) * 0.19 * (1 - tt * 0.3),
          color: FLOWER_PALETTE[Math.floor(fr() * FLOWER_PALETTE.length)],
          sx: 1 + fr() * 1.1, sy: 0.9 + fr() * 0.8, sz: 1 + fr() * 1.0,
        });
      }
    }
    addMesh(flowerGeo, flowerMat, archFlowers, true);
  }

  /* ------------------------------ heaters ------------------------------ */
  const heaterYsSvg: number[] = [];
  for (let y = 210; wallHeating && y < CH - 80; y += 220) heaterYsSvg.push(y);
  const heaterGlowSprites: THREE.Sprite[] = [];
  const poleGeo = track(new THREE.CylinderGeometry(0.04, 0.055, 2.25, 8).translate(0, 1.125, 0));
  const heaterBaseGeo = track(new THREE.CylinderGeometry(0.3, 0.34, 0.07, 16));
  const heaterHeadGeo = track(new THREE.CylinderGeometry(0.36, 0.11, 0.3, 18).translate(0, 2.5, 0));
  const heaterCoreGeo = track(new THREE.CylinderGeometry(0.095, 0.095, 0.22, 12).translate(0, 2.34, 0));
  const heaterMetal = track(new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.4, metalness: 0.65 }));
  const heaterCoreMat = track(new THREE.MeshBasicMaterial({ color: 0xffb45c, toneMapped: false }));

  const poleItems: InstItem[] = [];
  const hBaseItems: InstItem[] = [];
  const hHeadItems: InstItem[] = [];
  const hCoreItems: InstItem[] = [];
  heaterYsSvg.forEach((ysvg, i) => {
    const z = toZ(ysvg);
    poleItems.push({ x: warmX + 0.05, z });
    hBaseItems.push({ x: warmX + 0.05, z });
    hHeadItems.push({ x: warmX + 0.05, z });
    hCoreItems.push({ x: warmX + 0.05, z });
    const s = new THREE.Sprite(track(new THREE.SpriteMaterial({
      map: glow, color: 0xff9b45, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })));
    s.position.set(warmX + 0.05, 2.36, z);
    s.scale.setScalar(3.3);
    scene.add(s);
    heaterGlowSprites.push(s);
    if (i === 1 || i === Math.floor(heaterYsSvg.length / 2) + 1) {
      const hl = new THREE.PointLight(0xff9c48, 44, 14, 2);
      hl.position.set(warmX + 0.2, 2.4, z);
      scene.add(hl);
    }
  });
  addMesh(poleGeo, heaterMetal, poleItems);
  addMesh(heaterBaseGeo, heaterMetal, hBaseItems);
  addMesh(heaterHeadGeo, heaterMetal, hHeadItems);
  addMesh(heaterCoreGeo, heaterCoreMat, hCoreItems, false);

  /* ------------------------- chandeliers + lights ----------------------- */
  const chandelierY = 5.85;
  const fixtures = new THREE.Group();
  scene.add(fixtures);
  const ringGeo = track(new THREE.TorusGeometry(1.02, 0.045, 10, 40));
  const ring2Geo = track(new THREE.TorusGeometry(0.56, 0.03, 8, 30));
  const candleSmallGeo = track(new THREE.CylinderGeometry(0.035, 0.04, 0.16, 8));
  const drops: InstItem[] = [];
  for(const x of chandelierXs) for(let tier=0;tier<3;tier++) {
    const radius=1-.31*tier;
    for(let k=0;k<36;k++){
      const angle=k*Math.PI/18;
      drops.push({x:x+radius*Math.cos(angle),z:radius*Math.sin(angle),
        y:chandelierY-.15-tier*.21,sx:.052,sy:k%2?.16:.26,sz:.052});
    }
  }
  fixtures.add(addMesh(track(new THREE.OctahedronGeometry(1)),
    track(new THREE.MeshStandardMaterial({color:0xfff1da,metalness:.4,roughness:.12,emissive:0xa87035})),drops,false));
  const chandCandleItems: InstItem[] = [];
  chandelierXs.forEach((x, ci) => {
    for (const [geo, yOff] of [[ringGeo, 0], [ring2Geo, 0.16]] as const) {
      const m = new THREE.Mesh(geo, goldMat);
      m.position.set(x, chandelierY + yOff, 0);
      m.rotation.x = Math.PI / 2;
      fixtures.add(m);
    }
    // suspension chain
    const chain = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.015, 0.015, WALL_H - chandelierY, 6)),
      goldStripe,
    );
    chain.position.set(x, (WALL_H + chandelierY) / 2, 0);
    fixtures.add(chain);
    const n = 14;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      chandCandleItems.push({
        x: x + Math.cos(a) * 1.0, y: chandelierY + 0.13, z: Math.sin(a) * 1.0,
      });
    }
    const s = new THREE.Sprite(track(new THREE.SpriteMaterial({
      map: glow, color: 0xffca8a, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })));
    s.position.set(x, chandelierY + 0.1, 0);
    s.scale.setScalar(7.5);
    fixtures.add(s);
    void ci;
  });
  fixtures.add(addMesh(candleSmallGeo, candleMat, chandCandleItems, false));

  /* ------------------------ draught corridor layer ---------------------- */
  // soft wind ribbon on the floor
  const ribbonMap = addTex(draughtRibbonTexture());
  ribbonMap.wrapS = THREE.RepeatWrapping;
  ribbonMap.wrapT = THREE.RepeatWrapping;
  ribbonMap.repeat.set(1.2, 2.2);
  const ribbon = new THREE.Mesh(
    track(new THREE.PlaneGeometry(draughtW * 0.96, D * 0.97)),
    track(new THREE.MeshBasicMaterial({
      map: ribbonMap, color: 0xbfe0ff, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })),
  );
  ribbon.rotation.x = -Math.PI / 2;
  ribbon.position.set(-W / 2 + (draughtW * 0.96) / 2 + 0.05, 0.014, 0);
  scene.add(ribbon);

  // drifting snow / cold air particles in the corridor
  const WIND_N = 340;
  const windGeo = track(new THREE.BufferGeometry());
  const windPos = new Float32Array(WIND_N * 3);
  const windSeed: { x: number; y: number; z: number; sp: number; ph: number; amp: number }[] = [];
  {
    const wr = seeded(71);
    for (let i = 0; i < WIND_N; i++) {
      const s = { x: wr(), y: wr(), z: wr(), sp: 0.25 + wr() * 0.6, ph: wr() * 6.28, amp: 0.12 + wr() * 0.3 };
      windSeed.push(s);
      const px = -W / 2 + 0.25 + s.x * draughtW * 0.94;
      const py = 0.12 + s.y * 2.9;
      const pz = -D / 2 + 0.3 + s.z * (D - 0.6);
      windPos[i * 3] = px; windPos[i * 3 + 1] = py; windPos[i * 3 + 2] = pz;
    }
  }
  windGeo.setAttribute("position", new THREE.BufferAttribute(windPos, 3));
  const windMat = track(new THREE.PointsMaterial({
    size: 0.11, map: glow, color: 0xcfe8ff, transparent: true, opacity: 0.8,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  const windPoints = new THREE.Points(windGeo, windMat);
  windPoints.frustumCulled = false;
  scene.add(windPoints);
  detailObjects.push(ribbon, windPoints);

  // snow falling outside the entrance
  const SNOW_N = 150;
  const snowGeo = track(new THREE.BufferGeometry());
  const snowPos = new Float32Array(SNOW_N * 3);
  const snowSeed: { x: number; y: number; z: number; sp: number; ph: number }[] = [];
  {
    const sr2 = seeded(83);
    for (let i = 0; i < SNOW_N; i++) {
      const s = { x: sr2(), y: sr2(), z: sr2(), sp: 0.25 + sr2() * 0.45, ph: sr2() * 6.28 };
      snowSeed.push(s);
      snowPos[i * 3] = -W / 2 - 1.6 + s.x * 2.4;
      snowPos[i * 3 + 1] = s.y * 4.2;
      snowPos[i * 3 + 2] = entranceZ - 2.4 + s.z * 4.8;
    }
  }
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  const snowPoints = new THREE.Points(snowGeo, track(new THREE.PointsMaterial({
    size: 0.085, map: glow, color: 0xeaf4ff, transparent: true, opacity: 0.85,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  })));
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);
  detailObjects.push(snowPoints);

  /* ------------------------------ fairy lights -------------------------- */
  {
    const fr = seeded(31);
    const pts: number[] = [];
    for (let row = 0; row < 6; row++) {
      const z = -D / 2 + ((row + 0.5) / 6) * D;
      const sag = 1.0 + fr() * 0.7;
      for (let k = 0; k <= 70; k++) {
        const u = k / 70;
        const x = -W / 2 + 0.3 + u * (W - 0.6);
        const y = WALL_H - 0.25 - sag * Math.sin(u * Math.PI);
        pts.push(x + (fr() - 0.5) * 0.05, y + (fr() - 0.5) * 0.08, z + (fr() - 0.5) * 0.05);
      }
    }
    const g = track(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const fairyMat = track(new THREE.PointsMaterial({
      size: 0.19, map: glow, color: 0xffd79a, transparent: true, opacity: 0.9,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    const fairy = new THREE.Points(g, fairyMat);
    fairy.frustumCulled = false;
    scene.add(fairy);
    detailObjects.push(fairy);
  }

  /* ------------------------- highlight & select rings ------------------- */
  const selRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.46, 0.045, 10, 40).rotateX(Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({
      color: 0xffdc94, transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false,
    })),
  );
  selRing.visible = false;
  selRing.renderOrder = 6;
  scene.add(selRing);

  // gold ring around the selected table (unit torus, scaled per table)
  const tableRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(1, 0.055, 8, 52).rotateX(Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({
      color: 0xffd27a, transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false,
    })),
  );
  tableRing.visible = false;
  tableRing.renderOrder = 6;
  scene.add(tableRing);

  const searchRingMat = track(new THREE.MeshBasicMaterial({
    color: 0xffcf7a, transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false,
  }));
  const searchRingGeo = track(new THREE.TorusGeometry(0.54, 0.075, 8, 36).rotateX(Math.PI / 2));
  let searchRings: THREE.InstancedMesh | null = null;

  /* ------------------------------ interaction --------------------------- */
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hoverGuest: string | null = null;
  let hoverTable: VenueTable | null = null;
  let selectedId: string | null = null;
  let selectedTableId: string | null = null;
  let searchNeedle = "";
  let autoOrbitAllowed = !reducedMotion;
  let downAt: { x: number; y: number; t: number } | null = null;
  let autoRotateTimer: number | null = null;
  const tmpColor = new THREE.Color();

  const stopAutoRotate = () => {
    controls.autoRotate = false;
    if (autoRotateTimer) window.clearTimeout(autoRotateTimer);
    autoRotateTimer = null;
  };
  const maybeResume = () => {
    if (!autoOrbitAllowed || reducedMotion || selectedId || searchNeedle || selectedTableId) return;
    if (autoRotateTimer) window.clearTimeout(autoRotateTimer);
    autoRotateTimer = window.setTimeout(() => {
      if (autoOrbitAllowed && !selectedId && !searchNeedle && !selectedTableId && !hoverGuest && !hoverTable) {
        controls.autoRotate = true;
      }
    }, 9000);
  };

  controls.addEventListener("start", () => { stopAutoRotate(); });
  controls.addEventListener("end", () => { maybeResume(); });

  const setNdc = (ev: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  };

  // lookup maps for table picking
  const tableByld: Record<string, VenueTable> = {};
  tables.forEach((t) => { tableByld[t.tableId] = t; });
  const roundClothMesh = scene.children.find(
    (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.geometry === roundClothGeo,
  )!;
  const rectClothMesh = scene.children.find(
    (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.geometry === rectClothGeo,
  )!;
  const sceneTableMeshes: THREE.Object3D[] = [roundClothMesh, rectClothMesh].filter(Boolean);

  /** Raycast at the current NDC; returns what is under the pointer. */
  const pick = (): HoverInfo | null => {
    hoverGuest = null;
    hoverTable = null;
    raycaster.setFromCamera(ndc, camera);
    if (!preview && guestIds.length) {
      const hit = raycaster.intersectObject(torsoMesh, false)[0];
      if (hit && hit.instanceId != null && hit.instanceId < guestIds.length) {
        const gid = guestIds[hit.instanceId];
        const g = guestById[gid];
        const tableName = tableNameByGuest[gid];
        hoverGuest = gid;
        canvas.style.cursor = "pointer";
        return { title: g?.name || "Guest", sub: `${tableName || "Seated"} · click for the reason` };
      }
    }
    const tableHits = raycaster.intersectObjects(sceneTableMeshes, false);
    const th = tableHits.sort((a, b) => a.distance - b.distance)[0];
    if (th && th.instanceId != null) {
      const isRoundHit = th.object === roundClothMesh;
      const tid = isRoundHit ? roundTableIds[th.instanceId] : rectTableIds[th.instanceId];
      const t = tid ? tableByld[tid] : undefined;
      if (t) {
        hoverTable = t;
        const seated = plan ? (seatsByTable[t.tableId]?.length || 0) : 0;
        canvas.style.cursor = opts.onTableClick ? "pointer" : "grab";
        const zoneName = t.zone === "warm" ? "Warm zone" : t.zone === "draught" ? "Draught corridor" : "Central hall";
        return {
          title: t.name,
          sub: `${zoneName}${t.wheelchairAccessible ? " · wheelchair access" : ""}${t.vipEligible ? " · VIP" : ""}${
            plan ? ` · ${seated}/${t.capacity} seated` : ` · ${t.capacity} seats`}${
            opts.onTableClick ? " · click for table information" : ""}`,
        };
      }
    }
    canvas.style.cursor = "grab";
    return null;
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (ev.buttons) {
      hoverGuest = null;
      hoverTable = null;
      opts.onHover?.(null, 0, 0);
      return;
    }
    setNdc(ev);
    const info = pick();
    opts.onHover?.(info, ev.clientX, ev.clientY);
  };

  const onPointerLeave = () => {
    hoverGuest = null;
    hoverTable = null;
    opts.onHover?.(null, 0, 0);
  };
  const onPointerDown = (ev: PointerEvent) => {
    downAt = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  };
  const onPointerUp = (ev: PointerEvent) => {
    if (!downAt) return;
    const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
    const quick = performance.now() - downAt.t < 600;
    downAt = null;
    if (moved > 6 || !quick) return;
    setNdc(ev);
    raycaster.setFromCamera(ndc, camera);
    if (!preview && guestIds.length) {
      const hit = raycaster.intersectObject(torsoMesh, false)[0];
      if (hit && hit.instanceId != null && hit.instanceId < guestIds.length) {
        const gid = guestIds[hit.instanceId];
        hoverGuest = null;
        opts.onHover?.(null, 0, 0);
        opts.onGuestClick?.(gid);
        return;
      }
    }
    // click a table → open table information (works in preview mode too)
    if (opts.onTableClick) {
      const tableHits = raycaster.intersectObjects(sceneTableMeshes, false);
      const th = tableHits.sort((a, b) => a.distance - b.distance)[0];
      if (th && th.instanceId != null) {
        const tid = th.object === roundClothMesh
          ? roundTableIds[th.instanceId]
          : rectTableIds[th.instanceId];
        if (tid) {
          hoverGuest = null;
          hoverTable = null;
          opts.onHover?.(null, 0, 0);
          opts.onTableClick(tid);
        }
      }
    }
  };

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);

  /* --------------------------- colours / search ------------------------- */
  function refreshColors() {
    const hasSearch = searchNeedle.length > 0;
    for (let i = 0; i < guestIds.length; i++) {
      const lit = !hasSearch || guestNameLower[i].includes(searchNeedle);
      tmpColor.copy(baseColors[i]);
      if (!lit) tmpColor.multiplyScalar(0.22);
      torsoMesh.setColorAt(i, tmpColor);
      tmpColor.copy(skinColors[i]);
      if (!lit) tmpColor.multiplyScalar(0.25);
      headMesh.setColorAt(i, tmpColor);
      tmpColor.copy(hairColors[i]);
      if (!lit) tmpColor.multiplyScalar(0.25);
      hairMesh.setColorAt(i, tmpColor);
    }
    if (torsoMesh.instanceColor) torsoMesh.instanceColor.needsUpdate = true;
    if (headMesh.instanceColor) headMesh.instanceColor.needsUpdate = true;
    if (hairMesh.instanceColor) hairMesh.instanceColor.needsUpdate = true;
    if (wheelMesh?.instanceColor) wheelMesh.instanceColor.needsUpdate = true;

    // rebuild spotlight rings
    if (searchRings) {
      scene.remove(searchRings);
      searchRings.dispose();
      searchRings = null;
    }
    if (hasSearch) {
      const items: InstItem[] = [];
      for (let i = 0; i < guestIds.length; i++) {
        if (guestNameLower[i].includes(searchNeedle)) {
          const p = guestPos[guestIds[i]];
          if (p) items.push({ x: p.x, y: 0.06, z: p.z });
        }
      }
      if (items.length) {
        searchRings = instanced(searchRingGeo, searchRingMat, items, false);
        searchRings.renderOrder = 5;
        scene.add(searchRings);
      }
    }
  }

  /* ------------------------------ camera -------------------------------- */
  let tween: {
    t: number; dur: number;
    fromPos: THREE.Vector3; toPos: THREE.Vector3;
    fromTar: THREE.Vector3; toTar: THREE.Vector3;
  } | null = null;

  const aspectNow = () => Math.max(0.3, container.clientWidth / Math.max(1, container.clientHeight));

  function presetPose(name: VenueViewName): { pos: THREE.Vector3; tar: THREE.Vector3 } {
    const aspect = aspectNow();
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    if (name === "top") {
      const dist = Math.max((W * 0.56) / (halfH * aspect), (D * 0.56) / halfH);
      return { pos: new THREE.Vector3(0, dist, 0.01), tar: new THREE.Vector3(0, 0, 0) };
    }
    if (name === "balcony") {
      const target = new THREE.Vector3(0, 0, 0);
      const distance = Math.max((W*.57)/(halfH*aspect),D*.65/halfH);
      return {pos:target.clone().addScaledVector(new THREE.Vector3(-.24,.87,.43).normalize(),distance),tar:target};
    }
    if (name === "arrival") {
      return {pos:new THREE.Vector3(-W/2+1.15,1.8,entranceZ),tar:new THREE.Vector3(0,1.35,stageZ)};
    }
    if (name === "stage") {
      return {
        pos: new THREE.Vector3(0, 3.5, Math.min(D * 0.3, 6.5)),
        tar: new THREE.Vector3(0, 2.1, -D / 2 + 1.5),
      };
    }
    if (name === "warm") {
      const focus = tables.find(t => t.zone === "warm");
      if (!wallHeating && focus) {
        const center = new THREE.Vector3(toX(focus.x), 1, toZ(focus.y));
        return { pos: center.clone().add(new THREE.Vector3(1.5, 5, 6)), tar: center };
      }
      return {
        pos: new THREE.Vector3(warmX + 1.6, 4.6, D * 0.34),
        tar: new THREE.Vector3(warmX - 1.6, 1.1, -0.4),
      };
    }
    if (name === "cinematic") {
      // low, wide angle from the entrance corner — like a wedding film still
      return {
        pos: new THREE.Vector3(-W * 0.31, 2.9, D * 0.4),
        tar: new THREE.Vector3(W * 0.08, 1.35, -D * 0.16),
      };
    }
    const tar = new THREE.Vector3(0, 1.25, -0.9);
    const dist = Math.max((W * 0.53) / (halfH * aspect), (D * 0.6) / halfH, 16);
    const dir = new THREE.Vector3(0, 0.64, 1).normalize();
    return { pos: tar.clone().addScaledVector(dir, dist), tar };
  }

  function setView(name: VenueViewName, instant = false) {
    const { pos, tar } = presetPose(name);
    if (instant || reducedMotion) {
      camera.position.copy(pos);
      controls.target.copy(tar);
      controls.update();
      tween = null;
      return;
    }
    tween = {
      t: 0, dur: 0.9,
      fromPos: camera.position.clone(), toPos: pos,
      fromTar: controls.target.clone(), toTar: tar,
    };
  }

  // initial pose
  setView("overview", true);
  camera.position.multiplyScalar(1.02);
  controls.update();

  /* ------------------------------- resize ------------------------------- */
  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  let resizeObs: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObs = new ResizeObserver(resize);
    resizeObs.observe(container);
  }
  window.addEventListener("resize", resize);

  let inView = true;
  let visObs: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== "undefined") {
    visObs = new IntersectionObserver((entries) => {
      inView = entries.some((e) => e.isIntersecting);
    }, { threshold: 0.02 });
    visObs.observe(container);
  }
  let pageVisible = true;
  const onVis = () => { pageVisible = document.visibilityState !== "hidden"; };
  document.addEventListener("visibilitychange", onVis);

  /* ------------------------------ animation ----------------------------- */
  let raf = 0;
  let disposed = false;
  let lastT = performance.now();
  let elapsed = 0;
  const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const tick = (now: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    elapsed += dt;

    if (tween) {
      tween.t += dt / tween.dur;
      const k = easeInOut(Math.min(1, tween.t));
      camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
      controls.target.lerpVectors(tween.fromTar, tween.toTar, k);
      if (tween.t >= 1) tween = null;
    }
    controls.update();

    if (inView && pageVisible) {
      // heater flicker
      heaterGlowSprites.forEach((s, i) => {
        const k = 0.86 + 0.14 * Math.sin(elapsed * 6.4 + i * 1.7) * Math.sin(elapsed * 2.1 + i * 0.6);
        s.scale.setScalar(3.3 * k);
        (s.material as THREE.SpriteMaterial).opacity = 0.72 + 0.2 * k;
      });
      // candle pool shimmer
      candleGlowSprites.forEach((s, i) => {
        (s.material as THREE.SpriteMaterial).opacity = 0.52 + 0.12 * Math.sin(elapsed * 5 + i * 2.1);
      });
      sconceGlows.forEach((s, i) => {
        (s.material as THREE.SpriteMaterial).opacity = 0.72 + 0.14 * Math.sin(elapsed * 4.2 + i * 1.3);
      });

      // draught wind particles drift into the hall
      {
        const arr = windGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < WIND_N; i++) {
          const s = windSeed[i];
          const travel = (s.x + elapsed * s.sp * 0.11) % 1;
          arr[i * 3] = -W / 2 + 0.25 + travel * draughtW * 0.94;
          arr[i * 3 + 1] = 0.12 + s.y * 2.9 + Math.sin(elapsed * 1.1 + s.ph) * s.amp * 0.5;
          arr[i * 3 + 2] = -D / 2 + 0.3 + s.z * (D - 0.6) + Math.sin(elapsed * 0.5 + s.ph * 2) * s.amp;
        }
        windGeo.attributes.position.needsUpdate = true;
      }
      // snow keeps falling outside the entrance
      {
        const arr = snowGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < SNOW_N; i++) {
          const s = snowSeed[i];
          arr[i * 3 + 1] = 4.2 - ((s.y * 4.2 + elapsed * s.sp) % 4.2);
          arr[i * 3 + 2] = entranceZ - 2.4 + s.z * 4.8 + Math.sin(elapsed * 0.6 + s.ph) * 0.25;
        }
        snowGeo.attributes.position.needsUpdate = true;
      }

      if (selRing.visible) {
        const k = 1 + 0.09 * Math.sin(elapsed * 4.2);
        selRing.scale.set(k, 1, k);
        (selRing.material as THREE.MeshBasicMaterial).opacity = 0.72 + 0.26 * Math.sin(elapsed * 4.2);
      }
      if (tableRing.visible) {
        const k = 1 + 0.03 * Math.sin(elapsed * 3.4);
        tableRing.scale.set(tableRing.userData.sx * k, 1, tableRing.userData.sz * k);
        (tableRing.material as THREE.MeshBasicMaterial).opacity = 0.7 + 0.28 * Math.sin(elapsed * 3.4);
      }
      // mirror shimmer on the floating table labels
      if (labelGroup.visible) {
        const bob = Math.sin(elapsed * 1.6) * 0.02;
        labelGroup.position.y = bob;
      }
      if (searchRings) {
        const k = 1 + 0.06 * Math.sin(elapsed * 3.6);
        searchRings.scale.set(1, 1, 1);
        // pulse is applied per-instance through the material opacity
        searchRingMat.opacity = 0.72 + 0.24 * Math.sin(elapsed * 3.6);
        void k;
      }
      if (ribbon) {
        ribbonMap.offset.y = (ribbonMap.offset.y + dt * 0.035) % 1;
      }

      roof.visible = camera.position.y < WALL_H - 0.1;
      fixtures.visible = !halos.visible && controls.getPolarAngle() > 0.55;
      renderer.render(scene, camera);
    }
  };
  // Shadows never move: bake the shadow map once instead of every frame.
  if (renderer.shadowMap.enabled) {
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }
  raf = requestAnimationFrame(tick);

  /* ------------------------------ controller ---------------------------- */
  function setSelectedTable(tid: string | null) {
    selectedTableId = tid;
    const c = tid ? tableCenters[tid] : null;
    if (c) {
      tableRing.position.set(c.x, 0.05, c.z);
      tableRing.userData.sx = c.sx;
      tableRing.userData.sz = c.sz;
      tableRing.scale.set(c.sx, 1, c.sz);
      tableRing.visible = true;
    } else {
      tableRing.visible = false;
    }
    if (tid) stopAutoRotate(); else maybeResume();
  }

  function focusTable(tid: string) {
    const c = tableCenters[tid];
    if (!c) return;
    setSelectedTable(tid);
    const tar = new THREE.Vector3(c.x, 0.85, c.z);
    const dist = Math.max(5.5, Math.min(10.5, c.sx * 3.4 + 3.2));
    // look from the hall centre side so the stage stays in the frame
    const dir = new THREE.Vector3(-c.x * 0.02, 0.72, 1).normalize();
    const pos = tar.clone().addScaledVector(dir, dist);
    if (reducedMotion) {
      camera.position.copy(pos);
      controls.target.copy(tar);
      controls.update();
      tween = null;
      return;
    }
    stopAutoRotate();
    tween = {
      t: 0, dur: 0.85,
      fromPos: camera.position.clone(), toPos: pos,
      fromTar: controls.target.clone(), toTar: tar,
    };
  }

  function applyQuality(q: VenueQuality) {
    quality = q;
    const dpr = window.devicePixelRatio || 1;
    const detailOn = !(q === "fast" || (q === "auto" && lowPower));
    detailObjects.forEach((o) => { o.visible = detailOn; });
    let pr: number;
    let shadows: boolean;
    let exposure: number;
    if (q === "cinematic") {
      pr = Math.min(dpr, lowPower ? 1.25 : 2); shadows = !lowPower; exposure = 1.1;
    } else if (q === "fast" || (q === "auto" && lowPower)) {
      pr = 1; shadows = false; exposure = 0.98;
    } else {
      pr = Math.min(dpr, lowPower ? 1 : 1.6); shadows = !lowPower; exposure = 1.02;
    }
    renderer.setPixelRatio(pr);
    if (renderer.shadowMap.enabled !== shadows) {
      renderer.shadowMap.enabled = shadows;
      if (shadows) {
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
      }
    }
    renderer.toneMappingExposure = exposure;
  }

  const waypoints = new THREE.Group();
  scene.add(waypoints);
  const ink = track(new THREE.MeshBasicMaterial({color:0x075948,depthTest:false,transparent:true,opacity:.94,toneMapped:false}));
  const turn = new THREE.Mesh(track(new THREE.RingGeometry(.68,.75,48).rotateX(-Math.PI/2)),ink);
  turn.renderOrder=10;
  waypoints.add(turn);
  waypoints.visible=false;
  let trail:THREE.InstancedMesh | undefined;
  const dot = track(new THREE.CircleGeometry(.068,10).rotateX(-Math.PI/2));
  function route(id:string) {
    waypoints.visible=false;
    if(trail){ waypoints.remove(trail); trail.dispose(); trail=undefined; }
    const target = tables.findIndex(t=>t.tableId===id);
    if(target<0) return null;
    const obstacles=tables.map(t=>({...tableCenters[t.tableId],round:t.shape==="round"}));
    obstacles.push({x:0,z:stageZ,sx:stageW/2,sz:stageD/2,round:false},
      ...hBaseItems.map(p=>({x:p.x,z:p.z,sx:.34,sz:.34,round:true})));
    const result=aisle(W,D,entranceZ,obstacles,obstacles[target]);
    if(!result) return null;
    trail=instanced(dot,ink,result.points.map(p=>({...p,y:.1})),false);
    trail.renderOrder=10;
    waypoints.add(trail);
    const end=result.points[result.points.length-1];
    turn.position.set(end.x,.1,end.z);
    waypoints.visible=true;
    return result.metres;
  }
  return {
    route,
    zoom(factor) {
      tween=null;
      camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
      controls.update();
    },
    setView: (name) => setView(name),
    setSelected(gid) {
      selectedId = gid;
      const pos = gid ? guestPos[gid] : null;
      if (pos) {
        selRing.position.set(pos.x, 0.055, pos.z);
        selRing.visible = true;
      } else {
        selRing.visible = false;
      }
      if (gid) stopAutoRotate(); else maybeResume();
    },
    setSelectedTable,
    focusTable,
    setQuality(q) {
      applyQuality(q);
    },
    setAutoRotate(on) {
      autoOrbitAllowed = on && !reducedMotion;
      if (!autoOrbitAllowed) stopAutoRotate();
      else if (!selectedId && !searchNeedle && !selectedTableId) controls.autoRotate = true;
    },
    setThermal(on) {
      halos.visible = wash.visible = on;
    },
    setLabels(on) {
      labelGroup.visible = on;
    },
    setSearch(query) {
      const q = (query || "").trim().toLowerCase();
      if (q === searchNeedle) return;
      searchNeedle = q;
      refreshColors();
      if (q) stopAutoRotate(); else maybeResume();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      if (autoRotateTimer) window.clearTimeout(autoRotateTimer);
      resizeObs?.disconnect();
      visObs?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = (mesh as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) (mat as THREE.Material).dispose();
      });
      disposables.forEach((d) => { try { d.dispose(); } catch { /* already gone */ } });
      textures.forEach((t) => { try { t.dispose(); } catch { /* already gone */ } });
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      // Release the GPU context at once, so moving between pages never runs
      // into the browser's WebGL context limit.
      try { renderer.forceContextLoss(); } catch { /* ignore */ }
      if (canvas.parentElement === container) container.removeChild(canvas);
    },
  };
}
