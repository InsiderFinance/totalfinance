# What a trade cost, what it needs, and the odds of losing too much

Four functions in `@insiderfinance/totalfinance/risk` answer questions that come up around a trade.
Each takes one object and returns `{ value, assumptions, diagnostics }`. Every block below runs in CI
(`docs/examples/guides.test.ts`).

| Question                                                    | Function                  |
| ----------------------------------------------------------- | ------------------------- |
| What did this order really cost me?                         | `implementationShortfall` |
| How far must the stock move today to pay for my theta?      | `gammaThetaBreakeven`     |
| With my win rate and bet size, what are the odds I blow up? | `riskOfRuin`              |
| Where should a market maker quote when inventory builds up? | `marketMakingQuotes`      |

## What an order cost

`implementationShortfall` compares an order with trading all of it, free, at the price when you
decided. A positive number is a cost, for buys and sells.

You decide to buy 1,000 shares at $10.00. The order arrives at $10.05, 700 shares fill at $10.07, and
the stock closes at $10.08 with 300 shares never bought.

```ts
import { implementationShortfall } from '@insiderfinance/totalfinance/risk';

const { value: cost } = implementationShortfall({
  side: 'buy',
  decisionPrice: 10,
  orderQuantity: 1_000,
  fills: [{ price: 10.07, quantity: 700 }],
  arrivalPrice: 10.05,
  closingPrice: 10.08,
  fees: 14,
});

const cents = (amount: number | undefined) => Math.round(amount! * 100);
if (cents(cost.delay) !== 3_500) throw new Error('$35: the price rose before the order arrived');
if (cents(cost.trading) !== 1_400) throw new Error('$14: filled above the arrival price');
if (cents(cost.opportunity) !== 2_400) throw new Error('$24: the 300 shares never bought');
if (cents(cost.total) !== 8_700) throw new Error('$87 with fees, or 87 basis points');
```

- `delay` and `trading` appear only when you pass `arrivalPrice`.
- `closingPrice` is required when anything is unfilled, because the missed part has no cost without it.
- For option contracts, pass `multiplier: 100`.
- To measure against VWAP or TWAP, pass that price as `decisionPrice`.

`marketImpact` estimates this cost before you trade. `implementationShortfall` measures it after.

## The move that pays for theta

An option buyer pays theta every day and earns it back when the stock moves. `gammaThetaBreakeven`
finds the move where the two cancel, for a position whose delta is hedged. It takes the Greeks you
already have, so it works for one option or a whole spread.

```ts
import { blackScholes } from '@insiderfinance/totalfinance/options';
import { gammaThetaBreakeven } from '@insiderfinance/totalfinance/risk';

const { gamma, theta } = blackScholes.greeks({
  type: 'call',
  spot: 100,
  strike: 100,
  timeToExpiryYears: 30 / 365,
  riskFreeRate: 0,
  volatility: 0.3,
});

const { value: day } = gammaThetaBreakeven({
  spot: 100,
  gamma,
  theta,
  realizedVolatility: 0.4,
});
if (day.breakevenMove!.toFixed(2) !== '1.57') throw new Error('the stock must move $1.57 today');
if (day.breakevenVolatility!.toFixed(4) !== '0.3000') throw new Error('the implied volatility');
if (day.profitsWhen !== 'realized-above-breakeven') throw new Error('long gamma wants movement');
if (!(day.expectedPnl! > 0)) throw new Error('40% realized beats the 30% paid');
```

For an option seller, `profitsWhen` is `'realized-below-breakeven'`. When gamma and theta have the
same sign, no move makes them cancel, so the breakeven fields are `null` with a warning.

Theta counts calendar days. From Friday's close to Monday's, pass `holdingDays: 3` to see the move that
pays for the whole weekend. `expectedPnl` spreads your volatility evenly over those calendar days too,
so it is too generous over a weekend, when the market is mostly closed, and too low on a trading
day.

Two things are left out:

- **Interest.** The example uses a zero rate. At 4.5%, theta includes interest, and the same option gives
  31.6% from the call and 28.3% from the put. Take the Greeks from a price with `riskFreeRate: 0` and no
  dividends when you want the volatility alone.
- **Larger changes.** Vega, and the way gamma changes as the stock moves, are ignored. Use it for days,
  not months.

## The odds of losing too much

`riskOfRuin` takes your win rate, payoff and bet size and returns the probability of losing a set
share of your account within a number of trades. It is calculated exactly, not simulated.

```ts
import { riskOfRuin } from '@insiderfinance/totalfinance/risk';

const plan = {
  winProbability: 0.45,
  winAmount: 1.5, // A winner makes 1.5 times what a loser loses.
  sizing: 'fixed-fraction' as const,
  tradeCount: 200,
  lossLimit: 0.2,
};
const careful = riskOfRuin({ ...plan, riskPerTrade: 0.02 }).value;
const aggressive = riskOfRuin({ ...plan, riskPerTrade: 0.05 }).value;
if (careful.ruinProbability.toFixed(2) !== '0.16') throw new Error('16% at 2% a trade');
if (!(aggressive.ruinProbability > 0.5)) throw new Error('more than half at 5% a trade');
if (careful.consecutiveLossesToRuin !== 12) throw new Error('12 losses in a row reach the limit');
```

`sizing` is required because it changes the answer. `'fixed-fraction'` risks a share of what you have
now, so bets shrink as you lose. `'fixed-amount'` risks the same amount every time.

Add `profitTarget` to ask which limit comes first. This is a $100,000 evaluation account that passes
at +8% and fails at −10%, risking $1,000 a trade:

```ts
const { value: evaluation } = riskOfRuin({
  winProbability: 0.5,
  winAmount: 1.2,
  riskPerTrade: 0.01,
  sizing: 'fixed-amount',
  tradeCount: 100,
  lossLimit: 0.1,
  profitTarget: 0.08,
});
const { ruinProbability, targetProbability, unresolvedProbability } = evaluation;
if (!(targetProbability! > ruinProbability)) throw new Error('passing is more likely than failing');
const all = ruinProbability + targetProbability! + unresolvedProbability;
if (Math.abs(all - 1) > 1e-12) throw new Error('fail, pass or neither: nothing else can happen');
```

The model assumes every trade has the same odds and payoff and that trades do not affect each other.
Real losses often come in clusters, so the true odds can be worse. The loss is measured from your starting
balance, not from your best balance so far. `kellyBet` answers the related question of how much to bet.

## Where to quote

`marketMakingQuotes` is the Avellaneda–Stoikov model. It centres the bid and ask on a price that moves
away from the mid as inventory builds, so the next fill is more likely to bring you back to flat.
Inventory counts in the size you quote. Here one unit is 100 shares.

```ts
import { marketMakingQuotes } from '@insiderfinance/totalfinance/risk';

const session = {
  midPrice: 100,
  volatility: 0.3, // Annualized, like every volatility in the library.
  timeRemainingYears: 1 / 252,
  riskAversion: 0.005, // Each unit held moves both quotes by about 1.8 cents.
  fillRateDecay: 20, // Fills fall by about 18% for each extra cent of distance.
};
const flat = marketMakingQuotes({ ...session, inventory: 0 }).value;
if (flat.bidPrice.toFixed(2) !== '99.94') throw new Error('6 cents below the mid');
if (flat.askPrice.toFixed(2) !== '100.06') throw new Error('6 cents above the mid');

const long = marketMakingQuotes({ ...session, inventory: 2 }).value; // Long 200 shares.
if (long.bidPrice.toFixed(2) !== '99.91') throw new Error('less keen to buy more');
if (long.askPrice.toFixed(2) !== '100.02') throw new Error('keener to sell');
```

`fillRateDecay` and `riskAversion` are yours to set. Estimate the first from how often your own
orders fill at each distance. Start the second small and raise it until inventory stays where you want
it. The model ignores tick size, fees and your place in the queue. A quote that crosses the mid comes
back with a warning, because posting it would take liquidity. At four units here, the ask is below
the mid.

## Sources

- Perold, A. F. (1988). "The Implementation Shortfall: Paper versus Reality". _Journal of Portfolio
  Management_ 14(3), 4–9.
- Hull, J. C. _Options, Futures, and Other Derivatives_, chapter "The Greek Letters".
- Feller, W. (1968). _An Introduction to Probability Theory and Its Applications_, volume I, 3rd
  edition, chapter XIV.
- Avellaneda, M. and Stoikov, S. (2008). "High-frequency trading in a limit order book". _Quantitative
  Finance_ 8(3), 217–224.

The tests check the four functions against values computed outside this library. The
[specification](../specs/trade-costs-and-position-odds.md) lists them.
