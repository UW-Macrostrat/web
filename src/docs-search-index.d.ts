declare module "virtual:docs-search-index" {
  export const options: { fields: string[]; storeFields: string[] };
  /** A serialized MiniSearch index, for `MiniSearch.loadJSON`. */
  export const index: string;
}
