/** Page state for the compilation browser.
 *
 * The graph itself is seeded from `+data.ts` and never refetched; everything
 * here is derived from it or is view state. The selected compilation is the
 * route (`/dev/map/compilations/<slug>`); the inspected point and the map
 * settings go in the query string; transient UI state stays in memory.
 *
 * The tree's own derived state (children, roots, filtering, the route to the
 * selection) lives in `~/components/compilation-tree`, shared with the topology
 * page: this file supplies the two atoms that differ between them.
 */

import { atom } from "jotai";
import { navigate } from "vike/client/router";
import {
  applyDraft,
  compilationEditAtoms,
  compilationTreeAtoms,
  emptyGraph,
  type CompilationGraph,
} from "~/components/compilation-tree";
import { locationAtom } from "~/_utils/url-atoms";

export interface Point {
  lng: number;
  lat: number;
}

/* ---------------------------------------------------------------- the URL */

function searchParamAtom(key: string) {
  return atom(
    (get) => get(locationAtom).searchParams?.get(key) ?? null,
    (get, set, value: string | null) => {
      const loc = get(locationAtom);
      const searchParams = new URLSearchParams(loc.searchParams);
      if (value == null || value === "") {
        searchParams.delete(key);
      } else {
        searchParams.set(key, value);
      }
      // Search only: Vike's navigation leaves this atom's pathname stale
      set(locationAtom, { searchParams });
    }
  );
}

/* ------------------------------------------------------------- the graph */

/** Seeded by `HybridPage`'s `initialAtoms` from the server-side fetch. */
export const graphAtom = atom<CompilationGraph>(emptyGraph);

/** The point-scoped graph, when a location is set. Fetched on demand; null
 * means "no point, or not loaded yet". */
export const pointGraphAtom = atom<CompilationGraph | null>(null);

/** The last point graph that finished loading, kept while the next one loads
 * so the map doesn't flash the whole catalog between points. */
export const lastPointGraphAtom = atom<CompilationGraph | null>(null);

/** Why the point-scoped graph could not be fetched, if it could not. */
export const pointGraphErrorAtom = atom<Error | null>(null);

/** Bumped after a save, so the point-scoped graph is fetched again. */
export const graphVersionAtom = atom(0);

/** Edits are drafted against the whole graph, never the point's: a point graph
 * holds only the members covering the point, and a member list rebuilt from it
 * would drop the rest. */
export const editAtoms = compilationEditAtoms(graphAtom);

/** Which graph the tree is showing: the point's if there is one, otherwise the
 * whole catalog. One node set, two provenances — so every filter and selection
 * works identically in both. While editing, the draft is laid over it, so the
 * tree shows what a save would write. While a new point loads, the previous
 * point's graph stands in, so list and map don't flash. */
export const activeGraphAtom = atom<CompilationGraph>((get) => {
  const point = get(pointAtom);
  let graph = get(graphAtom);
  if (point != null) {
    graph = get(pointGraphAtom) ?? get(lastPointGraphAtom) ?? emptyGraph;
  }
  if (!get(editAtoms.editing)) return graph;
  return applyDraft(graph, get(editAtoms.draft));
});

/** The route's slug: seeded by the page, then kept in step with navigation. */
export const routeSlugAtom = atom<string | null>(null);

/** The selected node: what the list and map narrow to. Selecting navigates to
 * its page, carrying the query string along. */
export const focusSlugAtom = atom(
  (get) => get(routeSlugAtom),
  (get, set, slug: string | null) => {
    // Set ahead of the navigation, so the list responds before data loads
    set(routeSlugAtom, slug);
    navigate(compilationHref(slug) + window.location.search);
  }
);

export function compilationHref(slug: string | null) {
  if (slug == null) return COMPILATIONS_PATH;
  return `${COMPILATIONS_PATH}/${encodeURIComponent(slug)}`;
}

const COMPILATIONS_PATH = "/dev/map/compilations";

export const treeAtoms = compilationTreeAtoms({
  graph: activeGraphAtom,
  focusSlug: focusSlugAtom,
  focusAsRoot: true,
});

export const focusNodeAtom = treeAtoms.focusNode;

/** The assistant holds only the focused node's properties while editing, and
 * a failed point lookup; otherwise the map shells drop its floating panel. */
export const assistantIdleAtom = atom((get) => {
  if (get(pointGraphErrorAtom) != null) return false;
  return !get(editAtoms.editing) || get(focusNodeAtom) == null;
});

/** Slugs the map should draw, so map and tree agree. Null means draw
 * everything. With a point set, only the maps covering it — the tree's filter
 * already works within those, so it needs narrowing only when idle. */
export const visibleSlugsAtom = atom<string[] | null>((get) => {
  const filtered = get(treeAtoms.visibleSlugs);
  if (filtered != null || get(pointAtom) == null) return filtered;
  // While loading, the previous point's maps; the first point draws everything
  const atPoint = get(pointGraphAtom) ?? get(lastPointGraphAtom);
  if (atPoint == null) return null;
  return atPoint.nodes.map((n) => n.slug);
});

/** The inspected point. Written as one URL update rather than two, so a
 * half-updated location never reaches the query string. */
export const pointAtom = atom(
  (get): Point | null => {
    const params = get(locationAtom).searchParams;
    const lng = parseFloat(params?.get("lng"));
    const lat = parseFloat(params?.get("lat"));
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    return { lng, lat };
  },
  (get, set, value: Point | null) => {
    const loc = get(locationAtom);
    const searchParams = new URLSearchParams(loc.searchParams);
    if (value == null) {
      searchParams.delete("lng");
      searchParams.delete("lat");
    } else {
      searchParams.set("lng", value.lng.toFixed(5));
      searchParams.set("lat", value.lat.toFixed(5));
    }
    set(locationAtom, { searchParams });
  }
);

/* ------------------------------------------------------------ map options */

/** `maps` (member footprints) and `faces` (the solved dissolve) are the two
 * things the map is actually for here, so both are on by default. */
const footprintsParamAtom = searchParamAtom("footprints");
export const showFootprintsAtom = atom(
  (get) => get(footprintsParamAtom) !== "off",
  (get, set, value: boolean) => set(footprintsParamAtom, value ? null : "off")
);

const facesParamAtom = searchParamAtom("faces");
export const showFacesAtom = atom(
  (get) => get(facesParamAtom) !== "off",
  (get, set, value: boolean) => set(facesParamAtom, value ? null : "off")
);

/** Attribute to the maps a compilation *resolves to* rather than its direct
 * members — the tile routes' `expand`. Both are legitimate questions; the
 * default (units) is what the carto tiles are drawn at. */
const expandParamAtom = searchParamAtom("expand");
export const expandMembersAtom = atom(
  (get) => get(expandParamAtom) === "on",
  (get, set, value: boolean) => set(expandParamAtom, value ? "on" : null)
);

/** Footprints of the members of a materialized compilation, which already
 * holds their polygons. Mosaic members are counted apart. */
const materializedParamAtom = searchParamAtom("materialized");
export const showMaterializedMembersAtom = atom(
  (get) => get(materializedParamAtom) !== "off",
  (get, set, value: boolean) => set(materializedParamAtom, value ? null : "off")
);

const mosaicParamAtom = searchParamAtom("mosaic");
export const showMosaicMembersAtom = atom(
  (get) => get(mosaicParamAtom) !== "off",
  (get, set, value: boolean) => set(mosaicParamAtom, value ? null : "off")
);

/** Slugs whose footprints the member toggles hide. Read from the whole catalog,
 * not the point's graph, so the list is complete while a point is inspected. */
export const hiddenMemberSlugsAtom = atom<string[]>((get) => {
  const showMaterialized = get(showMaterializedMembersAtom);
  const showMosaic = get(showMosaicMembersAtom);
  if (showMaterialized && showMosaic) return [];

  const graph = get(graphAtom);
  const byId = new Map(graph.nodes.map((n) => [n.source_id, n]));
  const hidden = new Set<string>();
  for (const edge of graph.edges) {
    const parent = byId.get(edge.compilation_id);
    const member = byId.get(edge.member_id);
    if (parent == null || member == null || !parent.is_materialized) continue;
    const isMosaic = parent.assembly_mode === "mosaic";
    if (isMosaic && !showMosaic) hidden.add(member.slug);
    if (!isMosaic && !showMaterialized) hidden.add(member.slug);
  }
  return [...hidden];
});

const cartoParamAtom = searchParamAtom("carto");
export const showCartoAtom = atom(
  (get) => get(cartoParamAtom) === "on",
  (get, set, value: boolean) => set(cartoParamAtom, value ? "on" : null)
);
