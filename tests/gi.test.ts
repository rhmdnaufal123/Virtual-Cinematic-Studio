import { describe, expect, it } from 'vitest';
import { evalProbe, halfTable, planGrid, probePosition, projectProbe, texelTable, type V3 } from '@/engine/gi/ProbeMath';

const table = texelTable(16);
const capture = (fn: (dir: V3) => [number, number, number, number]) =>
  projectProbe(table, (f, i, j, out) => {
    const t = j * 16 + i;
    const d = table.dirs[f];
    const v = fn([d[t * 3], d[t * 3 + 1], d[t * 3 + 2]]);
    out.set(v);
  });

describe('probe GI maths', () => {
  it('solid angles cover the sphere', () => {
    const total = table.weights.reduce((a, b) => a + b, 0) * 6;
    expect(total).toBeCloseTo(4 * Math.PI, 2);
  });

  it('open sky gives full visibility and no bounce', () => {
    const c = capture(() => [0, 0, 0, 0]);
    for (const n of [[0, 1, 0], [1, 0, 0], [0, -1, 0]] as V3[]) {
      const e = evalProbe(c, n);
      expect(e.vis).toBeCloseTo(1, 2);
      expect(e.bounce[0]).toBeCloseTo(0, 5);
    }
  });

  it('enclosed in uniform radiance: no sky, bounce equals the radiance', () => {
    const c = capture(() => [0.5, 0.25, 1, 1]);
    const e = evalProbe(c, [0, 0, 1]);
    expect(e.vis).toBeCloseTo(0, 3);
    expect(e.bounce[0]).toBeCloseTo(0.5, 2);
    expect(e.bounce[1]).toBeCloseTo(0.25, 2);
    expect(e.bounce[2]).toBeCloseTo(1, 2);
  });

  it('sky above, lit ground below: up sees sky, down sees ground bounce', () => {
    const c = capture((d) => (d[1] > 0 ? [0, 0, 0, 0] : [0.3, 0.3, 0.3, 1]));
    const up = evalProbe(c, [0, 1, 0]);
    const down = evalProbe(c, [0, -1, 0]);
    expect(up.vis).toBeGreaterThan(0.95);
    expect(down.vis).toBeLessThan(0.05);
    expect(down.bounce[0]).toBeGreaterThan(0.28);
    expect(up.bounce[0]).toBeLessThan(0.02);
    // a wall (horizontal normal) sees half sky, half ground
    const side = evalProbe(c, [1, 0, 0]);
    expect(side.vis).toBeCloseTo(0.5, 1);
    expect(side.bounce[0]).toBeCloseTo(0.15, 1);
  });

  it('plans grids within budget with probes on the bounds', () => {
    const plan = planGrid({ min: [-7, 0, -5], max: [7, 3, 5] }, 400);
    expect(plan.count).toBeLessThanOrEqual(460);
    expect(plan.dims.every((d) => d >= 2)).toBe(true);
    expect(probePosition(plan, 0)).toEqual([-7, 0, -5]);
    const last = probePosition(plan, plan.count - 1);
    last.forEach((v, i) => expect(v).toBeCloseTo(plan.max[i], 6));
    const small = planGrid({ min: [0, 0, 0], max: [1, 1, 1] }, 400, 0.6);
    expect(small.spacing).toBeGreaterThanOrEqual(0.6);
  });

  it('decodes half floats', () => {
    const t = halfTable();
    expect(t[0x3c00]).toBe(1);
    expect(t[0xc000]).toBe(-2);
    expect(t[0x3555]).toBeCloseTo(0.333, 3);
    expect(t[0]).toBe(0);
  });
});

describe('GI shader chunk patches', () => {
  it('apply to the installed engine stock chunks (GLSL and WGSL)', async () => {
    const { patchChunks } = await import('@/engine/gi/GiChunks');
    const glsl = await import('playcanvas/build/playcanvas/src/scene/shader-lib/glsl/collections/shader-chunks-glsl.js' as string);
    const wgsl = await import('playcanvas/build/playcanvas/src/scene/shader-lib/wgsl/collections/shader-chunks-wgsl.js' as string);
    for (const lang of ['glsl', 'wgsl'] as const) {
      const stock = (lang === 'glsl' ? glsl.shaderChunksGLSL : wgsl.shaderChunksWGSL) as Record<string, string>;
      const out = patchChunks((n) => stock[n], lang);
      expect(Object.keys(out).sort()).toEqual(['ambientPS', 'reflectionCubePS', 'reflectionEnvHQPS', 'reflectionEnvPS']);
      expect(out.ambientPS).toContain('addAmbientSky');
      // WGSL uniformity: the sky lookup uses textureSample (implicit derivatives), which must not
      // sit inside a branch on the giOn private variable, or the shader module is invalid on
      // WebGPU (Safari / Apple GPUs, current Chrome) and the app falls back to WebGL2
      const body = out.ambientPS.slice(out.ambientPS.lastIndexOf('addAmbient('));
      const call = body.indexOf('addAmbientSky(');
      const branch = body.indexOf('if (giOn');
      expect(call).toBeGreaterThan(0);
      expect(branch === -1 || call < branch).toBe(true);
      for (const n of ['reflectionCubePS', 'reflectionEnvHQPS', 'reflectionEnvPS']) expect(out[n]).toContain('vcsGiReflect(calcReflection(reflDir, gloss), reflDir)');
    }
  });
});
