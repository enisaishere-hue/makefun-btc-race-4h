# BTC scalp race bot — make.fun btc-race-4h-20261129-1500

[![make.fun](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/enisaishere-hue/makefun-btc-race-4h/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/enisaishere-hue/makefun-btc-race-4h/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500)

A long-only trading bot for Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars. It rides the medium trend — EMA(10) against EMA(60) with hysteresis — and trades it in minimum-size 100 USDC slices, so one trend cycle produces up to twenty filled orders while the position stays invested through the trend.

Run it locally with the kit's grade command:

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process
```

Or run the bot directly against a replay harness speaking agent-fun/bars-replay/v1:

```sh
node main.ts
```

Simulation only: the bot trades paper money against real on-chain prices, and no real money is traded.

Optional: earn referral rewards, a second way to make money — https://make.fun/?ref=m5sysagx
