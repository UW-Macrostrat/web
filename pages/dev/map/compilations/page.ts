/** Browser for Macrostrat's map-compilation hierarchy.
 *
 * A compilation is a map assembled out of other maps; a served tile layer is a
 * compilation that happens to be served. Nothing in the database marks either as
 * a *kind* — "is a compilation" means has members — so this page shows the graph
 * itself and lets the derived flags do the explaining.
 *
 * On the hybrid frame, so the same page is a catalog you can read without a map
 * and a map you can read without the catalog. The whole graph arrives in one
 * server-side request (`/compilations/graph`) on first load — client navigation
 * between compilations reuses it rather than resending it — which lets the list
 * filter, group and select across the *entire* hierarchy rather than only what
 * has been expanded.
 */

import h from "@macrostrat/hyper";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";
import { useData } from "vike-react/useData";
import { usePageContext } from "vike-react/usePageContext";

import { HybridPage, HybridPersona } from "~/layouts/hybrid";

import {
  CompilationTree,
  emptyGraph,
  fetchCompilationGraph,
  type CompilationGraph,
} from "~/components/compilation-tree";

import { CompilationAssistant, PointLoader } from "./assistant";
import { CompilationNotices, memberActions } from "./editor";
import { PointNotice, SelectionHeader } from "./header";
import { CompilationToolbar } from "./toolbar";
import {
  assistantIdleAtom,
  editAtoms,
  graphAtom,
  routeSlugAtom,
  treeAtoms,
} from "./state";
import { onDemand } from "~/_utils";

// The map pulls in mapbox-gl, which has no business in the server bundle.
const CompilationMap = onDemand(() =>
  import("./map.client").then((m) => m.CompilationMap)
);

export function Page() {
  const data = useData<{ graph: CompilationGraph | null }>();
  if (data?.graph != null) heldGraph = data.graph;
  const graph = heldGraph ?? emptyGraph;
  const slug = usePageContext().routeParams?.slug ?? null;

  return h(HybridPage, {
    capabilities: {
      defaultMode: "content-primary",
      itemName: "Compilations",
      contentScroll: "page",
    },
    // `HybridPage` creates its own jotai scope, so page state has to be seeded
    // here rather than in an outer provider.
    initialAtoms: [
      [graphAtom, graph],
      [routeSlugAtom, slug],
    ],
    actions: h(HybridPersona),
    filterBar: h(CompilationToolbar),
    content: h([
      h(CompilationNotices),
      h(SelectionHeader),
      h(PointNotice),
      h(CompilationTree, {
        atoms: treeAtoms,
        editor: editAtoms,
        showSearch: false,
        editActions: memberActions,
        layout: "cards",
      }),
    ]),
    map: h(CompilationMap),
    assistant: h(CompilationAssistant),
    assistantIdle: assistantIdleAtom,
    wrap: (shell) =>
      h([
        h(RouteSlug, { key: "route", slug }),
        h(GraphKeeper, { key: "graph", missing: heldGraph == null }),
        h(PointLoader, { key: "point" }),
        shell,
      ]),
  });
}

/** The graph as last seen, for client navigations, whose data omits it. Always
 * set from the request's own data before it is read on the server. */
let heldGraph: CompilationGraph | null = null;

/** Keeps `heldGraph` current with saved edits, and fetches the graph when a
 * client navigation arrives from another page with none held. */
function GraphKeeper({ missing }: { missing: boolean }) {
  const graph = useAtomValue(graphAtom);
  const setGraph = useSetAtom(graphAtom);

  useEffect(() => {
    if (graph !== emptyGraph) heldGraph = graph;
  }, [graph]);

  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    fetchCompilationGraph()
      .then((fetched) => {
        if (cancelled) return;
        setGraph(fetched);
      })
      .catch((error) => {
        console.error("Could not load the compilation graph:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [missing, setGraph]);

  return null;
}

/** The frame's store outlives client navigation, which seeds it only once. */
function RouteSlug({ slug }: { slug: string | null }) {
  const setSlug = useSetAtom(routeSlugAtom);
  useEffect(() => {
    setSlug(slug);
  }, [slug, setSlug]);
  return null;
}
