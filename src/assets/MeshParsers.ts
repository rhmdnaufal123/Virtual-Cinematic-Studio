import type { MeshInput } from './GlbWriter';

/** Parsers for simple mesh formats → MeshInput lists (later written to GLB). */

function hexColor(r: number, g: number, b: number): [number, number, number, number] {
  return [r, g, b, 1];
}

// ───────────────────────────── OBJ / MTL ─────────────────────────────
export interface MtlMaterial {
  color: [number, number, number];
  opacity: number;
  shininess: number;
}

export function parseMtl(text: string): Map<string, MtlMaterial> {
  const out = new Map<string, MtlMaterial>();
  let cur: MtlMaterial | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const [k, ...rest] = line.split(/\s+/);
    if (k === 'newmtl') {
      cur = { color: [0.8, 0.8, 0.8], opacity: 1, shininess: 50 };
      out.set(rest.join(' '), cur);
    } else if (!cur) continue;
    else if (k === 'Kd') cur.color = [Number(rest[0]), Number(rest[1]), Number(rest[2])];
    else if (k === 'd') cur.opacity = Number(rest[0]);
    else if (k === 'Tr') cur.opacity = 1 - Number(rest[0]);
    else if (k === 'Ns') cur.shininess = Number(rest[0]);
  }
  return out;
}

export function parseObj(text: string, mtl: Map<string, MtlMaterial> | null): MeshInput[] {
  const v: number[] = [];
  const vn: number[] = [];
  const vt: number[] = [];
  const groups = new Map<string, { pos: number[]; nrm: number[]; uv: number[]; hasN: boolean; hasUv: boolean }>();
  let mat = 'default';
  const group = () => {
    let g = groups.get(mat);
    if (!g) groups.set(mat, (g = { pos: [], nrm: [], uv: [], hasN: true, hasUv: true }));
    return g;
  };
  const idx = (s: string, len: number) => {
    const i = parseInt(s, 10);
    return i < 0 ? len + i : i - 1;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const parts = line.split(/\s+/);
    const k = parts[0];
    if (k === 'v') v.push(+parts[1], +parts[2], +parts[3]);
    else if (k === 'vn') vn.push(+parts[1], +parts[2], +parts[3]);
    else if (k === 'vt') vt.push(+parts[1], +(parts[2] ?? 0));
    else if (k === 'usemtl') mat = parts.slice(1).join(' ') || 'default';
    else if (k === 'f') {
      const g = group();
      const corners = parts.slice(1).map((c) => c.split('/'));
      for (let i = 1; i + 1 < corners.length; i++) {
        for (const c of [corners[0], corners[i], corners[i + 1]]) {
          const pi = idx(c[0], v.length / 3);
          g.pos.push(v[pi * 3], v[pi * 3 + 1], v[pi * 3 + 2]);
          if (c[1]) {
            const ti = idx(c[1], vt.length / 2);
            g.uv.push(vt[ti * 2], 1 - vt[ti * 2 + 1]);
          } else g.hasUv = false;
          if (c[2]) {
            const ni = idx(c[2], vn.length / 3);
            g.nrm.push(vn[ni * 3], vn[ni * 3 + 1], vn[ni * 3 + 2]);
          } else g.hasN = false;
        }
      }
    }
  }
  const out: MeshInput[] = [];
  for (const [name, g] of groups) {
    const m = mtl?.get(name);
    const shin = m?.shininess ?? 50;
    out.push({
      name,
      positions: new Float32Array(g.pos),
      normals: g.hasN && g.nrm.length === g.pos.length ? new Float32Array(g.nrm) : null,
      uvs: g.hasUv && g.uv.length === (g.pos.length / 3) * 2 ? new Float32Array(g.uv) : null,
      material: { name, color: m ? [...m.color, m.opacity] as [number, number, number, number] : hexColor(0.75, 0.75, 0.75), roughness: Math.max(0.05, 1 - Math.sqrt(Math.min(1000, shin) / 1000)), metalness: 0 }
    });
  }
  return out;
}

// ───────────────────────────── STL ─────────────────────────────
export function parseStl(buf: ArrayBuffer): MeshInput[] {
  const dv = new DataView(buf);
  const isBinary = buf.byteLength >= 84 && 84 + dv.getUint32(80, true) * 50 === buf.byteLength;
  const pos: number[] = [];
  if (isBinary) {
    const n = dv.getUint32(80, true);
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12;
      for (let k = 0; k < 9; k++) pos.push(dv.getFloat32(o + k * 4, true));
    }
  } else {
    const text = new TextDecoder().decode(buf);
    const re = /vertex\s+([-+\deE.]+)\s+([-+\deE.]+)\s+([-+\deE.]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) pos.push(+m[1], +m[2], +m[3]);
  }
  // STL is usually Z-up in millimetres; convert to Y-up (scale is chosen by the user afterwards)
  const p = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    p[i] = pos[i];
    p[i + 1] = pos[i + 2];
    p[i + 2] = -pos[i + 1];
  }
  return [{ name: 'stl', positions: p, material: { name: 'STL', color: [0.7, 0.72, 0.75, 1], roughness: 0.5, metalness: 0 } }];
}

// ───────────────────────────── PLY ─────────────────────────────
interface PlyHeader {
  format: 'ascii' | 'binary_little_endian' | 'binary_big_endian';
  elements: Array<{ name: string; count: number; props: Array<{ name: string; type: string; list?: { countType: string; itemType: string } }> }>;
  headerLength: number;
}

export function readPlyHeader(bytes: Uint8Array): PlyHeader {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 64 * 1024)));
  const end = head.indexOf('end_header');
  if (!head.startsWith('ply') || end < 0) throw new Error('Not a PLY file.');
  const nl = head.indexOf('\n', end);
  const lines = head.slice(0, end).split('\n').map((l) => l.trim());
  const h: PlyHeader = { format: 'ascii', elements: [], headerLength: nl + 1 };
  for (const l of lines) {
    const p = l.split(/\s+/);
    if (p[0] === 'format') h.format = p[1] as PlyHeader['format'];
    else if (p[0] === 'element') h.elements.push({ name: p[1], count: Number(p[2]), props: [] });
    else if (p[0] === 'property') {
      const el = h.elements[h.elements.length - 1];
      if (p[1] === 'list') el.props.push({ name: p[4], type: 'list', list: { countType: p[2], itemType: p[3] } });
      else el.props.push({ name: p[2], type: p[1] });
    }
  }
  return h;
}

/** Gaussian splat PLYs carry spherical-harmonic and scale/rotation properties per vertex. */
export function isSplatPly(h: PlyHeader): boolean {
  const v = h.elements.find((e) => e.name === 'vertex');
  const names = new Set(v?.props.map((p) => p.name));
  return (names.has('f_dc_0') && names.has('scale_0') && names.has('rot_0')) || h.elements.some((e) => e.name === 'chunk');
}

const SIZES: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

function readNum(dv: DataView, o: number, type: string, le: boolean): number {
  switch (type) {
    case 'char':
    case 'int8':
      return dv.getInt8(o);
    case 'uchar':
    case 'uint8':
      return dv.getUint8(o);
    case 'short':
    case 'int16':
      return dv.getInt16(o, le);
    case 'ushort':
    case 'uint16':
      return dv.getUint16(o, le);
    case 'int':
    case 'int32':
      return dv.getInt32(o, le);
    case 'uint':
    case 'uint32':
      return dv.getUint32(o, le);
    case 'double':
    case 'float64':
      return dv.getFloat64(o, le);
    default:
      return dv.getFloat32(o, le);
  }
}

export function parsePlyMesh(bytes: Uint8Array): MeshInput[] {
  const h = readPlyHeader(bytes);
  const vEl = h.elements.find((e) => e.name === 'vertex');
  if (!vEl) throw new Error('PLY has no vertex element.');
  const pos = new Float32Array(vEl.count * 3);
  const hasN = vEl.props.some((p) => p.name === 'nx');
  const hasC = vEl.props.some((p) => p.name === 'red');
  const nrm = hasN ? new Float32Array(vEl.count * 3) : null;
  const col = hasC ? new Float32Array(vEl.count * 3) : null;
  const faces: number[] = [];
  const set = (i: number, name: string, val: number, type: string) => {
    if (name === 'x') pos[i * 3] = val;
    else if (name === 'y') pos[i * 3 + 1] = val;
    else if (name === 'z') pos[i * 3 + 2] = val;
    else if (nrm && name === 'nx') nrm[i * 3] = val;
    else if (nrm && name === 'ny') nrm[i * 3 + 1] = val;
    else if (nrm && name === 'nz') nrm[i * 3 + 2] = val;
    else if (col && (name === 'red' || name === 'green' || name === 'blue')) col[i * 3 + (name === 'red' ? 0 : name === 'green' ? 1 : 2)] = type.includes('char') || type.includes('int8') ? val / 255 : val;
  };
  const pushFace = (idx: number[]) => {
    for (let k = 1; k + 1 < idx.length; k++) faces.push(idx[0], idx[k], idx[k + 1]);
  };
  if (h.format === 'ascii') {
    const lines = new TextDecoder().decode(bytes.subarray(h.headerLength)).split('\n');
    let li = 0;
    for (const el of h.elements) {
      for (let i = 0; i < el.count; i++) {
        const t = lines[li++]?.trim().split(/\s+/).map(Number) ?? [];
        if (el.name === 'vertex') el.props.forEach((p, k) => set(i, p.name, t[k], p.type));
        else if (el.name === 'face') pushFace(t.slice(1, 1 + t[0]));
      }
    }
  } else {
    const le = h.format === 'binary_little_endian';
    const dv = new DataView(bytes.buffer, bytes.byteOffset + h.headerLength);
    let o = 0;
    for (const el of h.elements) {
      for (let i = 0; i < el.count; i++) {
        for (const p of el.props) {
          if (p.list) {
            const n = readNum(dv, o, p.list.countType, le);
            o += SIZES[p.list.countType];
            const items: number[] = [];
            for (let k = 0; k < n; k++) {
              items.push(readNum(dv, o, p.list.itemType, le));
              o += SIZES[p.list.itemType];
            }
            if (el.name === 'face' && (p.name === 'vertex_indices' || p.name === 'vertex_index')) pushFace(items);
          } else {
            const val = readNum(dv, o, p.type, le);
            o += SIZES[p.type] ?? 4;
            if (el.name === 'vertex') set(i, p.name, val, p.type);
          }
        }
      }
    }
  }
  if (!faces.length) throw new Error('This PLY is a point cloud without faces (and not a Gaussian splat); point clouds are not supported.');
  return [{ name: 'ply', positions: pos, normals: nrm, colors: col, indices: new Uint32Array(faces), material: { name: 'PLY', color: [1, 1, 1, 1], roughness: 0.6, metalness: 0 } }];
}
