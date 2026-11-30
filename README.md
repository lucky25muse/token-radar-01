# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lucky25muse/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lucky25muse/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it ranks every protocol in the sealed DefiLlama snapshot that records no token by what its token would be worth if the protocol's record stayed as it is, gives each one a farm plan with real costs and times, and sets the protocols whose token already trades aside at the market's own value.

The implied value follows from four figures in the snapshot and four constants, printed on the page:

    base       = tvl_usd x 0.32
    growth     = 1 + clamp(change_7d, -55, +110) / 100 x 0.55
    maturity   = 0.55 + min(age_days, 1460) / 1460 x 0.45
    reach      = 1 + min(chains, 6) x 0.025
    implied    = max(1, round(tvl_usd x 0.32 x growth x maturity x reach))

No protocol name is special-cased: the same function scores all 198 rows, which cover the 40 slugs the watchlist names and the 158 protocols below its $50M floor that the watchlist leaves out. Protocols that record a token, and wrapped, staked, bridged or exchange products of one, are never ranked.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

The program reads the snapshot, writes `out/board.json` (198 ranked rows, each with seven farm steps), writes `out/data.js` beside the page, copies `dashboard/` and `screenshots/` into `out/`, and writes `out/dossier.json` with the vendored make.fun library. Open `out/dashboard/index.html` in a browser: no framework, no network, every byte of the page comes from the snapshot.

Outside the grader's container, point `--input` at a copy of the competition kit's `input/snapshot.json`.

## What is in the repository

| Path | What it is |
| --- | --- |
| `main.ts` | The entrypoint: snapshot in, board, page data, dossier out. |
| `lib/model.ts` | The value model, the launch-candidate rule, the farm plans and the gate's own board checks. |
| `dashboard/` | The page: `index.html`, `app.css`, `app.js` — the board, the filters and a detail view per protocol. |
| `vendor/makefun-board.ts` | make.fun's dossier library, vendored byte for byte. |
| `screenshots/` | The board, a protocol's detail view and a filtered view. |
| `check/gate.mjs` | Seven rows of the competition's gate, run against a built `out/`: file caps, no network address, the board's rows, ranks, coverage, farm steps, the screenshots and the dossier's bytes. |

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
