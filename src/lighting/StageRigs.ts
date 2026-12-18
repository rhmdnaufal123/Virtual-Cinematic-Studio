/**
 * Stage rig presets: truss plus a set of stage fixtures, placed around the subject relative to
 * the camera (upstage = away from the camera), with console groups and movement programs so the
 * whole rig moves as soon as it is added. Fixtures are generic classes (see Fixtures).
 */
import type { HeadProgram, LedFxMode, LightData, SceneObject, Vec3T } from '@/project/types';
import { newLight, newProp } from '@/project/Builders';
import { defaultFx } from './LedFx';
import { groupOffsets } from './MovingHead';

export interface StageRig {
  id: string;
  name: string;
  description: string;
}

export const STAGE_RIGS: StageRig[] = [
  { id: 'concert', name: 'Concert rig', description: 'Goalpost truss up- and downstage: 6 hung spots (circle), 6 floor beams (fan), 4 front washes on the subject, 4 PAR uplights, 2 blinders. Haze on.' },
  { id: 'club', name: 'Club / DJ', description: 'Low truss with 4 mini moving heads (random), 2 moving LED bars (tilt wave), 4 RGB PARs on a colour chase and a strobe. Haze on.' },
  { id: 'theatre', name: 'Theatre', description: 'Followspot on the subject from the house, two profile key lights on stands and 4 PAR64 back lights on an overhead truss.' }
];

const round = (v: number) => Math.round(v * 1000) / 1000;

interface Frame {
  at: (x: number, z: number, y: number) => Vec3T;
  yaw: number;
}

/** Subject-centred frame: x to camera-right, z upstage (away from the camera), y up. */
function frame(subject: Vec3T, camera: Vec3T): Frame {
  let fx = subject[0] - camera[0];
  let fz = subject[2] - camera[2];
  const l = Math.hypot(fx, fz) || 1;
  fx /= l;
  fz /= l;
  if (Math.hypot(subject[0] - camera[0], subject[2] - camera[2]) < 1e-3) {
    fx = 0;
    fz = -1;
  }
  const rx = -fz;
  const rz = fx;
  return {
    at: (x, z, y) => [round(subject[0] + rx * x + fx * z), round(y), round(subject[2] + rz * x + fz * z)],
    yaw: Math.round((Math.atan2(-rz, rx) * 180) / Math.PI)
  };
}

interface Opts {
  name: string;
  group: string;
  color?: string;
  dimmer?: number;
  program?: { program: HeadProgram; speed: number; size: number; tiltSize: number; index: number; count: number; spread: number };
  fx?: { mode: LedFxMode; speed: number; index: number; count: number; spread: number };
  hung?: boolean;
}

function light(fixtureId: string, pos: Vec3T, target: Vec3T, o: Opts): SceneObject {
  const over: Partial<LightData> = {};
  if (o.color) {
    over.useKelvin = false;
    over.color = o.color;
  }
  if (o.dimmer !== undefined) over.dimmer = o.dimmer;
  const obj = newLight(fixtureId, pos, target, o.name, over, !!o.hung);
  const d = obj.data as LightData;
  d.stageGroup = o.group;
  if (o.program && d.head) {
    const off = groupOffsets(o.program.count, o.program.spread)[o.program.index];
    d.head = { ...d.head, program: o.program.program, speed: o.program.speed, size: o.program.size, tiltSize: o.program.tiltSize, phase: off.phase, fan: off.fan };
  }
  if (o.fx) {
    const off = groupOffsets(o.fx.count, o.fx.spread)[o.fx.index];
    d.fx = { ...defaultFx(o.fx.mode), speed: o.fx.speed, phase: off.phase };
  }
  return obj;
}

/** Objects of a rig (props and lights, unparented), and the haze it wants. */
export function buildStageRig(id: string, subject: Vec3T, camera: Vec3T): { objects: SceneObject[]; haze: number } {
  const F = frame(subject, camera);
  const S = (y: number): Vec3T => [subject[0], y, subject[2]];
  const out: SceneObject[] = [];
  const truss = (preset: string, x: number, z: number, y = 0) => out.push(newProp(preset, F.at(x, z, y), F.yaw));
  if (id === 'concert') {
    truss('truss-goalpost', 0, 3.5);
    truss('truss-goalpost', 0, -2.5);
    const hangY = 4.82;
    for (let i = 0; i < 6; i++) {
      const x = -3.25 + i * 1.3;
      out.push(light('stage-spot', F.at(x, 3.5, hangY), F.at(x * 0.6, 1.8, 0), { name: `Back spot ${i + 1}`, group: 'Back truss', hung: true, dimmer: 0.3, color: i % 2 ? '#ff2d6f' : '#7c4dff', program: { program: 'circle', speed: 0.12, size: 30, tiltSize: 15, index: i, count: 6, spread: 1 } }));
    }
    for (let i = 0; i < 4; i++) {
      const x = -2.4 + i * 1.6;
      out.push(light('stage-wash', F.at(x, -2.5, hangY), S(1.4), { name: `Front wash ${i + 1}`, group: 'Front truss', hung: true, color: '#ffe2c4', dimmer: 0.25 }));
    }
    for (let i = 0; i < 6; i++) {
      const x = -3 + i * 1.2;
      out.push(light('stage-beam', F.at(x, 4.4, 0), F.at(x * 0.6, -6, 7), { name: `Floor beam ${i + 1}`, group: 'Floor beams', dimmer: 0.5, color: '#00d4ff', program: { program: 'fan', speed: 0.1, size: 40, tiltSize: 20, index: i, count: 6, spread: 0 } }));
    }
    for (let i = 0; i < 4; i++) {
      const x = -3.6 + i * 2.4;
      out.push(light('stage-par-led', F.at(x, 4.9, 0.18), F.at(x, 5.6, 3), { name: `Uplight ${i + 1}`, group: 'Uplights', color: '#ff8a00', fx: { mode: 'cycle', speed: 0.1, index: i, count: 4, spread: 1 } }));
    }
    for (const sx of [-1, 1]) out.push(light('stage-blinder', F.at(sx * 4, 3.1, 3.2), F.at(0, -8, 1.8), { name: `Blinder ${sx < 0 ? 'L' : 'R'}`, group: 'Blinders', dimmer: 0 }));
    return { objects: out, haze: 0.35 };
  }
  if (id === 'club') {
    truss('truss-span', -2, 2.6, 2.85);
    truss('truss-span', 2, 2.6, 2.85);
    for (let i = 0; i < 4; i++) {
      const x = -2.7 + i * 1.8;
      out.push(light('stage-mini', F.at(x, 2.6, 2.82), F.at(x * 0.5, -1, 0), { name: `Mini head ${i + 1}`, group: 'Truss heads', hung: true, color: ['#ff2d6f', '#00d4ff', '#7c4dff', '#00ff9c'][i], program: { program: 'random', speed: 0.15, size: 60, tiltSize: 30, index: i, count: 4, spread: 1 } }));
    }
    for (const sx of [-1, 1]) out.push(light('stage-bar', F.at(sx * 1.2, 3.1, 0), F.at(sx * 1.2, -3, 4), { name: `LED bar ${sx < 0 ? 'L' : 'R'}`, group: 'Bars', color: '#ff2df0', program: { program: 'tilt-wave', speed: 0.2, size: 0, tiltSize: 25, index: sx < 0 ? 0 : 1, count: 2, spread: 0.5 } }));
    for (let i = 0; i < 4; i++) {
      const x = -3 + i * 2;
      out.push(light('stage-par-led', F.at(x, 3.2, 0.18), F.at(x, 3.8, 2.5), { name: `PAR ${i + 1}`, group: 'PARs', color: '#ff2d6f', fx: { mode: 'flash', speed: 1, index: i, count: 4, spread: 1 } }));
    }
    out.push(light('stage-strobe', F.at(0, 3.0, 2.95), F.at(0, -3, 1.6), { name: 'Strobe', group: 'Strobe', dimmer: 0 }));
    return { objects: out, haze: 0.3 };
  }
  // theatre
  truss('truss-span', -2, 1.5, 5.6);
  truss('truss-span', 2, 1.5, 5.6);
  const fs = light('stage-followspot', F.at(0, -9, 1.7), S(1.4), { name: 'Followspot', group: 'Followspot', dimmer: 0.6 });
  out.push(fs);
  for (const sx of [-1, 1]) out.push(light('stage-profile', F.at(sx * 4, -4, 3.2), S(1.5), { name: `Profile ${sx < 0 ? 'SL' : 'SR'}`, group: 'Front light', dimmer: 0.6 }));
  for (let i = 0; i < 4; i++) {
    const x = -2.4 + i * 1.6;
    const p = F.at(x, 1.5, 5.4);
    out.push(light('stage-par64', p, F.at(x * 0.3, -0.5, 0), { name: `Back PAR ${i + 1}`, group: 'Back light', dimmer: 0.5 }));
  }
  return { objects: out, haze: 0.12 };
}

/** The followspot of a fresh theatre rig follows the subject (wired by the caller, who knows the subject's id). */
export function followTargets(objs: SceneObject[], subjectId: string | null) {
  if (!subjectId) return;
  for (const o of objs) {
    const d = o.data as LightData;
    if (o.kind === 'light' && d.head && d.fixtureId === 'stage-followspot') d.head = { ...d.head, program: 'follow', targetId: subjectId };
  }
}
