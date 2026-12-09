/** A compilation page's lead, under the title its name is: what it is and
 * where it sits in the hierarchy. */

import { AnchorButton, Button, NonIdealState } from "@blueprintjs/core";
import hyper from "@macrostrat/hyper";
import { useAtomValue, useSetAtom } from "jotai";

import {
  formatArea,
  mapPageHref,
  nodeName,
  NodeTags,
  type CompilationGraph,
  type GraphNode,
} from "~/components/compilation-tree";

import {
  compilationHref,
  focusSlugAtom,
  graphAtom,
  pointAtom,
  pointGraphAtom,
  treeAtoms,
} from "./state";
import styles from "./main.module.sass";

const h = hyper.styled(styles);

/** Routes shown before the rest are folded into a count. */
const MAX_CHAINS = 4;
/** Stop enumerating routes here; a wide DAG has combinatorially many. */
const MAX_ROUTES = 50;

export function SelectionHeader() {
  const slug = useAtomValue(focusSlugAtom);
  // The whole catalog, so a point's partial graph doesn't cut chains short
  const graph = useAtomValue(graphAtom);
  const setFocus = useSetAtom(focusSlugAtom);
  if (slug == null) return null;

  const node = graph.nodes.find((n) => n.slug === slug);
  if (node == null) return null;

  let link = null;
  if (node.is_served) {
    link = h(AnchorButton, {
      icon: "map",
      minimal: true,
      small: true,
      href: mapPageHref(node),
      text: "Map page",
    });
  }

  return h("div.selection-header", [
    h("div.header-tags", [h(NodeTags, { node }), link]),
    h("div.header-stats", focusStats(node)),
    h(MemberOf, { graph, node, onSelect: setFocus }),
  ]);
}

/** Why the list is empty: the point's graph holds only maps covering it. */
export function PointNotice() {
  const absent = useAtomValue(treeAtoms.scopeAbsent);
  const point = useAtomValue(pointAtom);
  // While loading, the previous point's graph stands in and may lack it too
  const loaded = useAtomValue(pointGraphAtom) != null;
  const slug = useAtomValue(focusSlugAtom);
  const graph = useAtomValue(graphAtom);
  const setPoint = useSetAtom(pointAtom);
  if (!absent || point == null || !loaded) return null;

  const node = graph.nodes.find((n) => n.slug === slug);
  let description = "None of this compilation's maps cover the inspected point.";
  if (node != null && !node.is_compilation) {
    description = "This map doesn't cover the inspected point.";
  }

  return h(NonIdealState, {
    className: "point-notice",
    icon: "map-marker",
    title: "Nothing at this point",
    description,
    action: h(Button, {
      icon: "cross",
      text: "Clear location",
      onClick: () => setPoint(null),
    }),
  });
}

/** Every route from the top of the hierarchy down to the selection, one line
 * each, as the lexicon pages show a lithology's parents. */
function MemberOf({
  graph,
  node,
  onSelect,
}: {
  graph: CompilationGraph;
  node: GraphNode;
  onSelect: (slug: string) => void;
}) {
  const chains = parentChains(graph, node);
  if (chains.length === 0) return null;

  const shown = chains.slice(0, MAX_CHAINS);
  let more = null;
  if (chains.length > shown.length) {
    more = h("li.more-chains", `+${chains.length - shown.length} more`);
  }

  return h("div.member-of", [
    h("span.member-of-label", "Member of"),
    h("ul.member-chains", [
      ...shown.map((chain) =>
        h(
          "li.member-chain",
          { key: chain.map((n) => n.source_id).join("/") },
          h(ChainSteps, { chain, onSelect })
        )
      ),
      more,
    ]),
  ]);
}

function ChainSteps({ chain, onSelect }) {
  const steps = [];
  for (const step of chain) {
    if (steps.length > 0) {
      steps.push(h("span.chain-separator", { key: `sep-${step.source_id}` }, "›"));
    }
    steps.push(
      h(
        "a.chain-step",
        {
          key: step.source_id,
          href: compilationHref(step.slug),
          onClick: (evt) => {
            // A modified click opens a tab; a plain one keeps the query string
            if (evt.metaKey || evt.ctrlKey || evt.shiftKey) return;
            evt.preventDefault();
            onSelect(step.slug);
          },
        },
        nodeName(step)
      )
    );
  }
  return h("span.chain-steps", steps);
}

/** Ancestor routes, outermost compilation first, shortest routes first. */
function parentChains(graph: CompilationGraph, node: GraphNode): GraphNode[][] {
  const byId = new Map(graph.nodes.map((n) => [n.source_id, n]));
  const parents = new Map<number, number[]>();
  for (const edge of graph.edges) {
    const list = parents.get(edge.member_id) ?? [];
    list.push(edge.compilation_id);
    parents.set(edge.member_id, list);
  }

  const routes: GraphNode[][] = [];
  const walk = (id: number, above: GraphNode[], seen: Set<number>) => {
    if (routes.length >= MAX_ROUTES) return;
    const ups = parents.get(id) ?? [];
    if (ups.length === 0) {
      if (above.length > 0) routes.push([...above].reverse());
      return;
    }
    for (const up of ups) {
      const parent = byId.get(up);
      if (parent == null || seen.has(up)) continue;
      walk(up, [...above, parent], new Set(seen).add(up));
    }
  };
  walk(node.source_id, [], new Set([node.source_id]));
  return routes.sort((a, b) => a.length - b.length);
}

/** A leaf map has no members, so only a compilation gets a membership line. */
export function focusStats(node: GraphNode) {
  const parts: string[] = [`${node.slug} #${node.source_id}`];
  if (node.is_compilation) {
    parts.push(`${node.n_members} members`);
    if (node.n_sources !== node.n_members) {
      parts.push(`${node.n_sources} maps`);
    }
  }
  if (node.is_standalone) {
    parts.push("in no compilation");
  }
  const area = formatArea(node.area_km);
  if (area != null) parts.push(area);
  return parts.join(" · ");
}
