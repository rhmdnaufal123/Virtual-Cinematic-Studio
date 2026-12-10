# WebAssembly modules

Precompiled WebAssembly modules (decoders for compressed glTF / texture assets, and the physics engine), configured in
`src/engine/Decoders.ts` and `src/engine/Physics.ts`. They are copied unmodified from the PlayCanvas Engine repository,
`examples/assets/wasm/`, at tag **v2.24.4** (commit `eac1b5db64e563c0d60cc756e2d1ab993d5d2769`),
the same version as the `playcanvas` npm dependency. Update them together with the engine.

| Folder | Decodes | Upstream | Licence |
|---|---|---|---|
| `draco/` (`draco.wasm.js`, `draco.wasm.wasm`) | `KHR_draco_mesh_compression` geometry | [google/draco](https://github.com/google/draco) | Apache-2.0 ([text](LICENSE-Apache-2.0.txt)) |
| `basis/` (`basis.wasm.js`, `basis.wasm.wasm`) | KTX2 / `.basis` textures, `KHR_texture_basisu` | [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal) | Apache-2.0 ([text](LICENSE-Apache-2.0.txt)) |
| `ammo/` (`ammo.wasm.js`, `ammo.wasm.wasm`) | Rigid-body physics for *Simulate physics* (`src/engine/Physics.ts`) | [kripken/ammo.js](https://github.com/kripken/ammo.js) (Bullet) — commit c8779e6, see the engine's wasm README | zlib (notice in the file header) |
| `meshopt/` (`meshopt_decoder.mjs`) | `EXT_meshopt_compression`, `KHR_meshopt_compression` | [zeux/meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3 | MIT (notice in the file header) |

The asm.js fallbacks (`draco.js`, `basis.js`) are not shipped: every browser this app supports
(WebGPU or WebGL 2) runs WebAssembly.
