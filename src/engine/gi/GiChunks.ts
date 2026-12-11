import { SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL, ShaderChunks, type GraphicsDevice } from 'playcanvas';

/**
 * Global StandardMaterial chunk overrides that apply the probe GI to every lit material:
 *
 * - `ambientPS`: the stock ambient (sky atlas, SH or constant) becomes `addAmbientSky`; the new
 *   `addAmbient` samples the probe volume at the fragment and returns
 *   `sky · visibility(n) + bounce(n)`.
 * - `reflectionEnvPS`, `reflectionEnvHQPS`, `reflectionCubePS`: the environment reflection is
 *   multiplied by the sky visibility in the reflection direction and the bounce light is added,
 *   so interiors no longer mirror the open sky.
 *
 * The stock chunks are patched by string replacement, so engine fixes inside them are kept; if a
 * patch target is missing (engine upgrade) the chunk is left stock and a warning is logged.
 * Uniforms (set by GlobalIllumination): giTex0..3 (RGBA16F volumes), giMin, giMax, giDims,
 * giParams (enabled, bounce intensity, normal bias, fade distance), giZ (slice offset, depth).
 */

const GLSL_PREFIX = `
#ifndef VCS_GI
#define VCS_GI
uniform highp sampler3D giTex0;
uniform highp sampler3D giTex1;
uniform highp sampler3D giTex2;
uniform highp sampler3D giTex3;
uniform vec3 giMin;
uniform vec3 giMax;
uniform vec3 giDims;
uniform vec4 giParams;
uniform vec2 giZ;
float giOn = 0.0;
float giW = 0.0;
vec4 giS0 = vec4(0.0);
vec4 giS1 = vec4(0.0);
vec4 giS2 = vec4(0.0);
vec4 giS3 = vec4(0.0);
void vcsGiSample(vec3 n) {
	giOn = giParams.x;
	if (giOn < 0.5) return;
	vec3 p = vPositionW + n * giParams.z;
	vec3 size = max(giMax - giMin, vec3(1e-4));
	vec3 g = (p - giMin) / size;
	vec3 outside = max(-g, g - 1.0) * size;
	giW = clamp(1.0 - max(max(outside.x, outside.y), outside.z) / max(giParams.w, 1e-3), 0.0, 1.0);
	vec3 t = clamp(g, 0.0, 1.0) * (giDims - 1.0) + 0.5;
	vec3 uvw = vec3(t.xy / giDims.xy, (t.z + giZ.x) / giZ.y);
	giS0 = textureLod(giTex0, uvw, 0.0);
	giS1 = textureLod(giTex1, uvw, 0.0);
	giS2 = textureLod(giTex2, uvw, 0.0);
	giS3 = textureLod(giTex3, uvw, 0.0);
}
vec3 vcsGiBounce(vec3 d) {
	return max(giS0.rgb + giS1.rgb * d.x + giS2.rgb * d.y + giS3.rgb * d.z, vec3(0.0)) * (giW * giParams.y);
}
float vcsGiVis(vec3 d) {
	return mix(1.0, clamp(giS0.a + giS1.a * d.x + giS2.a * d.y + giS3.a * d.z, 0.0, 1.0), giW);
}
vec3 vcsGiReflect(vec3 sky, vec3 dir) {
	if (giOn < 0.5) return sky;
	return sky * vcsGiVis(dir) + vcsGiBounce(dir);
}
#endif
`;

const WGSL_PREFIX = `
#ifndef VCS_GI
#define VCS_GI
var giTex0: texture_3d<f32>;
var giTex0Sampler: sampler;
var giTex1: texture_3d<f32>;
var giTex1Sampler: sampler;
var giTex2: texture_3d<f32>;
var giTex2Sampler: sampler;
var giTex3: texture_3d<f32>;
var giTex3Sampler: sampler;
uniform giMin: vec3f;
uniform giMax: vec3f;
uniform giDims: vec3f;
uniform giParams: vec4f;
uniform giZ: vec2f;
var<private> giOn: f32 = 0.0;
var<private> giW: f32 = 0.0;
var<private> giS0: vec4f = vec4f(0.0);
var<private> giS1: vec4f = vec4f(0.0);
var<private> giS2: vec4f = vec4f(0.0);
var<private> giS3: vec4f = vec4f(0.0);
fn vcsGiSample(n: vec3f) {
	giOn = uniform.giParams.x;
	if (giOn < 0.5) { return; }
	let p: vec3f = vPositionW + n * uniform.giParams.z;
	let size: vec3f = max(uniform.giMax - uniform.giMin, vec3f(1e-4));
	let g: vec3f = (p - uniform.giMin) / size;
	let outside: vec3f = max(-g, g - vec3f(1.0)) * size;
	giW = clamp(1.0 - max(max(outside.x, outside.y), outside.z) / max(uniform.giParams.w, 1e-3), 0.0, 1.0);
	let t: vec3f = clamp(g, vec3f(0.0), vec3f(1.0)) * (uniform.giDims - vec3f(1.0)) + vec3f(0.5);
	let uvw: vec3f = vec3f(t.xy / uniform.giDims.xy, (t.z + uniform.giZ.x) / uniform.giZ.y);
	giS0 = textureSampleLevel(giTex0, giTex0Sampler, uvw, 0.0);
	giS1 = textureSampleLevel(giTex1, giTex1Sampler, uvw, 0.0);
	giS2 = textureSampleLevel(giTex2, giTex2Sampler, uvw, 0.0);
	giS3 = textureSampleLevel(giTex3, giTex3Sampler, uvw, 0.0);
}
fn vcsGiBounce(d: vec3f) -> vec3f {
	return max(giS0.rgb + giS1.rgb * d.x + giS2.rgb * d.y + giS3.rgb * d.z, vec3f(0.0)) * (giW * uniform.giParams.y);
}
fn vcsGiVis(d: vec3f) -> f32 {
	return mix(1.0, clamp(giS0.a + giS1.a * d.x + giS2.a * d.y + giS3.a * d.z, 0.0, 1.0), giW);
}
fn vcsGiReflect(sky: vec3f, dir: vec3f) -> vec3f {
	if (giOn < 0.5) { return sky; }
	return sky * vcsGiVis(dir) + vcsGiBounce(dir);
}
#endif
`;

const GLSL_AMBIENT = `
void addAmbient(vec3 worldNormal) {
	vcsGiSample(worldNormal);
	vec3 before = dDiffuseLight;
	addAmbientSky(worldNormal);
	if (giOn >= 0.5) {
		vec3 sky = dDiffuseLight - before;
		dDiffuseLight = before + sky * vcsGiVis(worldNormal) + vcsGiBounce(worldNormal);
	}
}
`;

const WGSL_AMBIENT = `
fn addAmbient(worldNormal: vec3f) {
	vcsGiSample(worldNormal);
	// the sky is sampled unconditionally: WGSL only allows textureSample (implicit derivatives)
	// in uniform control flow, and giOn is a private variable, which the uniformity analysis
	// treats as non-uniform. A branch around it fails shader creation (Safari / Apple GPUs,
	// current Chrome), so only the GI blend below is conditional.
	let before: vec3f = dDiffuseLight;
	addAmbientSky(worldNormal);
	if (giOn >= 0.5) {
		let sky: vec3f = dDiffuseLight - before;
		dDiffuseLight = before + sky * vcsGiVis(worldNormal) + vcsGiBounce(worldNormal);
	}
}
`;

const REFLECTION_CHUNKS = ['reflectionEnvPS', 'reflectionEnvHQPS', 'reflectionCubePS'];
const REFLECT_CALL = 'calcReflection(reflDir, gloss),';

/** Patched chunk sources for one shading language, from the stock chunk map (exported for tests). */
export function patchChunks(stock: (name: string) => string | undefined, language: 'glsl' | 'wgsl'): Record<string, string> {
  const prefix = language === 'glsl' ? GLSL_PREFIX : WGSL_PREFIX;
  const out: Record<string, string> = {};
  const ambient = stock('ambientPS');
  const ambientDecl = language === 'glsl' ? 'void addAmbient(vec3 worldNormal)' : 'fn addAmbient(worldNormal: vec3f)';
  if (ambient?.includes(ambientDecl)) {
    out.ambientPS = prefix + ambient.replace(ambientDecl, ambientDecl.replace('addAmbient', 'addAmbientSky')) + (language === 'glsl' ? GLSL_AMBIENT : WGSL_AMBIENT);
  } else console.warn(`GI: ambientPS (${language}) not recognised; global illumination disabled for this language`);
  for (const name of REFLECTION_CHUNKS) {
    const src = stock(name);
    if (!src) continue;
    if (!src.includes(REFLECT_CALL)) {
      console.warn(`GI: ${name} (${language}) not recognised; reflections are not occluded`);
      continue;
    }
    out[name] = prefix + src.replace(REFLECT_CALL, `vcsGiReflect(${REFLECT_CALL.slice(0, -1)}, reflDir),`);
  }
  return out;
}

let installed: GraphicsDevice | null = null;

/** Install the overrides for every material on this device (call before materials compile). */
export function installGiChunks(device: GraphicsDevice): boolean {
  if (installed === device) return true;
  let ok = true;
  for (const lang of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL] as const) {
    const map = ShaderChunks.get(device, lang);
    const patched = patchChunks((n) => map.get(n), lang as 'glsl' | 'wgsl');
    if (!patched.ambientPS) ok = false;
    for (const [name, src] of Object.entries(patched)) map.set(name, src);
  }
  installed = device;
  return ok;
}
