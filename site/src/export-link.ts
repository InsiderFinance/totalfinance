/**
 * Where a link to one export (`/reference/…/risk#betaWeightedDelta`) has to go next, or null when it
 * is already in the right place. Large modules are split across numbered pages and a new export can
 * move others to the next page. On the module's first page every export is either an entry or a link
 * (`href`) to the page that declares it; a numbered page without the export returns to the first page.
 */
export function exportRedirect(
  { pathname, hash }: { pathname: string; hash: string },
  target: { href?: string | undefined } | null,
): string | null {
  if (hash.length < 2) return null;
  if (target) return target.href ?? null;
  const firstPage = pathname.replace(/\/page-\d+$/, '');
  return firstPage === pathname ? null : `${firstPage}${hash}`;
}
