// Settings: the studio's details, rates, taxes, numbering, the managed lists, and the
// Google Drive connection. Lists save as you edit them; the forms have a Save button.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, GripVertical, Plus, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Textarea } from "@/components/ui/fields";
import { useConfirm } from "@/components/ui/confirm";
import { cn, rem, uiScale } from "@/lib/utils";
import { money } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { GmailTab } from "@/pages/settings/GmailTab";
import {
  categoryCreate, categoryDelete, categoryDescribe, categoryList, categoryRecode, categoryRename, categoryReorder, createTier, deleteTier, saveSettings, setDefaultTier,
  settingsQuery, updateTier, uploadBranding, type Settings as S,
} from "@/lib/data/settings";
import { booksKeys, booksStateQuery, setBooksState, setCostRate, setStaffColor, staffQuery, type StaffProfile } from "@/lib/data/books";
import { STAFF_PALETTE, staffColor } from "@/lib/staff";
import { drive, linkAccountingFolder, linkFolder } from "@/lib/books";
import { TypeIcon } from "@/components/ui/project-type";
import {
  createProjectType, deleteProjectType, projectTypeKeys, projectTypesQuery, reorderProjectTypes, updateProjectType, type ProjectType,
} from "@/lib/data/projectTypes";

const TABS = [["business", "Business"], ["rates", "Rates & taxes"], ["numbering", "Numbering"], ["lists", "Categories & lists"], ["drive", "Google Drive"], ["gmail", "Gmail"]] as const;
type Tab = (typeof TABS)[number][0];
const TAB_KEY = "tipolo.settings.tab";

// cards flow into columns as the window widens, so a tab reads across rather than down
const COLS = "columns-1 gap-6 lg:columns-2 2xl:columns-3 [&>*]:mb-6 [&>*]:break-inside-avoid";

export function Settings() {
  const { data: s, isLoading, error } = useQuery(settingsQuery);
  const [tab, setTab] = React.useState<Tab>(() => {
    try { const t = localStorage.getItem(TAB_KEY) === "taxes" ? "rates" : localStorage.getItem(TAB_KEY); return (TABS.find(([id]) => id === t)?.[0] ?? "business"); } catch { return "business"; }
  });
  const choose = (t: Tab) => { setTab(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* */ } };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl">Settings</h1>
        <p className="mt-1 text-sm text-ink-soft">These details appear on your proposals and invoices.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => choose(id)} className={cn("-mb-px border-b-2 px-3 py-2 text-[0.84375rem]", tab === id ? "border-accent font-medium" : "border-transparent text-ink-soft hover:text-ink")}>{label}</button>
        ))}
      </div>
      {error ? <div className="rounded-md bg-bad-bg px-4 py-3 text-sm text-bad">{(error as Error).message}</div>
        : isLoading || !s ? <div className="h-64 animate-pulse rounded-lg bg-card" />
        : (
          <div>
            {tab === "business" && <Business s={s} />}
            {tab === "rates" && (
              <div className="grid items-start gap-6 lg:grid-cols-2">
                <Rates s={s} />
                <div className="space-y-6"><Taxes s={s} /></div>
              </div>
            )}
            {tab === "numbering" && <Numbering s={s} />}
            {tab === "lists" && <Lists />}
            {tab === "drive" && <DriveTab />}
            {tab === "gmail" && <GmailTab />}
          </div>
        )}
    </div>
  );
}

function useSave() {
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const save = async (patch: Parameters<typeof saveSettings>[0], msg = "Settings saved") => {
    setBusy(true);
    try { await saveSettings(patch); await qc.invalidateQueries({ queryKey: settingsQuery.queryKey }); toast.success(msg); return true; }
    catch (e) { toast.error((e as Error).message); return false; }
    finally { setBusy(false); }
  };
  return { save, busy };
}

/* ---------------- Business ---------------- */

function Business({ s }: { s: S }) {
  const { save, busy } = useSave();
  const [f, setF] = React.useState({
    business_name: s.business_name ?? "", email: s.email ?? "", phone: s.phone ?? "", currency: s.currency ?? "CAD",
    address: s.address ?? "", gst_number: s.gst_number ?? "", pst_number: s.pst_number ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const nul = (v: string) => v.trim() || null;
  return (
    <div className={COLS}>
      <Card>
        <CardTitle>Business identity</CardTitle>
        <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save({
          business_name: nul(f.business_name), email: nul(f.email), phone: nul(f.phone), currency: (f.currency || "CAD").toUpperCase(),
          address: nul(f.address), gst_number: nul(f.gst_number), pst_number: nul(f.pst_number) }); }}>
          <Field label="Business name"><Input value={f.business_name} onChange={set("business_name")} placeholder="Tipolo Design Studio" /></Field>
          <Field label="Billing email"><Input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Currency"><Input value={f.currency} onChange={set("currency")} /></Field>
          <Field label="Address" className="sm:col-span-2"><Textarea rows={2} value={f.address} onChange={set("address")} /></Field>
          <Field label="GST number"><Input value={f.gst_number} onChange={set("gst_number")} /></Field>
          <Field label="PST number"><Input value={f.pst_number} onChange={set("pst_number")} /></Field>
          <div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></div>
        </form>
      </Card>
      <AddressLookup s={s} />
      <ImageSetting s={s} field="logo_url" prefix="logo" title="Logo" hint="Shown on documents where a logo is used." box="h-16 w-32" />
      <ImageSetting s={s} field="signature_url" prefix="signature" title="Signature"
        hint="Printed on a proposal's cover letter between “Sincerely,” and your name. A PNG with a transparent background works best." box="h-20 w-48" />
    </div>
  );
}

function ImageSetting({ s, field, prefix, title, hint, box }: {
  s: S; field: "logo_url" | "signature_url"; prefix: "logo" | "signature"; title: string; hint: string; box: string;
}) {
  const { save } = useSave();
  const [busy, setBusy] = React.useState(false);
  const url = s[field];
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <p className="mt-1 text-[0.8125rem] text-ink-soft">{hint}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className={cn("grid place-items-center overflow-hidden rounded-md border border-border bg-bg", box)}>
          {url ? <img src={url} alt={title} className="max-h-full max-w-full" /> : <span className="text-[0.75rem] text-ink-faint">None</span>}
        </div>
        <label>
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (!file) return;
            setBusy(true);
            try { await save({ [field]: await uploadBranding(file, prefix) }, `${title} updated`); }
            catch (err) { toast.error((err as Error).message); }
            finally { setBusy(false); }
          }} />
          <Button asChild variant="outline" size="sm"><span><Upload />{busy ? "Uploading…" : "Upload image"}</span></Button>
        </label>
        {url && <Button variant="ghost" size="sm" onClick={() => save({ [field]: null }, `${title} removed`)}><X />Remove</Button>}
      </div>
    </Card>
  );
}

/* ---------------- Rates ---------------- */

function Rates({ s }: { s: S }) {
  const qc = useQueryClient();
  const { save } = useSave();
  const confirm = useConfirm();
  const [name, setName] = React.useState("");
  const [hoursPerDay, setHoursPerDay] = React.useState(String(s.hours_per_day ?? 8));
  const refresh = () => qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
  const run = async (fn: () => Promise<unknown>, msg?: string) => { try { await fn(); await refresh(); if (msg) toast.success(msg); } catch (e) { toast.error((e as Error).message); } };
  const def = s.staff_tiers.find((t) => t.is_default) ?? s.staff_tiers[0];
  const hours = Number(hoursPerDay) || 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardTitle>Staff rates</CardTitle>
        <p className="mt-1 text-[0.8125rem] text-ink-soft">One row per tier. The <strong>default</strong> tier is the rate a proposal quotes and the one a project falls back to when neither it nor its client sets a rate. The whole list prints as the proposal's rate card.</p>
        <ul className="mt-4 divide-y divide-border/60">
          {s.staff_tiers.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
              <Input className="min-w-40 flex-1" defaultValue={t.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== t.name && run(() => updateTier(t.id, { name: e.target.value.trim() }))} />
              <span className="text-ink-faint">$</span>
              <Input className="w-24 text-right tabular-nums" type="number" step="0.01" min="0" defaultValue={t.hourly_rate ?? ""}
                onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== (t.hourly_rate ?? null)) run(() => updateTier(t.id, { hourly_rate: v })); }} />
              <span className="text-[0.78125rem] text-ink-faint">/ hour</span>
              <label className="ml-2 flex items-center gap-1.5 text-[0.8125rem]">
                <input type="radio" name="default-tier" className="accent-accent" checked={!!t.is_default} onChange={() => run(() => setDefaultTier(t.id), "Default rate set")} />default
              </label>
              <button title="Delete" className="ml-auto text-ink-faint hover:text-bad" onClick={async () => {
                if (await confirm({ title: "Delete tier", message: `Delete “${t.name}”? Proposals already written keep the rate they printed.`, confirm: "Delete", danger: true })) run(() => deleteTier(t.id), "Deleted");
              }}><Trash2 className="size-3.5" /></button>
            </li>
          ))}
          {!s.staff_tiers.length && <li className="py-2 text-sm text-ink-faint">No tiers yet — the proposal's rate card prints a placeholder.</li>}
        </ul>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => createTier(name), "Tier added").then(() => setName("")); }}>
          <Input className="max-w-xs" placeholder="New tier, e.g. Junior Designer" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" variant="subtle" disabled={!name.trim()}><Plus />Add tier</Button>
        </form>
      </Card>
      <StaffCosts />
      <Card>
        <CardTitle>Length of a day</CardTitle>
        <div className="mt-3 flex items-end gap-3">
          <Field label="Hours in a working day"><Input className="w-28" type="number" step="0.25" min="0.25" value={hoursPerDay} onChange={(e) => setHoursPerDay(e.target.value)}
            onBlur={() => { const v = Math.max(0.25, Number(hoursPerDay) || 8); if (v !== Number(s.hours_per_day)) save({ hours_per_day: v }, "Saved"); }} /></Field>
        </div>
        <p className="mt-2 text-[0.8125rem] text-ink-soft">A day rate is the hourly rate times this, so there's no second figure to keep in step.
          {def?.hourly_rate != null && hours > 0 && <> At {money(def.hourly_rate)}/hour that's <strong>{money(Number(def.hourly_rate) * hours)}</strong> a day.</>}</p>
      </Card>
    </div>
  );
}

/* a person's colour: the swatch opens the palette */
function ColourPick({ p }: { p: StaffProfile }) {
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const now = staffColor(p);
  const pick = async (c: string) => {
    setOpen(false);
    try { await setStaffColor(p.id, c); await qc.invalidateQueries({ queryKey: staffQuery.queryKey }); }
    catch (e) { toast.error((e as Error).message); }
  };
  return (
    <span className="relative">
      <button type="button" title="Colour" onClick={() => setOpen((v) => !v)} className="block size-5 rounded-full ring-1 ring-black/10 ring-offset-1" style={{ backgroundColor: now }} />
      {open && <>
        <span className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
        <span className="absolute left-0 top-7 z-30 grid w-max grid-cols-5 gap-1.5 rounded-lg border border-border bg-card p-2 shadow-lg">
          {STAFF_PALETTE.map((c) => (
            <button key={c} type="button" onClick={() => pick(c)} className={cn("size-6 rounded-full", c === now && "ring-2 ring-ink ring-offset-2")} style={{ backgroundColor: c }} />
          ))}
        </span>
      </>}
    </span>
  );
}

/* Internal base rates: what an hour of each person costs the studio. */
function StaffCosts() {
  const qc = useQueryClient();
  const { data: staff = [] } = useQuery(staffQuery);
  const commit = async (id: string, raw: string, was: number | null) => {
    const v = raw === "" ? null : Math.max(0, Number(raw));
    if (v === (was == null ? null : Number(was))) return;
    try {
      await setCostRate(id, v);
      qc.invalidateQueries({ queryKey: staffQuery.queryKey });
      qc.invalidateQueries({ queryKey: ["time"] });
      toast.success("Base rate saved");
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <Card>
      <CardTitle>Staff</CardTitle>
      <p className="mt-1 text-[0.8125rem] text-ink-soft">What an hour of each person's time costs the studio — their pay, without the overhead the charge-out rate carries. Every hour they log, billable or not, counts as a <strong>labour expense</strong> at this rate. Changing a rate applies to hours logged from then on; hours logged before a first rate is set take it too.</p>
      <ul className="mt-4 divide-y divide-border/60">
        {staff.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
            <ColourPick p={p} />
            <span className="min-w-40 flex-1 text-sm">{p.full_name || p.email}<span className="ml-2 text-[0.75rem] text-ink-faint">{p.email}</span></span>
            <span className="text-ink-faint">$</span>
            <Input className="w-24 text-right tabular-nums" type="number" step="0.01" min="0" placeholder="—" defaultValue={p.cost_rate ?? ""}
              onBlur={(e) => commit(p.id, e.target.value, p.cost_rate)} />
            <span className="text-[0.78125rem] text-ink-faint">/ hour</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* The key the client address field uses to suggest addresses. */
function AddressLookup({ s }: { s: S }) {
  const { save, busy } = useSave();
  const [key, setKey] = React.useState(s.geoapify_key ?? "");
  return (
    <Card>
      <CardTitle>Address lookup</CardTitle>
      <p className="mt-1 text-[0.8125rem] text-ink-soft">A Geoapify API key turns on address suggestions in client forms. Picking a suggestion fills the city, province and postal code.</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); save({ geoapify_key: key.trim() || null }, key.trim() ? "Address lookup on" : "Address lookup off"); }}>
        <Input className="max-w-sm font-mono text-[0.8125rem]" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Geoapify API key" autoComplete="off" spellCheck={false} />
        <Button type="submit" disabled={busy || key.trim() === (s.geoapify_key ?? "")}>Save</Button>
      </form>
    </Card>
  );
}

type TaxLine = { label: string; rate: number; enabled: boolean };

/* ---------------- Taxes ---------------- */

function Taxes({ s }: { s: S }) {
  const { save, busy } = useSave();
  const [rows, setRows] = React.useState<TaxLine[]>(() => ((s.tax_lines as TaxLine[] | null) ?? []).map((t) => ({ ...t })));
  const set = (i: number, p: Partial<TaxLine>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <Card>
      <CardTitle>Tax lines</CardTitle>
      <p className="mt-1 text-[0.8125rem] text-ink-soft">Offered on invoices, applied to the subtotal in this order. The house invoice leaves them off unless you tick them.</p>
      <ul className="mt-4 space-y-2">
        {rows.map((t, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <Input className="w-40" placeholder="Label (e.g. GST)" value={t.label} onChange={(e) => set(i, { label: e.target.value })} />
            <Input className="w-24 text-right" type="number" step="0.01" min="0" value={t.rate} onChange={(e) => set(i, { rate: Number(e.target.value) })} />
            <span className="text-ink-faint">%</span>
            <Checkbox className="ml-2" label="enabled" checked={t.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} />
            <button title="Remove" className="ml-auto text-ink-faint hover:text-bad" onClick={() => setRows((r) => r.filter((_, k) => k !== i))}><Trash2 className="size-3.5" /></button>
          </li>
        ))}
        {!rows.length && <li className="text-sm text-ink-faint">No tax lines — invoices show subtotal = total.</li>}
      </ul>
      <div className="mt-4 flex gap-2">
        <Button variant="subtle" onClick={() => setRows((r) => [...r, { label: "", rate: 0, enabled: true }])}><Plus />Add tax line</Button>
        <Button disabled={busy} onClick={() => save({ tax_lines: rows.filter((t) => t.label.trim()).map((t) => ({ label: t.label.trim(), rate: Number(t.rate) || 0, enabled: !!t.enabled })) })}>{busy ? "Saving…" : "Save"}</Button>
      </div>
    </Card>
  );
}

/* ---------------- Numbering ---------------- */

/* The year follows the calendar and isn't typed. The next number shown is the one
   next_job_number() would hand out now, worked out the same way, so this page can't
   promise a number the database won't give. */
function Numbering({ s }: { s: S }) {
  const { save, busy } = useSave();
  const [now] = React.useState(() => new Date().getFullYear());
  const yy = String(now).slice(2);
  const start0 = Number(s.job_seq_start) || 101;
  const rolled = Number(s.job_seq_year) !== now;
  const next0 = rolled ? start0 : Math.max(Number(s.job_seq_next) || start0, start0);
  const [start, setStart] = React.useState(String(start0));
  const [next, setNext] = React.useState(String(next0));
  const st = Math.max(1, Number(start) || 101);
  return (
    <div className={COLS}>
      <Card>
        <CardTitle>Job numbers</CardTitle>
        <p className="mt-1 text-[0.8125rem] text-ink-soft">Jobs are numbered <code>YYNNN</code>: a proposal draws the next one and keeps it as the project number when converted. Invoices are <code>YYNNN-XXX</code>, the project number plus a count from 001.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><div className="text-[0.8125rem] text-ink-soft">Sequence year</div><div className="mt-1 font-heading text-2xl">{now}</div></div>
          <div><div className="text-[0.8125rem] text-ink-soft">Next job number</div><div className="mt-1 font-heading text-2xl tabular-nums">{yy}{String(next0).padStart(3, "0")}</div></div>
        </div>
        {rolled && <p className="mt-2 text-[0.78125rem] text-ink-faint">The counter still reads {s.job_seq_year}; it rolls over on the next number drawn.</p>}
      </Card>
      <Card>
        <CardTitle>The January reset</CardTitle>
        <p className="mt-1 text-[0.8125rem] text-ink-soft">On the first job number of a new year the count restarts and <code>{yy}001</code> is created as that year's internal project, the one you log studio time against. Client work starts at the number below, so the range beneath it stays with the studio.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Client work starts at"><Input type="number" min="1" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Override the next number" hint="Only to line up with numbers already issued elsewhere."><Input type="number" min="1" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        </div>
        <Button className="mt-4" disabled={busy} onClick={() => save({ job_seq_start: st, job_seq_year: now, job_seq_next: Math.max(st, Number(next) || st) })}>{busy ? "Saving…" : "Save"}</Button>
      </Card>
    </div>
  );
}

/* ---------------- Categories & lists ---------------- */

/* drag to reorder: the list follows the pointer, and the new order commits on drop */
function useDragOrder<T>(saved: T[], key: (t: T) => string, commit: (keys: string[]) => Promise<void>) {
  const [order, setOrder] = React.useState<string[] | null>(null);
  const [dragging, setDragging] = React.useState<string | null>(null);
  const dropping = React.useRef(false);
  const byKey = new Map(saved.map((t) => [key(t), t]));
  const rows = order ? order.map((k) => byKey.get(k)).filter((t): t is T => t !== undefined) : saved;
  const keys = rows.map(key);
  const drop = async () => {
    if (dropping.current) return;
    dropping.current = true;
    setDragging(null);
    if (keys.join("\u0000") !== saved.map(key).join("\u0000")) {
      try { await commit(keys); } catch (e) { toast.error((e as Error).message); }
    }
    setOrder(null);
  };
  // if the row being dragged re-renders away, the page-level end still lands the drop
  const dropRef = React.useRef(drop);
  React.useLayoutEffect(() => { dropRef.current = drop; });
  React.useEffect(() => {
    if (!dragging) return;
    const end = () => dropRef.current();
    window.addEventListener("dragend", end);
    return () => window.removeEventListener("dragend", end);
  }, [dragging]);
  const handle = (t: T) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", key(t)); dropping.current = false; setDragging(key(t)); setOrder(keys); },
    onDragEnd: () => { if (dragging) drop(); },
  });
  const row = (t: T) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragging) return;
      e.preventDefault();
      const k = key(t);
      if (k === dragging) return;
      const next = keys.filter((x) => x !== dragging);
      next.splice(next.indexOf(k) + (keys.indexOf(dragging) < keys.indexOf(k) ? 1 : 0), 0, dragging);
      setOrder(next);
    },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(); },
  });
  return { rows, dragging, handle, row };
}

function Grip(props: ReturnType<ReturnType<typeof useDragOrder>["handle"]>) {
  return <span {...props} title="Drag to reorder" className="cursor-grab text-ink-faint hover:text-ink active:cursor-grabbing"><GripVertical className="size-4" /></span>;
}

/* column widths you drag in a list's header row; remembered on this computer */
function useColWidths(key: string, defaults: Record<string, number>) {
  const [w, setW] = React.useState<Record<string, number>>(() => {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) ?? "{}") }; } catch { return defaults; }
  });
  const resize = (col: string, min = 48) => ({
    onPointerDown: (e: React.PointerEvent<HTMLSpanElement>) => {
      e.preventDefault();
      const el = e.currentTarget, x0 = e.clientX, w0 = w[col], scale = uiScale();
      el.setPointerCapture(e.pointerId);
      let last = w0;
      const move = (ev: PointerEvent) => { last = Math.max(min, Math.min(640, Math.round(w0 + (ev.clientX - x0) / scale))); setW((v) => ({ ...v, [col]: last })); };
      const up = () => {
        el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        setW((v) => { const next = { ...v, [col]: last }; try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* */ } return next; });
      };
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    },
    onDoubleClick: () => setW((v) => { const next = { ...v, [col]: defaults[col] }; try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* */ } return next; }),
  });
  return { w, resize };
}

function HeadCell({ children, width, grip }: { children: React.ReactNode; width?: number; grip?: React.HTMLAttributes<HTMLSpanElement> }) {
  return (
    <div className={cn("relative shrink-0 select-none px-3", width == null && "min-w-0 flex-1")} style={width != null ? { width: rem(width) } : undefined}>
      {children}
      {grip && <span {...grip} title="Drag to resize · double-click to reset"
        className="absolute -right-[0.4375rem] top-0 z-10 flex h-full w-3 cursor-col-resize justify-center after:h-full after:w-px after:bg-border hover:after:w-0.5 hover:after:bg-ink-faint" />}
    </div>
  );
}

function CategoryList({ table, title, hint }: { table: "client_categories" | "expense_categories"; title: string; hint: string }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: saved = [] } = useQuery({ queryKey: ["settings", table], queryFn: () => categoryList(table) });
  const [name, setName] = React.useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["settings", table] }); qc.invalidateQueries({ queryKey: table === "client_categories" ? ["client_categories"] : booksKeys.categories }); };
  type Cat = (typeof saved)[number] & { code?: string | null; code_locked?: boolean; description?: string | null };
  const drag = useDragOrder(saved as Cat[], (c) => c.id, async (ids) => { await categoryReorder(table, ids); refresh(); });
  const rows = drag.rows;
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); refresh(); } catch (e) { toast.error((e as Error).message); } };
  const exp = table === "expense_categories";
  const { w, resize } = useColWidths(`tipolo.cols.${table}`, exp ? { code: 80, name: 224 } : { code: 80 });
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <p className="mt-1 text-[0.8125rem] text-ink-soft">{hint}</p>
      <div className="mt-3 flex items-center gap-2 border-b border-border pb-1.5 text-[0.75rem] font-medium text-ink-faint">
        <span className="w-4 shrink-0" />
        <HeadCell width={w.code} grip={resize("code")}>Code</HeadCell>
        {exp ? <>
          <HeadCell width={w.name} grip={resize("name", 96)}>Category</HeadCell>
          <HeadCell>Description</HeadCell>
        </> : <HeadCell>Category</HeadCell>}
        <span className="w-3.5 shrink-0" />
      </div>
      <ul className="divide-y divide-border/60">
        {rows.map((c) => (
          <li key={c.id} {...drag.row(c)} className={cn("flex items-center gap-2 py-1.5", drag.dragging === c.id && "opacity-40")}>
            <Grip {...drag.handle(c)} />
            <Input style={{ width: rem(w.code) }} className={cn("h-8 shrink-0 border-transparent uppercase tabular-nums placeholder:normal-case hover:border-border", table === "expense_categories" && !c.code_locked && "text-ink-soft")}
              key={c.code ?? ""} placeholder="Code" defaultValue={c.code ?? ""} title={table === "expense_categories" ? (c.code_locked ? "Typed code — stays put. Clear it to follow the list order." : "Follows the list order") : undefined}
              onBlur={(e) => e.target.value.trim().toUpperCase() !== (c.code ?? "") && run(() => categoryRecode(table, c.id, e.target.value))}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            <Input style={exp ? { width: rem(w.name) } : undefined} className={cn("h-8 border-transparent hover:border-border", exp ? "shrink-0" : "min-w-0 flex-1")} defaultValue={c.name}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.name && run(() => categoryRename(table, c.id, e.target.value))}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            {table === "expense_categories" && (
              <Input className="h-8 min-w-0 flex-1 border-transparent text-ink-soft hover:border-border" placeholder="Description"
                key={c.description ?? ""} defaultValue={c.description ?? ""}
                onBlur={(e) => e.target.value.trim() !== (c.description ?? "") && run(() => categoryDescribe(c.id, e.target.value))}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            )}
            <button title="Delete" className="shrink-0 text-ink-faint hover:text-bad" onClick={async () => {
              if (await confirm({ title: "Delete category", message: `Delete “${c.name}”? It's cleared from anything that uses it.`, confirm: "Delete", danger: true })) run(() => categoryDelete(table, c.id));
            }}><Trash2 className="size-3.5" /></button>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => categoryCreate(table, name)).then(() => setName("")); }}>
        <Input className="max-w-xs" placeholder="New category…" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="subtle" disabled={!name.trim()}><Plus />Add</Button>
      </form>
    </Card>
  );
}

function MethodList({ field, title }: { field: "expense_payment_methods" | "income_payment_methods"; title: string }) {
  const qc = useQueryClient();
  const { data: st } = useQuery(booksStateQuery);
  const saved = (st?.[field] as string[] | null) ?? [];
  const [name, setName] = React.useState("");
  const save = async (next: string[]) => {
    await setBooksState({ [field]: [...new Set(next.map((v) => v.trim()).filter(Boolean))] });
    await qc.invalidateQueries({ queryKey: booksKeys.state });
  };
  const write = (next: string[]) => save(next).catch((e) => toast.error((e as Error).message));
  const drag = useDragOrder(saved, (m) => m, save);
  const items = drag.rows;
  return (
    <div>
      <div className="mb-1 text-[0.8125rem] font-medium text-ink-soft">{title}</div>
      <ul className="divide-y divide-border/60">
        {items.map((m, i) => (
          <li key={m} {...drag.row(m)} className={cn("flex items-center gap-2 py-1", drag.dragging === m && "opacity-40")}>
            <Grip {...drag.handle(m)} />
            <Input className="h-8 flex-1 border-transparent hover:border-border" defaultValue={m}
              onBlur={(e) => e.target.value !== m && write(items.map((x, k) => (k === i ? e.target.value : x)))} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
            <button title="Delete" className="text-ink-faint hover:text-bad" onClick={() => write(items.filter((_, k) => k !== i))}><Trash2 className="size-3.5" /></button>
          </li>
        ))}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { write([...items, name]); setName(""); } }}>
        <Input className="h-8" placeholder="Add…" value={name} onChange={(e) => setName(e.target.value)} />
      </form>
    </div>
  );
}

function Lists() {
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <CategoryList table="expense_categories" title="Expense categories" hint="Used on expenses and fixed costs, and as the Excel tracker's Category dropdown." />
      <div className="space-y-6">
      <ProjectTypes />
      <CategoryList table="client_categories" title="Client categories" hint="One per client; filterable on the Clients list." />
      <Card>
        <CardTitle>Payment methods</CardTitle>
        <p className="mt-1 text-[0.8125rem] text-ink-soft">The choices on an expense or a payment, and the dropdowns in the Excel tracker.</p>
        <div className="mt-3 grid gap-6 sm:grid-cols-2">
          <MethodList field="expense_payment_methods" title="Expenses" />
          <MethodList field="income_payment_methods" title="Income" />
        </div>
      </Card>
      </div>
    </div>
  );
}

/* Project types: the letter-and-colour icon on projects and proposals. */
function ProjectTypes() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: types = [] } = useQuery(projectTypesQuery);
  const [draft, setDraft] = React.useState({ name: "", letter: "" });
  const refresh = () => qc.invalidateQueries({ queryKey: projectTypeKeys.all });
  const run = async (f: () => Promise<void>, ok?: string) => {
    try { await f(); await refresh(); if (ok) toast.success(ok); } catch (e) { toast.error((e as Error).message); }
  };
  const drag = useDragOrder(types, (t) => t.key, async (keys) => { await reorderProjectTypes(keys); await refresh(); });
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim(), letter = (draft.letter.trim() || name[0] || "").toUpperCase();
    if (!name) return;
    const used = new Set(types.map((t) => t.color));
    const color = STAFF_PALETTE.find((c) => !used.has(c)) ?? STAFF_PALETTE[types.length % STAFF_PALETTE.length];
    run(async () => { await createProjectType({ name, letter, color }, types); setDraft({ name: "", letter: "" }); }, `${name} added`);
  };
  const remove = async (t: ProjectType) => {
    if (!(await confirm({ title: "Delete project type", message: `Delete “${t.name}”? Projects and proposals using it keep it until you archive it instead.`, confirm: "Delete", danger: true }))) return;
    run(() => deleteProjectType(t.key), "Deleted");
  };
  return (
    <Card>
      <CardTitle>Project types</CardTitle>
      <p className="mt-1 text-[0.8125rem] text-ink-soft">The icon on each project and proposal. Archived types stay on the work that has them but drop out of the pickers.</p>
      <ul className="mt-3 divide-y divide-border/60">
        {drag.rows.map((t) => (
          <li key={t.key} {...drag.row(t)} className={cn("flex items-center gap-2 py-1.5", drag.dragging === t.key && "opacity-50", t.archived && "opacity-60")}>
            <Grip {...drag.handle(t)} />
            <TypeColour type={t} onPick={(color) => run(() => updateProjectType(t.key, { color }))} />
            <Input className="h-8 w-14 text-center uppercase" maxLength={2} defaultValue={t.letter} title="Letter"
              onBlur={(e) => { const v = e.target.value.trim().toUpperCase(); if (v && v !== t.letter) run(() => updateProjectType(t.key, { letter: v })); else e.target.value = t.letter; }} />
            <Input className="h-8 min-w-0 flex-1" defaultValue={t.name}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) run(() => updateProjectType(t.key, { name: v })); else e.target.value = t.name; }} />
            <Checkbox label="Archived" checked={t.archived} onChange={(e) => run(() => updateProjectType(t.key, { archived: e.target.checked }))} />
            <button type="button" title="Delete" onClick={() => remove(t)} className="p-1 text-ink-faint hover:text-bad"><Trash2 className="size-3.5" /></button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-3 flex items-center gap-2">
        <Input className="h-8 w-14 text-center uppercase" maxLength={2} placeholder="A" value={draft.letter} onChange={(e) => setDraft((d) => ({ ...d, letter: e.target.value }))} title="Letter" />
        <Input className="h-8 min-w-0 flex-1" placeholder="New type, e.g. Architecture" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
        <Button type="submit" size="sm" variant="outline" disabled={!draft.name.trim()}><Plus />Add</Button>
      </form>
    </Card>
  );
}

function TypeColour({ type, onPick }: { type: ProjectType; onPick: (c: string) => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <span className="relative">
      <button type="button" title="Colour" onClick={() => setOpen((v) => !v)} className="block rounded-md ring-offset-1 hover:ring-1 hover:ring-ink-faint"><TypeIcon type={type} className="size-7" /></button>
      {open && <>
        <span className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
        <span className="absolute left-0 top-9 z-30 grid w-max grid-cols-5 gap-1.5 rounded-lg border border-border bg-card p-2 shadow-lg">
          {[...STAFF_PALETTE, "#6B7280"].map((c) => (
            <button key={c} type="button" onClick={() => { setOpen(false); if (c !== type.color) onPick(c); }}
              className={cn("size-6 rounded-md", c === type.color && "ring-2 ring-ink ring-offset-2")} style={{ backgroundColor: c }} />
          ))}
        </span>
      </>}
    </span>
  );
}

/* ---------------- Google Drive ---------------- */

function DriveTab() {
  const qc = useQueryClient();
  const { session } = useAuth();
  const { data: st } = useQuery(booksStateQuery);
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => { drive.loadGoogle().catch(() => {}); return drive.onConnectionChange(force); }, []);
  const on = drive.connected();
  const ids = [st?.drive_folder_id, st?.drive_receipts_folder_id, st?.drive_tracker_file_id, st?.drive_proposals_folder_id, st?.drive_projects_folder_id];
  const names = useQuery({
    queryKey: ["drive-names", ...ids, on],
    enabled: on && ids.some(Boolean),
    queryFn: async () => Promise.all(ids.map((id) => (id ? drive.getFile(id).catch(() => null) : null))),
  });
  const [folder, receipts, tracker, proposals, projects] = names.data ?? [];
  const refresh = () => { qc.invalidateQueries({ queryKey: booksKeys.state }); qc.invalidateQueries({ queryKey: settingsQuery.queryKey }); };

  if (!drive.configured()) {
    return <Card><p className="text-sm text-ink-soft">Google Drive isn't switched on: it needs a Google OAuth client ID in <code>config.js</code> (SETUP.md → Google Drive).</p></Card>;
  }
  return (
    <div className={COLS}>
      <Card>
        <CardTitle>Connection</CardTitle>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Badge tone={on ? "green" : "grey"}>{on ? "Connected" : "Not connected"}</Badge>
          {on ? <Button variant="ghost" size="sm" onClick={() => drive.disconnect()}>Disconnect</Button>
            : <Button size="sm" onClick={() => drive.connect({ email: session?.user.email }).catch((e) => toast.error((e as Error).message))}>Connect Google Drive</Button>}
          <span className="text-[0.78125rem] text-ink-faint">Each person connects once per browser session.</span>
        </div>
      </Card>
      <FolderCard title="Accounting folder" connected={on} linked={!!st?.drive_folder_id}
        detail={folder ? <>
          <a href={folder.webViewLink} target="_blank" rel="noopener" className="text-accent hover:underline">{folder.name}</a>
          {receipts && <> · receipts in {receipts.name}</>}
          {tracker && <> · tracker <a href={tracker.webViewLink} target="_blank" rel="noopener" className="text-accent hover:underline">{tracker.name}</a></>}
        </> : null}
        hint="01_Admin → Accounting. Receipts are filed in it and the Excel tracker there is kept in step. The first time, a copy of the tracker is saved alongside as “(before portal)”."
        onLink={async (link) => { const r = await linkAccountingFolder(link); refresh(); return r.folder.name; }} />
      <FolderCard title="05_Proposals folder" connected={on} linked={!!st?.drive_proposals_folder_id}
        detail={proposals ? <a href={proposals.webViewLink} target="_blank" rel="noopener" className="text-accent hover:underline">{proposals.name}</a> : null}
        hint="For Proposals → From Drive."
        onLink={async (link) => { const f = await linkFolder("drive_proposals_folder_id", link); refresh(); return f.name; }} />
      <FolderCard title="06_Projects folder" connected={on} linked={!!st?.drive_projects_folder_id}
        detail={projects ? <a href={projects.webViewLink} target="_blank" rel="noopener" className="text-accent hover:underline">{projects.name}</a> : null}
        hint="For checking project folders and their invoices against the portal."
        onLink={async (link) => { const f = await linkFolder("drive_projects_folder_id", link); refresh(); return f.name; }} />
    </div>
  );
}

function FolderCard({ title, connected, linked, detail, hint, onLink }: {
  title: string; connected: boolean; linked: boolean; detail: React.ReactNode; hint: string; onLink: (link: string) => Promise<string>;
}) {
  const [link, setLink] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <Card>
      <div className="flex items-center justify-between"><CardTitle>{title}</CardTitle>{linked && <Badge tone="green">linked</Badge>}</div>
      <div className="mt-2 text-sm text-ink-soft">{detail ?? (linked ? (connected ? "Linked." : "Linked. Connect to see the folder.") : "Not linked yet.")}</div>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try { const name = await onLink(link); toast.success(`Linked ${name}`); setLink(""); } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
      }}>
        <Input className="min-w-64 flex-1" placeholder="https://drive.google.com/drive/folders/…" value={link} onChange={(e) => setLink(e.target.value)} />
        <Button type="submit" variant="subtle" disabled={!connected || !link.trim() || busy}><ExternalLink />{busy ? "Linking…" : linked ? "Re-link" : "Link folder"}</Button>
      </form>
      <p className="mt-2 text-[0.78125rem] text-ink-faint">{hint}</p>
    </Card>
  );
}
