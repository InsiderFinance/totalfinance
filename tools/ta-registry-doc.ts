/**
 * Regenerate the technical-analysis indicator reference (`docs/guides/ta-indicators.md`) from the
 * live `@totalfinance/technical-analysis` registry. Run with `pnpm tsx tools/ta-registry-doc.ts`.
 */

import { fileURLToPath } from 'node:url';
import { writeGenerated } from './write-generated.js';
import { registryMarkdown } from '../packages/technical-analysis/src/registry.js';

const out = fileURLToPath(new URL('../docs/guides/ta-indicators.md', import.meta.url));

const CHAINING = `## Smooth one indicator with another

Pass the output of one indicator straight into the next. This is a 9-bar average of RSI:

\`\`\`ts
import { ema, rsi } from '@insiderfinance/totalfinance/technical-analysis';

const closes = Array.from({ length: 80 }, (_, i) => 100 + 5 * Math.sin(i / 3) + Math.cos(i * 1.7));

const smoothedRsi = ema(rsi(closes, { period: 14 }), { period: 9 });

console.log(smoothedRsi.length); // 80
console.log(smoothedRsi.findIndex(Number.isFinite)); // 22
\`\`\`

RSI starts with 14 \`NaN\` values, because it needs 14 price changes. The average starts at the first number, so
there is nothing to trim and the result still lines up with \`closes\`. In a live stream, \`next()\` returns \`null\`
until RSI is ready, so pass \`rsiValue ?? NaN\` to the average.

A missing price after the first number is a gap, and an average like this one is \`NaN\` from there on.
`;

/** The document's content, before formatting. Exported so the drift test can compare in memory. */
export function taIndicatorsMarkdown(): string {
  // The example goes between the introduction and the first table.
  return registryMarkdown().replace('\n## ', () => `\n${CHAINING}\n## `) + '\n';
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  await writeGenerated(out, taIndicatorsMarkdown());
  process.stdout.write(`wrote ${out}\n`);
}
