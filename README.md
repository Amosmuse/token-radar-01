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
