/**
 * Shared display settings for the small "inset" maps embedded in content pages
 * (the `/columns` and `/lex` column maps), and the settings bar rendered
 * directly beneath them.
 *
 * Both subtrees mount their map once, in a layout, and move it between pages
 * (see `~/components/column-map/target` and `~/components/lex/map-target`), so
 * the map and the page-side controls live in different React trees — and, on
 * `/columns`, on opposite sides of a jotai `Provider`. Settings therefore live
 * in an explicit store that both halves name, like `columnMapStore`.
 *
 * The basemap is a viewer preference rather than view state, so it is remembered
 * in localStorage instead of the URL.
 *
 * Server-safe: no mapbox import.
 */
import hyper from "@macrostrat/hyper";
import { Button, PopoverNext, Switch } from "@blueprintjs/core";
import { DarkModeButton, useInDarkMode } from "@macrostrat/ui-components";
import { createStore, useAtom, useAtomValue } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { ReactNode, useMemo } from "react";

import { BaseLayerSelector, Basemap, basemapStyle } from "./map-controls";
import styles from "./map-settings.module.sass";

const h = hyper.styled(styles);

export interface InsetMapSettings {
  basemap: Basemap.Basic | Basemap.Satellite;
  showLabels: boolean;
}

const defaultInsetMapSettings: InsetMapSettings = {
  basemap: Basemap.Basic,
  showLabels: false,
};

/** The one store the inset maps and their settings bars share. */
export const mapSettingsStore = createStore();

export const insetMapSettingsAtom = atomWithStorage<InsetMapSettings>(
  "macrostrat:inset-map-settings",
  defaultInsetMapSettings
);

export function useInsetMapSettings() {
  return useAtom(insetMapSettingsAtom, { store: mapSettingsStore });
}

/** Props for an `InsetMap`/`ColumnNavigationMap` that follow the shared
 * settings. */
export function useInsetMapStyleProps() {
  const settings = useAtomValue(insetMapSettingsAtom, {
    store: mapSettingsStore,
  });
  const inDarkMode = useInDarkMode();
  const { basemap, showLabels } = settings ?? defaultInsetMapSettings;

  return useMemo(() => {
    // Default-colored footprints wash out against imagery.
    let columnColor = undefined;
    if (basemap == Basemap.Satellite) columnColor = "#000";
    return {
      mapStyle: basemapStyle(basemap, inDarkMode),
      showLabels,
      columnColor,
    };
  }, [basemap, showLabels, inDarkMode]);
}

/** Basemap state a page owns (e.g. the URL-synced `~/_utils/basemap` atoms),
 * in place of the inset maps' shared settings. */
export interface BaseMapControls {
  basemap: Basemap;
  setBasemap: (value: Basemap) => void;
  showLabels: boolean;
  setShowLabels: (value: boolean) => void;
}

/** The inset maps' remembered settings, in `BaseMapControls` form. */
function useInsetMapControls(): BaseMapControls {
  const [settings, setSettings] = useInsetMapSettings();
  const { basemap, showLabels } = settings ?? defaultInsetMapSettings;
  const update = (patch: Partial<InsetMapSettings>) =>
    setSettings({ ...defaultInsetMapSettings, ...settings, ...patch });
  return {
    basemap,
    setBasemap: (value) => update({ basemap: value as InsetMapSettings["basemap"] }),
    showLabels,
    setShowLabels: (value) => update({ showLabels: value }),
  };
}

/** The basemap and labels controls, plus any map-specific layer toggles passed
 * as children and any further `sections`, behind a small settings button.
 * `iconOnly` drops the label, for a button floating over the map. Without
 * `controls`, it edits the inset maps' shared settings. `darkMode` adds the
 * theme toggle, for full-screen map pages that have no site header. */
export function MapSettingsButton({
  children,
  sections,
  iconOnly = false,
  controls,
  darkMode = false,
}: {
  children?: ReactNode;
  sections?: ReactNode;
  iconOnly?: boolean;
  controls?: BaseMapControls;
  darkMode?: boolean;
}) {
  const insetControls = useInsetMapControls();
  const { basemap, setBasemap, showLabels, setShowLabels } =
    controls ?? insetControls;

  let layerSection = null;
  if (children != null) {
    layerSection = h("div.settings-section", [h("h4", "Layers"), children]);
  }

  const content = h("div.map-settings-content", [
    h("div.settings-section", [
      h("h4", "Base layer"),
      h(BaseLayerSelector, {
        layer: basemap,
        setLayer: setBasemap,
        showTitle: false,
        options: [Basemap.Basic, Basemap.Satellite],
      }),
      h(Switch, {
        label: "Map labels",
        checked: showLabels,
        onChange: (e) => setShowLabels(e.currentTarget.checked),
      }),
      h.if(darkMode)(DarkModeButton, {
        showText: true,
        minimal: true,
        small: true,
      }),
    ]),
    layerSection,
    sections,
  ]);

  let text = "Map settings";
  if (iconOnly) {
    text = undefined;
  }

  return h(PopoverNext, {
    content,
    placement: "bottom-start",
    renderTarget: ({ isOpen, ...targetProps }) =>
      h(Button, {
        ...targetProps,
        active: isOpen,
        icon: "cog",
        text,
        title: "Map settings",
        minimal: true,
        small: true,
        className: "map-settings-button",
      }),
  });
}

/** The bar directly beneath an inset map: the settings button on the left, and
 * page-specific content (hints, links) on the right. */
export function MapSettingsBar({
  settings,
  children,
  className,
}: {
  /** Extra layer toggles for the settings popover */
  settings?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return h("div.map-settings-bar", { className }, [
    h(MapSettingsButton, null, settings),
    h("div.map-settings-bar-extra", children),
  ]);
}

/** A titled block in the settings popover, for page-specific controls. */
export function MapSettingsSection({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return h("div.settings-section", [h("h4", title), children]);
}

/** The settings button, floating over a map's top edge rather than taking a
 * strip beneath it. Children (active filters on what the map shows) follow it
 * along that edge. `align: "end"` puts it in the top-right corner, clear of
 * panels floating on the left. */
export function MapSettingsOverlay({
  settings,
  sections,
  children,
  controls,
  align = "start",
}: {
  settings?: ReactNode;
  sections?: ReactNode;
  children?: ReactNode;
  controls?: BaseMapControls;
  align?: "start" | "end";
}) {
  return h("div.map-settings-overlay", { className: `align-${align}` }, [
    h(MapSettingsButton, { sections, iconOnly: true, controls }, settings),
    children,
  ]);
}
