import { describe, expect, it } from 'vitest';
import { exportRedirect } from '../src/export-link';

const RISK = '/docs/totalfinance/reference/totalfinance/risk';
const hash = '#betaWeightedDelta';

describe('links to one export', () => {
  it('follows the first page to the page that declares the export', () => {
    const href = `https://www.totalfinance.io${RISK}/page-9${hash}`;
    expect(exportRedirect({ pathname: RISK, hash }, { href })).toBe(href);
  });

  it('returns to the first page when a numbered page no longer has the export', () => {
    expect(exportRedirect({ pathname: `${RISK}/page-2`, hash }, null)).toBe(`${RISK}${hash}`);
    expect(exportRedirect({ pathname: `${RISK}/page-12`, hash }, null)).toBe(`${RISK}${hash}`);
  });

  it('stays put on the entry itself, on an unknown name and without a name', () => {
    expect(exportRedirect({ pathname: `${RISK}/page-9`, hash }, {})).toBeNull();
    expect(exportRedirect({ pathname: RISK, hash: '#noSuchExport' }, null)).toBeNull();
    expect(exportRedirect({ pathname: `${RISK}/page-2`, hash: '' }, null)).toBeNull();
    expect(exportRedirect({ pathname: `${RISK}/page-2`, hash: '#' }, null)).toBeNull();
  });
});
