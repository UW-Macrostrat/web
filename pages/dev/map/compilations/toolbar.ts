/** The page's toolbar, in two rows as the data panel's is: the controls
 * (search, scale filter, display settings, an admin's edit controls), then,
 * when set, the inspected location as a clearable tag. */

import { Spinner, Switch, Tag } from "@blueprintjs/core";
import hyper from "@macrostrat/hyper";
import {
  Toolbar,
  ToolbarButton,
  ToolbarDropdown,
  type ToolbarItem,
} from "@macrostrat/ui-components";
import { useAtom, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useIsAdmin } from "~/_utils/is-admin";

import {
  ScaleFilter,
  scaleOrder,
  TreeSearch,
} from "~/components/compilation-tree";

import { EditControls } from "./editor";
import {
  expandMembersAtom,
  pointAtom,
  pointGraphAtom,
  showFacesAtom,
  showFootprintsAtom,
  showMaterializedMembersAtom,
  showMosaicMembersAtom,
  treeAtoms,
  type Point,
} from "./state";
import styles from "./main.module.sass";

const h = hyper.styled(styles);

export function CompilationToolbar() {
  const isAdmin = useIsAdmin();
  const point = useAtomValue(pointAtom);

  const controls: ToolbarItem[] = [
    {
      id: "search",
      pinned: true,
      content: h("div.toolbar-search", h(TreeSearch, { atoms: treeAtoms })),
    },
    { id: "scale", pinned: true, content: h(ScaleButton) },
    { id: "display", pinned: true, content: h(DisplayButton) },
  ];
  const end: ToolbarItem[] = [];
  if (isAdmin) {
    end.push({ id: "edit", pinned: true, content: h(EditControls) });
  }

  // State rather than controls, so pinned: never folded out of sight
  const tags: ToolbarItem[] = [];
  if (point != null) {
    tags.push({ id: "point", pinned: true, content: h(PointTag) });
  }

  let tagRow = null;
  if (tags.length > 0) {
    tagRow = h(Toolbar, {
      className: "toolbar-row tag-row",
      start: tags,
      collapse: "never",
    });
  }

  return h("div.compilation-toolbar", [
    h(Toolbar, { className: "toolbar-row", start: controls, end }),
    tagRow,
  ]);
}

/** The scale filter behind a button naming the selection, so it costs one
 * button's width and drops to its icon when the bar is narrow. */
function ScaleButton() {
  const scales = useAtomValue(treeAtoms.scaleFilter);
  let text = "All scales";
  if (scales.length > 0) {
    text = scaleOrder.filter((s) => scales.includes(s)).join(", ");
  }
  let intent: "primary" | "none" = "none";
  if (scales.length > 0) intent = "primary";

  return h(
    ToolbarDropdown,
    { content: h("div.scale-popover", h(ScaleFilter, { atoms: treeAtoms })) },
    h(ToolbarButton, { icon: "filter", minimal: true, intent, text })
  );
}

/** How the list is arranged and what the map draws of it: settings about the
 * list's contents, so they sit with its filters rather than over the map. */
function DisplayButton() {
  return h(
    ToolbarDropdown,
    { content: h(DisplayPanel) },
    h(ToolbarButton, { icon: "eye-open", minimal: true, text: "Display" })
  );
}

function DisplayPanel() {
  const [servedAtTop, setServedAtTop] = useAtom(treeAtoms.servedAtTop);
  const [footprints, setFootprints] = useAtom(showFootprintsAtom);
  const [materialized, setMaterialized] = useAtom(showMaterializedMembersAtom);
  const [mosaic, setMosaic] = useAtom(showMosaicMembersAtom);
  const [faces, setFaces] = useAtom(showFacesAtom);
  const [expand, setExpand] = useAtom(expandMembersAtom);

  return h("div.display-panel", [
    h("h4", "List"),
    h(Switch, {
      label: "Served at top level",
      checked: servedAtTop,
      onChange: (evt) => setServedAtTop(evt.currentTarget.checked),
    }),
    h("h4", "Map"),
    h(Switch, {
      label: "Member footprints",
      checked: footprints,
      onChange: (evt) => setFootprints(evt.currentTarget.checked),
    }),
    h("div.member-kinds", [
      h(Switch, {
        label: "Materialized members",
        checked: materialized,
        disabled: !footprints,
        onChange: (evt) => setMaterialized(evt.currentTarget.checked),
      }),
      h(Switch, {
        label: "Mosaic members",
        checked: mosaic,
        disabled: !footprints,
        onChange: (evt) => setMosaic(evt.currentTarget.checked),
      }),
    ]),
    h(Switch, {
      label: "Solved faces",
      checked: faces,
      onChange: (evt) => setFaces(evt.currentTarget.checked),
    }),
    h(Switch, {
      label: "Expand to constituent maps",
      checked: expand,
      onChange: (evt) => setExpand(evt.currentTarget.checked),
    }),
    h("p.option-note", [
      "Off, a compilation is drawn as the units it presents — British Columbia once, not its two constituent maps. On, as the maps it resolves to.",
    ]),
  ]);
}

/** The inspected point, which narrows the tree to the maps covering it. */
function PointTag() {
  const [point, setPoint] = useAtom(pointAtom);
  const graph = useAtomValue(pointGraphAtom);
  if (point == null) return null;

  let icon: ReactNode = h(Spinner, { size: 12 });
  let title = "Loading the maps at this point…";
  if (graph != null) {
    const compilations = graph.nodes.filter((n) => n.is_compilation).length;
    const maps = graph.nodes.length - compilations;
    icon = "map-marker";
    title = `${maps} maps in ${compilations} compilations cover this point`;
  }

  return h(
    Tag,
    {
      className: "state-tag",
      icon,
      minimal: true,
      size: "large",
      title,
      onRemove: () => setPoint(null),
    },
    formatCoordinates(point)
  );
}

function formatCoordinates({ lng, lat }: Point) {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(3)}°${ns}, ${Math.abs(lng).toFixed(3)}°${ew}`;
}
