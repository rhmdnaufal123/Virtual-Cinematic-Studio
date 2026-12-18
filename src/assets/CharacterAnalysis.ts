/**
 * What a downloaded glTF / GLB actually contains as a character: skeletons (skins and joints),
 * root bone, a humanoid bone mapping when the bone names allow one, morph targets (blendshapes),
 * animation clips with durations, material groups (skin / hair / eyes / clothing) and texture
 * sizes read from the image headers. Pure: runs on the parsed JSON and binary chunk, never on
 * guesses from the Sketchfab listing (the API has no rig field).
 */
import type { GltfJson } from './GlbWriter';

export type HumanoidSlot =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  | 'rightShoulder'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot';

export type MaterialGroup = 'skin' | 'hair' | 'eye' | 'clothing' | 'other';

export interface CharacterInfo {
  /** has at least one skin with joints */
  rigged: boolean;
  animated: boolean;
  humanoid: boolean;
  /** labels for the UI: Rigged / Static / Animated / Humanoid / Non-humanoid */
  kinds: Array<'rigged' | 'static' | 'animated' | 'humanoid' | 'non-humanoid'>;
  skins: number;
  joints: number;
  rootBone: string | null;
  /** humanoid slot → bone name (only slots that were found) */
  humanoidMap: Partial<Record<HumanoidSlot, string>>;
  morphTargets: number;
  morphNames: string[];
  clips: Array<{ name: string; duration: number; channels: number }>;
  materials: Array<{ name: string; group: MaterialGroup }>;
  textures: { count: number; maxWidth: number; maxHeight: number };
}

interface Node {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
}

type Json = Omit<GltfJson, 'meshes' | 'animations' | 'materials' | 'accessors' | 'textures' | 'images'> & {
  nodes?: Node[];
  skins?: Array<{ joints: number[]; skeleton?: number; name?: string }>;
  meshes?: Array<{ name?: string; primitives: Array<{ indices?: number; attributes: Record<string, number>; targets?: unknown[] }>; extras?: { targetNames?: string[] } }>;
  animations?: Array<{ name?: string; channels?: unknown[]; samplers?: Array<{ input: number }> }>;
  accessors?: Array<{ count: number; max?: number[] }>;
  materials?: Array<{ name?: string; pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }>;
  textures?: Array<{ source?: number }>;
  images?: Array<{ uri?: string; bufferView?: number; mimeType?: string; name?: string }>;
};

/** Strips rig prefixes ("mixamorig:", "Bip01 ", "DEF-", "J_Bip_C_") and separators. */
export function normaliseBoneName(name: string): string {
  return name
    .replace(/^.*?mixamorig\d*[:_]?/i, '')
    .replace(/^(bip0?1|biped|def|org|mch|j_bip_[clr]|armature)[\s_:.-]*/i, '')
    .toLowerCase();
}

function side(raw: string): 'l' | 'r' | null {
  const n = raw.toLowerCase();
  if (/left|(^|[\s_.:-])l([\s_.:-]|$)/.test(n)) return 'l';
  if (/right|(^|[\s_.:-])r([\s_.:-]|$)/.test(n)) return 'r';
  return null;
}

/** Bone-name patterns per slot (after normalisation, side words removed). */
const SLOT_PATTERNS: Array<[HumanoidSlot | 'shoulder' | 'upperArm' | 'lowerArm' | 'hand' | 'upperLeg' | 'lowerLeg' | 'foot', RegExp]> = [
  ['hips', /^(hips?|pelvis|root_?hips?)$/],
  ['spine', /^(spine|spine_?0?1|spine1|torso)$/],
  ['chest', /^(chest|spine_?0?2|spine2|upper_?chest|ribcage)$/],
  ['neck', /^(neck|neck_?0?1|neck1)$/],
  ['head', /^head$/],
  ['shoulder', /^(shoulder|clavicle|collar(bone)?)$/],
  ['upperArm', /^(upper_?arm|arm|uparm)$/],
  ['lowerArm', /^(lower_?arm|fore_?arm|elbow)$/],
  ['hand', /^(hand|wrist)$/],
  ['upperLeg', /^(upper_?leg|up_?leg|thigh)$/],
  ['lowerLeg', /^(lower_?leg|leg|calf|shin|knee)$/],
  ['foot', /^(foot|ankle)$/]
];

function stripSide(n: string): string {
  return n
    .replace(/left|right/g, '')
    .replace(/(^|[\s_.:-])[lr](?=[\s_.:-]|$)/g, '$1')
    .replace(/[\s.:-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/** Humanoid slot for one bone name, or null. */
export function humanoidSlot(name: string): HumanoidSlot | null {
  const n = normaliseBoneName(name);
  const core = stripSide(n);
  for (const [slot, re] of SLOT_PATTERNS) {
    if (!re.test(core)) continue;
    if (['hips', 'spine', 'chest', 'neck', 'head'].includes(slot)) return slot as HumanoidSlot;
    const s = side(n);
    if (!s) return null;
    const prefix = s === 'l' ? 'left' : 'right';
    return `${prefix}${slot[0].toUpperCase()}${slot.slice(1)}` as HumanoidSlot;
  }
  return null;
}

const REQUIRED: HumanoidSlot[] = ['hips', 'head', 'leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'];

export function classifyMaterial(name: string): MaterialGroup {
  const n = name.toLowerCase();
  // lashes and brows are hair cards, checked before "eye" ("Eyelashes", "Eyebrow")
  if (/hair|brow|lash|beard|mustache|moustache|fur/.test(n)) return 'hair';
  if (/eye|iris|pupil|cornea|sclera/.test(n)) return 'eye';
  if (/skin|body|face|head|hand|arm|leg|flesh|teeth|tongue|mouth/.test(n)) return 'skin';
  if (/cloth|shirt|pant|trouser|jean|jacket|coat|dress|skirt|shoe|boot|sock|glove|hat|cap|uniform|fabric|suit|vest|tie|belt|scrub|apron|helmet|armou?r|outfit|top|bottom/.test(n)) return 'clothing';
  return 'other';
}

/** Width / height from PNG, JPEG, WebP or KTX2 header bytes (null if unknown). */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 24) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // PNG: IHDR right after the signature
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: dv.getUint32(16), h: dv.getUint32(20) };
  // JPEG: walk the markers to a start-of-frame
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) return null;
      const m = b[o + 1];
      const len = dv.getUint16(o + 2);
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return { h: dv.getUint16(o + 5), w: dv.getUint16(o + 7) };
      o += 2 + len;
    }
    return null;
  }
  // WebP (VP8 / VP8L / VP8X)
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fourcc === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (fourcc === 'VP8 ' && b.length > 30) return { w: dv.getUint16(26, true) & 0x3fff, h: dv.getUint16(28, true) & 0x3fff };
    if (fourcc === 'VP8L' && b.length > 25) {
      const v = dv.getUint32(21, true);
      return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 };
    }
  }
  // KTX2: pixelWidth / pixelHeight at 20 / 24
  if (b[0] === 0xab && b[1] === 0x4b && b[2] === 0x54 && b[3] === 0x58 && b.length > 28) return { w: dv.getUint32(20, true), h: dv.getUint32(24, true) };
  return null;
}

/** Analyses a parsed glTF (JSON + GLB binary chunk). */
export function analyseCharacter(json: GltfJson, bin: Uint8Array | null): CharacterInfo {
  const j = json as unknown as Json;
  const nodes = j.nodes ?? [];
  const skins = j.skins ?? [];
  const jointSet = new Set<number>();
  for (const s of skins) for (const i of s.joints ?? []) jointSet.add(i);
  // root bone: a joint whose parent is not a joint
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
  let rootBone: string | null = null;
  for (const s of skins) {
    const r = s.skeleton ?? s.joints.find((i) => !jointSet.has(parent.get(i) ?? -1));
    if (r !== undefined) {
      rootBone = nodes[r]?.name ?? `node ${r}`;
      break;
    }
  }
  // humanoid mapping
  const humanoidMap: Partial<Record<HumanoidSlot, string>> = {};
  for (const i of jointSet) {
    const name = nodes[i]?.name;
    if (!name) continue;
    const slot = humanoidSlot(name);
    if (slot && !humanoidMap[slot]) humanoidMap[slot] = name;
  }
  const humanoid = REQUIRED.every((s) => humanoidMap[s]);
  // blendshapes
  let morphTargets = 0;
  const morphNames: string[] = [];
  for (const m of j.meshes ?? []) {
    const t = Math.max(0, ...m.primitives.map((p) => p.targets?.length ?? 0));
    morphTargets += t;
    for (const n of m.extras?.targetNames ?? []) if (!morphNames.includes(n)) morphNames.push(n);
  }
  // clips: engine names (glTF name, else animation_<index>, as PlayCanvas names them)
  const clips = (j.animations ?? []).map((a, i) => {
    let duration = 0;
    for (const s of a.samplers ?? []) duration = Math.max(duration, j.accessors?.[s.input]?.max?.[0] ?? 0);
    return { name: a.name ?? `animation_${i}`, duration, channels: a.channels?.length ?? 0 };
  });
  const materials = (j.materials ?? []).map((m, i) => ({ name: m.name ?? `Material ${i + 1}`, group: classifyMaterial(m.name ?? '') }));
  // texture sizes from the embedded images
  let maxWidth = 0;
  let maxHeight = 0;
  for (const img of j.images ?? []) {
    if (img.bufferView === undefined || !bin) continue;
    const bv = j.bufferViews?.[img.bufferView];
    if (!bv) continue;
    const size = imageSize(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + Math.min(bv.byteLength, 65536)));
    if (size) {
      maxWidth = Math.max(maxWidth, size.w);
      maxHeight = Math.max(maxHeight, size.h);
    }
  }
  const rigged = jointSet.size > 0;
  const animated = clips.length > 0;
  const kinds: CharacterInfo['kinds'] = [rigged ? 'rigged' : 'static'];
  if (animated) kinds.push('animated');
  if (rigged) kinds.push(humanoid ? 'humanoid' : 'non-humanoid');
  return { rigged, animated, humanoid, kinds, skins: skins.length, joints: jointSet.size, rootBone, humanoidMap, morphTargets, morphNames, clips, materials, textures: { count: (j.images ?? []).length, maxWidth, maxHeight } };
}

/** Bone tree (names, depth) of the skins, for the inspector. */
export function boneTree(json: GltfJson): Array<{ name: string; depth: number; index: number }> {
  const j = json as unknown as Json;
  const nodes = j.nodes ?? [];
  const joints = new Set<number>();
  for (const s of j.skins ?? []) for (const i of s.joints ?? []) joints.add(i);
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
  const out: Array<{ name: string; depth: number; index: number }> = [];
  const walk = (i: number, depth: number) => {
    out.push({ name: nodes[i]?.name ?? `node ${i}`, depth, index: i });
    for (const c of nodes[i]?.children ?? []) if (joints.has(c)) walk(c, depth + 1);
  };
  for (const i of joints) if (!joints.has(parent.get(i) ?? -1)) walk(i, 0);
  return out;
}
