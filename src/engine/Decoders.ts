import { basisInitialize, dracoInitialize, meshoptInitialize } from 'playcanvas';

/**
 * Compressed-asset decoders, served from `public/wasm` (copied from the PlayCanvas Engine
 * repository at the installed tag; see public/wasm/README.md):
 *
 * - Draco (`KHR_draco_mesh_compression`) geometry in glTF / GLB,
 * - Basis Universal transcoder for KTX2 / .basis textures, standalone or inside glTF
 *   (`KHR_texture_basisu`), transcoded to the GPU format the device supports,
 * - meshoptimizer (`EXT_meshopt_compression` / `KHR_meshopt_compression`).
 *
 * All three load lazily: no worker or wasm download happens until the first asset that needs it.
 */
let configured = false;

export function configureDecoders(base: string = import.meta.env.BASE_URL ?? '/') {
  if (configured) return;
  configured = true;
  const root = new URL(`${base.replace(/\/?$/, '/')}wasm/`, window.location.href).toString();
  const cores = navigator.hardwareConcurrency || 4;
  dracoInitialize({
    jsUrl: `${root}draco/draco.wasm.js`,
    wasmUrl: `${root}draco/draco.wasm.wasm`,
    numWorkers: cores >= 8 ? 2 : 1,
    lazyInit: true
  });
  basisInitialize({
    glueUrl: `${root}basis/basis.wasm.js`,
    wasmUrl: `${root}basis/basis.wasm.wasm`,
    numWorkers: cores >= 8 ? 2 : 1,
    lazyInit: true
  });
  meshoptInitialize({ url: `${root}meshopt/meshopt_decoder.mjs` });
}
