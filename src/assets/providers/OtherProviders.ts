import { unzipSync } from "fflate";
import { useEditor } from "@/app/store";
import { defaultMaterial } from "@/project/defaults";
import type { AssetLicense, AssetMeta } from "@/project/types";
import { Storage } from "@/project/Storage";
import { gltfStats, packGltf, parseGlb, type GltfJson } from "../GlbWriter";
import { placeAsset, storeAsset } from "../Importer";
import { backendHealth, fetchBytes, fetchJson } from "./net";
import { SketchfabAccount } from "./SketchfabAccount";
import {
  DEFAULT_SF_FILTERS,
  modelDetails,
  sketchfabSearchUrl,
  type SfFilters,
  type SfModel,
} from "../SketchfabCatalog";
import {
  NO_FILTERS,
  type AssetProvider,
  type DownloadResult,
  type ProviderItem,
} from "./types";

// ───────────────────────────── Sketchfab ─────────────────────────────
/**
 * Sketchfab Data API v3. Search is public (CORS-enabled). Downloading needs the user's own
 * Sketchfab account (personal API token), connected in the Online panel and kept either encrypted
 * with their cloud account or on this device — see SketchfabAccount.ts. The app has no token of
 * its own. Only models the author marked downloadable are listed; each keeps its licence.
 */
const CC: Record<
  string,
  { url: string; attribution: boolean; commercial: boolean }
> = {
  "CC Attribution": {
    url: "https://creativecommons.org/licenses/by/4.0/",
    attribution: true,
    commercial: true,
  },
  "CC Attribution-ShareAlike": {
    url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution: true,
    commercial: true,
  },
  "CC Attribution-NoDerivs": {
    url: "https://creativecommons.org/licenses/by-nd/4.0/",
    attribution: true,
    commercial: true,
  },
  "CC Attribution-NonCommercial": {
    url: "https://creativecommons.org/licenses/by-nc/4.0/",
    attribution: true,
    commercial: false,
  },
  "CC Attribution-NonCommercial-ShareAlike": {
    url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
    attribution: true,
    commercial: false,
  },
  "CC Attribution-NonCommercial-NoDerivs": {
    url: "https://creativecommons.org/licenses/by-nc-nd/4.0/",
    attribution: true,
    commercial: false,
  },
  CC0: {
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
    attribution: false,
    commercial: true,
  },
  "CC0 Public Domain": {
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
    attribution: false,
    commercial: true,
  },
  "Free Standard": {
    url: "https://sketchfab.com/licenses",
    attribution: false,
    commercial: true,
  },
};

export function sfLicense(m: SfModel): AssetLicense {
  const label = m.license?.label ?? "See model page";
  const c = CC[label];
  return {
    name: label,
    url: c?.url ?? "https://sketchfab.com/licenses",
    attributionRequired: c?.attribution ?? true,
    commercialUse: c ? c.commercial : null,
    author: m.user?.displayName ?? m.user?.username ?? null,
    sourceUrl: m.viewerUrl,
  };
}

/** One Sketchfab API page; rate limits (429) become a readable error with the wait time. */
export class SketchfabRateLimit extends Error {
  constructor(public retryAfter: number) {
    super(
      `Sketchfab is limiting requests right now — wait about ${retryAfter} s and try again.`,
    );
    this.name = "SketchfabRateLimit";
  }
}

export async function sketchfabPage(
  url: string,
  signal?: AbortSignal,
): Promise<{ results: SfModel[]; next: string | null }> {
  const r = await fetch(url, { signal });
  if (r.status === 429)
    throw new SketchfabRateLimit(
      Math.max(5, Math.min(600, Number(r.headers.get("retry-after")) || 30)),
    );
  if (!r.ok)
    throw new Error(`Sketchfab search failed (${r.status} ${r.statusText}).`);
  return (await r.json()) as { results: SfModel[]; next: string | null };
}

/** Public model details (licence with full name, embed URL, counts) for one uid. */
export async function sketchfabModel(
  uid: string,
  signal?: AbortSignal,
): Promise<SfModel> {
  const r = await fetch(
    `https://api.sketchfab.com/v3/models/${encodeURIComponent(uid)}`,
    { signal },
  );
  if (r.status === 429)
    throw new SketchfabRateLimit(
      Math.max(5, Math.min(600, Number(r.headers.get("retry-after")) || 30)),
    );
  if (r.status === 404)
    throw new Error(
      "This model is no longer on Sketchfab (removed or made private).",
    );
  if (!r.ok)
    throw new Error(`Sketchfab request failed (${r.status} ${r.statusText}).`);
  return (await r.json()) as SfModel;
}

export function sketchfabItem(m: SfModel, canDownload: boolean): ProviderItem {
  const thumbs = [...(m.thumbnails?.images ?? [])].sort(
    (a, b) => a.width - b.width,
  );
  const d = modelDetails(m);
  return {
    id: m.uid,
    name: m.name,
    kind: "model",
    thumbnail:
      thumbs.find((t) => t.width >= 200)?.url ?? thumbs.at(-1)?.url ?? null,
    author: m.user?.displayName ?? m.user?.username ?? null,
    license: sfLicense(m),
    sourceUrl: m.viewerUrl,
    info: `${(d.faces ?? 0).toLocaleString()} faces${d.sizeBytes ? ` · ${(d.sizeBytes / 1048576).toFixed(d.sizeBytes < 10485760 ? 1 : 0)} MB` : ""}${m.animationCount ? ` · ${m.animationCount} anim` : ""}`,
    downloadable: canDownload && d.downloadableOnSite,
    raw: m,
  };
}

function finishSketchfab(
  meta: AssetMeta,
  item: ProviderItem,
  asEnvironment: boolean | undefined,
  reused = false,
): DownloadResult {
  const credit = `${item.license.name}${item.license.attributionRequired ? " (credit the author)" : ""}`;
  if (asEnvironment) {
    useEditor.getState().setEnvImport({ assetId: meta.id });
    return {
      assetIds: [meta.id],
      type: "model",
      message: `${item.name} ${reused ? "is already in the project" : "downloaded"} — set it up as an environment. ${credit}`,
    };
  }
  placeAsset(meta);
  return {
    assetIds: [meta.id],
    type: "model",
    message: `${item.name} placed${reused ? " (already downloaded)" : ""} — ${credit}`,
  };
}

export const Sketchfab: AssetProvider = {
  id: "sketchfab",
  name: "Sketchfab",
  homepage: "https://sketchfab.com",
  kinds: ["model"],
  credit:
    "Models by their Sketchfab authors under the licence shown on each item. Attribution is saved with the asset and exported in CREDITS.txt.",
  access: "direct",
  filters: true,
  async search(query, _kind, cursor, signal, filters = NO_FILTERS) {
    const f: SfFilters = {
      ...DEFAULT_SF_FILTERS,
      license: filters.license,
      motion: filters.motion,
      poly: filters.poly,
    };
    const d = await sketchfabPage(
      cursor ?? sketchfabSearchUrl(query, f),
      signal,
    );
    const canDl = (await SketchfabAccount.route()).via !== "none";
    // the API takes one licence at a time, so "commercial use" drops NC licences from each page
    const results =
      filters.license === "commercial"
        ? d.results.filter((m) => sfLicense(m).commercialUse === true)
        : d.results;
    return { items: results.map((m) => sketchfabItem(m, canDl)), next: d.next };
  },
  async download(item, opts) {
    // already downloaded into this project (and still stored): use that copy, no second download
    const have = useEditor
      .getState()
      .project.assets.find(
        (a) =>
          a.provider === "sketchfab" &&
          a.providerAssetId === item.id &&
          a.type === "model",
      );
    if (have && (await Storage.getBlob(have.id)))
      return finishSketchfab(have, item, opts.asEnvironment, true);
    let bytes = await SketchfabAccount.download(
      item.id,
      opts.onProgress,
      opts.signal,
    );
    // models without a GLB come as a glTF ZIP (scene.gltf + buffers + textures): pack it into one GLB
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      opts.onProgress?.(1, "Packing glTF");
      const files = unzipSync(bytes);
      const names = Object.keys(files);
      const gltfName = names.find((n) => /\.gltf$/i.test(n));
      if (!gltfName)
        throw new Error("The Sketchfab archive has no .gltf file.");
      const dir = gltfName.includes("/")
        ? gltfName.slice(0, gltfName.lastIndexOf("/") + 1)
        : "";
      const json = JSON.parse(
        new TextDecoder().decode(files[gltfName]),
      ) as GltfJson;
      const { glb, missing } = await packGltf(
        json,
        async (uri) => files[dir + uri] ?? files[uri] ?? null,
      );
      if (missing.length)
        console.warn("Sketchfab glTF: missing files", missing);
      bytes = glb;
    }
    const info = parseGlb(bytes);
    const meta = await storeAsset({
      name: item.name,
      type: "model",
      fileName: `${item.id}.glb`,
      data: new Blob([bytes as BlobPart], { type: "model/gltf-binary" }),
      license: item.license,
      provider: "sketchfab",
      providerAssetId: item.id,
      thumbnail: item.thumbnail,
      stats: gltfStats(info.json),
      tags: ["sketchfab"],
    });
    return finishSketchfab(meta, item, opts.asEnvironment);
  },
};

// ───────────────────────────── ambientCG ─────────────────────────────
/** ambientCG (CC0 PBR materials). Its API has no CORS headers, so requests go through the backend proxy. */
interface AcgAsset {
  assetId: string;
  displayName: string;
  shortLink: string;
  previewImage?: Record<string, string>;
  downloadFolders?: {
    default?: {
      downloadFiletypeCategories?: {
        zip?: {
          downloads: Array<{
            fileName: string;
            attribute: string;
            size: number;
          }>;
        };
      };
    };
  };
}

export const AmbientCG: AssetProvider = {
  id: "ambientcg",
  name: "ambientCG",
  homepage: "https://ambientcg.com",
  kinds: ["texture"],
  credit: "Materials from ambientCG.com, licensed under CC0 1.0.",
  access: "backend",
  async search(query, _kind, cursor, signal) {
    const health = await backendHealth();
    if (!health?.providers.ambientcg?.enabled)
      throw new Error(
        "ambientCG needs the companion backend (its API does not allow direct browser requests). Start it with `npm run server`.",
      );
    const offset = cursor ? Number(cursor) : 0;
    const d = await fetchJson<{
      foundAssets: AcgAsset[];
      numberOfResults: number;
    }>(
      `/api/providers/ambientcg/search?q=${encodeURIComponent(query)}&offset=${offset}`,
      signal,
    );
    return {
      items: d.foundAssets.map((a) => ({
        id: a.assetId,
        name: a.displayName,
        kind: "texture" as const,
        thumbnail: a.previewImage?.["256-PNG"] ?? null,
        author: "ambientCG",
        license: {
          name: "CC0 1.0",
          url: "https://docs.ambientcg.com/license/",
          attributionRequired: false,
          commercialUse: true,
          author: "ambientCG (Lennart Demes)",
          sourceUrl: a.shortLink,
        },
        sourceUrl: a.shortLink,
        downloadable: true,
        raw: a,
      })),
      next: offset + 24 < d.numberOfResults ? String(offset + 24) : null,
      total: d.numberOfResults,
    };
  },
  async download(item, opts) {
    const a = item.raw as AcgAsset;
    const dls =
      a.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads ??
      [];
    const want = `${opts.resolution.toUpperCase()}-JPG`;
    const dl =
      dls.find((d) => d.attribute === want) ??
      dls.find((d) => d.attribute.endsWith("-JPG")) ??
      dls[0];
    if (!dl) throw new Error("No downloadable ZIP for this material.");
    const zip = await fetchBytes(
      `/api/providers/ambientcg/download?file=${encodeURIComponent(dl.fileName)}`,
      (l, t) =>
        opts.onProgress?.(
          t ? l / t : l / dl.size,
          `Downloading ${dl.attribute}`,
        ),
      opts.signal,
    );
    const files = unzipSync(zip);
    const slots: Array<
      [RegExp, keyof ReturnType<typeof defaultMaterial>["maps"]]
    > = [
      [/_Color\.(jpg|png)$/i, "baseColor"],
      [/_NormalGL\.(jpg|png)$/i, "normal"],
      [/_Roughness\.(jpg|png)$/i, "roughness"],
      [/_Metalness\.(jpg|png)$/i, "metalness"],
      [/_AmbientOcclusion\.(jpg|png)$/i, "ao"],
      [/_Displacement\.(jpg|png)$/i, "height"],
      [/_Opacity\.(jpg|png)$/i, "opacity"],
      [/_Emission\.(jpg|png)$/i, "emissive"],
    ];
    const mat = defaultMaterial("#ffffff");
    const ids: string[] = [];
    for (const [name, data] of Object.entries(files)) {
      const slot = slots.find(([re]) => re.test(name));
      if (!slot) continue;
      const meta = await storeAsset({
        name: `${item.name} ${slot[1]}`,
        type: "texture",
        fileName: name,
        data: new Blob([data as BlobPart], {
          type: name.endsWith("png") ? "image/png" : "image/jpeg",
        }),
        license: item.license,
        provider: "ambientcg",
        providerAssetId: item.id,
        thumbnail: slot[1] === "baseColor" ? item.thumbnail : null,
      });
      mat.maps[slot[1]] = meta.id;
      ids.push(meta.id);
    }
    mat.roughness = 1;
    mat.metalness = mat.maps.metalness ? 1 : 0;
    mat.tiling = [2, 2];
    const s = useEditor.getState();
    const sel = s.selection[0] ? s.scene().objects[s.selection[0]] : null;
    if (sel && (sel.kind === "prop" || sel.kind === "model")) {
      s.updateObject(
        sel.id,
        (o) =>
          void (
            (o.kind === "prop" || o.kind === "model") &&
            (o.data.material = mat)
          ),
      );
      return {
        assetIds: ids,
        type: "texture",
        message: `${item.name} applied to ${sel.name}`,
      };
    }
    return {
      assetIds: ids,
      type: "texture",
      message: `${ids.length} maps added — select a prop to apply them`,
    };
  },
};

// ───────────────────────────── link-out sources ─────────────────────────────
/** Sources without a public download API: browse on the official site, then import the files. */
export const LinkProviders: AssetProvider[] = [
  {
    id: "kenney",
    name: "Kenney",
    homepage: "https://kenney.nl/assets/category:3D",
    kinds: ["model"],
    access: "link",
    credit:
      "Kenney assets are CC0. Download the pack ZIP on kenney.nl and drop it into the app (GLB/OBJ inside are imported).",
  },
  {
    id: "smithsonian",
    name: "Smithsonian 3D",
    homepage: "https://3d.si.edu/cc0",
    kinds: ["model"],
    access: "link",
    credit:
      "Smithsonian Open Access 3D models marked CC0 can be downloaded as GLB on 3d.si.edu, then imported.",
  },
  {
    id: "nasa",
    name: "NASA 3D Resources",
    homepage: "https://science.nasa.gov/3d-resources/",
    kinds: ["model"],
    access: "link",
    credit:
      "NASA 3D models follow NASA media usage guidelines (no endorsement implied). Download GLB/OBJ and import.",
  },
  {
    id: "cgtrader",
    name: "CGTrader (free models)",
    homepage: "https://www.cgtrader.com/free-3d-models",
    kinds: ["model"],
    access: "link",
    credit:
      "CGTrader licences vary per model (Royalty Free / Editorial). Check the licence on the model page before use; no API download is used.",
  },
];

export function providerItemTitle(i: ProviderItem) {
  return `${i.name}${i.author ? ` — ${i.author}` : ""}\n${i.license.name}`;
}
