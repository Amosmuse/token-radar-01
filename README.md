[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Amosmuse/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Amosmuse/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — radar-2

A token launch radar for [make.fun's `token-radar-01` bounty](https://make.fun/bounty/token-radar-01). It reads a sealed DefiLlama
snapshot, ranks the protocols that record no token by what their launch would be worth, and
writes a static dashboard that shows the board, a detail view for every protocol and the steps
to farm it.

## The model (radar-2)

Implied value follows only from the snapshot's own figures. The multiple is the market's own
pricing of that kind of protocol: for each category, the median market-cap-to-TVL ratio of the
live-token protocols in the same category, clamped to [0.10, 1.50]. A category with no live
comparables falls back to the global median (0.169 on this snapshot).

```
categoryMultiple = median(mcap_usd / tvl_usd) of live-token protocols in the category,
                   clamped to [0.10, 1.50]; global median when the category has none
growth           = clamp(change_7d, -60, 120) per cent
growthMult       = 1 + (growth / 100) x 0.5
maturity         = 0.6 + min(age_days, 1095) / 1095 x 0.4   (unknown age: 365 days)
chainBreadth     = 1 + 0.03 x min(chains - 1, 3)
implied          = max(1, round(tvl_usd x categoryMultiple x growthMult x maturity x chainBreadth))
```

No protocol name is special-cased: the same function scores every row. The board covers the
whole 40-protocol watchlist and adds the 160 pre-token protocols below the $50M floor with the
most TVL (200 rows). The 24 largest live-token protocols are set aside in their own view, with
their market caps shown as facts, never mixed into the ranking.

### Why category multiples

A flat multiple would price every kind of protocol the same, and the market does not. A lending
protocol and a perpetuals exchange earn different prices per dollar locked, because their
revenue, their risk and their users are different — so the model reads the price for each kind
from the protocols of that kind whose token already trades. The median is used instead of the
mean because one outlier — a token whose market cap is far above its TVL after a short squeeze or
a thin float — would drag a mean away from the ordinary price, while the median stays with the
typical live protocol in the category. The clamp to [0.10, 1.50] keeps a single odd comparable
from setting the multiple for a whole category: a ratio below 0.10 usually means stale TVL or a
nearly dead token, and a ratio above 1.50 usually means an inflated market cap on a low float,
and neither is a price to trust for a launch that has not happened yet. A category with no live
comparables falls back to the global median, so no protocol is left without a multiple, and the
dashboard's model panel shows every category's multiple with the number of live protocols that
set it — a multiple resting on one comparable is a thinner claim than one resting on twenty, and
the reader deserves to know which it is.

### Reading the board

Start at the top: rank 1 is the strongest implied value, and the Top 10 spotlight is the first
page of the ranking. Open a row to see how its value is computed — the TVL, the category
multiple, the growth, the age and the chain breadth, with the page recomputing the number next
to the one board.json carries — and to read its farm plan, seven steps derived from that
protocol's own record. The chain-breadth panel in the detail drawer lists the chains the
protocol is live on and works the breadth arithmetic in front of you, so the multiplier is not a
black box. Use the search and the category filter to find a kind of protocol or a chain you
follow, and sort by TVL, growth or age to find the early rows below the watchlist floor. The
Live token tab is the reality check: protocols whose token already trades, with their market
caps shown as facts, so you can see what the market actually pays for a protocol of that kind
and compare it with the model's estimates. Remember throughout that the implied value is a
model, not a price: it says what a launch would be worth if the protocol stayed as it is, and
it does not predict a launch, an airdrop, or a price.

Each row carries a seven-step farm plan, derived from the protocol's own record (category,
chains, TVL, age): a fresh wallet, the category's one action with its capital and gas, a weekly
qualifying action, a hold window, claiming only from the protocol's own link, a farm log, and a
risk reminder that a token may never launch.

## How to run

Node 22.18 or later, standard library only; nothing is installed.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

That writes `out/board.json`, `out/data.js`, `out/dashboard/` (the static page), `out/screenshots/`
and `out/dossier.json`. Open `out/dashboard/index.html` in a browser; it renders from `data.js`
with no network. The three screenshots live in `screenshots/`: the board, a protocol's detail
view and a filtered view.

## Files

- `main.ts` — the entrypoint: reads the snapshot, writes the board, data, dashboard, screenshots
  and dossier.
- `lib/model.ts` — the radar-2 model, the board builder, the farm plans and the snapshot parser.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied byte for byte from the kit.
- `dashboard/` — the static page: `index.html`, `app.css` (dark theme), `app.js`.
- `screenshots/` — the three screenshots the judge reads.
