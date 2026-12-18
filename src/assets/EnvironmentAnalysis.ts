/**
 * Reads an environment's glTF (rooms, streets, sets) without rendering it: node hierarchy, world
 * bounds of every mesh node (from the POSITION accessors' min / max, which glTF requires), which
 * nodes become separately selectable parts, what each part is (floor, wall, ceiling, door,
 * window, stairs, other architecture, furniture, prop), the unit scale, ground level and centre.
 * Pure: works on the JSON chunk only.
 */

export type M4 = number[]; // column-major 4×4, like glTF
export type PartRole = 'floor' | 'wall' | 'ceiling' | 'door' | 'window' | 'stairs' | 'architecture' | 'furniture' | 'prop';
export const ARCHITECTURE_ROLES: PartRole[] = ['floor', 'wall', 'ceiling', 'door', 'window', 'stairs', 'architecture'];

export interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

export interface EnvGltf {
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: GltfNode[];
  meshes?: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number>; material?: number; indices?: number }> }>;
  accessors?: Array<{ count: number; min?: number[]; max?: number[] }>;
  materials?: Array<{ name?: string }>;
}

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

export interface EnvPart {
  /** glTF node index */
  node: number;
  /** include the node's children (a whole sub-tree as one part) */
  subtree: boolean;
  name: string;
  /** names of the ancestors (outermost first) */
  path: string[];
  /** index into groups (null = directly under the environment) */
  group: number | null;
  /** node world matrix (glTF space) */
  matrix: M4;
  bounds: Box | null;
  triangles: number;
  role: PartRole;
  /** role came from the name (true) or the geometry (false) */
  named: boolean;
}

export interface EnvGroup {
  node: number;
  name: string;
}

export interface EnvAnalysis {
  parts: EnvPart[];
  groups: EnvGroup[];
  bounds: Box | null;
  /** multiply by this to get metres (cm / mm models are detected by their size) */
  unitScale: number;
  unitLabel: 'm' | 'cm' | 'mm';
  /** walking level (glTF units): top of the lowest floor, or the lowest point */
  ground: number;
  center: [number, number];
  /** floor area in metres (after unitScale), for navigation bounds */
  navBounds: { min: [number, number]; max: [number, number] } | null;
  counts: Record<PartRole, number>;
  meshNodes: number;
  triangles: number;
  skinned: boolean;
}

// ───────────────────────────── matrices ─────────────────────────────
const IDENT: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul4(a: M4, b: M4): M4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

export function localMatrix(n: GltfNode): M4 {
  if (n.matrix && n.matrix.length === 16) return [...n.matrix];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1
  ];
}

export function transformPoint(m: M4, p: number[]): [number, number, number] {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}

function boxUnion(a: Box | null, b: Box | null): Box | null {
  if (!a) return b ? { min: [...b.min], max: [...b.max] } : null;
  if (!b) return a;
  return { min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])], max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])] };
}

function transformBox(m: M4, min: number[], max: number[]): Box {
  let out: Box | null = null;
  for (let k = 0; k < 8; k++) {
    const p = transformPoint(m, [k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]]);
    out = boxUnion(out, { min: p, max: [...p] as [number, number, number] });
  }
  return out!;
}

// ───────────────────────────── classification ─────────────────────────────
const NAME_ROLES: Array<[RegExp, PartRole]> = [
  [/\b(ceiling|ceil|soffit)/i, 'ceiling'],
  [/\b(floor(?!\s*(lamp|light|stand|fan))|ground|parquet|tiles?_?floor|carpet|rug_?floor|pavement|asphalt|road|sidewalk|terrain|grass_?plane)/i, 'floor'],
  [/\b(door|gate)/i, 'door'],
  [/\b(window|glass_?pane|glazing)/i, 'window'],
  [/\b(stair|steps?\b|staircase)/i, 'stairs'],
  [/\b(wall|facade|façade|partition|cyc)/i, 'wall'],
  [/\b(table|desk|chair|sofa|couch|bed|shelf|shelves|cabinet|cupboard|drawer|wardrobe|bench|stool|counter|armchair|dresser|bookcase|furniture|sideboard)/i, 'furniture'],
  [/\b(roof|column|pillar|beam|baseboard|skirting|molding|moulding|frame|railing|balcony|arch\b|structure|building|architecture|plinth|trim)/i, 'architecture']
];
/** Names that say nothing (exporter defaults): use the geometry instead. */
const GENERIC = /^(object|mesh|node|group|default|polysurface|cube|plane|box|cylinder|sphere|geom|geometry|primitive|model|root|scene|sketchfab|gltf|rootnode)[\s_.\-]*\d*(_?\d+)*$/i;

export function roleFromName(words: string): PartRole | null {
  for (const [re, role] of NAME_ROLES) if (re.test(words.replace(/[_.\-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'))) return role;
  return null;
}

/** Role from shape and place relative to the whole scene (glTF units). */
export function roleFromGeometry(b: Box, scene: Box): PartRole {
  const sx = scene.max[0] - scene.min[0];
  const sy = Math.max(1e-6, scene.max[1] - scene.min[1]);
  const sz = scene.max[2] - scene.min[2];
  const S = Math.max(sx, sz, 1e-6);
  const w = b.max[0] - b.min[0];
  const h = b.max[1] - b.min[1];
  const d = b.max[2] - b.min[2];
  const cy = (b.min[1] + b.max[1]) / 2;
  const rel = (cy - scene.min[1]) / sy;
  const thinY = h < Math.max(0.04 * S, 0.02 * sy) && h < 0.35 * sy;
  if (thinY && w > 0.3 * sx && d > 0.3 * sz) return rel < 0.35 ? 'floor' : rel > 0.65 ? 'ceiling' : 'architecture';
  const thinX = w < 0.04 * S;
  const thinZ = d < 0.04 * S;
  if ((thinX && d > 0.25 * S) || (thinZ && w > 0.25 * S)) if (h > 0.4 * sy) return 'wall';
  if (Math.max(w, d) > 0.5 * S && h > 0.5 * sy) return 'architecture';
  return 'prop';
}

// ───────────────────────────── analysis ─────────────────────────────
export interface AnalyseOptions {
  /** most parts to create; bigger scenes keep sub-trees together */
  maxParts?: number;
}

export function analyseEnvironment(json: EnvGltf, opts: AnalyseOptions = {}): EnvAnalysis {
  const maxParts = opts.maxParts ?? 300;
  const nodes = json.nodes ?? [];
  const parent = new Array<number>(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parent[c] = i)));
  const sceneRoots = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => parent[i] === -1);

  // world matrices and per-node mesh bounds
  const world: M4[] = new Array(nodes.length);
  const visit = (i: number, pm: M4) => {
    world[i] = mul4(pm, localMatrix(nodes[i]));
    for (const c of nodes[i].children ?? []) visit(c, world[i]);
  };
  for (const r of sceneRoots) visit(r, IDENT);

  const meshBounds = (i: number): Box | null => {
    const n = nodes[i];
    if (n.mesh === undefined || !world[i]) return null;
    let b: Box | null = null;
    for (const p of json.meshes?.[n.mesh]?.primitives ?? []) {
      const acc = json.accessors?.[p.attributes.POSITION];
      if (acc?.min && acc?.max) b = boxUnion(b, transformBox(world[i], acc.min, acc.max));
    }
    return b;
  };
  const meshTris = (i: number) => {
    const n = nodes[i];
    if (n.mesh === undefined) return 0;
    let t = 0;
    for (const p of json.meshes?.[n.mesh]?.primitives ?? []) {
      const c = p.indices !== undefined ? json.accessors?.[p.indices]?.count : json.accessors?.[p.attributes.POSITION]?.count;
      t += Math.floor((c ?? 0) / 3);
    }
    return t;
  };
  // mesh descendants per node (only nodes reachable from the scene)
  const meshCount = new Array<number>(nodes.length).fill(0);
  const subBounds: Array<Box | null> = new Array(nodes.length).fill(null);
  const subTris = new Array<number>(nodes.length).fill(0);
  let skinned = false;
  const count = (i: number): number => {
    let n = nodes[i].mesh !== undefined ? 1 : 0;
    if (nodes[i].skin !== undefined) skinned = true;
    subBounds[i] = meshBounds(i);
    subTris[i] = meshTris(i);
    for (const c of nodes[i].children ?? []) {
      n += count(c);
      subBounds[i] = boxUnion(subBounds[i], subBounds[c]);
      subTris[i] += subTris[c];
    }
    return (meshCount[i] = n);
  };
  let sceneBox: Box | null = null;
  let total = 0;
  for (const r of sceneRoots) {
    total += count(r);
    sceneBox = boxUnion(sceneBox, subBounds[r]);
  }

  // content root: skip exporter wrappers (Sketchfab_model → root → GLTF_SceneRootNode …)
  let top = [...sceneRoots];
  while (top.length === 1 && nodes[top[0]].mesh === undefined && (nodes[top[0]].children ?? []).length) top = [...(nodes[top[0]].children ?? [])];
  top = top.filter((i) => meshCount[i] > 0);

  // parts: expand sub-trees breadth-first while the total stays under the cap
  type Cand = { node: number; subtree: boolean };
  let cands: Cand[] = top.map((node) => ({ node, subtree: true }));
  const leafOf = (c: Cand): Cand[] => {
    const n = nodes[c.node];
    const kids = (n.children ?? []).filter((k) => meshCount[k] > 0);
    const out: Cand[] = [];
    if (n.mesh !== undefined) out.push({ node: c.node, subtree: false });
    for (const k of kids) out.push({ node: k, subtree: true });
    return out;
  };
  for (let guard = 0; guard < 100000; guard++) {
    let expanded = false;
    const next: Cand[] = [];
    for (let k = 0; k < cands.length; k++) {
      const c = cands[k];
      const kids = c.subtree ? (nodes[c.node].children ?? []).filter((x) => meshCount[x] > 0) : [];
      if (c.subtree && kids.length && !nodes[c.node].skin) {
        const repl = leafOf(c);
        if (next.length + repl.length + (cands.length - k - 1) <= maxParts) {
          next.push(...repl);
          expanded = true;
          continue;
        }
      }
      next.push(c);
    }
    cands = next;
    if (!expanded) break;
  }
  // a sub-tree with a single mesh node is just that node
  cands = cands.map((c) => {
    let n = c.node;
    while (c.subtree && nodes[n].mesh === undefined && (nodes[n].children ?? []).filter((x) => meshCount[x] > 0).length === 1) n = (nodes[n].children ?? []).find((x) => meshCount[x] > 0)!;
    return { node: n, subtree: c.subtree && (nodes[n].children ?? []).some((x) => meshCount[x] > 0) };
  });

  // groups: the content root's direct children that hold ≥ 2 parts keep their name
  const topSet = new Set(top);
  const groupOf = (i: number): number | null => {
    let n = i;
    while (n !== -1 && !topSet.has(n)) n = parent[n];
    return n === -1 || n === i ? null : n;
  };
  const groupCount = new Map<number, number>();
  for (const c of cands) {
    const g = groupOf(c.node);
    if (g !== null) groupCount.set(g, (groupCount.get(g) ?? 0) + 1);
  }
  const groups: EnvGroup[] = [];
  const groupIndex = new Map<number, number>();
  for (const [g, n] of groupCount)
    if (n >= 2) {
      groupIndex.set(g, groups.length);
      groups.push({ node: g, name: nodes[g].name || `Group ${groups.length + 1}` });
    }

  const nameOf = (i: number) => nodes[i].name || (nodes[i].mesh !== undefined ? json.meshes?.[nodes[i].mesh!]?.name : '') || `Part ${i}`;
  const pathOf = (i: number) => {
    const out: string[] = [];
    for (let p = parent[i]; p !== -1; p = parent[p]) if (nodes[p].name) out.unshift(nodes[p].name!);
    return out;
  };
  const materialWords = (i: number): string => {
    const words: string[] = [];
    const walk = (n: number, deep: boolean) => {
      const m = nodes[n].mesh;
      if (m !== undefined) {
        if (json.meshes?.[m]?.name) words.push(json.meshes[m].name!);
        for (const p of json.meshes?.[m]?.primitives ?? []) if (p.material !== undefined && json.materials?.[p.material]?.name) words.push(json.materials[p.material].name!);
      }
      if (deep) for (const c of nodes[n].children ?? []) walk(c, true);
    };
    walk(i, false);
    return words.join(' ');
  };

  const parts: EnvPart[] = cands.map((c) => {
    const name = nameOf(c.node);
    const path = pathOf(c.node);
    const bounds = c.subtree ? subBounds[c.node] : meshBounds(c.node);
    // own name first, then the nearest meaningful ancestor, then mesh / material names
    const own = GENERIC.test(name.trim()) ? '' : name;
    const anc = [...path].reverse().find((p) => !GENERIC.test(p.trim())) ?? '';
    let role = roleFromName(own) ?? roleFromName(anc) ?? roleFromName(materialWords(c.node));
    const named = !!role;
    if (!role) role = bounds && sceneBox ? roleFromGeometry(bounds, sceneBox) : 'prop';
    const g = groupOf(c.node);
    return { node: c.node, subtree: c.subtree, name: own || anc || name, path, group: g !== null && groupIndex.has(g) ? groupIndex.get(g)! : null, matrix: world[c.node] ?? IDENT, bounds, triangles: c.subtree ? subTris[c.node] : meshTris(c.node), role, named };
  });

  // units: Sketchfab roots usually carry the conversion already; very large scenes are cm / mm
  const ext = sceneBox ? Math.max(sceneBox.max[0] - sceneBox.min[0], sceneBox.max[1] - sceneBox.min[1], sceneBox.max[2] - sceneBox.min[2]) : 0;
  const unitScale = ext > 20000 ? 0.001 : ext > 800 ? 0.01 : 1;
  const unitLabel = unitScale === 0.001 ? 'mm' : unitScale === 0.01 ? 'cm' : 'm';
  const floors = parts.filter((p) => p.role === 'floor' && p.bounds);
  const ground = floors.length ? Math.min(...floors.map((p) => p.bounds!.max[1])) : sceneBox ? sceneBox.min[1] : 0;
  const center: [number, number] = sceneBox ? [(sceneBox.min[0] + sceneBox.max[0]) / 2, (sceneBox.min[2] + sceneBox.max[2]) / 2] : [0, 0];
  let nav: Box | null = null;
  for (const f of floors) nav = boxUnion(nav, f.bounds);
  if (!nav) nav = sceneBox;
  const counts = { floor: 0, wall: 0, ceiling: 0, door: 0, window: 0, stairs: 0, architecture: 0, furniture: 0, prop: 0 } as Record<PartRole, number>;
  for (const p of parts) counts[p.role]++;
  return {
    parts,
    groups,
    bounds: sceneBox,
    unitScale,
    unitLabel,
    ground,
    center,
    navBounds: nav ? { min: [(nav.min[0] - center[0]) * unitScale, (nav.min[2] - center[1]) * unitScale], max: [(nav.max[0] - center[0]) * unitScale, (nav.max[2] - center[1]) * unitScale] } : null,
    counts,
    meshNodes: total,
    triangles: parts.reduce((n, p) => n + p.triangles, 0),
    skinned
  };
}

export type EnvPreset = 'full' | 'static' | 'editable' | 'architecture' | 'props';

export const ENV_PRESETS: Array<{ id: EnvPreset; label: string; help: string }> = [
  { id: 'full', label: 'Full Scene', help: 'Every part as its own object in the original hierarchy; walls, floors and ceilings locked so they are not moved by accident' },
  { id: 'editable', label: 'Editable Environment', help: 'Every part as its own unlocked object: select, move, hide, delete, re-material each one' },
  { id: 'static', label: 'Static Environment', help: 'One locked object (fewest objects and fastest editor); still a snap and collision surface' },
  { id: 'architecture', label: 'Architecture Only', help: 'Only floors, walls, ceilings, doors, windows, stairs and structure' },
  { id: 'props', label: 'Props Only', help: 'Only furniture and props, without the building' }
];

/** Parts a preset keeps (static = none: the whole asset is one object). */
export function partsForPreset(a: EnvAnalysis, preset: EnvPreset): EnvPart[] {
  if (preset === 'static') return [];
  if (preset === 'architecture') return a.parts.filter((p) => ARCHITECTURE_ROLES.includes(p.role));
  if (preset === 'props') return a.parts.filter((p) => !ARCHITECTURE_ROLES.includes(p.role));
  return a.parts;
}
