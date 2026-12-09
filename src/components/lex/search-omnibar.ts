/**
 * The site's single search surface: a Blueprint `Omnibar` over two sources,
 * the API v2 `defs/autocomplete` route for the lexicon (`./search`) and an
 * in-browser index of the documentation (`./docs-search`). Mounted once by the
 * `/lex` layout, the homepage, the site pages and the documentation, and opened
 * from the header control, the lexicon's own prompt, or ⌘K / ctrl-K.
 *
 * Rows are categorized into sections (see `categorizeLexResults`) instead of
 * carrying a per-row type tag, and lithologies / environments / intervals render
 * as standardized `@macrostrat/data-components` tags — colored from the joined
 * definition record, with the lithology/environment type or the interval's age
 * range as the tag's detail. Every row carries its ID, right-aligned.
 */
import hyper from "@macrostrat/hyper";
import styles from "./search.module.sass";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Menu, MenuDivider, MenuItem } from "@blueprintjs/core";
import { Omnibar } from "@blueprintjs/select";
import { navigate } from "vike/client/router";
import { atom, useAtom, useSetAtom } from "jotai";
import { usePageContext } from "vike-react/usePageContext";
import { apiV2Prefix } from "@macrostrat-web/settings";
import {
  MacrostratDataProvider,
  useMacrostratDefs,
} from "@macrostrat/data-provider";
import { Identifier, Tag } from "@macrostrat/data-components";
import {
  categorizeLexResults,
  fetchLexSearch,
  MIN_QUERY_LENGTH,
  type LexSearchItem,
} from "./search";
import {
  DOCS_SEARCH_TYPE,
  loadDocsIndex,
  searchDocs,
  type DocsSearchItem,
} from "./docs-search";

type SearchItem = LexSearchItem | DocsSearchItem;

function isDocsItem(item: SearchItem): item is DocsSearchItem {
  return item.type === DOCS_SEARCH_TYPE;
}

const h = hyper.styled(styles);

const DEBOUNCE_MS = 250;

/** Whether the lexicon omnibar is open. Shared so any page (or the layout
 * header) can open the single mounted instance. */
export const lexSearchOpenAtom = atom(false);

export function useOpenLexSearch() {
  const setOpen = useSetAtom(lexSearchOpenAtom);
  return useCallback(() => setOpen(true), [setOpen]);
}

/** Debounced cross-lexicon search for a live query string. */
function useLexSearch(query: string, active: boolean) {
  const [results, setResults] = useState<LexSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = query.trim();
    controller.current?.abort();
    if (!active || q.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const ctrl = new AbortController();
    controller.current = ctrl;
    const timeout = setTimeout(async () => {
      try {
        const rows = await fetchLexSearch(q, ctrl.signal);
        if (!ctrl.signal.aborted) setResults(rows as LexSearchItem[]);
      } catch (err) {
        if (!ctrl.signal.aborted) setResults([]);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timeout);
      ctrl.abort();
    };
  }, [query, active]);

  return { results, loading };
}

/** Documentation matches for a live query. The index is local, so no debounce. */
function useDocsSearch(query: string, active: boolean) {
  const [results, setResults] = useState<DocsSearchItem[]>([]);

  // Fetch the index when the omnibar opens, ahead of the first keystroke.
  useEffect(() => {
    if (active) loadDocsIndex().catch(() => {});
  }, [active]);

  useEffect(() => {
    const q = query.trim();
    if (!active || q.length < MIN_QUERY_LENGTH) {
      setResults([]);
      return;
    }
    let cancelled = false;
    searchDocs(q)
      .then((items) => {
        if (!cancelled) setResults(items);
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      });
    return () => {
      cancelled = true;
    };
  }, [query, active]);

  return results;
}

/** Documentation leads on its own pages; elsewhere the lexicon does. */
function useMergedResults(lexItems: LexSearchItem[], docsItems: DocsSearchItem[]) {
  const { urlPathname } = usePageContext();
  const docsFirst = urlPathname?.startsWith("/docs") ?? false;
  return useMemo(() => {
    if (docsFirst) return [...docsItems, ...lexItems];
    return [...lexItems, ...docsItems];
  }, [lexItems, docsItems, docsFirst]);
}

/**
 * Join matches against the lexicon definition tables and order them into
 * sections. The definition maps are small and cached by
 * `MacrostratDataProvider`, so this costs one fetch each the first time the
 * omnibar is opened.
 */
function useCategorizedResults(results: LexSearchItem[]) {
  const lithologies = useMacrostratDefs("lithologies", null);
  const environments = useMacrostratDefs("environments", null);
  const intervals = useMacrostratDefs("intervals", null, null);

  return useMemo(
    () =>
      categorizeLexResults(results, { lithologies, environments, intervals }),
    [results, lithologies, environments, intervals]
  );
}

function DocsSearchRow({ item }: { item: DocsSearchItem }) {
  return h("div.lex-search-row", [
    h("span.result-name", [
      item.name,
      h.if(item.details != null)("span.result-details", item.details),
    ]),
  ]);
}

function LexSearchRow({ item }: { item: LexSearchItem }) {
  let label;
  if (item.color != null) {
    // Lithology / environment / interval: the standardized colored tag.
    label = h(Tag, {
      name: item.name,
      color: item.color,
      details: item.details,
      size: "small",
    });
  } else {
    label = h("span.result-name", [
      item.name,
      h.if(item.details != null)("span.result-details", item.details),
    ]);
  }

  // Wrapped rather than passing `className` — `hyper.styled` only scopes classes
  // written in a tag string, not ones handed to a component as a prop.
  return h("div.lex-search-row", [
    label,
    h("span.result-id", h(Identifier, { id: item.id })),
  ]);
}

function renderResult(item: SearchItem, { handleClick, modifiers }) {
  let text;
  if (isDocsItem(item)) {
    text = h(DocsSearchRow, { item });
  } else {
    text = h(LexSearchRow, { item });
  }
  return h(MenuItem, {
    key: item.key,
    active: modifiers.active,
    disabled: modifiers.disabled,
    onClick: handleClick,
    text,
    roleStructure: "listoption",
  });
}

/** Insert a section heading wherever the section changes. Item order already
 * matches section order (`categorizeLexResults`), so this is a single pass.
 *
 * Note: supplying `itemListRenderer` bypasses Blueprint's own empty-state slot,
 * so the `noResults` node has to be rendered here rather than passed as a prop.
 */
function renderResultList(
  { filteredItems, renderItem, itemsParentRef },
  emptyState: React.ReactNode
) {
  const children = [];
  let lastSection: string | null = null;
  filteredItems.forEach((item: SearchItem, index: number) => {
    if (item.section !== lastSection) {
      lastSection = item.section;
      children.push(
        h(MenuDivider, { key: `section-${item.section}`, title: item.section })
      );
    }
    children.push(renderItem(item, index));
  });
  if (children.length === 0) {
    if (emptyState == null) {
      return null;
    }
    children.push(emptyState);
  }
  return h(
    "div.lex-search-results",
    h(Menu, { ulRef: itemsParentRef }, children)
  );
}

function LexSearchOmnibar({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const { results, loading } = useLexSearch(query, isOpen);

  // However it closes (Escape, the backdrop, ⌘K), it reopens empty.
  useEffect(() => {
    if (!isOpen) setQuery("");
  }, [isOpen]);
  const lexItems = useCategorizedResults(results);
  const docsItems = useDocsSearch(query, isOpen);
  const items = useMergedResults(lexItems, docsItems);

  const onItemSelect = useCallback(
    (item: SearchItem) => {
      onClose();
      navigate(item.href);
    },
    [onClose]
  );

  let emptyMessage = null;
  let emptyState = null;
  if (loading) {
    emptyMessage = "Searching…";
  } else if (query.trim().length >= MIN_QUERY_LENGTH) {
    emptyMessage = "No matches";
  }
  if (emptyMessage != null) {
    emptyState = h(MenuItem, {
      disabled: true,
      text: emptyMessage,
      key: "empty",
    });
  }

  return h(Omnibar<SearchItem>, {
    isOpen,
    onClose,
    query,
    onQueryChange: setQuery,
    items,
    // Each source does its own matching; don't re-filter in the browser.
    itemListPredicate: (_query, _items) => _items,
    itemRenderer: renderResult,
    itemListRenderer: (props) => renderResultList(props, emptyState),
    onItemSelect,
    resetOnSelect: true,
    overlayProps: { portalClassName: styles["lex-search-portal"] },
    inputProps: {
      placeholder:
        "Search Macrostrat: names, lithologies, intervals, documentation…",
    },
  });
}

/** Is this a ⌘K / ctrl-K keydown? */
function isSearchHotkey(event: KeyboardEvent) {
  return (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
}

/**
 * Hosts the single omnibar instance (mounted by the `/lex` layout) and owns the
 * ⌘K hotkey. The omnibar and its definition joins are mounted lazily on first
 * open, so an untouched lexicon page pays nothing for it.
 */
export function LexSearchHost() {
  const [isOpen, setOpen] = useAtom(lexSearchOpenAtom);
  const [everOpened, setEverOpened] = useState(false);
  const close = useCallback(() => setOpen(false), [setOpen]);

  useEffect(() => {
    if (isOpen) setEverOpened(true);
  }, [isOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isSearchHotkey(event)) return;
      event.preventDefault();
      setOpen((open) => !open);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

  if (!everOpened) return null;

  return h(
    MacrostratDataProvider,
    { baseURL: apiV2Prefix },
    h(LexSearchOmnibar, { isOpen, onClose: close })
  );
}

interface LexSearchButtonProps {
  minimal?: boolean;
  large?: boolean;
  text?: string;
  className?: string;
}

/** Opens the omnibar. Rendered small in the lex page header, and large in the
 * middle of the lexicon homepage. */
export function LexSearchButton({
  minimal = true,
  large = false,
  text = "Search",
  className,
}: LexSearchButtonProps) {
  const openSearch = useOpenLexSearch();

  return h(
    Button,
    {
      className,
      minimal,
      large,
      small: !large,
      icon: "search",
      onClick: openSearch,
      "aria-label": text,
    },
    [h("span.label", text)]
  );
}

/** The lex page-header control: the compact search button. */
export function LexSearchControl() {
  return h("div.lex-search-control", h(LexSearchButton));
}

/** The lexicon homepage's central call to action. */
export function LexSearchPrompt() {
  return h("div.lex-search-prompt", [
    h(LexSearchButton, {
      // The one action that page is really offering: it takes the house purple
      // through the shared `pz-important-button` role (src/styles).
      className: "pz-important-button",
      minimal: false,
      large: true,
      text: "Search the lexicon",
    }),
  ]);
}

/**
 * The site's search control: a minimal button that opens the omnibar, worded
 * for the whole site rather than for the lexicon. A field-shaped control would
 * promise typing in place; the typing happens in the omnibar.
 *
 * It searches the lexicon's autocomplete (`./search`) and the documentation
 * (`./docs-search`); columns, map sources and projects are further sources to
 * add behind the same control.
 */
export function SiteSearchPrompt({
  text = "Search Macrostrat",
}: {
  text?: string;
}) {
  const openSearch = useOpenLexSearch();
  const hotkeyLabel = useHotkeyLabel();

  return h(
    Button,
    {
      className: styles["site-search-prompt"],
      minimal: true,
      icon: "search",
      onClick: openSearch,
      "aria-label": text,
      endIcon: h("span.site-search-hotkey", hotkeyLabel),
    },
    text
  );
}

/** The platform's modifier, resolved after mount: `navigator` is absent on the
 * server, and picking the label during render would hydrate a Mac's ⌘K onto
 * every other platform. */
function useHotkeyLabel() {
  const [label, setLabel] = useState("⌘K");
  useEffect(() => setLabel(getHotkeyLabel()), []);
  return label;
}

function getHotkeyLabel() {
  const isApple = /Mac|iPhone|iPad/.test(
    navigator.platform ?? navigator.userAgent ?? ""
  );
  return isApple ? "⌘K" : "Ctrl+K";
}
