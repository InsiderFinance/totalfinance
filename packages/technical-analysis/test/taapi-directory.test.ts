import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';

const directory = JSON.parse(
  readFileSync(new URL('./golden/taapi-directory-2026-12-01.json', import.meta.url), 'utf8'),
) as string[];

it('accounts for every dated vendor endpoint exactly once, from code', () => {
  const listed = ta.VENDOR_ENDPOINTS.filter((e) => !(e.kind === 'report' && e.outsideDirectory));
  expect(listed.map((e) => e.endpoint).sort()).toEqual([...directory].sort());
  expect(new Set(ta.VENDOR_ENDPOINTS.map((e) => e.name)).size).toBe(ta.VENDOR_ENDPOINTS.length);
  const outside = ta.VENDOR_ENDPOINTS.filter((e) => e.kind === 'report' && e.outsideDirectory);
  expect(outside.map((e) => e.endpoint).sort()).toEqual(['srl', 'volumeprofile']);
  const counts = { indicator: 0, report: 0, withheld: 0 };
  for (const e of listed) counts[e.kind]++;
  expect(counts).toEqual({ indicator: 224, report: 37, withheld: 2 });
});

it('resolves each indicator mapping, exports each report function and withholds the rest', () => {
  for (const entry of ta.VENDOR_ENDPOINTS) {
    expect(ta.resolveVendorEndpoint(entry.name)).toBe(entry);
    if (entry.kind === 'indicator') {
      const resolved = ta.resolveIndicator(entry.name);
      expect(resolved?.name, entry.name).toBe(entry.indicator);
      for (const [key, value] of Object.entries(entry.parameters))
        expect(resolved?.defaults?.[key], `${entry.name}.${key}`).toEqual(value);
      for (const sdkName of Object.values(entry.parameterNames))
        expect(resolved?.parameters, `${entry.name} → ${sdkName}`).toContain(sdkName);
    } else if (entry.kind === 'report') {
      expect(ta[entry.functionName as keyof typeof ta], entry.name).toBeTypeOf('function');
      expect(ta.resolveIndicator(entry.name)).toBeUndefined();
    } else {
      expect(ta.resolveIndicator(entry.name)).toBeUndefined();
      for (const alternative of entry.alternatives)
        expect(ta.resolveIndicator(alternative), alternative).toBeDefined();
    }
  }
});

it('keeps the guide route table identical to the code catalog', () => {
  const guide = readFileSync(
    new URL('../../../docs/guides/ta-supplied-data.md', import.meta.url),
    'utf8',
  );
  const routes = new Map(
    [...guide.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|\s*`(\w+)`\s*\|/gm)].map((m) => [m[1]!, m[2]!]),
  );
  const reports = ta.VENDOR_ENDPOINTS.filter(
    (e): e is ta.VendorReportEndpoint => e.kind === 'report' && !e.outsideDirectory,
  );
  expect(Object.fromEntries([...routes].sort())).toEqual(
    Object.fromEntries(reports.map((e) => [e.endpoint, e.functionName]).sort()),
  );
});
