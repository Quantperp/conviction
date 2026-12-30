import season from "./season.json" with { type: "json" };

export const SEASON = season;
export const WEEK_MS = 7 * 86_400_000;
export const seasonStart = () => Date.parse(season.start);
export const holdingStart = seasonStart() + (season.holdingFromWeek - 1) * WEEK_MS;
const excluded = new Set(season.excluded);
export const isExcluded = (wallet: string) => excluded.has(wallet);

/** Raw program event, as the indexer keeps it: amounts are decimal strings in USDC atoms. */
export interface ChainEvent { sig: string; slot: number; txIndex?: number; order: number; time: number; name: string; data: Record<string, unknown> }

/** Fees of one wallet that vested at one moment, in USDC atoms; `referred` part of them on referred trades. */
export interface Vested { user: string; at: number; fees: bigint; referred: bigint; weightedFeeMs?: bigint }

const atoms = (v: unknown) => {
  if (typeof v === "number" && !Number.isSafeInteger(v)) throw Error("Imprecise fee input");
  return BigInt(String(v));
};

/**
 * Every fee that vested, from the event stream. `boundAt` gives the time a wallet bound its
 * referrer, if it did; trades requested from then on are referred.
 */
export function vestedFees(events: ChainEvent[], boundAt: (user: string) => number | undefined): Vested[] {
  return foldFees(events, boundAt).vested;
}

// A fill and each increase mature independently. Keep fee × milliseconds until
// allocation so very small fees don't lose their entire weight to rounding.
interface Fill { at: number; fee: bigint; size: bigint }
interface OpenTrade {
  user: string; margin: bigint; held: bigint; pending: bigint;
  referred: boolean; live: boolean; fills: Fill[];
}

function release(t: OpenTrade, at: number, entry: bigint, exit: bigint, percent: bigint): Vested | undefined {
  const fees = entry + exit;
  const result: Vested = { user: t.user, at, fees, referred: t.referred ? fees : 0n };
  let size = 0n, sizeMs = 0n, entryMs = 0n, cumulative = 0n, released = 0n;
  // Settlement can refund the newest increase. Only consume the retained fees.
  for (const fill of t.fills) {
    const age = fill.at > 0 ? BigInt(Math.max(0, Math.min(season.fullWeightMs, at - fill.at))) : 0n;
    cumulative += fill.fee;
    const target = cumulative * percent / 100n;
    const share = (target < entry ? target : entry) - released;
    released += share;
    entryMs += share * age;
    fill.fee -= share;
    size += fill.size;
    sizeMs += fill.size * age;
    fill.size -= fill.size * percent / 100n;
  }
  if (fees <= 0n) return;
  if (at >= holdingStart) {
    result.weightedFeeMs = entryMs + (size ? exit * sizeMs / size : 0n);
  }
  return result;
}

/** Vested fees, and per wallet the opening fees of open positions that have not vested yet. */
export function foldFees(events: readonly ChainEvent[], boundAt: (user: string, event: ChainEvent) => number | undefined): { vested: Vested[]; pending: Map<string, bigint> } {
  const sorted = [...events].sort((a, b) => a.slot - b.slot || (a.txIndex ?? 0) - (b.txIndex ?? 0) || a.order - b.order);
  const open = new Map<string, OpenTrade>();
  const out: Vested[] = [];
  const vest = (t: OpenTrade, at: number, entry: bigint, exit = 0n, percent = 100n) => {
    const row = release(t, at, entry, exit, percent);
    if (row) out.push(row);
  };
  const seen = new Set<string>();
  for (const e of sorted) {
    const id = e.sig + ":" + e.order;
    if (seen.has(id)) continue;
    seen.add(id);
    const pos = String(e.data.position);
    const t = open.get(pos);
    if (t && e.data.user !== undefined && e.data.user !== t.user) throw Error("Position owner mismatch");
    if (e.name === "orderrequested" && e.data.open === true) {
      const user = String(e.data.user), bound = boundAt(user, e);
      open.set(pos, { user, margin: atoms(e.data.margin), held: 0n, pending: 0n, referred: bound !== undefined && e.time >= bound, live: false, fills: [] });
    } else if (e.name === "positionopened" && t && !t.live) {
      const fee = atoms(e.data.fee);
      if (fee < 0n || fee >= t.margin) throw Error("Invalid opening fee");
      t.fills.push({ at: e.time, fee, size: atoms(e.data.notional ?? t.margin) });
      t.live = true; t.pending = fee; t.held = t.margin - fee;
    } else if (e.name === "positionadded" && t?.live) {
      const fee = atoms(e.data.fee), total = atoms(e.data.totalMargin);
      if (fee < 0n || total <= t.held || total - t.held + fee !== atoms(e.data.margin)) throw Error("Invalid add");
      t.fills.push({ at: e.time, fee, size: atoms(e.data.notional ?? e.data.margin) });
      t.pending += fee; t.held = total;
    } else if (e.name === "positionreduced" && t?.live) {
      // The program independently floors both margin and fees by the requested
      // integer percentage. Dividing the rounded margin back loses fee atoms.
      const margin = atoms(e.data.margin);
      const remaining = atoms(e.data.remainingMargin);
      if (t.held < 100n || margin <= 0n || remaining <= 0n || margin + remaining !== t.held) {
        throw Error("Incomplete position reduction");
      }
      const percent = (margin * 100n + t.held - 1n) / t.held;
      if (t.held * percent / 100n !== margin) throw Error("Invalid reduction percentage");
      const share = t.pending * percent / 100n;
      const charge = margin + atoms(e.data.pnl) - atoms(e.data.paid);
      vest(t, e.time, share, charge > 0n ? charge : 0n, percent);
      t.pending -= share; t.held = remaining;
    } else if (e.name === "positionclosed" && t?.live) {
      const reason = Number(e.data.reason);
      // 1 and 5: the user closed; 2: liquidated; 3: settled with the market; 4: refunded.
      if (reason === 1) {
        const charge = t.held + atoms(e.data.pnl) - atoms(e.data.paid);
        vest(t, e.time, t.pending, charge > 0n ? charge : 0n);
      } else if (reason === 2 || reason === 5) {
        vest(t, e.time, t.pending);
      } else if (reason === 3) {
        // A late add can be unwound at settlement. Its returned fee is not earned.
        const gross = t.held + atoms(e.data.pnl);
        const returned = atoms(e.data.paid) - (gross > 0n ? gross : 0n);
        vest(t, e.time, t.pending - (returned > 0n ? returned : 0n));
      }
      open.delete(pos);
    } else if ((e.name === "cancelled" || e.name === "positionclosed") && t && !t.live) {
      open.delete(pos);
    }
  }
  const pending = new Map<string, bigint>();
  for (const t of open.values()) if (t.live && t.pending > 0n) pending.set(t.user, (pending.get(t.user) ?? 0n) + t.pending);
  return { vested: out, pending };
}

// Allocate millionths of a trading point. A quarter of one still fits exactly
// in 8 decimal places. Even season totals in these units are safe integers.
const SCALE = 1_000_000;
export const POINT_UNITS = 100_000_000;

export interface WeekRow { user: string; trading: number; referral: number; total: number }
export interface Week { index: number; start: number; end: number; final: boolean; rows: WeekRow[] }

// A referral cycle cannot generate a fee boost or referral points for its members.
export function eligibleInviters(users: ReadonlySet<string>, referrerOf: (user: string) => string | undefined) {
  const links = new Map<string, string>();
  const visited = new Set<string>();
  for (const user of users) {
    const path = new Set<string>();
    let u = user;
    while (users.has(u) && !visited.has(u)) {
      visited.add(u);
      path.add(u);
      const parent = referrerOf(u);
      if (!parent || isExcluded(parent)) break;
      links.set(u, parent);
      if (path.has(parent)) {
        let member = parent;
        do {
          const next = links.get(member)!;
          links.delete(member);
          member = next;
        } while (member !== parent);
        break;
      }
      u = parent;
    }
  }
  return links;
}

export function weekPoints(index: number, vested: Vested[], referrerOf: (user: string) => string | undefined, now: number): Week {
  if (!Number.isInteger(index) || index < 0 || index >= season.weeks) throw RangeError("Invalid season week");
  const start = seasonStart() + index * WEEK_MS, end = start + WEEK_MS;
  const weights = new Map<string, { fees: bigint; referred: bigint }>();
  for (const v of vested) {
    if (v.at < start || v.at >= end || v.at > now || isExcluded(v.user)) continue;
    if (v.fees < 0n || v.referred < 0n || v.referred > v.fees || !Number.isSafeInteger(v.at)) {
      throw Error("Invalid vested fees");
    }
    const full = v.fees * BigInt(season.fullWeightMs);
    const weight = v.at >= holdingStart ? v.weightedFeeMs ?? full : full;
    if (weight < 0n || weight > full) throw Error("Invalid holding weight");
    if (!weight) continue;
    const w = weights.get(v.user) ?? { fees: 0n, referred: 0n };
    w.fees += weight;
    w.referred += weight * v.referred / v.fees;
    weights.set(v.user, w);
  }
  const referrals = eligibleInviters(new Set(weights.keys()), referrerOf);
  const budget = BigInt(season.budgets.trading) * BigInt(SCALE);
  let whole = 0n;
  const parts = Array.from(weights, ([user, w]) => {
    const inviter = referrals.get(user);
    const base = inviter ? w.referred : 0n;
    const referred = base * BigInt(10_000 + season.referredBoostBps);
    const weight = (w.fees - base) * 10_000n + referred;
    whole += weight;
    return { user, inviter, weight, referred, units: 0n, remainder: 0n };
  });
  let leftover = budget;
  for (const p of parts) {
    const product = budget * p.weight;
    p.units = product / whole;
    p.remainder = product % whole;
    leftover -= p.units;
  }
  // Largest remainder, with a stable wallet order for equal fractions.
  parts.sort((a, b) => a.remainder === b.remainder ? (a.user < b.user ? -1 : 1)
    : a.remainder > b.remainder ? -1 : 1);
  const earned = new Map<string, number>();
  const trading = new Map<string, number>();
  for (const p of parts) {
    if (leftover > 0n) { p.units++; leftover--; }
    trading.set(p.user, Number(p.units));
    if (p.inviter && p.referred) {
      const eligible = p.units * p.referred / p.weight;
      earned.set(p.inviter, (earned.get(p.inviter) ?? 0) + Number(eligible));
    }
  }
  const rows: WeekRow[] = [];
  let issued = 0;
  for (const user of new Set([...trading.keys(), ...earned.keys()])) {
    const t = trading.get(user) ?? 0, r = earned.get(user) ?? 0;
    issued += r;
    if (t || r) rows.push({ user, trading: t / SCALE, referral: r / (SCALE * season.referralDivisor),
      total: (t * season.referralDivisor + r) / (SCALE * season.referralDivisor) });
  }
  if (issued > season.budgets.referral * SCALE * season.referralDivisor) throw Error("Referral budget exceeded");
  rows.sort((a, b) => b.total - a.total || a.user.localeCompare(b.user));
  return { index, start, end, final: now >= end + season.finalAfterMs, rows };
}

/** Every week of the season that has started, oldest first. */
export function seasonWeeks(vested: Vested[], referrerOf: (user: string) => string | undefined, now: number): Week[] {
  const started = Math.min(season.weeks, Math.max(0, Math.floor((now - seasonStart()) / WEEK_MS) + 1));
  return Array.from({ length: started }, (_, i) => weekPoints(i, vested, referrerOf, now));
}

/** Sum the public decimal values in integer units to keep ties exact. */
export function seasonTotals(weeks: Week[]): WeekRow[] {
  const sum = new Map<string, WeekRow>();
  for (const week of weeks) for (const row of week.rows) {
    const s = sum.get(row.user) ?? { user: row.user, trading: 0, referral: 0, total: 0 };
    s.trading += Math.round(row.trading * POINT_UNITS);
    s.referral += Math.round(row.referral * POINT_UNITS);
    sum.set(row.user, s);
  }
  return [...sum.values()].map(({ user, trading, referral }) => ({
    user, trading: trading / POINT_UNITS, referral: referral / POINT_UNITS, total: (trading + referral) / POINT_UNITS,
  })).sort((a, b) => b.total - a.total || a.user.localeCompare(b.user));
}

/** Rank of every wallet by points, 1 for the most. Equal points share a rank. */
export function ranks(rows: { user: string; total: number }[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const out = new Map<string, number>();
  sorted.forEach((r, i) => out.set(r.user, i > 0 && sorted[i - 1].total === r.total ? out.get(sorted[i - 1].user)! : i + 1));
  return out;
}

/** What /api/points answers. Points have up to eight decimals; `pendingFees` is in USDC. */
export interface PointsResponse {
  season: {
    holdingStart: number; fullWeightMs: number;
    name: string; version: number; start: number; end: number; weeks: number;
    budgets: { trading: number; referral: number }; referralDivisor: number; referredBoostBps: number; finalAfterMs: number;
  };
  /** The week running now, or null before the season and after it. */
  week: { index: number; start: number; end: number; participants: number } | null;
  participants: number;
  leaders: { user: string; trading: number; referral: number; total: number; rank: number }[];
  me: {
    wallet: string; trading: number; referral: number; total: number; rank: number | null;
    /** Opening fees on positions still open: they count once the position is reduced or closed. */
    pendingFees: number;
    /** Wallets that bound this one as their referrer. */
    invitees: number;
    weeks: { index: number; start: number; end: number; final: boolean; trading: number; referral: number; total: number; rank: number | null; participants: number }[];
  } | null;
  at: number;
}
