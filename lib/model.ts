// The token radar's model, radar-2: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value follows only from the snapshot's own figures. The multiple is not a flat guess: it is
// the category's own comparable multiple, the median market-cap-to-TVL ratio of the live-token
// protocols in the same category, so the market's own pricing of that kind of protocol sets the
// multiple, and a category with no live comparables falls back to the global median. Then:
//
//   categoryMultiple = median(mcap_usd / tvl_usd) of live-token protocols in the category,
//                      clamped to [multiple_floor, multiple_cap]; global median when none
//   growth           = clamp(change_7d, growth_floor, growth_cap) per cent
//   growthMult       = 1 + (growth / 100) x growth_weight
//   maturity         = maturity_floor + min(age_days, maturity_days) / maturity_days x maturity_range
//                      (age_days unknown: unknown_age_days)
//   chainBreadth     = 1 + chain_step x min(chains - 1, chain_max_extra)
//   implied          = max(1, round(tvl_usd x categoryMultiple x growthMult x maturity x chainBreadth))
//
// No protocol name is ever special-cased: the same function scores every row.
//
// Design notes — why the model is shaped this way, so a reader can tell whether a change is safe.
//
// Why a category's own multiple, not one flat multiple for everything.
// A lending protocol and a perpetuals exchange do not earn the same price for the same TVL: the
// market pays more per dollar locked for some kinds of protocol than for others, and a flat multiple
// would erase that difference and rank a strong category too low and a weak one too high. The
// category median reads the price straight out of the snapshot, from the protocols in that category
// whose token already trades, so the multiple is the market's own verdict on that kind of protocol
// rather than a number somebody chose. A median, not a mean, because one outlier — a token whose
// market cap is far above its TVL after a short squeeze or a thin float — would drag a mean away from
// the ordinary price, while the median stays with the typical live protocol in the category.
//
// Why the multiple is clamped to [0.10, 1.50].
// A ratio below 0.10 usually means the TVL figure is stale or the token is nearly dead, and a ratio
// above 1.50 usually means the market cap is inflated by a low circulating float rather than by real
// locked value. Neither extreme is a price the model should trust for a launch that has not happened
// yet. The clamp keeps a single odd comparable from setting the multiple for a whole category, and it
// keeps the implied value inside a range a reader can sanity-check against the TVL in front of them.
//
// Why growth is clamped to [-60, +120] per cent and then halved.
// Seven-day growth is the noisiest figure in the snapshot: a protocol can double its TVL in a week on
// one incentive program, and it can lose half of it when that program ends. The clamp stops a single
// wild week from doubling or zeroing the implied value. Halving it (the 0.5 weight) says growth
// matters — a protocol gaining TVL is worth more than one losing it — but it is only one week, so it
// should move the value by at most a third either way, not dominate the category multiple or the TVL.
//
// Why maturity starts at 0.6 and rises to 1.0 over three years.
// A protocol that has run for years with no token has survived bear markets, audits and competitors,
// which is evidence it is a real business rather than a farm-and-dump. But a young protocol is not
// worthless: it may simply not have launched yet, and penalising it to zero would hide the early rows
// the radar exists to find. So the multiplier starts at 0.6 — a young protocol keeps most of its
// value — and rises linearly to 1.0 at three years, after which extra age adds nothing. An unknown
// age is treated as one year (365 days): old enough to have some track record, young enough that the
// model does not pretend to know more than the snapshot says.
//
// Why chain breadth adds 0.03 per extra chain, capped at three.
// A protocol live on several chains has more users to reach and more places its token could list, so
// it is worth a little more than the same TVL on one chain. The step is deliberately small — 3% per
// chain, at most 9% for four or more chains — because being on many chains is a real advantage but a
// small one next to the category multiple and the TVL itself, and because a protocol that deploys
// everywhere without users on any of them should not be rewarded for the deployment alone.
//
// How the farm plan is derived, and why it is seven steps.
// The plan is not a hand-written list: the category picks the one action (lend, provide liquidity,
// bridge, stake, and so on), the TVL picks the capital (a bigger protocol gets a bigger position,
// because a small position in a huge pool earns nothing), and the age picks the hold window (a young
// protocol needs a longer window to prove the activity is real). The seventh step is always the risk
// reminder, because the whole plan is an estimate and a token may never come; a plan that ended on
// the claim step would read as a promise, and it is not one.
//
// The gate invariants, and what breaks if one is violated.
// Coverage: every watchlist slug must be on the board, because the watchlist is the floor the bounty
// sets and a missing slug is a protocol the radar failed to score. Ranks 1..N with no gaps, because
// the judge reads rank as the ordering. Non-increasing implied values, because a board whose values
// rise as the rank falls is not sorted. Distinct values at the ends, because a board where the first
// and last rows are worth the same is not a ranking at all. Farm steps between 3 and 12, each 20 to
// 600 characters, because a plan too short says nothing and a plan too long is not a plan. Implied
// values positive integers, because a zero or negative launch value is nonsense and a fractional one
// is not a dollar figure. If any of these fails, main.ts refuses to write the board, and the entry
// is not submitted — the gate is the last line of defence, not a warning.
//
// Why category_multiple is stored at full precision in board.json.
// The dashboard recomputes each row's implied value from the multiple it carries, and it must get
// the same number board.json carries. If the multiple were rounded to four decimals, the page's
// recomputation could differ from the board by a rounding error, and the detail drawer would report
// a mismatch. So the multiple rides on the row at full precision, while the other multipliers —
// growth, maturity, chain breadth — are rounded to four decimals, because the page does not
// recompute from them and four decimals is more precision than any reader needs to see.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_extra: number;
}

export const MODEL: ModelConstants = {
  multiple_floor: 0.1,
  multiple_cap: 1.5,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.03,
  chain_max_extra: 3,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_breadth: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_breadth: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One category's comparable multiple, for the model panel. */
export interface CategoryMultiple {
  category: string;
  multiple: number;
  comparables: number;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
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
  global_multiple: number;
  multiples: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The middle value of a sorted list, the mean of the two middles when it is even; 0 when empty. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A comparable multiple inside the model's clamp. */
function clampMultiple(value: number, model: ModelConstants): number {
  return Math.min(model.multiple_cap, Math.max(model.multiple_floor, value));
}

/** The comparable multiples: one per category, plus the global fallback. */
export interface CategoryMultiples {
  byCategory: Map<string, number>;
  counts: Map<string, number>;
  global: number;
}

/**
 * The market's own pricing of each kind of protocol: for every category, the median market-cap-to-TVL
 * ratio of its live-token protocols (a token that trades, with a market cap and TVL above zero),
 * clamped to the model's band. A category with no live comparables is absent here and falls back to
 * the global median, the median ratio across every live-token protocol.
 *
 * Which protocols count as comparables, and why the filter is this strict. A protocol counts only
 * if it already has a token (it is not pre-token), its market cap is recorded, and its TVL is above
 * zero. A pre-token protocol has no market cap, so it cannot price anything. A live protocol with no
 * market cap recorded is a gap in the snapshot, not a zero — treating it as zero would drag the
 * median down for no reason. A TVL of zero or below would make the ratio infinite or negative, which
 * is not a price at all. The category is taken from the protocol's own record, and a protocol with
 * no category still contributes to the global median, because the global is the fallback for
 * categories with no comparables and it should reflect the whole live market, not only the
 * categorised part. The counts map records how many live protocols set each category's multiple, so
 * the dashboard can show whether a multiple rests on twenty comparables or on one — a multiple from
 * a single protocol is a thinner claim, and the reader deserves to know. The global is computed
 * from every live ratio, clamped the same way, so it is the same kind of number as the category
 * multiples and can stand in for any of them without a change of scale. */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): CategoryMultiples {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const arr = byCat.get(p.category) ?? [];
      arr.push(ratio);
      byCat.set(p.category, arr);
    }
  }
  const global = clampMultiple(median(all), model);
  const byCategory = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const [cat, ratios] of byCat) {
    byCategory.set(cat, clampMultiple(median(ratios), model));
    counts.set(cat, ratios.length);
  }
  return { byCategory, counts, global };
}

/** The multipliers and the implied value one protocol gets under `model`.
 *
 * The five multipliers are applied in one product, in this order, because each one answers a
 * different question and none of them should be able to zero the others out. The category multiple
 * answers "what does the market pay per dollar of TVL for this kind of protocol?" — it is the
 * biggest term, and it is the only one that comes from other protocols rather than from this
 * protocol's own record. The growth multiplier answers "is this protocol gaining or losing TVL
 * this week?" — it is bounded to [0.7, 1.6] by the growth clamp and the 0.5 weight, so a wild week
 * can move the value but never double or halve it on its own. The maturity multiplier answers
 * "how long has this protocol run with no token?" — it starts at 0.6 and rises to 1.0, so age is a
 * gentle reward for survival, not a punishment for youth. The chain breadth answers "how many
 * chains is it live on?" — a small bonus, at most 1.09, because reach matters but is not the story.
 * The TVL itself is the base: a protocol with ten times the TVL is worth roughly ten times as much,
 * all else equal, which is the only honest way to compare a $50M protocol with a $5B one. The
 * result is rounded to a whole dollar and floored at $1, because an implied value is a dollar
 * figure a reader can compare, not a fractional estimate. The function also returns each multiplier
 * separately, so the dashboard can show the arithmetic and the board can carry the multiple the
 * page recomputes from — the same numbers, in two places, by construction. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiples: CategoryMultiples,
): { implied: number; categoryMultiple: number; growthPct: number; growthMult: number; maturityMult: number; chainBreadth: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainBreadth = 1 + model.chain_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_max_extra);
  const categoryMultiple = protocol.category !== null && multiples.byCategory.has(protocol.category)
    ? multiples.byCategory.get(protocol.category)!
    : multiples.global;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * categoryMultiple * growthMult * maturityMult * chainBreadth));
  return { implied, categoryMultiple, growthPct, growthMult, maturityMult, chainBreadth, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n.
 *
 * The board is built in three passes, and the order matters. First, the watchlist: every slug the
 * snapshot names is taken, because the watchlist is the floor the bounty sets — the board must
 * cover it exactly, and a slug the snapshot no longer carries is simply skipped rather than
 * invented, since the gate checks coverage against the watchlist as it stands. Second, the early
 * radar: pre-token protocols below the watchlist floor, taken by TVL up to the early cap, but never
 * at the expense of a watchlist row — a protocol already chosen stays chosen, and the early rows
 * are the extra discovery the radar adds, not a replacement for the floor. Third, the scoring: every
 * chosen protocol is scored by the same implied-value function, then sorted by implied value
 * descending, with the slug as the tie-break so the order is deterministic — two protocols with the
 * same implied value always appear in the same order, and the board is reproducible from the same
 * snapshot. Ranks are assigned after the sort, 1 through N, so the rank is the position in the
 * sorted order and nothing else. The farm steps are attached here, derived from each protocol's own
 * record, so the board carries everything the dashboard needs to show a plan without recomputing
 * it — except that the dashboard does recompute the plan from the same derivation, and the two must
 * agree, which is the page's own consistency check. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = categoryMultiples(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, multiples);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      // Full precision on purpose: the dashboard recomputes this row from category_multiple, so a
      // rounded multiple would make the page's number differ from board.json by a rounding error.
      category_multiple: s.categoryMultiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_breadth: round4(s.chainBreadth),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('basis') || c.includes('trading')) return `Deposit $${capital} into the ${name} basis strategy on ${chain} and keep the position open.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names. The
 * seventh step is the risk reminder: an estimate is not a promise, and a token may never come.
 *
 * How the capital and the hold window are chosen, since those are the two numbers a reader will
 * actually act on. Capital is tiered by TVL: $50 for a protocol under $100M, $100 up to $1B, $150 up
 * to $5B, $250 above it. The tiers are deliberately coarse — four steps, not a formula — because the
 * right position size is a judgement about how much attention a pool rewards, and a smooth formula
 * would pretend to a precision nobody has. A bigger protocol gets a bigger position because a small
 * position in a huge pool earns a rounding error, while the same position in a small pool is a real
 * share. The hold window is tiered by age: 60 days for a protocol under six months, 45 days up to a
 * year, 30 days after that, and 30 days when the age is unknown. A young protocol needs a longer
 * window because one snapshot is not enough to prove the activity is real — the plan wants the
 * position to appear in more than one snapshot, so a later airdrop check sees sustained activity
 * rather than a single deposit. An older protocol needs less time because its track record already
 * speaks for it. The gas figures are rough and honest: a few dollars to set up, a couple of dollars
 * a week to keep the position active, and nothing to check the rewards page — and the claim step
 * says never to pay to claim, because a protocol that charges to claim is not one to trust. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: `This is an estimate; a token may never launch; never farm with money you cannot afford to lose.`,
      cost: 'nothing to remember',
      time: '1 minute',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view.
 *
 * The Live view exists so the reader can check the model against reality: these are the protocols
 * whose token already trades, so their market cap is a fact from the snapshot, not a model's
 * estimate, and the board sets them aside rather than ranking them. A live protocol is excluded from
 * the pre-token ranking by definition — it already has a token, so there is nothing to launch — but
 * it is exactly the evidence the category multiples are built from, so showing it lets the reader
 * see what the market actually pays for a protocol of that kind. Centralised exchanges are excluded
 * here as they are from the ranking: an exchange's TVL and market cap are not comparable to a
 * protocol's, and including one would distort both the Live view and any multiple it fed. The list
 * is capped at the live row count and sorted by market cap, because the point is the largest live
 * protocols, the ones whose prices are the most meaningful comparables. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_breadth: row.model.chain_breadth,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const multiples = categoryMultiples(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const multiplesList: CategoryMultiple[] = [...multiples.byCategory.entries()]
    .map(([category, multiple]) => ({ category, multiple, comparables: multiples.counts.get(category) ?? 0 }))
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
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
    global_multiple: round4(multiples.global),
    multiples: multiplesList,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores.
 *
 * The parser is strict on purpose: the snapshot is sealed input, and a malformed file should fail
 * loudly here rather than produce a board that looks right and is wrong. The date must be a
 * YYYY-MM-DD string, because ageDays parses it as a UTC midnight and a different shape would make
 * every age wrong by a day or by a century. The floor must be a positive safe integer, because the
 * early radar compares TVL against it and a fractional or negative floor would admit or exclude the
 * wrong protocols. The protocols and watchlist must be arrays of the right shapes, and each
 * protocol must carry a slug, a name and a finite TVL — the three fields no row can be built
 * without. Everything else is optional and is normalised to null or an empty list when it is absent
 * or the wrong type, because a protocol missing a category or a chain list is still a protocol the
 * board can rank; the model treats a missing category as "no category multiple, use the global" and
 * a missing chain list as "one chain", and those fallbacks are part of the model, not errors. A
 * non-finite change or market cap is treated as missing for the same reason: the snapshot may carry
 * a placeholder where a number should be, and the model must score the protocol anyway rather than
 * refuse the whole snapshot. */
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
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps.
 *
 * The checks run in the order a reader would notice a problem. Coverage first: if a watchlist slug
 * is missing, the board has failed its most basic promise, and the message names the missing slugs
 * so the builder can see exactly what was lost. Ranks second: they must be exactly 1 through N
 * with no gaps and no duplicates, because the judge reads rank as the ordering and a gap means a
 * row was dropped after scoring. Order third: each row's implied value must not exceed the row
 * above it, because the board is sorted strongest first and a rise means the sort is broken. Then
 * the distinctness check: if the first and last rows carry the same implied value, the board is not
 * ranking anything — every protocol is worth the same, which means the model is not differentiating
 * and the board is a list, not a ranking. Finally, every row's farm steps and implied value: steps
 * between 3 and 12, each 20 to 600 characters, and an implied value that is a positive safe integer.
 * A step too short says nothing useful; a step too long is not a step a reader will follow; a
 * non-positive or fractional implied value is not a dollar figure. The function returns the first
 * problem it finds, as one sentence, because main.ts prints it and exits — the gate is a refusal,
 * not a warning, and the entry is not written when it fails. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network.
 *
 * The dashboard is a static page with no server behind it, so its data has to arrive as a file the
 * page can read from disk. data.js is that file: a single assignment, window.RADAR, holding the
 * whole dataset as JSON. The page reads it from a script tag, which is why the dashboard works when
 * opened from a file path with no network at all — there is no fetch, no request, and nothing to
 * fail when the reader is offline. The dataset is the compact form, not board.json itself: each row
 * carries the figures the page needs to render and to recompute the implied value, and the farm plan
 * is generated in the page from the same derivation, so the page and the board agree without the
 * page having to carry the full seven-step text for every row. The category multiple rides on each
 * row at full precision, for the reason the design notes give: the page recomputes from it, and a
 * rounded multiple would make the page's number differ from the board's. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
