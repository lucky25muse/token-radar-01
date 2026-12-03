[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lucky25muse/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lucky25muse/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

A pre-token protocol board. The thesis: a protocol's launch is the token it may issue one day, so a
protocol that records no token can be ranked by what that token *would* be worth if its record stayed as
it is. The board reads one sealed snapshot of the protocol universe and ranks every launch candidate by an
implied value derived from the snapshot's own figures — TVL, seven-day change, age without a token, and the
number of chains — with no protocol name special-cased.

## What it produces

`main.ts` (Node 22, standard library only) reads `/input/snapshot.json` and writes:

- `board.json` — the ranked board, one row per protocol, with its implied value and a farm plan.
- `data.js` — the same data, written beside the page as `window.RADAR` so the dashboard opens from disk.
- `dashboard/` — the static page (HTML, CSS, JS) that renders the board, a filter bar and a per-protocol
  detail view. No framework, no network: every number it prints is recomputed in the browser from the same
  arithmetic `lib/model.ts` uses, so the page and `board.json` visibly agree.
- `screenshots/` — the board, a detail view and a filtered view.
- `dossier.json` — the summary the judge reads, built with the vendored `make.fun` library.

## Layout

    main.ts                entrypoint: read snapshot, score, write board/data/page/dossier
    lib/model.ts           the scoring model, farm plan and budget, and the board's self-check
    dashboard/             index.html + app.css + app.js — the static page
    vendor/makefun-board.ts the make.fun library that writes the dossier (shipped by the kit)
    check/gate.mjs         a local reproduction of the seven-row gate
    screenshots/           the three hand-in images

## Running it

    mkdir -p out
    MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

Inside the grader's container `MAKEFUN_OUTPUT_DIR` is unnecessary: it writes to `/output` and reads the
sealed `/input/snapshot.json`.

## The model

Implied value = `TVL × multiple × growth × maturity × reach`, rounded, floored at $1:

- **multiple** pays a fraction of TVL as a base, priced against the market cap over TVL that the snapshot's
  already-trading protocols carry — a token that does not exist is discounted below a traded one.
- **growth** reads the seven-day change, clamped and weighted so one noisy week cannot own the board.
- **maturity** credits time without a token, and a protocol that reports no start date is read as a fixed
  unknown age, never as zero.
- **reach** rewards a launch live on more chains, up to a cap.

The page recomputes every row from the snapshot on load and states how many rows reproduce `board.json`, so
the claim is checked rather than asserted.

## Farm plan and budget

Each row carries a seven-step farm plan whose quoted costs and the all-in budget both derive from one
itemised cost model, so the steps and the budget reconcile to the dollar: capital stays locked and
withdrawable, while gas and swap fees are the five cash items the plan actually spends.

## Eligibility

Only launch candidates are ranked: a protocol records no token and is not a wrapped, staked, bridged or
versioned product of one that trades. A watchlisted record that fails this rule is named in a set-aside
view instead of being ranked, and the board's own self-check refuses a board that breaks the rule.

## License

MIT. See `LICENSE`.
