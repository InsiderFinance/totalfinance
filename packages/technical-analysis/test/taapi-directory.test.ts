import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';

it('accounts for every dated vendor endpoint once using a discoverable study or a documented callable', () => {
  const directory = JSON.parse(
    readFileSync(new URL('./golden/taapi-directory-2026-12-01.json', import.meta.url), 'utf8'),
  ) as string[];
  const guide = readFileSync(
    new URL('../../../docs/guides/ta-supplied-data.md', import.meta.url),
    'utf8',
  );
  const routes = new Map(
    [...guide.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|\s*`(\w+)`\s*\|/gm)].map((m) => [m[1]!, m[2]!]),
  );
  const mapped = ta.ALIAS_TABLE.flatMap((r) => r.taapi ?? []);
  expect(new Set([...routes.keys(), ...mapped]).size).toBe(263);
  expect([...routes.keys(), ...mapped].sort()).toEqual(directory);
  for (const name of mapped)
    expect(ta.resolveIndicator('taapi:' + name)?.indicator).toBeTypeOf('function');
  for (const name of routes.values())
    expect(ta[name as keyof typeof ta], name).toBeTypeOf('function');
  expect(ta.resolveIndicator('taapi:pd')).toBeUndefined();
});
