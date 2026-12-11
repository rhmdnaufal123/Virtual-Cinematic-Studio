import { Asset, type AppBase, type Entity, type Material, type Texture } from 'playcanvas';

/**
 * GPU resource ownership for project assets.
 *
 * A glTF/GLB container (meshes, vertex / index buffers, textures, materials) is loaded once per
 * project asset and shared by every object that shows it: views `acquire` it and `release` it
 * when they are destroyed or switch to another asset. When the last user releases it the
 * container is unloaded (PlayCanvas destroys its meshes, textures and materials) after a short
 * grace period, so undo / redo, scene switches and re-imports reuse it instead of reloading.
 *
 * Before this existed every model view created its own container asset and never unloaded it:
 * deleting a model, switching scenes or re-importing left all its GPU buffers and textures
 * allocated (≈ 45 buffers and a texture per import in the soak test), which is what made the
 * frame rate sink over a long session on iPad.
 */

export interface ContainerLike {
  instantiateRenderEntity: () => Entity;
  animations?: Asset[];
  textures?: Asset[];
  materials?: Asset[];
  renders?: Asset[];
}

interface Entry {
  asset: Asset | null;
  promise: Promise<Asset>;
  refs: number;
  /** pending unload (grace period) */
  timer: ReturnType<typeof setTimeout> | null;
  bytes: number;
}

export interface ResourceStats {
  containers: number;
  containerRefs: number;
  /** containers loaded with no user, waiting for their grace period */
  idleContainers: number;
}

/** Unload grace period: long enough for undo / redo and quick scene switches. */
const GRACE_MS = 4000;

/** Longest a container may take to load (download from storage, decode, GPU upload). */
export const LOAD_TIMEOUT_MS = 120000;

export class ContainerCache {
  private entries = new Map<string, Entry>();
  constructor(
    private app: AppBase,
    private resolve: (id: string) => Promise<{ url: string; fileName: string } | null>,
    private graceMs = GRACE_MS
  ) {}

  /** Loads (or reuses) the container for a project asset and counts one more user. */
  acquire(assetId: string): Promise<{ asset: Asset; resource: ContainerLike }> {
    let e = this.entries.get(assetId);
    if (!e) {
      const entry: Entry = { asset: null, refs: 0, timer: null, bytes: 0, promise: null as unknown as Promise<Asset> };
      entry.promise = (async () => {
        const res = await this.resolve(assetId);
        if (!res) throw new Error('Asset not found in project storage');
        const asset = new Asset(res.fileName, 'container', { url: res.url, filename: res.fileName });
        this.app.assets.add(asset);
        try {
          await new Promise<void>((ok, fail) => {
            // a decoder that never answers (Draco / Basis worker failing to start) must not
            // leave the model loading forever
            const timer = setTimeout(() => fail(new Error(`loading took longer than ${Math.round(LOAD_TIMEOUT_MS / 1000)} s (textures or mesh decoding did not finish)`)), LOAD_TIMEOUT_MS);
            asset.once('load', () => {
              clearTimeout(timer);
              ok();
            });
            asset.once('error', (err: unknown) => {
              clearTimeout(timer);
              fail(new Error(String((err as Error)?.message ?? err)));
            });
            this.app.assets.load(asset);
          });
        } catch (err) {
          // nothing half-loaded stays registered
          this.app.assets.remove(asset);
          asset.unload();
          throw err;
        }
        entry.asset = asset;
        return asset;
      })();
      entry.promise.catch(() => {
        // a failed load is not cached: the next acquire tries again
        if (this.entries.get(assetId) === entry) this.entries.delete(assetId);
      });
      this.entries.set(assetId, entry);
      e = entry;
    }
    e.refs++;
    if (e.timer) {
      clearTimeout(e.timer);
      e.timer = null;
    }
    return e.promise.then((asset) => ({ asset, resource: asset.resource as ContainerLike }));
  }

  /** One user fewer; the container is unloaded once nobody has used it for the grace period. */
  release(assetId: string) {
    const e = this.entries.get(assetId);
    if (!e) return;
    e.refs = Math.max(0, e.refs - 1);
    if (e.refs > 0 || e.timer) return;
    e.timer = setTimeout(() => {
      e.timer = null;
      if (e.refs === 0) this.unload(assetId);
    }, this.graceMs);
  }

  private unload(assetId: string) {
    const e = this.entries.get(assetId);
    if (!e) return;
    this.entries.delete(assetId);
    if (e.timer) clearTimeout(e.timer);
    const drop = (a: Asset) => {
      this.app.assets.remove(a);
      a.unload(); // GlbContainerResource.destroy: renders (meshes), materials, textures, animations
    };
    if (e.asset) drop(e.asset);
    else e.promise.then(drop, () => undefined); // still loading: drop it when it arrives
  }

  /** Unloads every container nobody uses right now (Clear Unused Assets). Returns how many. */
  purgeUnused(): number {
    let n = 0;
    for (const [id, e] of [...this.entries]) {
      if (e.refs === 0) {
        this.unload(id);
        n++;
      }
    }
    return n;
  }

  /** Unloads one asset's container regardless of grace (the asset was deleted from the project). */
  forget(assetId: string) {
    const e = this.entries.get(assetId);
    if (e && e.refs === 0) this.unload(assetId);
  }

  stats(): ResourceStats {
    let refs = 0;
    let idle = 0;
    for (const e of this.entries.values()) {
      refs += e.refs;
      if (e.refs === 0) idle++;
    }
    return { containers: this.entries.size, containerRefs: refs, idleContainers: idle };
  }

  destroy() {
    for (const id of [...this.entries.keys()]) this.unload(id);
  }
}

/** Destroys the material clones a view made (material overrides) and empties the cache. */
export function destroyClones(cache: Map<unknown, Material>) {
  for (const m of cache.values()) m.destroy();
  cache.clear();
}

/** Destroys textures, skipping any still referenced elsewhere (the caller passes what it owns). */
export function destroyTextures(list: Iterable<Texture | null | undefined>) {
  for (const t of list) t?.destroy();
}
