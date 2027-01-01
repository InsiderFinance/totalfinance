'use client';
import { useEffect } from 'react';

/**
 * Keeps links to a single export working. Large modules are split across numbered pages and a new
 * export can move others to the next page, but the server never sees the `#name` part of a URL. On
 * the module's first page `#name` finds the link to the export's current page, and this follows it.
 * On a numbered page that no longer has the export, this goes back to the first page to look it up.
 */
export function ExportHash() {
  useEffect(() => {
    const follow = () => {
      const { hash, pathname } = window.location;
      if (hash.length < 2) return;
      const target = document.getElementById(hash.slice(1));
      const firstPage = pathname.replace(/\/page-\d+$/, '');
      if (target instanceof HTMLAnchorElement) window.location.replace(target.href);
      else if (!target && firstPage !== pathname) window.location.replace(`${firstPage}${hash}`);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  return null;
}
