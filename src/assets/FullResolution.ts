/**
 * Full-resolution originals. Reducing a model's textures (environment import "Texture size",
 * Optimize Scene) replaces the stored file, so the original is kept first under its own key and
 * can be put back: "Restore full resolution" (Assets panel). Nothing is reduced unless the user
 * chooses it (environment import) or runs Optimize Scene.
 */
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Storage } from '@/project/Storage';
import type { AssetMeta } from '@/project/types';

export const ORIGINAL_TAG = 'original-kept';
export const originalKey = (assetId: string) => `orig:${assetId}`;

const reducedTag = (t: string) => /^tex≤\d+$/.test(t);

/** Is the asset's stored file a reduced copy with the original kept? */
export const hasOriginal = (a: Pick<AssetMeta, 'tags'>) => !!a.tags?.includes(ORIGINAL_TAG);

/** Is the stored file reduced (textures capped), whether or not the original was kept? */
export const isReduced = (a: Pick<AssetMeta, 'tags'>) => !!a.tags?.some(reducedTag);

/**
 * Replaces an asset's stored file with a reduced copy, keeping the original first (once: a second
 * reduction keeps the first original, never a reduced copy). The caller reloads the asset.
 */
export async function storeReduced(assetId: string, reduced: Uint8Array, cap: number, sizeAfter: number) {
  const meta = useEditor.getState().project.assets.find((a) => a.id === assetId);
  let kept = !!meta && hasOriginal(meta) && !!(await Storage.getBlob(originalKey(assetId)));
  // a file already reduced before originals were kept is not an original: don't label it as one
  if (!kept && !(meta && isReduced(meta))) {
    const orig = await Storage.getBlob(assetId);
    if (orig) {
      try {
        await Storage.putBlob(originalKey(assetId), orig);
        kept = true;
      } catch {
        // no room for a second copy: reduce anyway (as before), just without a way back
        kept = false;
      }
    }
  }
  await Storage.putBlob(assetId, new Blob([reduced as BlobPart], { type: 'model/gltf-binary' }));
  useEditor.getState().updateAsset(assetId, (m) => {
    m.size = sizeAfter;
    m.tags = [...new Set([...(m.tags ?? []).filter((t) => !reducedTag(t)), `tex≤${cap}`, ...(kept ? [ORIGINAL_TAG] : [])])];
  });
  return { kept };
}

/** Puts the kept original back (full-resolution textures); every object using it reloads. */
export async function restoreFullResolution(assetId: string): Promise<string> {
  const orig = await Storage.getBlob(originalKey(assetId));
  const st = useEditor.getState();
  if (!orig) {
    st.updateAsset(assetId, (m) => void (m.tags = (m.tags ?? []).filter((t) => t !== ORIGINAL_TAG)));
    throw new Error('The full-resolution original is not stored on this device (it was reduced before originals were kept, or storage was cleared). Import the model again to get it back.');
  }
  await Storage.putBlob(assetId, orig);
  await Storage.deleteBlob(originalKey(assetId));
  st.updateAsset(assetId, (m) => {
    m.size = orig.size;
    m.tags = (m.tags ?? []).filter((t) => t !== ORIGINAL_TAG && !reducedTag(t));
  });
  engine()?.reloadAsset(assetId);
  return 'Full-resolution textures restored.';
}

/** Deletes the kept original (frees storage; the reduced copy stays). */
export async function discardOriginal(assetId: string) {
  await Storage.deleteBlob(originalKey(assetId));
  useEditor.getState().updateAsset(assetId, (m) => void (m.tags = (m.tags ?? []).filter((t) => t !== ORIGINAL_TAG)));
}
