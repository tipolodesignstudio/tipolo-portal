// A dropdown you can type into: the list narrows as you type; arrows and Enter pick.
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type ComboOption = { value: string; label: string; meta?: string; hint?: string };

export function Combobox({ value, onChange, options, emptyLabel, placeholder, className }: {
  value: string; onChange: (v: string) => void; options: ComboOption[];
  emptyLabel?: string;   // a first choice meaning "none", e.g. "Uncategorized"
  placeholder?: string; className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [hi, setHi] = React.useState(0);
  const list = React.useRef<HTMLUListElement>(null);
  const chosen = options.find((o) => o.value === value);
  const needle = q.trim().toLowerCase();
  const all: ComboOption[] = [...(emptyLabel ? [{ value: "", label: emptyLabel }] : []), ...options];
  const shown = needle ? all.filter((o) => o.value && [o.label, o.meta, o.hint].some((x) => x?.toLowerCase().includes(needle))) : all;

  const pick = (o: ComboOption) => { onChange(o.value); setOpen(false); setQ(""); };
  const show = () => { setOpen(true); setQ(""); setHi(Math.max(0, all.findIndex((o) => o.value === value))); };
  React.useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hi, open]);

  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) show(); else setHi((i) => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" && open) { e.preventDefault(); if (shown[hi]) pick(shown[hi]); }
    else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); setQ(""); }
  };

  return (
    <div className={cn("relative", className)}>
      <input
        value={open ? q : chosen ? [chosen.label, chosen.meta].filter(Boolean).join(" · ") : value ? "" : emptyLabel ?? ""}
        placeholder={open ? (chosen?.label ?? "Type to search") : placeholder}
        onFocus={show} onClick={() => !open && show()}
        onChange={(e) => { setQ(e.target.value); setHi(0); if (!open) setOpen(true); }}
        onBlur={() => { setOpen(false); setQ(""); }}
        onKeyDown={key}
        className="h-9 w-full rounded-md border border-border bg-card pl-3 pr-8 text-sm outline-none placeholder:text-ink-faint focus:border-ink-faint" />
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
      {open && (
        <ul ref={list} className="absolute inset-x-0 top-10 z-50 max-h-64 overflow-y-auto rounded-md border border-border bg-card py-1 shadow-lg">
          {shown.map((o, i) => (
            <li key={o.value || "_none"} data-i={i}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHi(i)}
              className={cn("cursor-pointer px-3 py-1.5 text-sm", i === hi && "bg-bg-alt", o.value === value && "font-medium")}>
              <div className="flex items-baseline gap-2">
                <span className={cn("truncate", !o.value && "text-ink-soft")}>{o.label}</span>
                {o.meta && <span className="ml-auto shrink-0 text-[0.75rem] tabular-nums text-ink-faint">{o.meta}</span>}
              </div>
              {o.hint && <div className="truncate text-[0.75rem] text-ink-faint">{o.hint}</div>}
            </li>
          ))}
          {!shown.length && <li className="px-3 py-2 text-sm text-ink-faint">No match</li>}
        </ul>
      )}
    </div>
  );
}
