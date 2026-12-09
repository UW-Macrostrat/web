/** A full-text index of the content tree, built once per Vite start and served
 * to the browser as the `virtual:docs-search-index` module. */
import MiniSearch from "minisearch";
import matter from "gray-matter";
import { readFileSync } from "fs";
import { join } from "path";
import type { Plugin } from "vite";
import type { PermalinkIndex } from "./utils.ts";

export const SEARCH_INDEX_MODULE = "virtual:docs-search-index";

// The browser must load the index with the options it was built with.
export const searchIndexOptions = {
  fields: ["title", "headings", "body"],
  storeFields: ["title", "href", "kind", "section"],
};

export interface SearchRecord {
  id: string;
  href: string;
  title: string;
  /** Documentation pages, or site pages rendered at their own `route`. */
  kind: "docs" | "site";
  /** Title of the top-level section the page sits under, if any. */
  section?: string;
  headings: string;
  body: string;
}

export function buildSearchRecords(
  contentDir: string,
  permalinkIndex: PermalinkIndex,
  prefix: string
): SearchRecord[] {
  const routeTitles = new Map<string, string>();
  for (const page of Object.values(permalinkIndex)) {
    if (page.route != null) routeTitles.set(page.route, page.title);
  }

  const records: SearchRecord[] = [];
  for (const [permalink, page] of Object.entries(permalinkIndex)) {
    const source = readFileSync(join(contentDir, page.contentFile), "utf8");
    const { content } = matter(source);

    let kind: SearchRecord["kind"] = "docs";
    let href = permalink;
    let section = docsSection(permalink, permalinkIndex, prefix);
    if (page.route != null) {
      kind = "site";
      href = page.route;
      section = routeTitles.get(topLevel(page.route, ""));
    }
    if (section === page.title) section = undefined;

    records.push({
      id: href,
      href,
      title: page.title,
      kind,
      section,
      headings: headingText(content),
      body: plainText(content),
    });
  }
  return records;
}

export function buildSearchIndex(records: SearchRecord[]): string {
  const index = new MiniSearch<SearchRecord>(searchIndexOptions);
  index.addAll(records);
  return JSON.stringify(index);
}

export function searchIndexPlugin(
  contentDir: string,
  permalinkIndex: PermalinkIndex,
  prefix: string
): Plugin {
  const resolvedId = "\0" + SEARCH_INDEX_MODULE;
  return {
    name: "macrostrat:docs-search-index",
    resolveId(id) {
      if (id === SEARCH_INDEX_MODULE) return resolvedId;
    },
    load(id) {
      if (id !== resolvedId) return;
      const records = buildSearchRecords(contentDir, permalinkIndex, prefix);
      const index = buildSearchIndex(records);
      // A string, since the browser parses JSON faster than an object literal.
      return [
        `export const options = ${JSON.stringify(searchIndexOptions)};`,
        `export const index = ${JSON.stringify(index)};`,
      ].join("\n");
    },
  };
}

/** `/docs/maps/ingestion` -> `/docs/maps`; `/about/people` -> `/about`. */
function topLevel(href: string, prefix: string): string {
  const rest = href.slice(prefix.length).replace(/^\//, "");
  return `${prefix}/${rest.split("/")[0]}`;
}

function docsSection(
  permalink: string,
  permalinkIndex: PermalinkIndex,
  prefix: string
): string | undefined {
  const base = prefix.replace(/\/+$/, "");
  return permalinkIndex[topLevel(permalink, base)]?.title;
}

function headingText(markdown: string): string {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, "");
  const headings = [];
  for (const m of withoutCode.matchAll(/^#{1,4}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    headings.push(plainText(m[1]));
  }
  return headings.join("\n");
}

/** Markdown reduced to its words: enough for matching, not for display. */
function plainText(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\w-]*/g, " ")
    .replace(/\[![\w-]+\]/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
