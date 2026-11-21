/** Swipe-to-compare page for the elevation models the map's relief can be drawn
 * from: Mapbox Terrain-RGB v1, Mapbox Terrain-DEM v1 and Mapterhorn.
 *
 * Each side draws one model as a hillshade over a plain background, and as 3D
 * terrain once the map is pitched. Both sides share the hillshade paint, so any
 * difference between the panes is in the elevation data.
 */

import hyper from "@macrostrat/hyper";
import { mapboxAccessToken } from "@macrostrat-web/settings";
import { useDarkMode } from "@macrostrat/ui-components";
import type { MapPosition } from "@macrostrat/mapbox-utils";
import { useCallback, useMemo, useState } from "react";
import {
  CompareMapView,
  MapAreaContainer,
  PanelCard,
} from "@macrostrat/map-interface";
import { FormGroup, HTMLSelect, Tag } from "@blueprintjs/core";
import { atom, useAtom, useAtomValue } from "jotai";
import { atomWithSearchParam } from "~/_utils/url-atoms";
import { lastMapPositionAtom } from "~/_utils/last-map-position";
import { MapPageNavbar } from "~/components/map-navbar/map-page-navbar";
import styles from "./main.module.sass";

const h = hyper.styled(styles);

const PANEL_WIDTH = 320;

type DemKey = "terrain-rgb" | "terrain-dem" | "mapterhorn";

interface DemInfo {
  key: DemKey;
  label: string;
  id: string;
  description: string;
  source: mapboxgl.RasterDEMSourceSpecification;
}

const DEMS: Record<DemKey, DemInfo> = {
  "terrain-rgb": {
    key: "terrain-rgb",
    label: "Mapbox Terrain-RGB v1",
    id: "mapbox.terrain-rgb",
    description: "256 px PNG tiles to z15. No longer updated by Mapbox.",
    source: {
      type: "raster-dem",
      url: "mapbox://mapbox.terrain-rgb",
      tileSize: 256,
    },
  },
  "terrain-dem": {
    key: "terrain-dem",
    label: "Mapbox Terrain-DEM v1",
    id: "mapbox.mapbox-terrain-dem-v1",
    description:
      "512 px WebP tiles to z14, with reduced precision at low zooms.",
    source: {
      type: "raster-dem",
      url: "mapbox://mapbox.mapbox-terrain-dem-v1",
      tileSize: 512,
      maxzoom: 14,
    },
  },
  mapterhorn: {
    key: "mapterhorn",
    label: "Mapterhorn",
    id: "tiles.mapterhorn.com",
    description:
      "Open Terrarium tiles: national lidar to z19 where it exists, Copernicus GLO-30 (z12) elsewhere. Tiles past an area's data return 404.",
    source: {
      type: "raster-dem",
      tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
      encoding: "terrarium",
      tileSize: 512,
      maxzoom: 19,
      attribution:
        "<a href='https://mapterhorn.com/attribution'>© Mapterhorn</a>",
    },
  },
};

const DEM_OPTIONS = Object.values(DEMS).map((d) => ({
  label: d.label,
  value: d.key,
}));

// A hillshade and 3D terrain sharing one source lose hillshade detail when pitched.
const TERRAIN_SOURCE = "terrain-dem";
const HILLSHADE_SOURCE = "hillshade-dem";

const HILLSHADE_PAINT: mapboxgl.HillshadePaint = {
  "hillshade-exaggeration": 0.5,
  "hillshade-shadow-color": "#000000",
  "hillshade-highlight-color": "#ffffff",
  "hillshade-accent-color": "#000000",
};

/** The terrain source goes first: MapView takes the first `raster-dem` it finds. */
function reliefStyle(dem: DemKey, dark: boolean): mapboxgl.StyleSpecification {
  const { source } = DEMS[dem];
  let background = "#e6e6e6";
  if (dark) {
    background = "#2a2a2a";
  }
  return {
    version: 8,
    sources: {
      [TERRAIN_SOURCE]: { ...source },
      [HILLSHADE_SOURCE]: { ...source },
    },
    terrain: { source: TERRAIN_SOURCE, exaggeration: 1 },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": background },
      },
      {
        id: "hillshade",
        type: "hillshade",
        source: HILLSHADE_SOURCE,
        paint: HILLSHADE_PAINT,
      },
    ],
  };
}

/** A side's model, kept in the URL only when it differs from the default. */
function demParamAtom(param: string, defaultDem: DemKey) {
  const paramAtom = atomWithSearchParam(param);
  return atom(
    (get): DemKey => {
      const value = get(paramAtom);
      if (value != null && value in DEMS) return value as DemKey;
      return defaultDem;
    },
    (get, set, value: DemKey) => {
      let next: string | null = value;
      if (value == defaultDem) next = null;
      set(paramAtom, next);
    }
  );
}

const leftDemAtom = demParamAtom("left", "terrain-rgb");
const rightDemAtom = demParamAtom("right", "mapterhorn");

export function Page() {
  const dark = useDarkMode()?.isEnabled ?? false;
  const leftDem = useAtomValue(leftDemAtom);
  const rightDem = useAtomValue(rightDemAtom);
  const [mapPosition, setMapPosition] = useAtom(lastMapPositionAtom);
  const [isOpen, setOpen] = useState(true);

  // Only the "before" map reports position; the cameras are linked.
  const onMapMoved = useCallback(
    (pos: MapPosition) => setMapPosition(pos),
    [setMapPosition]
  );

  const before = useMemo(
    () => ({ style: reliefStyle(leftDem, dark), onMapMoved }),
    [leftDem, dark, onMapMoved]
  );
  const after = useMemo(
    () => ({ style: reliefStyle(rightDem, dark) }),
    [rightDem, dark]
  );

  const contextPanel = h(
    PanelCard,
    { style: { width: PANEL_WIDTH } },
    h(ComparePanel)
  );

  return h(
    MapAreaContainer,
    {
      navbar: h(MapPageNavbar, {
        isOpen,
        onToggle: () => setOpen(!isOpen),
        width: PANEL_WIDTH,
      }),
      contextPanel,
      contextPanelOpen: isOpen,
    },
    h(CompareMapView, {
      style: before.style,
      mapPosition,
      mapboxToken: mapboxAccessToken,
      terrainSourceID: TERRAIN_SOURCE,
      before,
      after,
    })
  );
}

function ComparePanel() {
  return h("div.compare-panel", [
    h("p.intro", [
      "Drag the divider to compare elevation models. Both sides use the same hillshade; ",
      "pitch the map (right-drag or ctrl-drag) to see them as 3D terrain.",
    ]),
    h(SideSelector, { side: "Left", demAtom: leftDemAtom }),
    h(SideSelector, { side: "Right", demAtom: rightDemAtom }),
  ]);
}

function SideSelector({
  side,
  demAtom,
}: {
  side: string;
  demAtom: typeof leftDemAtom;
}) {
  const [dem, setDem] = useAtom(demAtom);
  const info = DEMS[dem];
  return h("div.side", [
    h(
      FormGroup,
      {
        className: "side-field",
        label: h("span.side-label", [h(Tag, { minimal: true }, side)]),
      },
      h(HTMLSelect, {
        fill: true,
        options: DEM_OPTIONS,
        value: dem,
        onChange: (evt) => setDem(evt.currentTarget.value as DemKey),
      })
    ),
    h("code.source-id", info.id),
    h("p.side-description", info.description),
  ]);
}
