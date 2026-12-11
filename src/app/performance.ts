import { useEditor } from "./store";
import { engine } from "./engineRef";
import { Storage } from "@/project/Storage";
import { reduceGlbTextures } from "@/assets/GlbOptimizer";
import { formatBytes } from "@/assets/SketchfabCatalog";
import { deviceClass, recommendedPreset } from "@/engine/Engine";
import { QUALITY_PRESETS } from "@/engine/CineView";

/** Largest texture side kept on this kind of device (GPU memory on iPad / phones is shared). */
export function deviceTextureCap(): number {
  const c = deviceClass();
  return c === "phone" ? 1024 : c === "tablet" ? 2048 : 4096;
}

/**
 * Optimize Scene: every imported model in the current scene gets its textures reduced to the
 * device cap (the stored file is replaced, every object using it reloads), then GPU copies the
 * scene doesn't use are released. Returns a summary for a toast.
 */
export async function optimizeScene(
  onProgress?: (label: string) => void,
): Promise<string> {
  const st = useEditor.getState();
  const e = engine();
  const scene = st.scene();
  const cap = deviceTextureCap();
  const ids = new Set<string>();
  for (const o of Object.values(scene.objects))
    if (o.kind === "model") ids.add(o.data.assetId);
  let resized = 0;
  let models = 0;
  let before = 0;
  let after = 0;
  for (const id of ids) {
    const meta = useEditor.getState().project.assets.find((a) => a.id === id);
    if (!meta || meta.type !== "model") continue;
    const blob = await Storage.getBlob(id);
    if (!blob) continue;
    onProgress?.(`Checking ${meta.name}…`);
    try {
      const rep = await reduceGlbTextures(
        new Uint8Array(await blob.arrayBuffer()),
        cap,
      );
      if (!rep.resized) continue;
      await Storage.putBlob(
        id,
        new Blob([rep.bytes as BlobPart], { type: "model/gltf-binary" }),
      );
      useEditor.getState().updateAsset(id, (m) => {
        m.size = rep.sizeAfter;
        m.tags = [...new Set([...(m.tags ?? []), `tex≤${cap}`])];
      });
      e?.reloadAsset(id);
      resized += rep.resized;
      models++;
      before += rep.sizeBefore;
      after += rep.sizeAfter;
    } catch (err) {
      console.warn("optimize", meta.name, err);
    }
  }
  const freed = e?.clearUnused() ?? { containers: 0, textures: 0 };
  const parts = [
    models
      ? `${resized} texture(s) in ${models} model(s) reduced to ≤ ${cap}px (${formatBytes(before)} → ${formatBytes(after)})`
      : `no model textures above ${cap}px`,
  ];
  if (freed.containers || freed.textures)
    parts.push(
      `${freed.containers} unused model(s) and ${freed.textures} texture(s) released from GPU memory`,
    );
  return `Optimize scene: ${parts.join("; ")}.`;
}

/** Restore Graphics Settings: the recommended preset for this device, adaptive level reset. */
export function restoreGraphics() {
  const e = engine();
  if (!e) return;
  const p = recommendedPreset();
  e.setQuality({ preset: p, ...QUALITY_PRESETS[p] });
  e.resetAdaptive();
}
