// Physik der Bowlingbahn (ohne Grafik, läuft auch in Node für Tests).
// Koordinaten in Metern: x = quer (rechts +), y = hoch, z = Bahnrichtung (Pins bei -18.3).
import * as CANNON from 'cannon-es';

export const L = {
  half: 0.527,        // halbe Bahnbreite (41,5 Zoll)
  headPin: -18.288,   // 60 Fuß von der Foul-Linie
  deckEnd: -19.19,
  gutterX: 0.645,     // Mitte der Rinne
  gutterHalf: 0.12,
  ballR: 0.108,
  pinCom: 0.14,       // Schwerpunkt über dem Pinfuß
  oilEnd: -11.5,      // bis hier ist die Bahn geölt (kaum Kurve)
  hook: 0.9,          // m/s² seitliche Beschleunigung bei vollem Drall (trockener Teil)
  hookOil: 0.05,      // Anteil der Kurve im geölten Teil
};

/** Pin-Positionen 1–10 (von hinten gesehen: 7 links außen, 10 rechts außen). */
export const PIN_SPOTS = (() => {
  const spots = [];
  const dz = 0.2639, dx = 0.1524;
  const rows = [[0], [-1, 1], [-2, 0, 2], [-3, -1, 1, 3]];
  rows.forEach((row, r) => row.forEach((k) => spots.push({ x: k * dx, z: L.headPin - r * dz })));
  return spots;
})();

const FIXED = 1 / 240;

export class LanePhysics {
  constructor() {
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    world.allowSleep = true;
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.solver.iterations = 20;
    world.defaultContactMaterial.friction = 0.2;
    this.world = world;
    this.onImpact = null; // (strength, kind) => void

    const mLane = new CANNON.Material('lane');
    const mBall = new CANNON.Material('ball');
    const mPin = new CANNON.Material('pin');
    const mWall = new CANNON.Material('wall');
    const cm = (a, b, friction, restitution) =>
      world.addContactMaterial(new CANNON.ContactMaterial(a, b, { friction, restitution }));
    cm(mBall, mLane, 0.04, 0.05);
    cm(mPin, mLane, 0.12, 0.15);
    cm(mBall, mPin, 0.05, 0.8);
    cm(mPin, mPin, 0.1, 0.75);
    cm(mPin, mWall, 0.2, 0.35);
    cm(mBall, mWall, 0.2, 0.1);

    const box = (hx, hy, hz, x, y, z, mat) => {
      const b = new CANNON.Body({ mass: 0, material: mat });
      b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      b.position.set(x, y, z);
      world.addBody(b);
      return b;
    };
    // Bahn inkl. Anlauf bis Pin-Deck-Ende (Oberkante y = 0)
    const zFront = 1.5;
    const laneLen = zFront - L.deckEnd;
    box(L.half, 0.1, laneLen / 2, 0, -0.1, zFront - laneLen / 2, mLane);
    // Rinnen (Boden etwas tiefer)
    for (const s of [-1, 1]) {
      box(L.gutterHalf, 0.1, laneLen / 2, s * L.gutterX, -0.175, zFront - laneLen / 2, mLane);
      // Trennwand außen neben der Rinne
      box(0.05, 0.12, laneLen / 2, s * (L.gutterX + L.gutterHalf + 0.05), -0.03, zFront - laneLen / 2, mWall);
      // Seitenwände am Pin-Deck (Kickbacks)
      box(0.03, 0.4, 1.8, s * 0.8, 0.1, -18.6, mWall);
    }
    // Grube hinter den Pins und Prallwand
    box(1.0, 0.1, 0.7, 0, -0.55, L.deckEnd - 0.7, mLane);
    box(1.0, 0.8, 0.05, 0, 0.0, L.deckEnd - 1.25, mWall);

    // Kugel
    this.ball = new CANNON.Body({ mass: 7.2, material: mBall, linearDamping: 0.01, angularDamping: 0.02 });
    this.ball.addShape(new CANNON.Sphere(L.ballR));
    this.ball.allowSleep = false;
    this.ball.addEventListener('collide', (e) => {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (e.body.userData?.pin !== undefined) {
        this.firstPinHit ??= this.time;
        this.onImpact?.(Math.min(1, v / 6), 'ball');
      } else if (v > 0.8) this.onImpact?.(Math.min(1, v / 4), 'thud');
    });

    // Pins: drei Zylinder (Bauch unten, Bauch oben, Hals/Kopf), Schwerpunkt im Ursprung
    this.pins = PIN_SPOTS.map((spot, i) => {
      const b = new CANNON.Body({ mass: 1.4, material: mPin, linearDamping: 0.01, angularDamping: 0.01 });
      const c = L.pinCom;
      b.addShape(new CANNON.Cylinder(0.06, 0.034, 0.12, 12), new CANNON.Vec3(0, 0.06 - c, 0));
      b.addShape(new CANNON.Cylinder(0.034, 0.06, 0.12, 12), new CANNON.Vec3(0, 0.18 - c, 0));
      b.addShape(new CANNON.Cylinder(0.029, 0.029, 0.14, 10), new CANNON.Vec3(0, 0.31 - c, 0));
      b.userData = { pin: i };
      b.sleepSpeedLimit = 0.15;
      b.sleepTimeLimit = 0.4;
      b.addEventListener('collide', (e) => {
        if (e.body === this.ball) return;
        const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
        if (v > 0.35) this.onImpact?.(Math.min(1, v / 4), e.body.userData?.pin !== undefined ? 'pin' : 'thud');
      });
      return { body: b, spot, active: false, inWorld: false };
    });

    this.acc = 0;
    this.time = 0;
    this.state = 'held';
    this.rackFull();
  }

  setPinInWorld(p, on) {
    if (on && !p.inWorld) this.world.addBody(p.body);
    if (!on && p.inWorld) this.world.removeBody(p.body);
    p.inWorld = on;
  }

  rackFull() {
    for (const p of this.pins) {
      p.active = true;
      this.setPinInWorld(p, true);
      this.placeUpright(p, p.spot.x, p.spot.z);
    }
  }

  placeUpright(p, x, z) {
    const b = p.body;
    b.position.set(x, L.pinCom + 0.0005, z);
    b.quaternion.set(0, 0, 0, 1);
    b.velocity.setZero();
    b.angularVelocity.setZero();
    b.sleep();
  }

  isUp(p) {
    if (!p.active) return false;
    const b = p.body;
    const up = b.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
    return up.y > 0.8 && b.position.y > 0.09 && Math.abs(b.position.x) < L.half + 0.02 && b.position.z > L.deckEnd;
  }

  standingCount() {
    return this.pins.filter((p) => this.isUp(p)).length;
  }

  standingMask() {
    return this.pins.map((p) => (this.isUp(p) ? 1 : 0));
  }

  /** Kompakte Lage von Kugel und Pins (für die anderen Bildschirme). */
  snapshot() {
    const r = (v) => Math.round(v * 10000) / 10000;
    const body = (b) => [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w].map(r);
    return { b: body(this.ball), p: this.pins.map((p) => (p.active ? body(p.body) : 0)) };
  }

  /** Lage aus snapshot() übernehmen, ohne zu simulieren. */
  applySnapshot(s) {
    const set = (b, a) => { b.position.set(a[0], a[1], a[2]); b.quaternion.set(a[3], a[4], a[5], a[6]); };
    if (s.b) set(this.ball, s.b);
    (s.p || []).forEach((a, i) => {
      const p = this.pins[i];
      if (!p) return;
      if (a) { if (!p.active) { p.active = true; this.setPinInWorld(p, true); } set(p.body, a); }
      else if (p.active) { p.active = false; this.setPinInWorld(p, false); }
    });
  }

  /** Umgefallene Pins abräumen, stehende wieder gerade hinstellen (wie die Pinmaschine). */
  sweep(mask) {
    for (const [i, p] of this.pins.entries()) {
      const up = mask ? !!mask[i] && p.active : this.isUp(p);
      if (up) this.placeUpright(p, p.body.position.x, p.body.position.z);
      else { p.active = false; this.setPinInWorld(p, false); }
    }
  }

  holdBall(x) {
    this.state = 'held';
    if (this.ball.world) this.world.removeBody(this.ball);
    this.ball.position.set(x, L.ballR, 0.3);
  }

  /** speed in m/s, angle in Grad (positiv = nach rechts), spin -1..1 */
  launch({ x, angle, speed, spin }) {
    const a = (angle * Math.PI) / 180;
    const b = this.ball;
    if (!b.world) this.world.addBody(b);
    b.position.set(x, 0.24, 0.05);
    b.quaternion.set(0, 0, 0, 1);
    b.velocity.set(speed * Math.sin(a), -0.4, -speed * Math.cos(a));
    // Rollen ohne Rutschen: w = (y x v) / r
    b.angularVelocity.set(b.velocity.z / L.ballR, 0, -b.velocity.x / L.ballR);
    b.wakeUp();
    this.spin = spin;
    this.state = 'rolling';
    this.time = 0;
    this.firstPinHit = null;
    this.gutterBall = false;
    this.slowTime = 0;
    this.doneAt = null;
    this.startStanding = this.standingCount();
    for (const p of this.pins) if (p.active) p.body.wakeUp();
  }

  applyForces() {
    const b = this.ball;
    if (this.state === 'rolling') {
      const speed = Math.hypot(b.velocity.x, b.velocity.z);
      if (speed > 1 && b.position.z > L.headPin + 0.3) {
        const dry = b.position.z < L.oilEnd ? 1 : L.hookOil;
        b.applyForce(new CANNON.Vec3(b.mass * L.hook * this.spin * dry, 0, 0), b.position);
      }
      if (Math.abs(b.position.x) > L.half + 0.01 && b.position.z > L.headPin + 0.4) { this.state = 'gutter'; this.gutterBall = true; }
      // Eine echte Kugel ist so schwer, dass sie nicht über die Pins hüpft
      if (b.position.z < 0 && b.velocity.y > 0.15) b.velocity.y = 0.15;
    }
    if (this.state === 'gutter') {
      // Kugel in der Rinne halten: zur Rinnenmitte ziehen
      const target = Math.sign(b.position.x) * L.gutterX;
      b.velocity.x = (target - b.position.x) * 6;
      b.angularVelocity.z = 0;
    }
  }

  /** Einen Frame simulieren. Liefert true, sobald alles zur Ruhe gekommen ist. */
  step(dt) {
    this.acc += Math.min(dt, 1 / 20);
    while (this.acc >= FIXED) {
      this.applyForces();
      this.world.step(FIXED);
      this.acc -= FIXED;
      this.time += FIXED;
      this.checkBall();
    }
    return this.isSettled();
  }

  checkBall() {
    if (this.state !== 'rolling' && this.state !== 'gutter') return;
    const b = this.ball;
    const speed = b.velocity.length();
    this.slowTime = speed < 0.15 ? this.slowTime + FIXED : 0;
    if (b.position.z < L.deckEnd - 0.2 || b.position.y < -0.3) this.finishBall('pit');
    else if (this.slowTime > 0.5 || this.time > 14 || (this.firstPinHit !== null && this.time - this.firstPinHit > 3.5)) this.finishBall('stopped');
  }

  finishBall(how) {
    this.state = how;
    this.doneAt = this.time;
    if (how === 'pit') {
      this.ball.velocity.scale(0.3, this.ball.velocity);
    }
  }

  get ballInPins() {
    return this.ball.position.z < L.headPin + 0.5;
  }

  isSettled() {
    if (this.state === 'held' || this.doneAt === null) return false;
    const since = this.time - Math.min(this.firstPinHit ?? this.doneAt, this.doneAt);
    const sinceDone = this.time - this.doneAt;
    const moving = this.pins.some((p) => p.inWorld && p.body.velocity.length() > 0.08);
    return (since > 2.4 && sinceDone > 0.6 && !moving) || since > 5.5;
  }
}
