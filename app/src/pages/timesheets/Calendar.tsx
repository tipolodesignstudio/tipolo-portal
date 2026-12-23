// The week as a calendar: days across, the hours of the day down a timeline.
// Drag on an empty stretch to log time there; drag a block to move it, or its bottom edge to
// change its length. Entries logged without a start time sit in the strip above the
// timeline until they're dragged onto it. Billed entries stay put.
import * as React from "react";
import { toast } from "sonner";
import { undoable } from "@/lib/undo";
import { Check } from "lucide-react";
import { cn, rem, uiScale } from "@/lib/utils";
import { minutesToHM } from "@/lib/format";
import { useTimeEntryMutations } from "@/lib/data/projects";
import type { WeekEntry } from "@/lib/data/time";
import { StaffAvatar, useStaff, type Staff } from "@/lib/staff";
import type { TimePrefill } from "@/components/time/TimeEntryDialog";

const HOUR = 48;                 // per hour, before rem()
const SNAP = 15;                 // minutes
const GUTTER = 56;               // the hour labels, before rem()

const toMin = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const snap = (m: number) => Math.round(m / SNAP) * SNAP;
const clamp = (m: number, lo = 0, hi = 24 * 60) => Math.min(hi, Math.max(lo, m));
export function clockLabel(m: number) {
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}
const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + "T00:00:00").toLocaleDateString("en-CA", opts);

/* a soft colour per project, the same every time */
function tint(id: string | undefined) {
  let n = 0;
  for (const ch of id ?? "") n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  const h = Math.round((n * 137.508) % 360);           // golden angle: neighbours land far apart
  return { backgroundColor: `hsl(${h} 55% 95%)`, borderColor: `hsl(${h} 40% 62%)`, color: `hsl(${h} 35% 24%)` };
}

/* side-by-side lanes for entries that overlap */
function lanes(list: { e: WeekEntry; start: number; end: number }[]) {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, { lane: number; of: number }>();
  let cluster: typeof sorted = [], ends: number[] = [], clusterEnd = -1;
  const flush = () => { for (const x of cluster) out.get(x.e.id)!.of = ends.length; cluster = []; ends = []; };
  for (const x of sorted) {
    if (x.start >= clusterEnd) { flush(); clusterEnd = -1; }
    let lane = ends.findIndex((end) => end <= x.start);
    if (lane < 0) { lane = ends.length; ends.push(x.end); } else ends[lane] = x.end;
    out.set(x.e.id, { lane, of: 0 });
    cluster.push(x);
    clusterEnd = Math.max(clusterEnd, x.end);
  }
  flush();
  return out;
}

type Drag =
  | { kind: "create"; day: number; a: number; b: number }
  | { kind: "move"; e: WeekEntry; day: number; start: number; grab: number; moved: boolean }
  | { kind: "resize"; e: WeekEntry; start: number; end: number };

export function Calendar({ days, today, entries, onEdit, onNew }: {
  days: string[]; today: string; entries: WeekEntry[];
  onEdit: (e: WeekEntry) => void; onNew: (p: TimePrefill) => void;
}) {
  const m = useTimeEntryMutations();
  const staff = useStaff();
  const who = (e: WeekEntry) => (e.created_by ? staff.get(e.created_by) : undefined);
  const scroller = React.useRef<HTMLDivElement>(null);
  const cols = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const dragRef = React.useRef<Drag | null>(null);
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  // open on the working day, or earlier if something starts earlier
  const earliest = Math.min(8 * 60, ...entries.map((e) => toMin(e.start_time) ?? 24 * 60));
  React.useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, (earliest / 60 - 0.5) * HOUR * uiScale());
  }, [days[0]]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (x: number, y: number) => {
    const r = cols.current!.getBoundingClientRect();
    const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    return { day: Math.min(6, Math.max(0, Math.floor(((x - r.left) / r.width) * 7))), min: ((y - r.top) / uiScale() / HOUR) * 60, inside };
  };

  const save = async (e: WeekEntry, patch: { entry_date?: string; start_time?: string | null; minutes?: number }, label: string) => {
    const before = { entry_date: e.entry_date, start_time: e.start_time, minutes: e.minutes };
    try {
      await m.save.mutateAsync({ id: e.id, patch: patch as never });
      undoable(label, () => m.save.mutateAsync({ id: e.id, patch: before as never }));
    } catch (err) { toast.error((err as Error).message); }
  };

  // window listeners go on the moment a drag starts, and come off when it ends
  const handlers = React.useRef<{ move: (ev: PointerEvent) => void; up: (ev: PointerEvent) => void } | null>(null);
  // stable, so the ones added are the ones removed
  const [listen] = React.useState(() => (ev: PointerEvent) => handlers.current?.move(ev));
  const [release] = React.useState(() => (ev: PointerEvent) => handlers.current?.up(ev));
  function end() { window.removeEventListener("pointermove", listen); window.removeEventListener("pointerup", release); }
  {
    const move = (ev: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      const p = at(ev.clientX, ev.clientY);
      let next: Drag = d;
      if (d.kind === "create") next = { ...d, b: clamp(snap(p.min)) };
      else if (d.kind === "resize") next = { ...d, end: clamp(snap(p.min), d.start + SNAP) };
      else {
        const start = clamp(snap(p.min - d.grab), 0, 24 * 60 - SNAP);
        if (start !== d.start || p.day !== d.day) next = { ...d, day: p.day, start, moved: true };
      }
      if (next !== d) { dragRef.current = next; setDrag(next); }
    };
    const up = (ev: PointerEvent) => {
      const d = dragRef.current; dragRef.current = null; setDrag(null); end(); if (!d) return;
      if (d.kind === "create") {
        const [a, b] = d.a <= d.b ? [d.a, d.b] : [d.b, d.a];
        const len = b - a >= SNAP ? b - a : 60;   // a click, not a drag: an hour
        onNew({ entry_date: days[d.day], start_time: toTime(a), minutes: len });
      } else if (d.kind === "resize") {
        const minutes = d.end - d.start;
        if (minutes !== d.e.minutes) save(d.e, { minutes }, `${minutesToHM(minutes)} h`);
      } else if (!d.moved) onEdit(d.e);
      else if (at(ev.clientX, ev.clientY).inside) {
        const patch = { entry_date: days[d.day], start_time: toTime(d.start) };
        if (patch.entry_date !== d.e.entry_date || patch.start_time !== d.e.start_time?.slice(0, 5))
          save(d.e, patch, `Moved to ${dayLabel(days[d.day], { weekday: "short" })} ${clockLabel(d.start)}`);
      }
    };
    React.useLayoutEffect(() => { handlers.current = { move, up }; });
  }
  const begin = (d: Drag) => {
    dragRef.current = d; setDrag(d);
    window.addEventListener("pointermove", listen);
    window.addEventListener("pointerup", release, { once: true });
  };

  const startCreate = (ev: React.PointerEvent, day: number) => {
    if (ev.button !== 0) return;
    const p = at(ev.clientX, ev.clientY);
    const a = clamp(Math.floor(p.min / SNAP) * SNAP);
    begin({ kind: "create", day, a, b: a });
  };
  const startMove = (ev: React.PointerEvent, e: WeekEntry) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    if (e.invoice_id) { onEdit(e); return; }               // billed: open it, don't move it
    const s = toMin(e.start_time);
    const p = at(ev.clientX, ev.clientY);
    begin({ kind: "move", e, day: days.indexOf(e.entry_date), start: s ?? clamp(snap(p.min)), grab: s == null ? 0 : p.min - s, moved: false });
  };
  const startResize = (ev: React.PointerEvent, e: WeekEntry) => {
    ev.stopPropagation();
    const s = toMin(e.start_time)!;
    begin({ kind: "resize", e, start: s, end: s + e.minutes });
  };

  const sum = (d: string) => entries.filter((e) => e.entry_date === d).reduce((s, e) => s + e.minutes, 0);
  const loose = (d: string) => entries.filter((e) => e.entry_date === d && e.start_time == null);
  const anyLoose = entries.some((e) => e.start_time == null);
  const grid = `${rem(GUTTER)} repeat(7, minmax(0, 1fr))`;
  const nowMin = now.getHours() * 60 + now.getMinutes();

  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-card select-none", drag && (drag.kind === "resize" ? "cursor-ns-resize" : "cursor-grabbing"))}>
      {/* days */}
      <div className="grid overflow-y-hidden border-b border-border" style={{ gridTemplateColumns: grid, scrollbarGutter: "stable" }}>
        <div />
        {days.map((d, i) => (
          <div key={d} className={cn("border-l border-border/70 px-2.5 py-2", (i === 0 || i === 6) && "bg-bg/60")}>
            <div className="flex items-baseline justify-between gap-2">
              <span className={cn("text-[0.75rem]", d === today ? "font-medium text-ink" : "text-ink-faint")}>{dayLabel(d, { weekday: "short" })}</span>
              <span className="text-[0.75rem] tabular-nums text-ink-faint">{sum(d) ? minutesToHM(sum(d)) : ""}</span>
            </div>
            <div className={cn("mt-0.5 inline-flex size-7 items-center justify-center rounded-full text-[0.9375rem] tabular-nums",
              d === today ? "bg-accent font-medium text-white" : "text-ink")}>{dayLabel(d, { day: "numeric" })}</div>
          </div>
        ))}
      </div>

      {/* entries with no start time */}
      {anyLoose && (
        <div className="grid overflow-y-hidden border-b border-border" style={{ gridTemplateColumns: grid, scrollbarGutter: "stable" }}>
          <div className="px-2 py-1.5 text-right text-[0.65625rem] leading-tight text-ink-faint">no time</div>
          {days.map((d, i) => (
            <div key={d} className={cn("space-y-1 border-l border-border/70 p-1", (i === 0 || i === 6) && "bg-bg/60")}>
              {loose(d).map((e) => (
                <div key={e.id} onPointerDown={(ev) => startMove(ev, e)} title={`${e.description ?? ""}\nDrag onto the timeline to give it a time`}
                  className={cn("flex cursor-grab items-center gap-1 truncate rounded border-l-[0.1875rem] px-1.5 py-0.5 text-[0.71875rem]",
                    drag?.kind === "move" && drag.e.id === e.id && "opacity-40")}
                  style={e.billable ? tint(e.project_id) : { backgroundColor: "var(--color-bg-alt)", borderColor: "var(--color-ink-faint)", color: "var(--color-ink-soft)" }}>
                  <StaffAvatar person={who(e)} size={14} />
                  <span className="shrink-0 font-medium tabular-nums">{minutesToHM(e.minutes)}</span>
                  <span className="truncate">{e.project?.number} {e.description || e.project?.title}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* the timeline */}
      <div ref={scroller} className="relative max-h-[calc(100vh-20.625rem)] min-h-[26.25rem] overflow-y-auto" style={{ scrollbarGutter: "stable" }}>
        <div className="grid" style={{ gridTemplateColumns: grid, height: rem(24 * HOUR) }}>
          <div className="relative">
            {Array.from({ length: 23 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[0.65625rem] tabular-nums text-ink-faint" style={{ top: rem((h + 1) * HOUR) }}>{clockLabel((h + 1) * 60)}</span>
            ))}
          </div>
          <div ref={cols} className="relative col-span-7 grid grid-cols-7">
            {days.map((d, i) => {
              const placed = entries.filter((e) => e.entry_date === d && e.start_time != null)
                .map((e) => ({ e, start: toMin(e.start_time)!, end: toMin(e.start_time)! + e.minutes }));
              const lane = lanes(placed);
              return (
                <div key={d} onPointerDown={(ev) => startCreate(ev, i)}
                  className={cn("relative cursor-crosshair border-l border-border/70", (i === 0 || i === 6) && "bg-bg/60")}
                  style={{ backgroundImage: `repeating-linear-gradient(to bottom, var(--color-border) 0 1px, transparent 1px ${rem(HOUR / 2)}, color-mix(in srgb, var(--color-border) 45%, transparent) ${rem(HOUR / 2)} calc(${rem(HOUR / 2)} + 1px), transparent calc(${rem(HOUR / 2)} + 1px) ${rem(HOUR)})` }}>
                  {placed.map(({ e, start, end }) => {
                    const l = lane.get(e.id)!;
                    const active = drag && drag.kind !== "create" && drag.e.id === e.id;
                    const s = active && drag.kind === "resize" ? drag.start : start;
                    const en = active && drag.kind === "resize" ? drag.end : end;
                    if (active && drag.kind === "move" && drag.moved) return null;   // the ghost shows where it's going
                    return (
                      <Block key={e.id} e={e} who={who(e)} start={s} end={en} lane={l.lane} of={l.of}
                        onDown={(ev) => startMove(ev, e)} onResize={(ev) => startResize(ev, e)} />
                    );
                  })}
                  {drag?.kind === "move" && drag.moved && drag.day === i && (
                    <Block e={drag.e} who={who(drag.e)} start={drag.start} end={drag.start + drag.e.minutes} lane={0} of={1} ghost />
                  )}
                  {drag?.kind === "create" && drag.day === i && (() => {
                    const [a, b] = drag.a <= drag.b ? [drag.a, drag.b] : [drag.b, drag.a];
                    const len = b - a >= SNAP ? b - a : 60;
                    return (
                      <div className="pointer-events-none absolute inset-x-1 z-20 rounded-md border border-dashed border-accent bg-accent/10 px-1.5 py-0.5 text-[0.6875rem] font-medium text-ink"
                        style={{ top: rem((a / 60) * HOUR), height: rem((len / 60) * HOUR) }}>
                        {clockLabel(a)} – {clockLabel(a + len)} · {minutesToHM(len)}
                      </div>
                    );
                  })()}
                  {d === today && (
                    <div className="pointer-events-none absolute inset-x-0 z-30 flex items-center" style={{ top: rem((nowMin / 60) * HOUR) }}>
                      <span className="-ml-1 size-2 rounded-full bg-bad" /><span className="h-px flex-1 bg-bad" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Block({ e, who, start, end, lane, of, ghost, onDown, onResize }: {
  e: WeekEntry; who?: Staff; start: number; end: number; lane: number; of: number; ghost?: boolean;
  onDown?: (ev: React.PointerEvent) => void; onResize?: (ev: React.PointerEvent) => void;
}) {
  const h = Math.max(18, ((end - start) / 60) * HOUR - 2);
  const short = h < 40;
  const style = e.billable ? tint(e.project_id) : { backgroundColor: "var(--color-bg-alt)", borderColor: "var(--color-ink-faint)", color: "var(--color-ink-soft)" };
  return (
    <div onPointerDown={onDown}
      title={`${who ? `${who.name}\n` : ""}${clockLabel(start)} – ${clockLabel(end)} · ${minutesToHM(end - start)} h\n${[e.project?.number, e.project?.title].filter(Boolean).join(" ")}${e.description ? `\n${e.description}` : ""}${e.billable ? "" : "\nnon-billable"}${e.invoice_id ? "\nbilled" : ""}`}
      className={cn("group absolute z-10 overflow-hidden rounded-md border-l-[0.1875rem] px-1.5 text-[0.71875rem] leading-tight shadow-[0_1px_2px_rgb(0_0_0/0.06)]",
        e.invoice_id ? "cursor-pointer" : "cursor-grab", ghost && "pointer-events-none z-20 opacity-80 ring-2 ring-accent/40",
        !e.billable && "bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(0_0_0/0.035)_6px_12px)]")}
      style={{ ...style, top: rem((start / 60) * HOUR + 1), height: rem(h), left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }}>
      <div className={cn("flex items-center gap-1", short ? "py-px" : "pt-1")}>
        {short && <StaffAvatar person={who} size={14} />}
        <span className="truncate font-medium">{e.project?.number ? `${e.project.number} ` : ""}{e.project?.title}</span>
        {e.invoice_id && <Check className="size-3 shrink-0" />}
        {short && <span className="ml-auto shrink-0 tabular-nums opacity-80">{minutesToHM(end - start)}</span>}
      </div>
      {!short && (
        <div className="flex items-center gap-1 opacity-90">
          <StaffAvatar person={who} size={14} />
          <span className="truncate">{who ? `${who.name} · ` : ""}{clockLabel(start)} – {clockLabel(end)}</span>
        </div>
      )}
      {!short && h > 56 && e.description && <div className="mt-0.5 line-clamp-3 opacity-90">{e.description}</div>}
      {!e.invoice_id && onResize && (
        <div onPointerDown={onResize} className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize opacity-0 group-hover:opacity-100"
          style={{ background: `linear-gradient(transparent, ${style.borderColor})` }} />
      )}
    </div>
  );
}
