'use client';
import { useEffect } from 'react';
import { exportRedirect } from '@/src/export-link';

/**
 * Keeps links to a single export working, whatever numbered page declares it. The browser does this
 * because the server never sees the `#name` part of a URL.
 */
export function ExportHash() {
  useEffect(() => {
    const follow = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      const next = exportRedirect(
        window.location,
        target && { href: target instanceof HTMLAnchorElement ? target.href : undefined },
      );
      if (next) window.location.replace(next);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  return null;
}
