import { redirect } from "vike/abort";
import type { PageContextServer } from "vike/types";

import { loadGraph } from "./catalog";

export async function data(pageContext: PageContextServer) {
  // The selection was a query parameter before it was a page
  const focus = pageContext.urlParsed.search.focus;
  if (focus != null) {
    throw redirect(`/dev/map/compilations/${encodeURIComponent(focus)}`);
  }
  // A client navigation already holds the graph (see `page.ts`)
  if (pageContext.isClientSideNavigation) return { graph: null };
  return { graph: await loadGraph() };
}
