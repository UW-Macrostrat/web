import { render } from "vike/abort";
import type { PageContextServer } from "vike/types";

import { nodeName } from "~/components/compilation-tree";
import { loadGraph } from "../catalog";

export async function data(pageContext: PageContextServer) {
  const graph = await loadGraph();
  const { slug } = pageContext.routeParams;
  const node = graph.nodes.find((n) => n.slug === slug);
  // An empty graph is the API being down, not an unknown slug
  if (graph.nodes.length > 0 && node == null) {
    throw render(404, `No source with the slug "${slug}"`);
  }

  let name = slug;
  if (node != null) name = nodeName(node);
  // A client navigation already holds the graph (see `page.ts`)
  if (pageContext.isClientSideNavigation) return { graph: null, name };
  return { graph, name };
}
