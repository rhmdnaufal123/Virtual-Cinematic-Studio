import { Vec3, type Entity } from 'playcanvas';

/**
 * Editor / virtual-camera navigation. Pure state + update; input is fed in by the Engine from
 * DOM events, on-screen joysticks and the Gamepad API.
 *
 *  Desktop: RMB look (+WASD/QE/arrows fly), MMB pan, wheel dolly, Alt+LMB orbit,
 *           Shift faster, Ctrl slower, F focus selected.
 *  Touch:   1-finger drag look (fly) or orbit (orbit mode), pinch dolly, 2-finger pan,
 *           2-finger twist rolls the orbit around the pivot.
 *  Joysticks: left = move, right = look. Gamepad: same sticks, triggers up/down, bumpers roll.
 *  Z / X roll.
 */

export interface NavInput {
  /** Joystick vectors −1..1 (x right, y forward for move; x right, y up for look). */
  joyMove: { x: number; y: number };
  joyLook: { x: number; y: number };
  up: number;
  down: number;
  /** On-screen roll buttons −1..1 (right = +1) and zoom buttons (+1 = longer focal length). */
  roll: number;
  zoom: number;
  sprint: boolean;
  slow: boolean;
}

export interface Collider {
  min: [number, number, number];
  max: [number, number, number];
}

export class NavigationController {
  position = new Vec3(8, 3.2, 10);
  yaw = 38; // degrees, 0 looks toward −Z
  pitch = -12;
  roll = 0;
  pivot = new Vec3(0, 1, 0);
  mode: 'fly' | 'orbit' = 'fly';
  speed = 4;
  sensitivityH = 1;
  sensitivityV = 1;
  invertY = false;
  smoothing = 0.5;
  collision = false;
  collisionRadius = 0.25;
  colliders: Collider[] = [];
  groundHeight: (x: number, z: number) => number = () => 0;
  /** Orthographic views keep a fixed orientation and pan/zoom only. */
  ortho: null | 'top' | 'front' | 'side' = null;
  orthoHeight = 10;

  private velocity = new Vec3();
  private keys = new Set<string>();
  private lookDelta = { x: 0, y: 0 };
  private panDelta = { x: 0, y: 0 };
  private dollyDelta = 0;
  private smoothedYaw = this.yaw;
  private smoothedPitch = this.pitch;
  input: NavInput = { joyMove: { x: 0, y: 0 }, joyLook: { x: 0, y: 0 }, up: 0, down: 0, roll: 0, zoom: 0, sprint: false, slow: false };
  /** When set, WASD / left stick / gamepad move input goes to `intent` (character drive) instead of the camera. */
  captureMove = false;
  intent = { f: 0, r: 0, fast: false, slow: false };
  /** True while any input was applied last frame (used to stop camera "pilot" commits). */
  active = false;

  keyDown(code: string) {
    this.keys.add(code);
  }
  keyUp(code: string) {
    this.keys.delete(code);
  }
  clearKeys() {
    this.keys.clear();
  }
  look(dx: number, dy: number) {
    this.lookDelta.x += dx;
    this.lookDelta.y += dy;
  }
  pan(dx: number, dy: number) {
    this.panDelta.x += dx;
    this.panDelta.y += dy;
  }
  dolly(amount: number) {
    this.dollyDelta += amount;
  }
  /** Twist (degrees) for 2-finger rotate gesture — orbits around the pivot. */
  twist(deg: number) {
    if (this.mode === 'orbit') this.orbitAround(deg, 0);
    else this.yaw += deg;
  }

  setFromEntity(e: Entity) {
    this.position.copy(e.getPosition());
    const fwd = e.forward;
    this.yaw = Math.atan2(-fwd.x, -fwd.z) * (180 / Math.PI);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y))) * (180 / Math.PI);
    this.smoothedYaw = this.yaw;
    this.smoothedPitch = this.pitch;
    this.roll = 0;
  }

  forward(out = new Vec3()) {
    const y = (this.smoothedYaw * Math.PI) / 180;
    const p = (this.smoothedPitch * Math.PI) / 180;
    return out.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  }

  focusOn(center: Vec3, radius: number) {
    const dist = Math.max(1.5, radius * 2.6);
    this.pivot.copy(center);
    const f = this.forward();
    this.position.copy(center).sub(f.mulScalar(dist));
    this.orthoHeight = Math.max(2, radius * 2.5);
  }

  private orbitAround(dyaw: number, dpitch: number) {
    const offset = new Vec3().sub2(this.position, this.pivot);
    const dist = offset.length() || 5;
    this.yaw += dyaw;
    this.pitch = Math.max(-89, Math.min(89, this.pitch + dpitch));
    this.smoothedYaw = this.yaw;
    this.smoothedPitch = this.pitch;
    const f = this.forward();
    this.position.copy(this.pivot).sub(f.mulScalar(dist));
  }

  /** Default editor-view pose (Reset Camera Position in the editor view). */
  static readonly HOME = { position: [8, 3.2, 10] as [number, number, number], yaw: 38, pitch: -12, roll: 0 };

  /** Places the view directly (no smoothing lag, no carried velocity). */
  setPose(p: Vec3, yaw: number, pitch: number, roll: number) {
    this.position.copy(p);
    this.yaw = yaw;
    this.pitch = Math.max(-89, Math.min(89, pitch));
    this.roll = roll;
    this.smoothedYaw = this.yaw;
    this.smoothedPitch = this.pitch;
    this.velocity.set(0, 0, 0);
    if (this.mode === 'fly') this.pivot.copy(this.position).add(this.forward().mulScalar(6));
  }

  reset() {
    const h = NavigationController.HOME;
    this.position.set(h.position[0], h.position[1], h.position[2]);
    this.yaw = h.yaw;
    this.pitch = h.pitch;
    this.smoothedYaw = this.yaw;
    this.smoothedPitch = this.pitch;
    this.roll = 0;
    this.pivot.set(0, 1, 0);
    this.velocity.set(0, 0, 0);
  }

  /** Reads keyboard, joysticks and gamepad for one frame (look deltas in drag pixels). */
  private gather(dt: number) {
    const k = this.keys;
    const inp = this.input;
    let speed = this.speed;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || inp.sprint) speed *= 3;
    if (k.has('ControlLeft') || k.has('ControlRight') || inp.slow) speed *= 0.25;
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let gpMove = { x: 0, y: 0 };
    let gpLook = { x: 0, y: 0 };
    let gpUp = 0;
    let gpRoll = 0;
    for (const gp of pads) {
      if (!gp) continue;
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      gpMove = { x: dz(gp.axes[0] ?? 0), y: -dz(gp.axes[1] ?? 0) };
      gpLook = { x: dz(gp.axes[2] ?? 0), y: -dz(gp.axes[3] ?? 0) };
      gpUp = (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
      gpRoll = (gp.buttons[5]?.pressed ? 1 : 0) - (gp.buttons[4]?.pressed ? 1 : 0);
      if (gp.buttons[0]?.pressed) speed *= 3;
      break;
    }
    const lookRate = 160; // deg/s at full stick (as drag pixels × 0.12)
    const lx = this.lookDelta.x + (inp.joyLook.x + gpLook.x) * lookRate * dt;
    const ly = this.lookDelta.y - (inp.joyLook.y + gpLook.y) * lookRate * dt * (this.invertY ? -1 : 1);
    this.lookDelta.x = 0;
    this.lookDelta.y = 0;
    const roll = (k.has('KeyX') ? 1 : 0) - (k.has('KeyZ') ? 1 : 0) + inp.roll + gpRoll;
    return { k, inp, speed, gpMove, gpUp, lx, ly, roll };
  }

  /**
   * One frame of raw pilot input for a camera on a rig (the rig decides what may move):
   * move −1..1, look / roll in degrees, zoom steps (+ = longer lens).
   */
  consume(dt: number) {
    const { k, inp, speed, gpMove, gpUp, lx, ly, roll } = this.gather(dt);
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + inp.joyMove.y + gpMove.y;
    const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + inp.joyMove.x + gpMove.x;
    const up = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0) + inp.up - inp.down + gpUp;
    const arrowYaw = (k.has('ArrowLeft') ? 90 : 0) - (k.has('ArrowRight') ? 90 : 0);
    const zoom = this.dollyDelta * 5 + inp.zoom * 60 * dt;
    this.dollyDelta = 0;
    this.panDelta.x = 0;
    this.panDelta.y = 0;
    const c = (v: number) => Math.max(-1, Math.min(1, v));
    const out = {
      f: c(f),
      r: c(r),
      up: c(up),
      yaw: -lx * 0.12 * this.sensitivityH + arrowYaw * dt,
      pitch: -ly * 0.12 * this.sensitivityV,
      roll: c(roll) * 40 * dt,
      zoom,
      speed
    };
    this.active = !!(out.f || out.r || out.up || out.yaw || out.pitch || out.roll || out.zoom);
    return out;
  }

  update(dt: number) {
    const { k, inp, speed, gpMove, gpUp, lx, ly, roll } = this.gather(dt);
    if (!this.ortho && roll) this.roll = Math.max(-90, Math.min(90, this.roll + roll * 40 * dt));
    if (inp.zoom) this.dollyDelta += inp.zoom * 3 * dt;
    let arrowYaw = 0;
    let arrowPitch = 0;
    if (!this.ortho) {
      if (k.has('ArrowLeft')) arrowYaw += 90 * dt;
      if (k.has('ArrowRight')) arrowYaw -= 90 * dt;
    }

    if (this.ortho) {
      // pan with look-drag in ortho views
      const scale = (this.orthoHeight * 2) / 800;
      this.panDelta.x += lx / scale / 4;
      this.panDelta.y += ly / scale / 4;
    } else if (this.mode === 'orbit') {
      this.orbitAround(-lx * 0.25 * this.sensitivityH, -ly * 0.25 * this.sensitivityV);
    } else {
      this.yaw -= lx * 0.12 * this.sensitivityH - arrowYaw;
      this.pitch = Math.max(-89, Math.min(89, this.pitch - ly * 0.12 * this.sensitivityV + arrowPitch));
    }

    // move
    const mv = new Vec3();
    const fwdKey = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) + (this.ortho ? 0 : (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0));
    const rightKey = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const upKey = this.captureMove ? 0 : (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0) + inp.up - inp.down + gpUp;
    let f = fwdKey + inp.joyMove.y + gpMove.y;
    let r = rightKey + inp.joyMove.x + gpMove.x;
    if (this.captureMove) {
      // a driven character takes the move input; the camera only looks / orbits
      this.intent = { f: Math.max(-1, Math.min(1, f)), r: Math.max(-1, Math.min(1, r)), fast: speed > this.speed * 1.5, slow: speed < this.speed * 0.5 };
      f = 0;
      r = 0;
    }
    const yawRad = (this.yaw * Math.PI) / 180;
    const pitchRad = (this.pitch * Math.PI) / 180;
    if (this.ortho) {
      // WASD pans in screen space for ortho
      this.panDelta.x -= r * speed * dt * 60;
      this.panDelta.y += f * speed * dt * 60;
    } else {
      const fwd = new Vec3(-Math.sin(yawRad) * Math.cos(pitchRad), Math.sin(pitchRad), -Math.cos(yawRad) * Math.cos(pitchRad));
      const right = new Vec3(Math.cos(yawRad), 0, -Math.sin(yawRad));
      mv.add(fwd.mulScalar(f)).add(right.mulScalar(r));
      mv.y += upKey;
      if (mv.lengthSq() > 1) mv.normalize();
      mv.mulScalar(speed);
    }
    // acceleration / deceleration
    const accel = 1 - Math.pow(0.0005 + (1 - this.smoothing) * 0.05, dt);
    this.velocity.lerp(this.velocity, mv, Math.min(1, accel * (this.smoothing > 0 ? 1 : 10)));
    if (this.smoothing <= 0.01) this.velocity.copy(mv);
    // the ease-out is asymptotic: stop below 5 mm/s so the view comes to rest (lets an idle
    // view render on demand instead of drifting by fractions of a millimetre for seconds)
    if (mv.lengthSq() === 0 && this.velocity.lengthSq() < 2.5e-5) this.velocity.set(0, 0, 0);
    const step = this.velocity.clone().mulScalar(dt);

    // pan (screen space)
    if (this.panDelta.x || this.panDelta.y) {
      const dist = this.ortho ? this.orthoHeight : Math.max(1, new Vec3().sub2(this.position, this.pivot).length());
      const s = (dist / 600) * (this.ortho ? 2 : 1);
      const right = new Vec3(Math.cos(yawRad), 0, -Math.sin(yawRad));
      const upv = this.ortho === 'top' ? new Vec3(-Math.sin(yawRad), 0, -Math.cos(yawRad)) : new Vec3(0, 1, 0);
      if (!this.ortho) {
        // camera up vector
        upv.set(Math.sin(yawRad) * Math.sin(pitchRad), Math.cos(pitchRad), Math.cos(yawRad) * Math.sin(pitchRad));
      }
      const d = right.mulScalar(-this.panDelta.x * s).add(upv.mulScalar(this.panDelta.y * s));
      step.add(d);
      this.pivot.add(d);
      this.panDelta.x = 0;
      this.panDelta.y = 0;
    }
    // dolly
    if (this.dollyDelta) {
      if (this.ortho) this.orthoHeight = Math.max(0.5, this.orthoHeight * Math.pow(1.08, -this.dollyDelta));
      else {
        const dist = Math.max(0.5, new Vec3().sub2(this.position, this.pivot).length());
        // + = in (wheel up / pinch spread / zoom +), toward what the camera looks at
        const amt = this.dollyDelta * 0.06 * Math.max(dist, 2) * (this.mode === 'orbit' ? 1 : 1.5);
        const fwd = this.forward();
        if (this.mode === 'orbit' && dist - amt < 0.3) {
          // don't pass through the pivot
        } else step.add(fwd.mulScalar(amt));
      }
      this.dollyDelta = 0;
    }

    const moved = step.lengthSq() > 1e-10 || Math.abs(lx) + Math.abs(ly) > 0 || roll !== 0;
    this.active = moved;
    const next = new Vec3().add2(this.position, step);
    if (this.collision && !this.ortho) this.resolveCollision(next);
    this.position.copy(next);
    if (this.mode === 'fly' && !this.ortho) {
      // keep the pivot ahead for switching to orbit
      const fwd = this.forward();
      const d = Math.max(2, new Vec3().sub2(this.pivot, this.position).length());
      if (moved) this.pivot.copy(this.position).add(fwd.mulScalar(Math.min(d, 8)));
    }

    // rotation smoothing
    const rs = this.smoothing > 0.01 ? 1 - Math.pow(0.002 * (1.1 - this.smoothing), dt) : 1;
    this.smoothedYaw += (this.yaw - this.smoothedYaw) * Math.min(1, rs * 1.6);
    this.smoothedPitch += (this.pitch - this.smoothedPitch) * Math.min(1, rs * 1.6);
    if (Math.abs(this.yaw - this.smoothedYaw) < 0.002) this.smoothedYaw = this.yaw;
    if (Math.abs(this.pitch - this.smoothedPitch) < 0.002) this.smoothedPitch = this.pitch;
  }

  private resolveCollision(p: Vec3) {
    const r = this.collisionRadius;
    const g = this.groundHeight(p.x, p.z) + 0.3;
    if (p.y < g) p.y = g;
    for (const c of this.colliders) {
      // closest point on box
      const cx = Math.max(c.min[0], Math.min(p.x, c.max[0]));
      const cy = Math.max(c.min[1], Math.min(p.y, c.max[1]));
      const cz = Math.max(c.min[2], Math.min(p.z, c.max[2]));
      const dx = p.x - cx;
      const dy = p.y - cy;
      const dz = p.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const push = (r - d) / d;
          p.x += dx * push;
          p.y += dy * push;
          p.z += dz * push;
        } else {
          // inside: push out along the smallest axis
          const pens = [p.x - c.min[0], c.max[0] - p.x, p.y - c.min[1], c.max[1] - p.y, p.z - c.min[2], c.max[2] - p.z];
          const i = pens.indexOf(Math.min(...pens));
          if (i === 0) p.x = c.min[0] - r;
          else if (i === 1) p.x = c.max[0] + r;
          else if (i === 2) p.y = c.min[1] - r;
          else if (i === 3) p.y = c.max[1] + r;
          else if (i === 4) p.z = c.min[2] - r;
          else p.z = c.max[2] + r;
        }
      }
    }
  }

  apply(e: Entity) {
    e.setPosition(this.position);
    if (this.ortho === 'top') e.setEulerAngles(-90, 0, 0);
    else if (this.ortho === 'front') e.setEulerAngles(0, 0, 0);
    else if (this.ortho === 'side') e.setEulerAngles(0, 90, 0);
    else e.setEulerAngles(this.smoothedPitch, this.smoothedYaw, this.roll);
  }
}
