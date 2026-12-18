import { ADDRESS_CLAMP_TO_EDGE, BoundingBox, Color, Entity, FILTER_LINEAR, GAMMA_SRGB, Layer, PIXELFORMAT_RGBA8, RenderTarget, Texture, TONEMAP_ACES2, type AppBase, type LightComponent, type RenderComponent } from 'playcanvas';
import { createView, entityBounds, LightView, CharacterView, type ObjectView, type ViewContext } from './ObjectViews';
import { readTarget } from './AssetPreview';
import { newCharacter, newLight, newProp } from '@/project/Builders';
import { getFixture } from '@/lighting/Fixtures';
import { LUX_PER_UNIT } from '@/camera/Optics';
import type { LightData, SceneObject } from '@/project/types';

export type ThumbKind = 'prop' | 'character' | 'light';

/** Bump when the look of thumbnails or of the procedural models changes (invalidates caches). */
export const THUMB_VERSION = 4;

/**
 * Rendered 3D thumbnails for library items (props, characters, light fixtures). Each item is
 * built with the same view classes the scene uses (so the thumbnail is what gets placed), on a
 * private layer with its own studio floor, key / fill / rim lights and camera, in a 3/4 view.
 * Light fixtures are shown switched on: their real light components light the floor, glowing
 * faces and LED pixels (with their effect at a fixed moment) are visible. Nothing appears in
 * the editor viewport or in renders. One item at a time.
 */
export class ThumbnailRenderer {
  private layer: Layer;
  private cam: Entity;
  private lights: Entity[] = [];
  private stage: Entity;
  private floor: Entity;
  private rt: RenderTarget | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private app: AppBase,
    private ctx: () => ViewContext,
    private waitFrame: () => Promise<void>
  ) {
    this.layer = new Layer({ name: 'Thumbnails' });
    app.scene.layers.push(this.layer);
    this.cam = new Entity('thumb-cam');
    this.cam.addComponent('camera', { layers: [this.layer.id], clearColor: new Color(0.16, 0.17, 0.19, 1), fov: 28, priority: -210, toneMapping: TONEMAP_ACES2, gammaCorrection: GAMMA_SRGB });
    this.cam.enabled = false;
    app.root.addChild(this.cam);
    // far below the set so nothing of it is near the scene's picking / snapping volumes
    this.stage = new Entity('thumb-stage');
    this.stage.setPosition(0, -5000, 0);
    this.stage.enabled = false;
    app.root.addChild(this.stage);
    const kit = ctx().kit;
    this.floor = kit.part(this.stage, 'cylinder', { pos: [0, -0.005, 0], size: [1, 0.01, 1], mat: kit.mat({ color: '#5c6068', roughness: 0.85 }), shadows: false });
    this.floor.render!.layers = [this.layer.id];
    const light = (name: string, euler: [number, number, number], color: [number, number, number]) => {
      const e = new Entity(name);
      e.addComponent('light', { type: 'directional', layers: [this.layer.id], intensity: 1, color: new Color(...color), castShadows: false });
      e.setEulerAngles(...euler);
      this.stage.addChild(e);
      this.lights.push(e);
    };
    light('thumb-key', [45, 35, 0], [1, 0.97, 0.92]);
    light('thumb-fill', [25, -130, 0], [0.8, 0.88, 1]);
    light('thumb-rim', [-35, 180, 0], [1, 1, 1]);
  }

  /** Renders one library item to a JPEG data URL of `size` × `size` pixels. */
  render(kind: ThumbKind, id: string, size = 192): Promise<string> {
    return this.serial(async () => {
      const obj = this.build(kind, id);
      // enabled while the item is built and measured (bounds skip disabled entities)
      this.stage.enabled = true;
      const view = createView(this.ctx(), obj);
      this.stage.addChild(view.root);
      try {
        view.init();
        return await this.shoot(kind, view, size);
      } finally {
        view.destroy();
        this.stage.enabled = false;
      }
    });
  }

  private build(kind: ThumbKind, id: string): SceneObject {
    if (kind === 'prop') return newProp(id, [0, 0, 0], 0);
    if (kind === 'character') return newCharacter(id, [0, 0, 0], 0);
    const f = getFixture(id);
    // face the camera (which sits on the +Z side), tilted down so the beam reaches the floor;
    // lamps keep their natural mounting (pendant / ceiling lamp hang facing down)
    const lamp = f.mount && f.mount.pitch !== undefined && ['pendant', 'ceiling-lamp'].includes(f.model);
    const o = newLight(id, [0, 0, 0], [0, 0, 1]);
    o.transform.rotation = lamp ? [f.mount!.pitch!, 0, 0] : f.lightType === 'directional' ? [-40, 180, 0] : [f.category === 'studio' ? -28 : -12, 180, 0];
    return o;
  }

  private async shoot(kind: ThumbKind, view: ObjectView, out: number): Promise<string> {
    const device = this.app.graphicsDevice;
    for (const r of view.root.findComponents('render') as RenderComponent[]) {
      r.layers = [this.layer.id];
      r.castShadows = false;
    }
    const lightComps = view.root.findComponents('light') as LightComponent[];
    for (const l of lightComps) l.layers = [this.layer.id];
    if (view instanceof CharacterView) view.tick({ time: 0.6, now: 0.6, timelineDriven: false, dt: 1 / 30, lookup: () => undefined });
    // frame the item, put the floor under it
    const box = entityBounds(view.root, new BoundingBox()) ?? new BoundingBox();
    const c = box.center.clone();
    const he = box.halfExtents;
    const radius = Math.max(0.05, he.length());
    const isLight = view instanceof LightView;
    // lights float above the floor so their beam / wash shows; free-standing lamps stand on it
    const standing = isLight && (['table-lamp', 'floor-lamp', 'floor-bar', 'accent', 'moving-beam', 'moving-spot', 'moving-wash', 'moving-bar', 'par-can', 'strobe', 'blinder', 'batten'] as string[]).includes(getFixture((view.obj.data as LightData).fixtureId).model);
    const hanging = isLight && !standing;
    const floorY = box.getMin().y - (hanging ? Math.max(0.25, radius * 0.7) : 0);
    this.floor.setPosition(c.x, floorY - 0.005, c.z);
    this.floor.setLocalScale(radius * 14, 0.01, radius * 14);
    if (isLight) {
      // shown switched on: scale the output so the floor reads (shape and colour, not level)
      const v = view as LightView;
      const d = v.data;
      const h = Math.max(0.3, c.y - floorY);
      const want = (d.type === 'directional' ? 2.5 : 3.5) * LUX_PER_UNIT * (d.type === 'directional' ? 1 : h * h);
      v.obj = { ...v.obj, data: { ...d, output: d.type === 'directional' ? 2.5 * LUX_PER_UNIT : want, range: Math.max(d.range, h * 6), dimmer: 1 } } as SceneObject;
      v.setDisplayExposure(1);
      v.applyLight();
      v.tickFx(0.37, 0.7);
    }
    // studio lights: soft for lights (their own glow and wash carry the image), brighter otherwise
    const k = isLight ? 0.45 : 1.8;
    this.lights.forEach((l, i) => (l.light!.intensity = k * [1, 0.4, 0.55][i]));
    const size = Math.min(device.maxTextureSize || 2048, out * 2);
    if (!this.rt || this.rt.width !== size) {
      this.rt?.destroyTextureBuffers();
      this.rt?.destroy();
      const color = new Texture(device, { name: 'thumb', width: size, height: size, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE });
      this.rt = new RenderTarget({ name: 'thumb', colorBuffer: color, depth: true, samples: 1 });
    }
    const cam = this.cam.camera!;
    cam.renderTarget = this.rt;
    // 3/4 view from the front-right, slightly above; characters and props face +Z
    const yaw = (35 * Math.PI) / 180;
    const pitch = ((kind === 'character' ? 12 : 22) * Math.PI) / 180;
    const fov = (cam.fov * Math.PI) / 180;
    const dist = (radius / Math.sin(fov / 2)) * 1.02;
    this.cam.setPosition(c.x + Math.sin(yaw) * Math.cos(pitch) * dist, c.y + Math.sin(pitch) * dist, c.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    this.cam.lookAt(c);
    cam.nearClip = Math.max(0.001, dist - radius * 3);
    cam.farClip = dist + radius * 20;
    this.cam.enabled = true;
    this.app.renderNextFrame = true;
    try {
      await this.waitFrame();
      return await readTarget(device, this.rt, size, out, 'image/jpeg', 0.82);
    } finally {
      this.cam.enabled = false;
    }
  }

  destroy() {
    this.cam.destroy();
    this.stage.destroy();
    this.rt?.destroyTextureBuffers();
    this.rt?.destroy();
    this.app.scene.layers.remove(this.layer);
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
