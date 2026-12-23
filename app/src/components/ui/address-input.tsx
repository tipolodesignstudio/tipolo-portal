/* A street address field that suggests Canadian addresses as you type (Geoapify) and,
   on picking one, fills the city, province and postal code too. Without a key in
   Settings it's a plain text field. */

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { settingsQuery } from "@/lib/data/settings";

export type Address = { street: string; city: string; province: string; postal_code: string };
export type Place = { full: string; lat: number; lon: number };
type Hit = Address & Place & { label: string; sub: string };

// Suggestions lean toward the Lower Mainland; anywhere in Canada still comes up.
const NEAR = "proximity:-122.85,49.28";

async function lookUp(text: string, key: string, signal: AbortSignal): Promise<Hit[]> {
  const u = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
  u.search = new URLSearchParams({ text, apiKey: key, filter: "countrycode:ca", bias: NEAR, format: "json", limit: "6", lang: "en" }).toString();
  const r = await fetch(u, { signal });
  if (!r.ok) throw new Error(r.status === 401 ? "The address lookup key was refused — check it in Settings." : `Address lookup failed (${r.status})`);
  const { results = [] } = await r.json() as { results?: Record<string, string>[] };
  return results.map((x) => {
    const pt = { lat: Number(x.lat), lon: Number(x.lon), full: x.formatted ?? "" };
    const street = [x.housenumber, x.street].filter(Boolean).join(" ") || x.address_line1 || "";
    return {
      street, city: x.city ?? x.town ?? x.village ?? x.county ?? "", province: x.state_code ?? x.state ?? "",
      postal_code: (x.postcode ?? "").toUpperCase(),
      label: street || x.address_line1 || "",
      sub: [x.city ?? x.town ?? x.village, x.state_code, x.postcode].filter(Boolean).join(", "),
      ...pt,
    };
  }).filter((h, i, all) => h.label && all.findIndex((o) => o.label === h.label && o.sub === h.sub) === i);
}

export function AddressInput({ value, onChange, onPick, className, placeholder }: {
  value: string; onChange: (v: string) => void; onPick: (a: Address, place: Place) => void; className?: string; placeholder?: string;
}) {
  const { data: settings } = useQuery(settingsQuery);
  const key = (settings as { geoapify_key?: string | null } | undefined)?.geoapify_key?.trim() || "";
  const [hits, setHits] = React.useState<Hit[]>([]);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const [error, setError] = React.useState("");
  const typed = React.useRef(false);

  React.useEffect(() => {
    if (!key || !typed.current || value.trim().length < 3) { setHits([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      lookUp(value.trim(), key, ctl.signal)
        .then((h) => { setHits(h); setActive(0); setOpen(true); setError(""); })
        .catch((e) => { if ((e as Error).name !== "AbortError") setError((e as Error).message); });
    }, 300);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [value, key]);

  const pick = (h: Hit) => {
    typed.current = false;
    setOpen(false); setHits([]);
    onPick({ street: h.street, city: h.city, province: h.province, postal_code: h.postal_code }, { full: h.full, lat: h.lat, lon: h.lon });
  };
  const show = open && hits.length > 0;

  return (
    <div className="relative">
      <Input value={value} placeholder={placeholder} className={className} autoComplete="off" role="combobox" aria-expanded={show}
        onChange={(e) => { typed.current = true; onChange(e.target.value); }}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
          else if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
        }} />
      {show && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-card py-1 shadow-lg">
          {hits.map((h, i) => (
            <li key={h.label + h.sub} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-start gap-2 px-3 py-2 text-sm", i === active && "bg-bg-alt")}>
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
              <span className="min-w-0"><span className="block truncate">{h.label}</span><span className="block truncate text-[0.75rem] text-ink-faint">{h.sub}</span></span>
            </li>
          ))}
        </ul>
      )}
      {error && <div className="mt-1 text-[0.75rem] text-bad">{error}</div>}
    </div>
  );
}
