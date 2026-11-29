// Scalp bot for make.fun btc-race-4h-20261129-1500: long-only cbBTC/USDC on
// 1-minute bars (agent-fun/bars-replay/v1).
//
// Idea: the dev window drifts up overall (+1% over 24h) but is choppy flat
// for long stretches, and a full-size round trip costs ~26 bps, so neither
// rare big trades nor frantic 1-minute mean reversion pay. This bot instead
// rides the medium trend and trades it in minimum-size slices, so one trend
// cycle produces up to twenty filled orders (ten buys in, ten sells out)
// while the position itself stays invested through the trend:
//
//   - Trend: EMA(10) of closes against EMA(60). When the fast average sits
//     at least 8 bps above the slow one the bot wants to be long; when it
//     falls to 3 bps below the slow one the bot wants to be flat. The gap
//     between the two thresholds is hysteresis: it stops the bot flipping
//     on every wobble of the averages in sideways markets.
//   - Slicing: each bar the bot moves at most one 100 USDC slice toward its
//     target (one buy while scaling in, one sell while scaling out). 100 USDC
//     is the smallest buy the replay accepts, so impact per fill stays near
//     2 bps and the fill count per trend cycle is maximised. Sell slices are
//     sized at 101 USDC and rounded up, because a sell worth a fraction under
//     100 USDC at the latest close is refused as below the minimum.
//   - A flip is only allowed 10 bars after the previous one, so a single
//     noisy bar cannot reverse the target twice in a row.
//
// Everything is deterministic: integer money, float64 averages updated the
// same way every run, no clock, no randomness, no files, no environment.
// The bot never writes any output folder, so there is nothing to delete or
// re-mode. Orders are decided from the harness-reported account each batch,
// so a rejected fill can never desync the bot's view of its position.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const FAST_SPAN = 10;
const SLOW_SPAN = 60;
/** Enter the long target once fast EMA is this far above slow EMA, in bps. */
const ENTER_GAP_BPS = 8;
/** Leave the long target once fast EMA is this far below slow EMA, in bps. */
const EXIT_GAP_BPS = -3;
/** Bars that must pass between target flips. */
const FLIP_COOLDOWN_BARS = 10;
/** One slice, in micro-USDC: 100 USDC, the replay's minimum buy. */
const SLICE_USDC = 100_000_000n;
/** A sell slice is sized a little above the minimum buy: the replay refuses
 * a sell worth under 100 USDC at the latest close, and a truncated quantity
 * for exactly 100 USDC can land a fraction under it. */
const SELL_SLICE_USDC = 101_000_000n;
/** Only scale in while the position is below this share of equity. */
const FULL_NUM = 95n;
const FULL_DEN = 100n;
const MAX_SLIPPAGE_BPS = 250;

interface Average {
  span: number;
  warm: number[];
  value: number | null;
}

function stepAverage(a: Average, close: number): void {
  if (a.value !== null) {
    a.value += (2 / (a.span + 1)) * (close - a.value);
    return;
  }
  a.warm.push(close);
  if (a.warm.length === a.span) {
    a.value = a.warm.reduce((sum, x) => sum + x, 0) / a.span;
  }
}

/** Quantity of the symbol worth `notional` quote units at `close`, rounded
 * up so the worth is never a fraction under the notional. */
function qtyFor(state: BarsState, close: bigint, notional: bigint): bigint {
  const symbol = state.symbols.get(SYMBOL);
  if (symbol === undefined) return 0n;
  const quoteScale = BigInt(state.hello.capital.quote_scale);
  const scale = BigInt(symbol.qty_scale + symbol.price_scale);
  const num = notional * 10n ** scale;
  const den = close * 10n ** quoteScale;
  return (num + den - 1n) / den;
}

const fast: Average = { span: FAST_SPAN, warm: [], value: null };
const slow: Average = { span: SLOW_SPAN, warm: [], value: null };
let targetLong = false;
let lastFlipSeq = -1000000;

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    const bars = batch.bars.filter((b) => b.symbol === SYMBOL);
    if (bars.length === 0) return [];
    const bar = bars[0];
    const close = Number(bar.c);
    stepAverage(fast, close);
    stepAverage(slow, close);
    if (fast.value === null || slow.value === null) return [];

    const gapBps = ((fast.value - slow.value) / slow.value) * 10000;
    if (gapBps >= ENTER_GAP_BPS && !targetLong && state.seq - lastFlipSeq >= FLIP_COOLDOWN_BARS) {
      targetLong = true;
      lastFlipSeq = state.seq;
    } else if (gapBps <= EXIT_GAP_BPS && targetLong && state.seq - lastFlipSeq >= FLIP_COOLDOWN_BARS) {
      targetLong = false;
      lastFlipSeq = state.seq;
    }

    const held = state.positions.get(SYMBOL);
    const heldQty = held === undefined ? 0n : held.qty;
    const heldValue = state.value(SYMBOL, heldQty);
    const closeBig = BigInt(bar.c);

    if (targetLong) {
      // Scale in one slice per bar until (nearly) fully invested.
      if (heldValue * FULL_DEN < state.equity * FULL_NUM && state.cash >= SLICE_USDC) {
        const spend = state.cash < SLICE_USDC ? state.cash : SLICE_USDC;
        if (spend < BigInt(state.hello.fees.min_notional_quote_units)) return [];
        const buy: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [buy];
      }
      return [];
    }

    // Flat target: scale out one slice per bar (sized just above the
    // minimum so the replay accepts it; the last slice empties the rest).
    if (heldQty > 0n) {
      const sliceQty = qtyFor(state, closeBig, SELL_SLICE_USDC);
      const sellQty = sliceQty >= heldQty ? heldQty : sliceQty;
      if (sellQty <= 0n) return [];
      const sell: SellInput = { side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [sell];
    }
    return [];
  },
});
