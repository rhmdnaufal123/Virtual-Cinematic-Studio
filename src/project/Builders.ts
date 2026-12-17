import type { CameraData, CharacterData, LightData, SceneObject, Vec3T } from './types';
import { defaultCameraData, defaultCharacterData, defaultLightData, makeObject, transform } from './defaults';
import { getCharacterPreset } from '@/characters/CharacterLibrary';
import { getProp } from '@/engine/PropLibrary';
import { getFixture } from '@/lighting/Fixtures';
import { getLens } from '@/camera/LensDatabase';
import { homeAim } from '@/lighting/MovingHead';

/**
 * Euler angles (degrees) that aim an object's −Z axis (cameras, lights) from `from` to `to`.
 * Pitch is applied first, then yaw (PlayCanvas XYZ euler order with z = 0).
 */
export function aimEuler(from: Vec3T, to: Vec3T): Vec3T {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const yaw = (Math.atan2(-dx, -dz) * 180) / Math.PI;
  const pitch = (Math.asin(dy / len) * 180) / Math.PI;
  return [round2(pitch), round2(yaw), 0];
}

/** Yaw (degrees) that turns a character (+Z forward) at `from` to face `to`. */
export function faceYaw(from: Vec3T, to: Vec3T): number {
  return round2((Math.atan2(to[0] - from[0], to[2] - from[2]) * 180) / Math.PI);
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

export function characterData(presetId: string, over: Partial<CharacterData> = {}): CharacterData {
  const p = getCharacterPreset(presetId);
  return { ...defaultCharacterData(presetId), heightM: p.heightM, build: p.build, skinTone: p.skinTone, colors: { ...p.colors }, ...over };
}

export function newCharacter(presetId: string, pos: Vec3T, yaw = 0, over: Partial<CharacterData> = {}, name?: string): SceneObject {
  const p = getCharacterPreset(presetId);
  return makeObject('character', characterData(presetId, over), { name: name ?? p.name, transform: transform(pos, [0, yaw, 0]) });
}

export function newCamera(pos: Vec3T, target: Vec3T, name = 'Camera A', over: Partial<CameraData> = {}, settings: Partial<CameraData['settings']> = {}): SceneObject {
  const base = defaultCameraData(over.bodyId, over.lensId);
  const lens = getLens(base.lensId);
  // an explicit `undefined` (e.g. addCamera({ lensId: opts.lensId })) must not wipe the defaults
  const given = Object.fromEntries(Object.entries(over).filter(([, v]) => v !== undefined)) as Partial<CameraData>;
  const data: CameraData = { ...base, ...given, settings: { ...base.settings, ...settings } };
  if (!settings.focusDistanceM) {
    const d = Math.hypot(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]);
    data.settings.focusDistanceM = Math.round(Math.max(lens.minFocusM ?? 0.3, d) * 100) / 100;
  }
  return makeObject('camera', data, { name, transform: transform(pos, aimEuler(pos, target)) });
}

export function newLight(fixtureId: string, pos: Vec3T, target: Vec3T, name?: string, over: Partial<LightData> = {}, hung = false): SceneObject {
  const f = getFixture(fixtureId);
  const data: LightData = { ...defaultLightData(fixtureId), ...over };
  if (f.head && data.head) {
    // moving head: the base stands level (or hangs upside down from a truss) facing the target; the yoke aims
    const yaw = round2((Math.atan2(-(target[0] - pos[0]), -(target[2] - pos[2])) * 180) / Math.PI);
    const rot: Vec3T = [hung ? 180 : 0, Math.hypot(target[0] - pos[0], target[2] - pos[2]) > 0.05 ? yaw : 0, 0];
    data.head = { ...data.head, ...homeAim(pos, rot, f.head.pivot, target, f.head) };
    return makeObject('light', data, { name: name ?? f.name, transform: transform(pos, rot) });
  }
  return makeObject('light', data, { name: name ?? f.name, transform: transform(pos, aimEuler(pos, target)) });
}

export function newProp(presetId: string, pos: Vec3T, yaw = 0, color: string | null = null, name?: string): SceneObject {
  const def = getProp(presetId);
  return makeObject('prop', { preset: presetId, color, material: null, physics: 'none' }, { name: name ?? def?.name ?? presetId, transform: transform(pos, [0, yaw, 0]) });
}
