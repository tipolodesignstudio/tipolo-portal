// The studio's fiscal year: September 1 to August 31.
import { localISO } from "@/lib/format";

const FIRST_MONTH = 8; // September, counted from 0

export function fiscalYear(d = new Date()) {
  const y = d.getMonth() >= FIRST_MONTH ? d.getFullYear() : d.getFullYear() - 1;
  const start = localISO(new Date(y, FIRST_MONTH, 1));
  const end = localISO(new Date(y + 1, FIRST_MONTH, 0));
  return {
    start,
    end,
    label: `FY ${y}–${String(y + 1).slice(2)}`,
    span: `Sep ${y} – Aug ${y + 1}`,
    // "2026-09" … "2027-08"
    months: Array.from({ length: 12 }, (_, k) => localISO(new Date(y, FIRST_MONTH + k, 1)).slice(0, 7)),
    has: (iso: string | null | undefined) => !!iso && iso.slice(0, 10) >= start && iso.slice(0, 10) <= end,
  };
}
