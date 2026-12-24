// The coin on the page: two real half-solids that only fit each other. Silver on the left, gold on the right, the two
// logos in enamel, reeded edge. Dragging apart halves together strikes them; dragging the joined coin turns it.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Art } from './art.ts';
import { seamInCircle, type Point } from './seam.ts';

const FACE_R = 0.86;
const THICK = 0.17;
const REEDS = 132;
type Side = -1 | 1;
export type Stage = 'apart' | 'moving' | 'whole';

const SILVER = { color: 0xd9dee2, rough: 0.24 };
const GOLD = { color: 0xe3b04b, rough: 0.26 };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = { out: (t: number) => 1 - (1 - t) ** 4, in: (t: number) => t ** 3, both: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2) };

function outline(line: Point[], r: number, side: Side, reeds: boolean) {
  // Up the cut, then back round the rim on this half's side.
  const pts = line.map((p) => new THREE.Vector2(p.x, p.y));
  const a0 = Math.atan2(line.at(-1)!.y, line.at(-1)!.x);
  let a1 = Math.atan2(line[0]!.y, line[0]!.x);
  if (side < 0 && a1 < a0) a1 += Math.PI * 2;
  if (side > 0 && a1 > a0) a1 -= Math.PI * 2;
  const steps = reeds ? REEDS * 2 : 90;
  for (let i = 1; i < steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const k = r - (reeds && i % 4 > 1 ? 0.013 : 0);
    pts.push(new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k));
  }
  return pts;
}

export class CoinStage {
  stage: Stage = 'apart';
  onGap: (gap: number) => void = () => {};
  onPulledTogether: () => void = () => {};
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  private coin = new THREE.Group();
  private halves = new Map<Side, THREE.Group>();
  private shadow: THREE.Mesh;
  private flakes: { mesh: THREE.InstancedMesh; v: THREE.Vector3[]; p: THREE.Vector3[]; spin: number[]; life: number };
  private gap = 1;
  private yaw = 0;
  private pitch = 0;
  private yawV = 0;
  private shake = 0;
  private squash = 0;
  private pointer = { x: 0, y: 0 };
  private drag: { x: number; y: number; gap: number; yaw: number; pitch: number; side: Side } | null = null;
  private tweens = new Set<(now: number) => boolean>();
  private visible = true;
  private last = 0;
  private busy = 0;
  private idle = 0;
  private spread = 1;
  private host: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    host.append(this.renderer.domElement);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.02).texture;
    this.scene.environmentIntensity = 0.85;
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(-3, 5, 6);
    const kick = new THREE.DirectionalLight(0xfff2d8, 1.3);
    kick.position.set(5, -1, 3);
    this.scene.add(key, kick, this.coin);
    this.shadow = this.makeShadow();
    this.scene.add(this.shadow);
    this.flakes = this.makeFlakes();
    this.scene.add(this.flakes.mesh);
        this.resize();
    this.listen();
    new IntersectionObserver(([e]) => { this.visible = e!.isIntersecting; if (this.visible) this.loop(); }).observe(host);
    this.loop();
  }

  /** Where the page wants the coin: its radius and centre, in pixels from the top left. */
  frame: { r: number; cy: number } = { r: 200, cy: 300 };
  /** How far each half stands from the middle right now, in pixels. The page's two sides move with it. */
  get offset() {
    return this.gap * this.spread * 0.42 * this.frame.r;
  }

  setPair(a: Art, b: Art, key: string) {
    for (const [side, own] of [[-1, a], [1, b]] as const) {
      const old = this.halves.get(side);
      if (old) { this.coin.remove(old); old.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) { (m as THREE.MeshPhysicalMaterial).map?.dispose(); m.dispose(); } } }); }
      const half = this.makeHalf(side, own, key);
      this.halves.set(side, half);
      this.coin.add(half);
    }
    this.place();
  }

  private makeHalf(side: Side, own: Art, key: string) {
    const tone = side < 0 ? SILVER : GOLD;
    const metal = new THREE.MeshPhysicalMaterial({ color: tone.color, metalness: 1, roughness: tone.rough, clearcoat: 0.25, clearcoatRoughness: 0.2 });
    const group = new THREE.Group();

    // Body with the reeded edge.
    const bevel = 0.014;
    const body = new THREE.ExtrudeGeometry(new THREE.Shape(outline(seamInCircle(key, 0.985), 0.985, side, true)), { depth: THICK - bevel * 2, bevelEnabled: true, bevelSize: 0.006, bevelThickness: bevel, bevelSegments: 2, steps: 1 });
    body.translate(0, 0, -(THICK - bevel * 2) / 2);
    group.add(new THREE.Mesh(body, metal));

    // Raised rim, front and back.
    const [outer, inner] = [seamInCircle(key, 0.975), seamInCircle(key, FACE_R + 0.012)];
    const out = outline(outer, 0.975, side, false).slice(outer.length - 1);
    const inn = outline(inner, FACE_R + 0.012, side, false).slice(inner.length - 1);
    const ring = new THREE.Shape([outer.at(-1)!, ...out.slice(1), outer[0]!, inner[0]!, ...inn.slice(1).reverse(), inner.at(-1)!].map((p) => new THREE.Vector2(p.x, p.y)));
    for (const face of [1, -1]) {
      const rim = new THREE.ExtrudeGeometry(ring, { depth: 0.012, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.014, bevelSegments: 4 });
      rim.translate(0, 0, face > 0 ? THICK / 2 - 0.004 : -THICK / 2 - 0.008);
      group.add(new THREE.Mesh(rim, metal));
    }

    // Enamel faces. The back of this half shows the rest of the same logo, so turning the coin over shows the other halves.
    const shape = new THREE.Shape(outline(seamInCircle(key, FACE_R), FACE_R, side, false));
    for (const face of [1, -1]) {
      const geo = new THREE.ShapeGeometry(shape);
      const pos = geo.attributes['position']!, uv = geo.attributes['uv']!;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (face * pos.getX(i)) / (2 * FACE_R) + 0.5, pos.getY(i) / (2 * FACE_R) + 0.5);
      const map = new THREE.CanvasTexture(own.canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      const relief = new THREE.CanvasTexture(own.relief);
      const enamel = new THREE.MeshPhysicalMaterial({ map, bumpMap: relief, bumpScale: 3.2, metalness: 0, roughness: 0.62, specularIntensity: 0.35, clearcoat: 0.16, clearcoatRoughness: 0.3, envMapIntensity: 0.5, side: face > 0 ? THREE.FrontSide : THREE.BackSide });
      const mesh = new THREE.Mesh(geo, enamel);
      mesh.position.z = face * (THICK / 2 + 0.003);
      group.add(mesh);
    }
    return group;
  }

  private makeShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(16,18,24,.55)');
    r.addColorStop(0.45, 'rgba(16,18,24,.24)');
    r.addColorStop(1, 'rgba(16,18,24,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }));
    m.position.set(0, -1.15, -0.6);
    return m;
  }

  private makeFlakes() {
    const n = 70;
    const mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.022), new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.25 }), n);
    mesh.frustumCulled = false;
    mesh.visible = false;
    const vec = () => Array.from({ length: n }, () => new THREE.Vector3());
    for (let i = 0; i < n; i++) mesh.setColorAt(i, new THREE.Color(i % 2 ? GOLD.color : SILVER.color));
    return { mesh, v: vec(), p: vec(), spin: Array.from({ length: n }, () => Math.random() * 9), life: 0 };
  }

  private burst() {
    const f = this.flakes;
    f.life = 1.5;
    f.mesh.visible = true;
    f.p.forEach((p, i) => {
      p.set((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 1.7, 0.1);
      const a = Math.random() * Math.PI * 2;
      f.v[i]!.set(Math.cos(a) * (0.6 + Math.random() * 2.4), 0.6 + Math.sin(a) * 1.6 + Math.random() * 1.6, 0.4 + Math.random() * 2.2);
    });
  }

  private tween(ms: number, step: (t: number) => void) {
    return new Promise<void>((done) => {
      const start = performance.now();
      this.tweens.add((now) => {
        const t = Math.min(1, (now - start) / ms);
        step(t);
        if (t === 1) done();
        return t === 1;
      });
      this.loop();
    });
  }

  private setGap(g: number) {
    this.gap = g;
    this.onGap(g);
  }

  /** Bring the halves together. `onContact` fires on the frame they meet. */
  async strike(onContact: () => void) {
    if (this.stage !== 'apart') return;
    this.stage = 'moving';
    const run = ++this.busy;
    const from = this.gap;
    if (calm()) {
      this.setGap(0);
      onContact();
    } else {
      await this.tween(170, (t) => this.setGap(from + ease.out(t) * 0.22));
      await this.tween(190, (t) => this.setGap((from + 0.22) * (1 - ease.in(t))));
      onContact();
      this.shake = 1;
      this.squash = 1;
      this.burst();
      const yaw = this.yaw;
      await this.tween(90, () => {});
      const turn = Math.PI * 4 - (yaw % (Math.PI * 2));
      await this.tween(1500, (t) => { this.yaw = yaw + turn * ease.out(t); });
      this.yaw = 0;
    }
    if (run === this.busy) this.stage = 'whole';
  }

  async split(onCrack: () => void) {
    if (this.stage !== 'whole') return;
    this.stage = 'moving';
    const [yaw, pitch] = [this.yaw, this.pitch];
    const home = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2;
    if (!calm()) await this.tween(260, (t) => { this.yaw = yaw + (home - yaw) * ease.both(t); this.pitch = pitch * (1 - t); });
    this.yaw = this.pitch = this.yawV = 0;
    onCrack();
    if (!calm()) {
      this.shake = 0.5;
      this.burst();
      await this.tween(520, (t) => this.setGap(ease.out(t)));
    }
    this.setGap(1);
    this.stage = 'apart';
  }

  /** Back to two halves with no ceremony, for a new pair. */
  reset() {
    this.busy++;
    this.tweens.clear();
    this.stage = 'apart';
    this.yaw = this.pitch = this.yawV = this.squash = 0;
    if (calm()) this.setGap(1);
    else { const from = this.gap; void this.tween(420, (t) => this.setGap(from + (1 - from) * ease.out(t))); }
  }
  whole() {
    this.busy++;
    this.tweens.clear();
    this.setGap(0);
    this.stage = 'whole';
  }

  private listen() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (this.stage === 'moving' || !e.isPrimary) return;
      const box = el.getBoundingClientRect();
      this.drag = { x: e.clientX, y: e.clientY, gap: this.gap, yaw: this.yaw, pitch: this.pitch, side: e.clientX < box.left + box.width / 2 ? -1 : 1 };
      el.setPointerCapture(e.pointerId);
      el.classList.add('held');
    });
    el.addEventListener('pointermove', (e) => {
      const box = el.getBoundingClientRect();
      if (e.pointerType === 'mouse') this.pointer = { x: ((e.clientX - box.left) / box.width - 0.5) * 2, y: ((e.clientY - box.top) / box.height - 0.5) * 2 };
      const d = this.drag;
      if (!d) return;
      const dx = e.clientX - d.x;
      if (this.stage === 'apart') {
        this.setGap(Math.max(0.12, Math.min(1.5, d.gap + (d.side * dx) / (this.frame.r * 0.42 * this.spread))));
        if (this.gap <= 0.3) { this.release(e.pointerId); this.onPulledTogether(); }
      } else if (this.stage === 'whole') {
        const yaw = d.yaw + dx * 0.011;
        this.yawV = (yaw - this.yaw) * 30;
        this.yaw = yaw;
        this.pitch = Math.max(-0.9, Math.min(0.9, d.pitch + (e.clientY - d.y) * 0.007));
      }
    });
    const up = (e: PointerEvent) => {
      if (!this.drag) return;
      this.release(e.pointerId);
      if (this.stage === 'apart') { const from = this.gap; void this.tween(380, (t) => { if (this.stage === 'apart' && !this.drag) this.setGap(from + (1 - from) * ease.out(t)); }); }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => (this.pointer = { x: 0, y: 0 }));
  }
  private release(id: number) {
    this.drag = null;
    const el = this.renderer.domElement;
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    el.classList.remove('held');
  }
  turn(by: number) {
    if (this.stage !== 'whole') return;
    const from = this.yaw;
    void this.tween(calm() ? 1 : 500, (t) => { this.yaw = from + by * ease.both(t); });
  }

  resize() {
    const [w, h] = [this.host.clientWidth || 1, this.host.clientHeight || 1];
    const { r, cy } = this.frame;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.position.set(0, 0, h / 2 / r / Math.tan(THREE.MathUtils.degToRad(13)) + THICK / 2);
    this.camera.setViewOffset(w, h, 0, h / 2 - cy, w, h);
    // On a narrow screen the halves can't stand as far apart.
    this.spread = Math.max(0.24, Math.min(1.1, (w / 2 / r - 1.03) / 0.42));
    this.place();
    this.onGap(this.gap);
  }

  private place(t = 0) {
    const g = this.gap * this.spread;
    for (const [side, half] of this.halves) {
      const sway = calm() ? 0 : Math.sin(t * 0.9 + side) * 0.018 * this.gap;
      half.position.set(side * g * 0.42, sway, 0);
      half.rotation.set(this.gap * 0.05, -side * this.gap * 0.3, side * this.gap * 0.045);
    }
    const jolt = this.shake * 0.05;
    const s = this.squash * Math.sin(this.squash * 9) * 0.07;
    this.coin.scale.set(1 - s, 1 + s, 1);
    const look = this.drag || calm() ? 0 : 1;
    const idle = this.stage === 'whole' && Math.abs(this.yawV) < 0.4 ? look : 0;
    this.idle += (idle - this.idle) * 0.03;
    this.coin.rotation.set(this.pitch + this.pointer.y * 0.13 * look, this.yaw + this.pointer.x * 0.24 * look + Math.sin(t * 0.8) * 0.26 * this.idle, 0, 'YXZ');
    this.coin.position.set((Math.random() - 0.5) * jolt, (Math.random() - 0.5) * jolt, 0);
    this.shadow.scale.set(2.2 * (0.35 + 0.65 * Math.abs(Math.cos(this.yaw))) + g * 0.8, 0.24, 1);
  }

  private running = false;
  private loop() {
    if (this.running) return;
    this.running = true;
    const frame = (now: number) => {
      if (!this.visible) { this.running = false; return; }
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      for (const t of [...this.tweens]) if (t(now)) this.tweens.delete(t);
      this.shake = Math.max(0, this.shake - dt * 3.2);
      this.squash = Math.max(0, this.squash - dt * 1.9);
      if (this.stage === 'whole' && !this.drag) {
        this.yaw += this.yawV * dt;
        this.yawV *= Math.exp(-dt * 2.4);
        if (Math.abs(this.yawV) < 0.4) {
          const rest = Math.round(this.yaw / Math.PI) * Math.PI; // settle on a face, front or back
          this.yaw += (rest - this.yaw) * (1 - Math.exp(-dt * 4));
          this.pitch *= Math.exp(-dt * 3);
        }
      }
      const f = this.flakes;
      if (f.life > 0) {
        f.life -= dt;
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
        f.p.forEach((p, i) => {
          f.v[i]!.y -= 5.4 * dt;
          p.addScaledVector(f.v[i]!, dt);
          e.set(f.spin[i]! * f.life * 3, f.spin[i]! * f.life * 2, 0);
          m.compose(p, q.setFromEuler(e), new THREE.Vector3().setScalar(Math.max(0, Math.min(1, f.life * 1.6))));
          f.mesh.setMatrixAt(i, m);
        });
        f.mesh.instanceMatrix.needsUpdate = true;
        if (f.life <= 0) f.mesh.visible = false;
      }
      this.place(now / 1000);
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}
