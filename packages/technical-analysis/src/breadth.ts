import {
  ensureKnownKeys,
  ErrorCode,
  InputError,
  requireArgumentObject,
  requireFiniteFields,
} from '@totalfinance/core';
import { requireBooleanWhenPresent } from './validate.js';

export interface NetAdvancesInput {
  /** Advancing members of the same universe and session as declines. */
  advances: number;
  declines: number;
  /** Scale net breadth to 1000 times net / participating members. Zero participation yields zero. */
  ratioAdjusted?: boolean;
}
/** Net advances for one supplied session. Unchanged constituents contribute to neither count. */
export function netAdvances(input: NetAdvancesInput): number {
  const name = 'netAdvances';
  requireArgumentObject(name, 'input', input);
  ensureKnownKeys(name, 'input', input, ['advances', 'declines', 'ratioAdjusted']);
  requireFiniteFields(name, input, ['advances', 'declines'], {
    exampleCall: 'netAdvances({ advances: 32, declines: 18 })',
  });
  const { advances, declines } = input;
  for (const [field, count] of [
    ['advances', advances],
    ['declines', declines],
  ] as const)
    if (!Number.isSafeInteger(count) || count < 0)
      throw new InputError(`netAdvances: ${field} must be a non-negative integer count.`, {
        code: ErrorCode.InputOutOfRange,
        context: { field, count },
      });
  const adjusted = requireBooleanWhenPresent(input.ratioAdjusted, name, 'ratioAdjusted');
  const net = advances - declines;
  return !adjusted ? net : net === 0 ? 0 : (net / (advances + declines)) * 1000;
}
