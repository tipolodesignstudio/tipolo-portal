// Capital cost allowance (CCA): how much of the furniture, fixtures & equipment can be
// written off each year. Items are pooled by class and written off on what's left
// (a declining balance). Rates and first-year rules are the ones in force in December
// 2026 (Budget 2025 Implementation Act, No. 1, S.C. 2026, c. 3). Bill C-43's
// "productivity mega deduction" isn't law yet and isn't applied.

export const CCA_CLASSES = {
  "50": { rate: 0.55, name: "Computers & accessories" },
  "8": { rate: 0.2, name: "Furniture & other equipment" },
  "12": { rate: 1, name: "Software, tools under $500" },
  "46": { rate: 0.3, name: "Network equipment" },
} as const;
export type CcaClass = keyof typeof CCA_CLASSES;
export const isClass = (c: string): c is CcaClass => c in CCA_CLASSES;

export type Asset = {
  id: string;
  cls: string;                 // a CcaClass, or "none" when it isn't claimed through CCA
  acquired: string;            // ISO dates
  inUse: string;
  cost: number;
  businessPct: number;
  ownedBefore: boolean;
  sold: string | null;
  proceeds: number;
};
export type ClassYear = {
  cls: CcaClass; opening: number; additions: number; sales: number;
  max: number; claimed: number; closing: number;
  recapture: number;           // sold for more than was left: income
  terminal: number;            // nothing left in the class but a balance: deducted in full
};
export type Claims = { year: number; cca_class: string; claimed: number }[];

const cents = (n: number) => Math.round(n * 100) / 100;
const yearOf = (iso: string) => Number(iso.slice(0, 4));
const share = (a: Asset) => a.cost * a.businessPct / 100;

/* The first year's CCA is rate × cost × this. */
export function firstYearFactor(a: Asset): number {
  if (!isClass(a.cls)) return 0;
  const full = 1 / CCA_CLASSES[a.cls].rate;      // the whole cost in the first year
  const rule = () => {
    if (a.ownedBefore) return 0.5;               // the half-year rule
    if ((a.cls === "50" || a.cls === "46") && a.acquired > "2024-04-15" && a.inUse < "2027-01-01") return full;
    if (a.acquired >= "2025-01-01") return a.inUse < "2030-01-01" ? 1.5 : a.inUse < "2034-01-01" ? 1 : 0.5;
    if (a.acquired > "2018-11-20") return a.inUse < "2024-01-01" ? 1.5 : a.inUse < "2028-01-01" ? 1 : 0.5;
    return 0.5;
  };
  return Math.min(full, rule());
}
export function firstYearLabel(a: Asset) {
  if (!isClass(a.cls)) return "";
  const f = firstYearFactor(a);
  return f === 1 / CCA_CLASSES[a.cls].rate ? "100% first year" : f === 1.5 ? "1.5× first year" : f === 1 ? "Full rate" : "Half-year rule";
}

/* The part of the year the business was running, for a first year that starts late. */
export function yearPortion(year: number, start: string | null) {
  if (!start || yearOf(start) !== year) return { days: 365, portion: 1 };
  const days = Math.round((Date.UTC(year, 11, 31) - Date.parse(`${start}T00:00:00Z`)) / 864e5) + 1;
  return { days, portion: Math.min(1, days / 365) };
}

// the year an item joins its class: when it's in use, and not before the business is
export const addedYear = (a: Asset, start: string | null) => Math.max(yearOf(a.inUse), start ? yearOf(start) : 0);

export function ccaFor(year: number, assets: Asset[], claims: Claims, start: string | null) {
  const classes: ClassYear[] = [];
  const items = new Map<string, { cca: number; left: number }>();   // each item's part of its class

  for (const cls of Object.keys(CCA_CLASSES) as CcaClass[]) {
    const pool = assets.filter((a) => a.cls === cls && addedYear(a, start) <= year);
    if (!pool.length) continue;
    const { rate } = CCA_CLASSES[cls];
    const left = new Map(pool.map((a) => [a.id, 0]));
    let balance = 0;
    let row: ClassYear | null = null;

    for (let y = Math.min(...pool.map((a) => addedYear(a, start))); y <= year; y++) {
      const opening = balance;
      const added = pool.filter((a) => addedYear(a, start) === y);
      const sold = pool.filter((a) => a.sold && Math.max(yearOf(a.sold), addedYear(a, start)) === y);
      const held = pool.filter((a) => addedYear(a, start) <= y && !(a.sold && yearOf(a.sold) <= y));
      const additions = added.reduce((s, a) => s + share(a), 0);
      const sales = sold.reduce((s, a) => s + Math.min(a.proceeds, a.cost) * a.businessPct / 100, 0);
      const before = cents(opening + additions - sales);

      // what the rate applies to: the balance, with this year's additions weighted by their
      // first-year rule. Sales come off the least favoured additions first.
      let base = before, offset = sales;
      for (const a of [...added].sort((p, q) => firstYearFactor(p) - firstYearFactor(q))) {
        const used = Math.min(offset, share(a));
        offset -= used;
        base += (share(a) - used) * (firstYearFactor(a) - 1);
      }
      const recapture = before < 0 ? -before : 0;
      const terminal = before > 0 && !held.length ? before : 0;
      const max = recapture || terminal ? 0 : cents(Math.min(before, Math.max(0, base) * rate * yearPortion(y, start).portion));
      const set = claims.find((c) => c.year === y && c.cca_class === cls);
      const claimed = set ? Math.min(max, Number(set.claimed)) : max;
      balance = recapture || terminal ? 0 : cents(before - claimed);
      row = { cls, opening, additions, sales, max, claimed, closing: balance, recapture, terminal };

      // spread the class's claim over what's held, in proportion to what each earned
      const earned = new Map(held.map((a) => [a.id, added.includes(a) ? share(a) * firstYearFactor(a) : left.get(a.id)!]));
      const total = [...earned.values()].reduce((s, n) => s + n, 0);
      for (const a of pool) {
        if (!held.includes(a)) { left.set(a.id, 0); if (y === year) items.set(a.id, { cca: 0, left: 0 }); continue; }
        const cca = total ? claimed * earned.get(a.id)! / total : 0;
        const rest = Math.max(0, (added.includes(a) ? share(a) : left.get(a.id)!) - cca);
        left.set(a.id, rest);
        if (y === year) items.set(a.id, { cca, left: rest });
      }
    }
    if (row) classes.push(row);
  }
  return { classes, items };
}
