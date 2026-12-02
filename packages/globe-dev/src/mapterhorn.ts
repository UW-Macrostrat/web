/** Mapterhorn elevation for the Cesium globe: a terrain provider and a
 * hillshade imagery layer, both drawn from the same Terrarium tiles.
 *
 * cesium-martini's worker decodes only Mapbox Terrain-RGB, so tiles are
 * decoded here and re-encoded for it. Mapterhorn serves each area only down to
 * its data's own zoom (z12 where Copernicus GLO-30 is all there is, deeper over
 * national lidar, nothing past z6 over open ocean) and answers 404 below that,
 * so a missing tile is filled from its nearest ancestor. */

import {
  Credit,
  ImageryProvider,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
} from "cesium";
import {
  DefaultHeightmapResource,
  MapboxTerrainProvider,
} from "@macrostrat/cesium-martini";

const TILE_URL = "https://tiles.mapterhorn.com";
const TILE_SIZE = 512;
const MAX_ZOOM = 15;
const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6378137;

const credit = new Credit(
  "<a href='https://mapterhorn.com/attribution' target='_blank'>© Mapterhorn</a>",
  true
);

interface TileCoords {
  x: number;
  y: number;
  z: number;
}

function tileKey({ x, y, z }: TileCoords) {
  return `${z}/${x}/${y}`;
}

function parentTile({ x, y, z }: TileCoords): TileCoords {
  return { x: x >> 1, y: y >> 1, z: z - 1 };
}

/** Heights in metres for Mapterhorn tiles, remembering which tiles do not exist. */
export class MapterhornTiles {
  missing = new Set<string>();
  // Each entry is 1 MB, so only recent tiles (mostly shared ancestors) are kept.
  cache = new Map<string, Promise<Float32Array | null>>();
  maxCached = 48;

  /** Whether this tile, or any ancestor, is known to be absent. */
  isMissing(tile: TileCoords): boolean {
    let t = tile;
    while (t.z >= 0) {
      if (this.missing.has(tileKey(t))) return true;
      t = parentTile(t);
    }
    return false;
  }

  heights(tile: TileCoords): Promise<Float32Array | null> {
    const key = tileKey(tile);
    let entry = this.cache.get(key);
    if (entry == null) {
      entry = this.fetchHeights(tile);
      entry.catch(() => this.cache.delete(key));
      this.cache.set(key, entry);
      this.evict();
    }
    return entry;
  }

  /** Heights for a tile, resampled from its nearest existing ancestor if needed.
   * Sea level where nothing is found, which is what Mapterhorn reads at sea. */
  async heightsOrAncestor(tile: TileCoords): Promise<Float32Array> {
    let source = tile;
    while (source.z > 0 && this.isMissing(source)) {
      source = parentTile(source);
    }
    while (source.z >= 0) {
      const heights = await this.heights(source);
      if (heights != null) return resample(heights, source, tile);
      source = parentTile(source);
    }
    return new Float32Array(TILE_SIZE * TILE_SIZE);
  }

  async fetchHeights(tile: TileCoords): Promise<Float32Array | null> {
    const res = await fetch(`${TILE_URL}/${tileKey(tile)}.webp`);
    if (res.status == 404) {
      this.missing.add(tileKey(tile));
      return null;
    }
    if (!res.ok) throw new Error(`Mapterhorn ${tileKey(tile)}: ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    return decodeTerrarium(readPixels(bitmap));
  }

  evict() {
    while (this.cache.size > this.maxCached) {
      const oldest = this.cache.keys().next().value;
      this.cache.delete(oldest);
    }
  }
}

function readPixels(bitmap: ImageBitmap): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, TILE_SIZE, TILE_SIZE);
  bitmap.close();
  return context.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
}

function decodeTerrarium(rgba: Uint8ClampedArray): Float32Array {
  const heights = new Float32Array(TILE_SIZE * TILE_SIZE);
  for (let i = 0; i < heights.length; i++) {
    const p = i * 4;
    heights[i] = rgba[p] * 256 + rgba[p + 1] + rgba[p + 2] / 256 - 32768;
  }
  return heights;
}

/** The part of an ancestor tile's heights that covers `target`, bilinearly
 * upsampled to a full tile. */
function resample(
  heights: Float32Array,
  source: TileCoords,
  target: TileCoords
): Float32Array {
  const scale = 2 ** (target.z - source.z);
  if (scale == 1) return heights;
  const span = TILE_SIZE / scale;
  const x0 = (target.x - source.x * scale) * span;
  const y0 = (target.y - source.y * scale) * span;
  const out = new Float32Array(TILE_SIZE * TILE_SIZE);
  const last = TILE_SIZE - 1;
  for (let j = 0; j < TILE_SIZE; j++) {
    const sy = Math.min(Math.max(y0 + (j + 0.5) / scale - 0.5, 0), last);
    const y1 = Math.floor(sy);
    const y2 = Math.min(y1 + 1, last);
    const fy = sy - y1;
    for (let i = 0; i < TILE_SIZE; i++) {
      const sx = Math.min(Math.max(x0 + (i + 0.5) / scale - 0.5, 0), last);
      const x1 = Math.floor(sx);
      const x2 = Math.min(x1 + 1, last);
      const fx = sx - x1;
      const top = heights[y1 * TILE_SIZE + x1] * (1 - fx) + heights[y1 * TILE_SIZE + x2] * fx;
      const bottom = heights[y2 * TILE_SIZE + x1] * (1 - fx) + heights[y2 * TILE_SIZE + x2] * fx;
      out[j * TILE_SIZE + i] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

/** Mapbox Terrain-RGB encoding, the only one cesium-martini's worker reads. */
function encodeMapboxRGB(heights: Float32Array): ImageData {
  const rgba = new Uint8ClampedArray(heights.length * 4);
  for (let i = 0; i < heights.length; i++) {
    const v = Math.max(Math.round((heights[i] + 10000) * 10), 0);
    const p = i * 4;
    rgba[p] = (v >> 16) & 255;
    rgba[p + 1] = (v >> 8) & 255;
    rgba[p + 2] = v & 255;
    rgba[p + 3] = 255;
  }
  return new ImageData(rgba, TILE_SIZE, TILE_SIZE);
}

class MapterhornHeightmapResource extends DefaultHeightmapResource {
  tiles: MapterhornTiles;
  credit = credit;

  constructor(tiles: MapterhornTiles, skipZoomLevels: (z: number) => boolean) {
    super({ tileSize: TILE_SIZE, maxZoom: MAX_ZOOM, skipZoomLevels });
    this.tiles = tiles;
  }

  getTilePixels(coords: TileCoords): Promise<ImageData> {
    return this.tiles.heightsOrAncestor(coords).then(encodeMapboxRGB);
  }

  // Cesium upsamples a parent's mesh where a tile is unavailable.
  getTileDataAvailable(coords: TileCoords) {
    if (coords.z > 2 && this.tiles.isMissing(coords)) return false;
    return super.getTileDataAvailable(coords);
  }
}

export function createMapterhornTerrainProvider(
  tiles: MapterhornTiles,
  skipZoomLevels: (z: number) => boolean
) {
  // The Mapbox provider brings the worker decoder; its own resource goes unused.
  const provider: any = new MapboxTerrainProvider({
    highResolution: true,
    skipZoomLevels,
  });
  provider.resource = new MapterhornHeightmapResource(tiles, skipZoomLevels);
  provider.credit = credit;
  return provider;
}

const ILLUMINATION_AZIMUTH = (315 * Math.PI) / 180;
const ILLUMINATION_ALTITUDE = (45 * Math.PI) / 180;
// Keeps faces turned from the light from going black.
const AMBIENT_GRAY = 60;
const OCEAN_RGB = [178, 202, 224];

function tileCenterLatitude({ y, z }: TileCoords) {
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / 2 ** z;
  return Math.atan(Math.sinh(n));
}

/** Exaggerate relief at small scales, where true slopes are too gentle to see. */
function exaggerationAtZoom(z: number) {
  if (z >= 12) return 1;
  return 2 ** ((12 - z) / 2);
}

/** Horn's method, drawn as an opaque gray base map. */
function hillshade(heights: Float32Array, tile: TileCoords): ImageData {
  const N = TILE_SIZE;
  const cell =
    (EARTH_CIRCUMFERENCE * Math.cos(tileCenterLatitude(tile))) / (2 ** tile.z * N);
  const zFactor = exaggerationAtZoom(tile.z);
  const azimuth = Math.PI / 2 - ILLUMINATION_AZIMUTH;
  const zenith = Math.PI / 2 - ILLUMINATION_ALTITUDE;
  const rgba = new Uint8ClampedArray(N * N * 4);
  const at = (i: number, j: number) =>
    heights[Math.min(Math.max(j, 0), N - 1) * N + Math.min(Math.max(i, 0), N - 1)];

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = at(i - 1, j - 1);
      const b = at(i, j - 1);
      const c = at(i + 1, j - 1);
      const d = at(i - 1, j);
      const f = at(i + 1, j);
      const g = at(i - 1, j + 1);
      const hh = at(i, j + 1);
      const k = at(i + 1, j + 1);
      const dzdx = (c + 2 * f + k - (a + 2 * d + g)) / (8 * cell);
      const dzdy = (g + 2 * hh + k - (a + 2 * b + c)) / (8 * cell);
      const slope = Math.atan(zFactor * Math.hypot(dzdx, dzdy));
      const aspect = Math.atan2(dzdy, -dzdx);
      const shade =
        Math.cos(zenith) * Math.cos(slope) +
        Math.sin(zenith) * Math.sin(slope) * Math.cos(azimuth - aspect);

      const p = (j * N + i) * 4;
      rgba[p + 3] = 255;
      // Mapterhorn reads exactly 0 m at sea; real land is rarely exactly 0.
      if (heights[j * N + i] == 0) {
        rgba.set(OCEAN_RGB, p);
        continue;
      }
      const gray = AMBIENT_GRAY + (255 - AMBIENT_GRAY) * Math.max(shade, 0);
      rgba[p] = rgba[p + 1] = rgba[p + 2] = gray;
    }
  }
  return new ImageData(rgba, N, N);
}

/** Imagery computed from elevation rather than fetched as an image. */
class MapterhornHillshadeProvider extends UrlTemplateImageryProvider {
  tiles: MapterhornTiles;

  constructor(tiles: MapterhornTiles) {
    super({
      url: `${TILE_URL}/{z}/{x}/{y}.webp`,
      tilingScheme: new WebMercatorTilingScheme(),
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
      maximumLevel: MAX_ZOOM,
      credit,
    });
    this.tiles = tiles;
  }

  requestImage(x: number, y: number, level: number): Promise<ImageBitmap> {
    const tile = { x, y, z: level };
    // Cesium uploads imagery bitmaps as fetched with `flipY: true`, so match it.
    return this.tiles
      .heightsOrAncestor(tile)
      .then((heights) =>
        createImageBitmap(hillshade(heights, tile), { imageOrientation: "flipY" })
      );
  }
}

export function createMapterhornHillshadeProvider(
  tiles: MapterhornTiles
): ImageryProvider {
  return new MapterhornHillshadeProvider(tiles) as any;
}
