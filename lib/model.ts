// The token radar's scoring engine: a sealed snapshot goes in, one ordered board comes out.
//
// A protocol's "launch" is the token it could issue one day. This engine ranks the protocols that
// record no token by the value that token would carry if the protocol's record held as it is, and it
// writes a farm plan for each: the steps to farm the protocol before any token exists.
//
// Implied value of one protocol:
//   base      = tvl_usd * TVL_MULTIPLE
//   growth    = clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP)         a missing week reads as flat
//   growthMul = 1 + (growth / 100) * GROWTH_WEIGHT
//   maturity  = AGE_FLOOR + min(age_days, AGE_FULL_DAYS) / AGE_FULL_DAYS * AGE_RANGE
//   reach     = 1 + min(chains, CHAIN_CAP) * CHAIN_STEP
//   implied   = max(1, round(base * growthMul * maturity * reach))
//
// Every constant belongs to this engine and is printed on the page; no protocol name is ever special
// cased, so one function scores every row. Only pre-token protocols are ranked: a protocol whose token
// already trades, or a wrapped/staked/bridged/versioned/exchange product of one, is set aside.

/** One protocol exactly as the sealed snapshot records it: these ten fields and no others. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole sealed document the engine reads. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The engine's tunable constants, printed on the page and applied to every row. */
export interface ModelConstants {
  tvl_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  age_floor: number;
  age_range: number;
  age_full_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
}

export const MODEL: ModelConstants = {
  tvl_multiple: 0.32,
  growth_weight: 0.55,
  growth_floor: -55,
  growth_cap: 110,
  age_floor: 0.55,
  age_range: 0.45,
  age_full_days: 1460,
  unknown_age_days: 480,
  chain_step: 0.025,
  chain_cap: 6,
};

/** The version label the page names and every board carries. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols from below the watchlist the radar carries, biggest TVL first. */
export const EARLY_ROWS = 220;

/** How many live-token protocols the market view at the foot of the page carries, by market cap. */
export const LIVE_ROWS = 30;

/** One farm action: what to do, what it costs and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The plan's itemised cash figures for one protocol, all derived from the one record it reads. */
export interface FarmBudget {
  capital_usd: number;
  hold_days: number;
  weeks: number;
  wallet_gas_usd: number;
  gas_setup_usd: number;
  gas_weekly_usd: number;
  gas_hold_usd: number;
  exit_gas_usd: number;
  exit_swap_fee_usd: number;
  cash_cost_usd: number;
  all_in_cost_usd: number;
  hands_on_minutes: number;
  break_even_usd: number;
}

/** One ranked row of board.json, carrying the model's own inputs and its farm plan. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  chain_count: number;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    reach_multiplier: number;
    age_days: number | null;
  };
  farm_budget: FarmBudget;
  farm_steps: string[];
}

/** The page's slimmed row for data.js. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  chain_count: number;
  implied_value_usd: number;
  on_watchlist: boolean;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
  farm_budget: FarmBudget;
}

/** A protocol that already trades; the page shows the market's own figure for it. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

/** A watchlisted protocol the eligibility rule sets aside, with the reason it did. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  reason: string;
}

/** Every figure the page renders and every total it states. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  live_total: number;
  excluded_size: number;
  categories: string[];
  chains: string[];
  implied_sum_usd: number;
  tvl_sum_usd: number;
  watchlist_implied_sum_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

/** Raised when the input is not a snapshot this engine can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const ONE_DAY_MS = 86_400_000;

/** A trustworthy finite number, else the caller's fallback. */
function numOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from listedAt to asOf, floored at zero; null when a date is missing or unparsable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(asOf + 'T00:00:00Z');
  const start = Date.parse(listedAt + 'T00:00:00Z');
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / ONE_DAY_MS));
}

const to4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The three multipliers and the implied value one protocol earns under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; reachMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const weekly = numOr(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, weekly));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age === null ? model.unknown_age_days : age;
  const maturityMult =
    model.age_floor + (Math.min(Math.max(ageForModel, 0), model.age_full_days) / model.age_full_days) * model.age_range;
  const chains = Array.isArray(protocol.chains) ? protocol.chains.length : 0;
  const reachMult = 1 + Math.min(Math.max(chains, 0), model.chain_cap) * model.chain_step;
  const base = protocol.tvl_usd * model.tvl_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * reachMult));
  return { implied, growthPct, growthMult, maturityMult, reachMult, age };
}

/** DefiLlama's version marker: a name that ends in a release is a pool of another protocol. */
const RELEASE_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of a token already trading, never a protocol awaiting its own. */
const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A whole word naming a wrapped, staked, bridged, restaked or exchange-branded product of another token. */
const DERIVATIVE_WORD = /\b(wrapped|staked|staking|bridged|restaked)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the radar may rank: it records no token and is not a wrapped, staked,
 * bridged, versioned or exchange product of a token that already trades. The watchlist's own rule,
 * applied to the whole snapshot so the radar can reach below the floor without ranking a live product.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (RELEASE_MARKER.test(p.name)) return false;
  if (DERIVATIVE_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

const indexBySlug = (protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> =>
  new Map(protocols.map((p) => [p.slug, p]));

const compareSlug = (a: { slug: string }, b: { slug: string }): number =>
  a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;

/** The protocols the board ranks, strongest first, ranked 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const bySlug = indexBySlug(snapshot.protocols);
  const picked = new Map<string, SnapshotProtocol>();
  const watch = new Set(snapshot.watchlist);
  // The watchlist is the floor, but only for launch candidates. A watchlisted record that records a
  // token, or is a wrapped/staked/bridged/versioned/exchange product, fails the same eligibility test
  // as the early radar, so it is set aside (excludedRows names it) rather than ranked here.
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined && isLaunchCandidate(p)) picked.set(slug, p);
  }
  // The early radar: launch candidates the watchlist does not name, biggest TVL first, then capped.
  const early = snapshot.protocols
    .filter((p) => !picked.has(p.slug) && isLaunchCandidate(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || compareSlug(a, b))
    .slice(0, EARLY_ROWS);
  for (const p of early) picked.set(p.slug, p);

  const scored = [...picked.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || compareSlug(a.p, b.p));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    on_watchlist: watch.has(s.p.slug),
    age_days: s.v.age,
    chain_count: s.p.chains.length,
    implied_value_usd: s.v.implied,
    model: {
      base_multiple: model.tvl_multiple,
      growth_pct: to4(s.v.growthPct),
      growth_multiplier: to4(s.v.growthMult),
      maturity_multiplier: to4(s.v.maturityMult),
      reach_multiplier: to4(s.v.reachMult),
      age_days: s.v.age,
    },
    farm_budget: farmBudget(s.p, s.v.age),
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
  if (s.length > 600) s = s.slice(0, 596) + '...';
  if (s.length < 20) s = s + ' Hold the position and check the protocol own page.';
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function firstChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, scaled by the protocol's TVL. */
function positionCapital(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdingDays(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 540) return 45;
  return 30;
}

/** The category's one action, written so a farmer can follow it. */
function farmAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged')) return 'Provide $' + capital + ' of liquidity to ' + name + ' main pool on ' + chain + ' and keep the position open.';
  if (c.includes('bridge')) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
  if (c.includes('staking') || c.includes('restak')) return 'Stake $' + capital + ' of the chain staking asset through ' + name + ' and keep the receipt.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
  if (c.includes('prediction')) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
  if (c.includes('stable')) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
  if (c.includes('rwa')) return 'Mint $' + capital + ' of the protocol yield asset on ' + chain + ' and hold it.';
  if (c.includes('insurance')) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
  return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
}

const to2 = (n: number): number => Math.round(n * 100) / 100;

/** A dollar figure for a step's text and the budget's facts: whole dollars as "$4", cents as "$0.50". */
export function dollars(n: number): string {
  const v = to2(n);
  return '$' + (Number.isInteger(v) ? String(v) : v.toFixed(2));
}

/**
 * The plan's itemised cash costs, derived once from the protocol's own record. Every figure the seven
 * steps quote and every figure farmBudget totals reads this one object, so the plan's steps and its
 * budget always reconcile: cash_cost_usd is exactly wallet gas + setup gas + weekly gas over the hold +
 * exit gas + the exit swap fee, and no step quotes a cost the budget leaves out.
 */
export interface FarmCostItems {
  capital_usd: number;
  hold_days: number;
  weeks: number;
  wallet_gas_usd: number;
  setup_gas_usd: number;
  weekly_gas_per_week_usd: number;
  weekly_gas_total_usd: number;
  exit_gas_usd: number;
  sell_tranche_usd: number;
  exit_swap_fee_usd: number;
  cash_cost_usd: number;
  hands_on_minutes: number;
}

/** The itemised cash model one protocol's farm plan is written and totalled from. */
export function farmCostItems(p: SnapshotProtocol, age: number | null): FarmCostItems {
  const capital = positionCapital(p);
  const hold = holdingDays(age);
  const weeks = Math.ceil(hold / 7);
  const large = capital >= 150;
  const walletGas = 0.5;
  const setupGas = large ? 8 : 4;
  const weeklyGas = 2;
  const weeklyTotal = weeklyGas * weeks;
  const exitGas = large ? 8 : 4;
  // Sell no more than a third at launch; the exit swap fee is charged on that tranche.
  const sellTranche = to2(capital / 3);
  const swapFee = to2(sellTranche * 0.003);
  const cash = to2(walletGas + setupGas + weeklyTotal + exitGas + swapFee);
  return {
    capital_usd: capital,
    hold_days: hold,
    weeks,
    wallet_gas_usd: walletGas,
    setup_gas_usd: setupGas,
    weekly_gas_per_week_usd: weeklyGas,
    weekly_gas_total_usd: weeklyTotal,
    exit_gas_usd: exitGas,
    sell_tranche_usd: sellTranche,
    exit_swap_fee_usd: swapFee,
    cash_cost_usd: cash,
    hands_on_minutes: 45 + 20 * weeks,
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. Derived from the
 * protocol's own record (category, chains, TVL, age), never from a hand-written list of names, and
 * every cost it quotes is a figure from farmCostItems, the same object farmBudget totals, so the seven
 * steps and the budget reconcile. dashboard/app.js carries the same function.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = firstChain(p);
  const c = farmCostItems(p, age);
  const ageLine = age === null
    ? 'the protocol reports no start date, so assume a long qualifying window'
    : 'the protocol has run ' + age + ' days without a token, so the window is ' + (c.hold_days >= 60 ? 'longer' : 'shorter');
  return [
    {
      text: 'Open a wallet used for ' + p.name + ' alone and keep its seed phrase offline; never farm from a wallet that holds your main funds.',
      cost: dollars(c.wallet_gas_usd) + ' of gas to create the wallet and move the first funds',
      time: '5 minutes',
    },
    {
      text: farmAction(p, c.capital_usd, chain),
      cost: '$' + c.capital_usd + ' of capital and about ' + dollars(c.setup_gas_usd) + ' of gas',
      time: '15 minutes to set up',
    },
    {
      text: 'Make one qualifying action a week in ' + p.name + ', such as a deposit, a borrow, a swap or a governance vote, so the wallet lands in several snapshots.',
      cost: dollars(c.weekly_gas_per_week_usd) + ' of gas a week, about ' + dollars(c.weekly_gas_total_usd) + ' over ' + c.weeks + ' weeks',
      time: '10 minutes a week',
    },
    {
      text: 'Hold the position for at least ' + c.hold_days + ' days: ' + ageLine + '.',
      cost: 'the $' + c.capital_usd + ' stays locked in the position',
      time: c.hold_days + ' days',
    },
    {
      text: 'Check ' + p.name + ' own docs, blog and points page every week for a token announcement, and claim only from the page the protocol publishes itself.',
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a week',
    },
    {
      text: 'If a token launches, sell no more than a third at launch and keep the rest until the position has returned twice the $' + c.capital_usd + ' it cost.',
      cost: dollars(c.exit_gas_usd) + ' of exit gas plus a swap fee of about 0.3% (' + dollars(c.exit_swap_fee_usd) + ' on the ~' + dollars(c.sell_tranche_usd) + ' you sell at launch)',
      time: 'one session, about 20 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log, so the position can be repeated or unwound without guessing.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/**
 * The cost and time of a protocol's farm plan, totalled from farmCostItems — the same itemised object
 * the seven steps quote, so budget and steps always reconcile. Capital stays in the position and is
 * withdrawable; cash_cost is the five cash items (wallet, setup, weekly, exit gas, swap fee) the plan
 * spends and must earn back, so it is the break-even. dashboard/app.js recomputes it from each row.
 */
export function farmBudget(p: SnapshotProtocol, age: number | null): FarmBudget {
  const c = farmCostItems(p, age);
  return {
    capital_usd: c.capital_usd,
    hold_days: c.hold_days,
    weeks: c.weeks,
    wallet_gas_usd: c.wallet_gas_usd,
    gas_setup_usd: c.setup_gas_usd,
    gas_weekly_usd: c.weekly_gas_per_week_usd,
    gas_hold_usd: c.weekly_gas_total_usd,
    exit_gas_usd: c.exit_gas_usd,
    exit_swap_fee_usd: c.exit_swap_fee_usd,
    cash_cost_usd: c.cash_cost_usd,
    all_in_cost_usd: to2(c.capital_usd + c.cash_cost_usd),
    hands_on_minutes: c.hands_on_minutes,
    break_even_usd: c.cash_cost_usd,
  };
}

/** The live-token protocols, by market cap, for the market view at the foot of the page. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || compareSlug(a, b))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

/** Why a protocol that records no token is still not a launch candidate: the derivative rule it trips. */
function setAsideReason(p: SnapshotProtocol): string {
  if (!isPreToken(p)) return 'records a token that already trades';
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return 'a ' + p.category.toLowerCase() + ' product of a token that already trades';
  if (RELEASE_MARKER.test(p.name)) return 'a versioned pool of another protocol';
  if (DERIVATIVE_WORD.test(p.name)) return 'a wrapped, staked, bridged or restaked product of a token that already trades';
  if (EXCHANGE_PREFIX.test(p.name)) return "an exchange's own product";
  return 'not a launch candidate';
}

/**
 * The exclusion view: watchlisted protocols the eligibility rule sets aside, so a watchlist entry that
 * records a token or is a wrapped/staked/bridged/versioned/exchange product is named here instead of
 * being ranked. On a snapshot whose watchlist is already clean this list is empty.
 */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  const bySlug = indexBySlug(snapshot.protocols);
  const out: ExcludedRow[] = [];
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p === undefined || isLaunchCandidate(p)) continue;
    out.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, reason: setAsideReason(p) });
  }
  return out.sort((a, b) => b.tvl_usd - a.tvl_usd || compareSlug(a, b));
}

/** One board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    chain_count: row.chain_count,
    implied_value_usd: row.implied_value_usd,
    on_watchlist: row.on_watchlist,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    reach_multiplier: row.model.reach_multiplier,
    farm_budget: row.farm_budget,
  };
}

/** Everything the page renders, computed once from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watch.has(r.slug)).length;
  const categories = [...new Set(board.map((r) => r.category ?? 'Uncategorised'))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const chainNames = [...new Set(board.flatMap((r) => r.chains))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    live_total: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    excluded_size: excluded.length,
    categories,
    chains: chainNames,
    implied_sum_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    tvl_sum_usd: board.reduce((n, r) => n + r.tvl_usd, 0),
    watchlist_implied_sum_usd: board.filter((r) => watch.has(r.slug)).reduce((n, r) => n + r.implied_value_usd, 0),
    rows: board.map(radarRow),
    live,
    excluded,
  };
  return { board, radar };
}

/** The snapshot parsed from a file's text, refused unless it is the shape this engine scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError('snapshot.json protocol ' + i + ' is not an object');
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError('snapshot.json protocol ' + i + ' lacks a slug, a name or a TVL');
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate takes, or null: coverage, ranks, order, one shared value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const present = new Set(board.map((r) => r.slug));
  const bySlug = indexBySlug(snapshot.protocols);
  // Coverage is over launch-candidate watchlist slugs: a watchlisted record that fails the eligibility
  // test (a token, or a wrapped/staked/versioned/exchange product) belongs in the exclusion view.
  const required = snapshot.watchlist.filter((s) => {
    const p = bySlug.get(s);
    return p !== undefined && isLaunchCandidate(p);
  });
  const missing = required.filter((s) => !present.has(s));
  if (missing.length > 0) return 'the board misses ' + missing.length + ' watchlist slug(s): ' + missing.slice(0, 5).join(', ');
  for (const r of board) {
    const p = bySlug.get(r.slug);
    if (p !== undefined && !isLaunchCandidate(p)) return 'the board ranks a non-candidate: ' + r.slug;
  }
  if (board.length < 100) return 'the board holds ' + board.length + ' rows, fewer than the gate 100';
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return 'rank ' + (i + 1) + ' is ' + ranks[i];
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return 'row ' + (i + 1) + ' outranks row ' + i + ' on implied value';
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all ' + board.length + ' rows share one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return r.slug + ' has implied value ' + r.implied_value_usd;
    if (r.implied_value_usd > 100_000_000_000_000) return r.slug + ' has an implied value past the gate ceiling';
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return r.slug + ' has ' + r.farm_steps.length + ' farm steps';
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return r.slug + ' has a farm step of ' + s.trim().length + ' characters';
  }
  return null;
}

/** A compact data.js: the page's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}
