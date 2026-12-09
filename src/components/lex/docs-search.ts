/**
 * Documentation search: the omnibar's second source, beside the lexicon
 * (`./search`). It matches in the browser against a MiniSearch index of the
 * documentation and site pages, built by `@macrostrat-web/text-toolchain`.
 */
import type MiniSearch from "minisearch";

export const DOCS_SEARCH_TYPE = "documentation";

export interface DocsSearchItem {
  key: string;
  type: typeof DOCS_SEARCH_TYPE;
  name: string;
  /** The top-level section the page sits under ("Maps", "About"). */
  details?: string;
  section: string;
  href: string;
}

const SECTION_LABELS = { docs: "Documentation", site: "Site pages" };

const SEARCH_OPTIONS = {
  prefix: true,
  fuzzy: 0.2,
  combineWith: "AND",
  boost: { title: 4, headings: 2 },
};

// Lexicon matches share the list, so documentation takes only a few rows.
const MAX_RESULTS = 6;

let indexPromise: Promise<MiniSearch> | null = null;

async function createIndex(): Promise<MiniSearch> {
  const [{ default: MiniSearchClass }, { index, options }] = await Promise.all([
    import("minisearch"),
    import("virtual:docs-search-index"),
  ]);
  return MiniSearchClass.loadJSON(index, options);
}

/** Start fetching the index; the omnibar calls this when it opens. */
export function loadDocsIndex(): Promise<MiniSearch> {
  if (indexPromise == null) {
    indexPromise = createIndex().catch((err) => {
      indexPromise = null;
      throw err;
    });
  }
  return indexPromise;
}

export async function searchDocs(query: string): Promise<DocsSearchItem[]> {
  const index = await loadDocsIndex();
  const hits = index.search(query, SEARCH_OPTIONS as any).slice(0, MAX_RESULTS);

  // Documentation before site pages, each keeping its relevance order.
  const kinds = Object.keys(SECTION_LABELS);
  hits.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));

  return hits.map((hit) => ({
    key: `${DOCS_SEARCH_TYPE}:${hit.href}`,
    type: DOCS_SEARCH_TYPE,
    name: hit.title,
    details: hit.section,
    section: SECTION_LABELS[hit.kind] ?? SECTION_LABELS.docs,
    href: hit.href,
  }));
}
