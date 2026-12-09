export function pageInfo(pageContext) {
  return { name: pageContext.data?.name ?? pageContext.routeParams?.slug };
}
