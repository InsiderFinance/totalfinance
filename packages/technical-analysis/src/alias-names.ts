import type { IndicatorAliasRow } from './aliases.js';

export const toArray = (x?: string | string[]): string[] =>
  x === undefined ? [] : Array.isArray(x) ? x : [x];

export const qualifiedTaapiNames = (row: IndicatorAliasRow): string[] =>
  toArray(row.taapi).map((name) => 'taapi:' + name);

export const externalNames = (row?: IndicatorAliasRow): string[] =>
  row === undefined
    ? []
    : [
        ...qualifiedTaapiNames(row),
        ...toArray(row.talib),
        ...toArray(row.pandas),
        ...(row.tradingview ? [row.tradingview] : []),
      ];
