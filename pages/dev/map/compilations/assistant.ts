/** The assistant panel: the focused source's properties while editing, and a
 * failed point lookup. The focus, the inspected point and what the map draws
 * of the list are in the toolbar; the base map is behind the map's gear. */

import { ErrorCallout } from "@macrostrat/ui-components";
import hyper from "@macrostrat/hyper";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";

import { fetchCompilationGraph } from "~/components/compilation-tree";

import { FocusEditor } from "./editor";
import {
  graphVersionAtom,
  lastPointGraphAtom,
  pointAtom,
  pointGraphAtom,
  pointGraphErrorAtom,
} from "./state";
import styles from "./main.module.sass";

const h = hyper.styled(styles);

export function CompilationAssistant() {
  const error = useAtomValue(pointGraphErrorAtom);
  let errorCallout = null;
  if (error != null) errorCallout = h(ErrorCallout, { error });
  return h("div.compilation-assistant", [errorCallout, h(FocusEditor)]);
}

/* ----------------------------------------------------------- the location */

/** Fetches the point-scoped graph when the marker moves, into the atom the list
 * and map both read. Mounted by the frame rather than a slot, since every slot
 * can be hidden by the layout. */
export function PointLoader() {
  const point = useAtomValue(pointAtom);
  const setGraph = useSetAtom(pointGraphAtom);
  const setError = useSetAtom(pointGraphErrorAtom);
  const setLastGraph = useSetAtom(lastPointGraphAtom);
  // Bumped by a save, so an edited graph is fetched again for the point.
  const version = useAtomValue(graphVersionAtom);

  const lng = point?.lng ?? null;
  const lat = point?.lat ?? null;

  useEffect(() => {
    setGraph(null);
    setError(null);
    if (lng == null || lat == null) {
      setLastGraph(null);
      return;
    }

    let cancelled = false;
    fetchCompilationGraph({ lng, lat })
      .then((graph) => {
        if (cancelled) return;
        setGraph(graph);
        setLastGraph(graph);
      })
      .catch((err) => {
        if (cancelled) return;
        // Don't leave the previous point's maps standing in for this one
        setLastGraph(null);
        setError(err);
      });

    return () => {
      cancelled = true;
    };
  }, [lng, lat, version, setGraph, setError, setLastGraph]);

  return null;
}
