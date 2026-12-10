import { ADDRESS_CLAMP_TO_EDGE, Asset, BoundingBox, Color, Entity, FILTER_LINEAR, GAMMA_SRGB, Layer, PIXELFORMAT_RGBA8, RenderTarget, Texture, TONEMAP_ACES2, type AppBase, type GraphicsDevice, type RenderComponent } from 'playcanvas';

/** What the previewer reports about a model before it is placed (spec: dimensions, counts, files). */
export interface ModelPreviewInfo {
  triangles: number;
  meshes: number;
  materials: number;
  textures: number;
  /** Largest texture side in pixels (0 when untextured). */
  maxTextureSize: number;
  animations: string[];
  /** Bounding-box size in metres (x, y, z) and its minimum corner. */
  size: [number, number, number];
  min: [number, number, number];
}

interface ContainerLike {
  instantiateRenderEntity: () => Entity;
  animations?: Asset[];
  materials?: Asset[];
  textures?: Asset[];
}

/**
 * Reads a square RGBA8 render target back to the CPU and returns it scaled to `out` pixels as a
 * data URL. WebGL rows come back bottom-up, WebGPU rows top-down.
 */
export async function readTarget(device: GraphicsDevice, rt: RenderTarget, size: number, out: number, type: 'image/png' | 'image/jpeg', quality = 0.85): Promise<string> {
  const data = (await rt.colorBuffer.read(0, 0, size, size, { renderTarget: rt, immediate: true })) as Uint8Array;
  const flip = !device.isWebGPU;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const row = size * 4;
  for (let j = 0; j < size; j++) {
    const src = (flip ? size - 1 - j : j) * row;
    img.data.set(data.subarray(src, src + row), j * row);
  }
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  ctx.putImageData(img, 0, 0);
  const small = document.createElement('canvas');
  small.width = small.height = out;
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(canvas, 0, 0, out, out);
  return small.toDataURL(type, quality);
}

/**
 * Off-screen model previews (import previewer, asset thumbnails) rendered by the main engine: the
 * model goes on a private layer with its own key / fill lights, a dedicated camera draws only that
 * layer into a render target, and the pixels are read back into a PNG data URL. Nothing of it is
 * visible in the editor viewport or in renders.
 */
export class AssetPreview {
  private layer: Layer;
  private cam: Entity;
  private lights: Entity[] = [];
  private model: Entity | null = null;
  private asset: Asset | null = null;
  private rt: RenderTarget | null = null;
  private center = [0, 0, 0];
  private radius = 1;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private app: AppBase,
    private waitFrame: () => Promise<void>
  ) {
    this.layer = new Layer({ name: 'AssetPreview' });
    app.scene.layers.push(this.layer);
    this.cam = new Entity('asset-preview-cam');
    this.cam.addComponent('camera', { layers: [this.layer.id], clearColor: new Color(0.09, 0.1, 0.12, 1), fov: 30, priority: -200, toneMapping: TONEMAP_ACES2, gammaCorrection: GAMMA_SRGB });
    this.cam.enabled = false;
    app.root.addChild(this.cam);
    const light = (name: string, euler: [number, number, number], intensity: number, color: [number, number, number]) => {
      const e = new Entity(name);
      e.addComponent('light', { type: 'directional', layers: [this.layer.id], intensity, color: new Color(...color), castShadows: false });
      e.setEulerAngles(...euler);
      e.enabled = false;
      app.root.addChild(e);
      this.lights.push(e);
    };
    light('preview-key', [45, 35, 0], 2.2, [1, 0.97, 0.92]);
    light('preview-fill', [20, -140, 0], 0.8, [0.8, 0.88, 1]);
    light('preview-rim', [-30, 180, 0], 1.0, [1, 1, 1]);
  }

  /** Loads a GLB (blob URL) and frames it. Replaces any previous preview model. */
  open(url: string, fileName: string): Promise<ModelPreviewInfo> {
    return this.serial(async () => {
      this.unload();
      const asset = new Asset(`preview:${fileName}`, 'container', { url, filename: fileName });
      this.app.assets.add(asset);
      await new Promise<void>((resolve, reject) => {
        asset.once('load', () => resolve());
        asset.once('error', (e: unknown) => reject(new Error(String(e))));
        this.app.assets.load(asset);
      });
      this.asset = asset;
      const res = asset.resource as ContainerLike;
      const model = res.instantiateRenderEntity();
      this.app.root.addChild(model);
      let tris = 0;
      let meshes = 0;
      const box = new BoundingBox();
      let first = true;
      for (const r of model.findComponents('render') as RenderComponent[]) {
        r.layers = [this.layer.id];
        r.castShadows = false;
        for (const mi of r.meshInstances) {
          meshes++;
          tris += (mi.mesh?.primitive[0]?.count ?? 0) / 3;
          if (first) box.copy(mi.aabb);
          else box.add(mi.aabb);
          first = false;
        }
      }
      this.model = model;
      const c = box.center;
      const he = box.halfExtents;
      this.center = [c.x, c.y, c.z];
      this.radius = Math.max(0.01, he.length());
      let maxTex = 0;
      for (const t of res.textures ?? []) {
        const tex = t.resource as Texture | undefined;
        if (tex) maxTex = Math.max(maxTex, tex.width, tex.height);
      }
      return {
        triangles: Math.round(tris),
        meshes,
        materials: res.materials?.length ?? 0,
        textures: res.textures?.length ?? 0,
        maxTextureSize: maxTex,
        animations: (res.animations ?? []).map((a) => a.name),
        size: [he.x * 2, he.y * 2, he.z * 2],
        min: [c.x - he.x, c.y - he.y, c.z - he.z]
      };
    });
  }

  /** Renders the open model from yaw / pitch (degrees) into a PNG data URL of size × size. */
  render(yaw = 35, pitch = 20, out = 320): Promise<string> {
    return this.serial(async () => {
      if (!this.model) throw new Error('No model open');
      const device = this.app.graphicsDevice;
      // rendered at twice the size without MSAA (read-back friendly), then scaled down smoothly
      const size = Math.min(device.maxTextureSize || 2048, out * 2);
      if (!this.rt || this.rt.width !== size) {
        this.rt?.destroyTextureBuffers();
        this.rt?.destroy();
        const color = new Texture(device, { name: 'asset-preview', width: size, height: size, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE });
        this.rt = new RenderTarget({ name: 'asset-preview', colorBuffer: color, depth: true, samples: 1 });
      }
      const cam = this.cam.camera!;
      cam.renderTarget = this.rt;
      const fov = (cam.fov * Math.PI) / 180;
      const dist = (this.radius / Math.sin(fov / 2)) * 1.05;
      const y = (yaw * Math.PI) / 180;
      const p = (pitch * Math.PI) / 180;
      const [cx, cy, cz] = this.center;
      this.cam.setPosition(cx + Math.sin(y) * Math.cos(p) * dist, cy + Math.sin(p) * dist, cz + Math.cos(y) * Math.cos(p) * dist);
      this.cam.lookAt(cx, cy, cz);
      cam.nearClip = Math.max(0.001, dist - this.radius * 1.5);
      cam.farClip = dist + this.radius * 2;
      this.cam.enabled = true;
      for (const l of this.lights) l.enabled = true;
      this.app.renderNextFrame = true;
      try {
        await this.waitFrame();
        return await readTarget(device, this.rt, size, out, 'image/png');
      } finally {
        this.cam.enabled = false;
        for (const l of this.lights) l.enabled = false;
      }
    });
  }

  /** Small JPEG thumbnail for the asset library. */
  async thumbnail(): Promise<string> {
    const png = await this.render(35, 20, 128);
    const img = new Image();
    img.src = png;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/jpeg', 0.8);
  }

  close() {
    void this.serial(async () => this.unload());
  }

  destroy() {
    this.unload();
    this.cam.destroy();
    for (const l of this.lights) l.destroy();
    this.rt?.destroyTextureBuffers();
    this.rt?.destroy();
    this.app.scene.layers.remove(this.layer);
  }

  private unload() {
    this.model?.destroy();
    this.model = null;
    if (this.asset) {
      this.app.assets.remove(this.asset);
      this.asset.unload();
      this.asset = null;
    }
  }

  /** One preview operation at a time (open / render share the model and camera). */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
