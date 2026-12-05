/** The map slot: what a compilation actually covers, and what is defined at a
 * point.
 *
 * Two overlays, both from the tileserver's topology routes, both taking *any*
 * compilation slug rather than only a served layer:
 *
 *  - **`maps/<slug>`** — the footprints of the compilation's members. What it is
 *    assembled from.
 *  - **`faces/<slug>`** — the solved dissolve. Where the compilation actually
 *    *wins* territory, which is a different shape from its footprint wherever a
 *    finer map takes ground inside it.
 *
 * `expand` switches both from the units a compilation presents to the maps it
 * ultimately resolves to — the same distinction the carto tiles are drawn at.
 *
 * What the selection resolves to is drawn in the tree's blue, matched by `slug`
 * within the same sources, so selection costs no extra request.
 */

import { burwellTileDomain, mapboxAccessToken } from "@macrostrat-web/settings";
import { MapView } from "@macrostrat/map-interface";
import { MapboxMapProvider } from "@macrostrat/mapbox-react";
import { ErrorBoundary, useInDarkMode } from "@macrostrat/ui-components";
import h from "@macrostrat/hyper";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";

import { basemapStyle, Basemap } from "~/components";
import {
  basemapAtom,
  useBasemapControls,
  useBasemapTransform,
} from "~/_utils/basemap";
import { MapSettingsOverlay } from "~/components/map-settings";
import { Switch } from "@blueprintjs/core";
import { macrostratCartoStyle } from "~/_utils/map-layers";
import { lastMapPositionAtom } from "~/_utils/last-map-position";
import { MapMarker } from "@macrostrat/map-interface";
import { layoutShellAtom } from "~/layouts/hybrid";

import {
  expandMembersAtom,
  focusSlugAtom,
  hiddenMemberSlugsAtom,
  pointAtom,
  resolvedSlugsAtom,
  showCartoAtom,
  showFacesAtom,
  showFootprintsAtom,
  visibleSlugsAtom,
  type Point,
} from "./state";

/** The tree's colour for what the selection resolves to (`tree.module.sass`),
 * which the faces are drawn in too. */
function contentColor(inDarkMode: boolean) {
  if (inDarkMode) return "#7bb5ff";
  return "#2b6cb0";
}

/** Fallback focus: `carto`, the served map, whose faces the tile routes pick by
 * the tile's zoom band -- so the map is never blank before anything is picked. */
const DEFAULT_FOCUS = "carto";

export function CompilationMap() {
  return h(ErrorBoundary, h(CompilationMapShell));
}

/** `MapView` reads its map from a `MapboxMapProvider`. The map shell *is*
 * `MapAreaContainer`, which supplies one; the content and split shells drop the
 * map into a plain grid cell, so it has to bring its own or `MapView` throws
 * "Missing Provider from createIsolation". */
function CompilationMapShell() {
  const shell = useAtomValue(layoutShellAtom);
  if (shell === "map") {
    return h(CompilationMapInner, { shell });
  }
  return h(MapboxMapProvider, h(CompilationMapInner, { shell }));
}

function CompilationMapInner({ shell }) {
  const inDarkMode = useInDarkMode();
  const basemap = useAtomValue(basemapAtom);
  const [mapPosition, setMapPosition] = useAtom(lastMapPositionAtom);
  const [point, setPoint] = useAtom(pointAtom);

  const overlayStyles = useOverlayStyles();

  const transformStyle = useBasemapTransform();

  const setPosition = useCallback(
    (position: Point | null) => setPoint(position),
    [setPoint]
  );

  // `MapAreaContainer` makes its map full-bleed via
  // `.map-view-container:not(.standalone)`, so inside the map shell this must
  // not be standalone; in the split and content shells it fills a sized cell
  // and sets its own viewport.
  const standalone = shell !== "map";

  return h(
    MapView,
    {
      style:
        basemapStyle(basemap, inDarkMode) ??
        basemapStyle(Basemap.Basic, inDarkMode),
      mapPosition,
      onMapMoved: setMapPosition,
      mapboxToken: mapboxAccessToken,
      accessToken: mapboxAccessToken,
      projection: { name: "globe" },
      overlayStyles,
      transformStyle,
      standalone,
      height: "100%",
    },
    [
      h(MapMarker, { key: "marker", position: point, setPosition }),
      h(CompilationMapSettings, { key: "settings", shell }),
    ]
  );
}

/** The base map and the Macrostrat map, behind a gear. On the right in the map
 * shell, whose navbar and list float on the left. */
function CompilationMapSettings({ shell }) {
  const controls = useBasemapControls();
  const [showCarto, setShowCarto] = useAtom(showCartoAtom);
  let align: "start" | "end" = "start";
  if (shell === "map") align = "end";
  return h(MapSettingsOverlay, {
    controls,
    align,
    settings: h(Switch, {
      label: "Macrostrat map",
      checked: showCarto,
      onChange: (evt) => setShowCarto(evt.currentTarget.checked),
    }),
  });
}

function useOverlayStyles() {
  const inDarkMode = useInDarkMode();
  const focusSlug = useAtomValue(focusSlugAtom) ?? DEFAULT_FOCUS;
  const expand = useAtomValue(expandMembersAtom);
  const showFootprints = useAtomValue(showFootprintsAtom);
  const showFaces = useAtomValue(showFacesAtom);
  const showCarto = useAtomValue(showCartoAtom);

  // Drawn set: whatever the tree is showing after its filters, matched by slug
  // — what both tile layers carry. Null means no filter, so draw everything.
  const visibleSlugs = useAtomValue(visibleSlugsAtom);
  const hiddenSlugs = useAtomValue(hiddenMemberSlugsAtom);
  const resolvedSlugs = useAtomValue(resolvedSlugsAtom);

  return useMemo(() => {
    const styles = [];
    if (showCarto) {
      styles.push(macrostratCartoStyle());
    }
    if (showFaces) {
      styles.push(
        facesStyle(focusSlug, expand, inDarkMode, visibleSlugs)
      );
    }
    if (showFootprints) {
      styles.push(
        footprintStyle(
          focusSlug,
          expand,
          inDarkMode,
          visibleSlugs,
          hiddenSlugs,
          resolvedSlugs
        )
      );
    }
    return styles;
  }, [
    focusSlug,
    expand,
    inDarkMode,
    showFootprints,
    showFaces,
    showCarto,
    visibleSlugs,
    hiddenSlugs,
    resolvedSlugs,
  ]);
}

/** Null means no filter is active, so draw everything — distinct from an empty
 * list, which genuinely means nothing matched. */
function visibilityFilter(slugs: string[] | null): any {
  if (slugs == null) return null;
  return ["in", ["get", "slug"], ["literal", slugs]];
}

/** The tree's filter, less the member kinds switched off in the toolbar. */
function footprintFilter(visible: string[] | null, hidden: string[]): any {
  const filter = visibilityFilter(visible);
  if (hidden.length === 0) return filter;
  const exclude = ["!", ["in", ["get", "slug"], ["literal", hidden]]];
  if (filter == null) return exclude;
  return ["all", filter, exclude];
}

function withFilter(layer: any, filter: any) {
  if (filter == null) return layer;
  return { ...layer, filter };
}

function footprintStyle(
  slug: string,
  expand: boolean,
  inDarkMode: boolean,
  visible: string[] | null,
  hidden: string[],
  resolved: string[]
) {
  const tone = inDarkMode ? 235 : 30;
  const grey = `rgb(${tone}, ${tone}, ${tone})`;
  // Blue where the tree's row is blue, so list and map mark the same maps
  const color = [
    "case",
    ["in", ["get", "slug"], ["literal", resolved]],
    contentColor(inDarkMode),
    grey,
  ];
  const filter = footprintFilter(visible, hidden);

  return {
    version: 8,
    sources: {
      "compilation-maps": {
        type: "vector",
        tiles: [
          `${burwellTileDomain}/dev/topology/maps/${slug}/{z}/{x}/{y}?level=${
            expand ? "map" : "member"
          }`,
        ],
      },
    },
    layers: [
      withFilter(
        {
          id: "compilation-maps-fill",
          type: "fill",
          source: "compilation-maps",
          "source-layer": "maps",
          paint: { "fill-color": color, "fill-opacity": 0.06 },
        },
        filter
      ),
      withFilter(
        {
          id: "compilation-maps-line",
          type: "line",
          source: "compilation-maps",
          "source-layer": "maps",
          paint: { "line-color": color, "line-width": 1, "line-opacity": 0.6 },
        },
        filter
      ),
    ],
  };
}

function facesStyle(
  slug: string,
  expand: boolean,
  inDarkMode: boolean,
  visible: string[] | null
) {
  const filter = visibilityFilter(visible);
  const color = contentColor(inDarkMode);

  return {
    version: 8,
    sources: {
      "compilation-faces": {
        type: "vector",
        tiles: [
          `${burwellTileDomain}/dev/topology/faces/${slug}/{z}/{x}/{y}?level=${
            expand ? "map" : "member"
          }`,
        ],
      },
    },
    layers: [
      withFilter(
        {
          id: "compilation-faces-fill",
          type: "fill",
          source: "compilation-faces",
          "source-layer": "map_faces",
          paint: { "fill-color": color, "fill-opacity": 0.12 },
        },
        filter
      ),
      withFilter(
        {
          id: "compilation-faces-line",
          type: "line",
          source: "compilation-faces",
          "source-layer": "map_faces",
          paint: {
            "line-color": color,
            "line-width": 0.8,
            "line-opacity": 0.8,
          },
        },
        filter
      ),
    ],
  };
}
