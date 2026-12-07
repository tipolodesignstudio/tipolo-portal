import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { FileUp, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Field, Segmented, Select, Textarea } from "@/components/ui/fields";
import { Combobox } from "@/components/ui/combobox";
import { AddressInput } from "@/components/ui/address-input";
import { settingsQuery } from "@/lib/data/settings";
import { drivingKm } from "@/lib/route";
import { localISO, money } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import {
  booksStateQuery, categoriesQuery, pickerClientsQuery, pickerProjectsQuery, saveExpense, saveIncome,
  type Expense, type Income,
} from "@/lib/data/books";
import { drive, refileReceipt, uploadReceipt, type ReceiptRef } from "@/lib/books";

const DEFAULT_METHODS = ["Wealthsimple VISA *8977", "Scotiabank VISA *3629", "Scotiabank VISA *6254", "Scotiabank AMEX *4025", "Cash", "E-Transfer / Interac", "Cheque"];
const OTHER = "__other";
const listOr = (v: unknown) => ((v as string[] | null)?.length ? (v as string[]) : DEFAULT_METHODS);

export const categoryLabel = (c: { code?: string | null; name: string }) => [c.name, c.code].filter(Boolean).join(" · ");

const num = (v: string) => Number(v) || 0;
const cents = (n: number) => Math.round(n * 100) / 100;
const str = (n: number | null | undefined) => (Number(n) ? String(n) : "");

/* base + GST + PST + HST = total */
type TaxState = { base: string; gst: string; pst: string; hst: string };
const taxInit = (r?: { amount: number; gst?: number | null; pst?: number | null; hst?: number | null } | null): TaxState => {
  const tax = Number(r?.gst ?? 0) + Number(r?.pst ?? 0) + Number(r?.hst ?? 0);
  return { base: r?.amount != null ? String(cents(Number(r.amount) - tax)) : "", gst: str(r?.gst), pst: str(r?.pst), hst: str(r?.hst) };
};
const taxSave = (t: TaxState) => {
  const gst = cents(num(t.gst)), pst = cents(num(t.pst)), hst = cents(num(t.hst));
  return { amount: cents(num(t.base) + gst + pst + hst), gst, pst, hst, tax_amount: cents(gst + pst + hst) };
};

function TaxFields({ t, onChange }: { t: TaxState; onChange: (t: TaxState) => void }) {
  const set = (k: keyof TaxState) => (ev: React.ChangeEvent<HTMLInputElement>) => onChange({ ...t, [k]: ev.target.value });
  const total = taxSave(t).amount;
  return (
    <div className="grid grid-cols-2 gap-4 sm:col-span-2 sm:grid-cols-5">
      <Field label="Amount *"><Input type="number" step="0.01" min="0" value={t.base} onChange={set("base")} /></Field>
      <Field label="GST"><Input type="number" step="0.01" min="0" value={t.gst} onChange={set("gst")} /></Field>
      <Field label="PST"><Input type="number" step="0.01" min="0" value={t.pst} onChange={set("pst")} /></Field>
      <Field label="HST"><Input type="number" step="0.01" min="0" value={t.hst} onChange={set("hst")} /></Field>
      <Field label="Total"><div className="flex h-9 items-center justify-end rounded-md bg-bg-alt px-3 text-sm font-medium tabular-nums">{money(total)}</div></Field>
    </div>
  );
}

/* the list, plus "Others (specify)" with its own box */
function useMethod(list: string[], current: string | null | undefined) {
  const known = !current || list.includes(current);
  const [pick, setPick] = React.useState(known ? current ?? "" : OTHER);
  const [other, setOther] = React.useState(known ? "" : current ?? "");
  const value = pick === OTHER ? other.trim() : pick;
  const field = (
    <Field label="Payment method">
      <div className="space-y-2">
        <Select value={pick} onChange={(ev) => setPick(ev.target.value)}>
          <option value="">—</option>{list.map((m) => <option key={m}>{m}</option>)}
          <option value={OTHER}>Others (specify)</option>
        </Select>
        {pick === OTHER && <Input autoFocus value={other} onChange={(ev) => setOther(ev.target.value)} placeholder="Specify" />}
      </div>
    </Field>
  );
  return { value, field };
}

export const receiptLink = (e: Pick<Expense, "receipt_drive_url" | "receipt_url">) => e.receipt_drive_url || e.receipt_url || "";

// Drive links open as they are; an older receipt in the portal's private bucket needs a
// fresh signed link. The tab opens first, or the popup blocker steps in.
export async function openReceipt(link: string) {
  const w = window.open("", "_blank");
  try {
    let url = link;
    if (!/^https:\/\/(drive|docs)\.google\.com\//.test(link)) {
      const m = link.match(/\/object\/(?:public|sign|authenticated)\/receipts\/([^?]+)/);
      const path = m ? decodeURIComponent(m[1]) : link;
      if (!/^https?:\/\//.test(path)) {
        const { data, error } = await supabase.storage.from("receipts").createSignedUrl(path, 3600);
        if (error) throw new Error(error.message);
        url = data.signedUrl;
      }
    }
    if (w) w.location.href = url; else window.location.href = url;
  } catch (e) { w?.close(); toast.error(`Couldn't open the receipt: ${(e as Error).message}`); }
}

export function ExpenseDialog({ expense, prefill, onClose, onSaved }: {
  expense?: Expense; prefill?: { project_id?: string }; onClose: () => void; onSaved: () => void;
}) {
  const e = expense;
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: projects = [] } = useQuery(pickerProjectsQuery);
  const { data: books } = useQuery(booksStateQuery);
  const linked = drive.configured() && !!books?.drive_receipts_folder_id;
  const method = useMethod(listOr(books?.expense_payment_methods), e?.payment_method);
  const [tax, setTax] = React.useState(() => taxInit(e));
  // mileage: km x the rate in Settings, kept on the expense so a later rate leaves it alone
  const [kind, setKind] = React.useState<"purchase" | "mileage">(e?.km != null ? "mileage" : "purchase");
  const [km, setKm] = React.useState(e?.km != null ? String(e.km) : "");
  const kmRate = e?.km_rate != null ? Number(e.km_rate) : books?.mileage_rate != null ? Number(books.mileage_rate) : null;
  const mileage = kind === "mileage";
  const kmTotal = kmRate != null ? cents(num(km) * kmRate) : 0;
  // where the trip went; the distance is worked out by road, doubled for a round trip
  const { data: settings } = useQuery(settingsQuery);
  const geoKey = (settings as { geoapify_key?: string | null } | undefined)?.geoapify_key?.trim() || "";
  const home = (settings as { address?: string | null } | undefined)?.address ?? "";
  type Place = { text: string; at?: { lat: number; lon: number } };
  const [fromState, setFrom] = React.useState<Place | null>(e ? { text: e.trip_from ?? "" } : null);
  const from: Place = fromState ?? { text: home };
  const [to, setTo] = React.useState<Place>({ text: e?.trip_to ?? "" });
  const [round, setRound] = React.useState(e?.round_trip ?? false);
  const [oneWay, setOneWay] = React.useState<number | null>(null);
  const [routing, setRouting] = React.useState(false);
  const route = async (a = from, b = to, r = round) => {
    if (!geoKey || !a.text.trim() || !b.text.trim()) return;
    setRouting(true); setError("");
    try { const d = await drivingKm(a, b, geoKey); setOneWay(d); setKm(String(Math.ceil(d * (r ? 2 : 1)))); }
    catch (err) { setError((err as Error).message); }
    finally { setRouting(false); }
  };
  const placePick = (set: (p: Place) => void, other: Place, which: "from" | "to") => (a: { street: string; city: string }, pt: { full: string; lat: number; lon: number }) => {
    const p: Place = { text: pt.full || [a.street, a.city].filter(Boolean).join(", "), at: Number.isFinite(pt.lat) && Number.isFinite(pt.lon) ? { lat: pt.lat, lon: pt.lon } : undefined };
    set(p);
    if (other.text.trim()) route(which === "from" ? p : other, which === "from" ? other : p);
  };

  const [f, setF] = React.useState({
    expense_date: e?.expense_date ?? localISO(), description: e?.description ?? e?.vendor ?? "",
    project_id: e?.project_id ?? prefill?.project_id ?? "",
    category_id: e?.category_id ?? "", markup_pct: e?.markup_pct ? String(e.markup_pct) : "",
    billable: e?.billable ?? false, notes: e?.notes ?? "",
  });
  const [file, setFile] = React.useState<File | null>(null);
  const [more, setMore] = React.useState(!!(e?.billable || e?.notes));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const set = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: ev.target.type === "checkbox" ? (ev.target as HTMLInputElement).checked : ev.target.value }));

  const save = async () => {
    if (!f.description.trim()) return setError("Describe the expense.");
    if (mileage && kmRate == null) return setError("Set a mileage rate in Settings first.");
    if (mileage ? !(num(km) > 0) : !(taxSave(tax).amount > 0)) return setError(mileage ? "Enter the distance." : "Enter an amount.");
    const moved = !!e?.receipt_drive_id && (f.expense_date !== e.expense_date || f.description.trim() !== (e.description || e.vendor || ""));
    // Google's sign-in popup has to open inside this click, before anything is awaited.
    const auth = (file || moved) && !drive.connected() ? drive.connect() : Promise.resolve("");
    setBusy(true); setError("");
    try {
      let receipt: Partial<ReceiptRef> = {};
      if (file) { await auth; receipt = await uploadReceipt(file, { date: f.expense_date, description: f.description }); }
      else if (moved) {
        try { await auth; receipt = (await refileReceipt(e!, { date: f.expense_date, description: f.description })) ?? {}; }
        catch (err) { toast.error(`Saved, but the receipt wasn't renamed in Drive: ${(err as Error).message}`); }
      }
      await saveExpense(e?.id, {
        expense_date: f.expense_date, description: f.description.trim(), category_id: f.category_id || null,
        project_id: f.project_id || null,
        ...(mileage ? { amount: kmTotal, gst: 0, pst: 0, hst: 0, tax_amount: 0, km: num(km), km_rate: kmRate,
            trip_from: from.text.trim() || null, trip_to: to.text.trim() || null, round_trip: round }
          : { ...taxSave(tax), km: null, km_rate: null, trip_from: null, trip_to: null, round_trip: false }),
        billable: f.billable, markup_pct: f.markup_pct ? Number(f.markup_pct) : 0,
        payment_method: method.value || null, notes: f.notes.trim() || null, ...receipt,
      });
      toast.success(e ? "Expense saved" : "Expense added");
      onSaved(); onClose();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };

  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={e ? "Edit expense" : "New expense"}
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy}>{busy ? "Saving…" : e ? "Save" : "Add expense"}</Button></>}>
      {!e?.invoice_id && (
        <div className="mb-4">
          <Segmented value={kind} onChange={(v) => {
            setKind(v);
            // mileage starts in the category set for it in Settings
            if (v === "mileage" && books?.mileage_category_id && categories.some((c) => c.id === books.mileage_category_id))
              setF((x) => ({ ...x, category_id: books.mileage_category_id! }));
          }} options={[{ value: "purchase", label: "Purchase" }, { value: "mileage", label: "Mileage" }]} />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date"><Input type="date" value={f.expense_date} onChange={set("expense_date")} /></Field>
        <Field label="Client / Project">
          <Select value={f.project_id} onChange={set("project_id")}>
            <option value="">N/A (business expense)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{[p.number, p.title].filter(Boolean).join(" · ")}</option>)}
          </Select>
        </Field>
        <Field label="Description *" className="sm:col-span-2"><Textarea autoFocus rows={4} value={f.description} onChange={set("description")} placeholder={mileage ? "Site visit, studio to Coquitlam and back" : "Office table"} /></Field>
        {mileage && (
          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="From">
              <AddressInput value={from.text} placeholder="Start typing a place" onChange={(v) => setFrom({ text: v })} onPick={placePick(setFrom, to, "from")} />
            </Field>
            <Field label="To">
              <AddressInput value={to.text} placeholder="Start typing a place" onChange={(v) => setTo({ text: v })} onPick={placePick(setTo, from, "to")} />
            </Field>
            <div className="flex items-center gap-3 pb-1.5">
              <Checkbox label="Round trip" checked={round} onChange={(ev) => {
                const r = ev.target.checked; setRound(r);
                if (oneWay != null) setKm(String(Math.ceil(oneWay * (r ? 2 : 1))));
                else if (num(km)) setKm(String(Math.ceil(num(km) * (r ? 2 : 0.5))));
              }} />
              <Button type="button" variant="outline" size="sm" disabled={!geoKey || routing || !from.text.trim() || !to.text.trim()}
                title={geoKey ? undefined : "Add the address lookup key in Settings to work out distances"} onClick={() => route()}>
                {routing ? "Working…" : "Get distance"}
              </Button>
            </div>
          </div>
        )}
        {mileage ? (
          <div className="grid grid-cols-3 gap-4 sm:col-span-2">
            <Field label="Distance (km) *"><Input type="number" step="1" min="0" value={km} onChange={(ev) => setKm(ev.target.value)} onBlur={() => num(km) && setKm(String(Math.ceil(num(km))))} /></Field>
            <Field label="Rate" hint={e?.km_rate != null ? "As logged" : "From Settings"}>
              <div className="flex h-9 items-center rounded-md border border-border bg-bg-alt px-3 text-sm tabular-nums text-ink-soft">
                {kmRate != null ? `${money(kmRate)} / km` : <span className="text-bad">Not set</span>}
              </div>
            </Field>
            <Field label="Total"><div className="flex h-9 items-center justify-end rounded-md bg-bg-alt px-3 text-sm font-medium tabular-nums">{money(kmTotal)}</div></Field>
          </div>
        ) : <TaxFields t={tax} onChange={setTax} />}
        <Field label="Category" hint={categories.find((c) => c.id === f.category_id)?.description ?? undefined}>
          <Combobox value={f.category_id} onChange={(v) => setF((x) => ({ ...x, category_id: v }))} emptyLabel="Uncategorized"
            options={categories.map((c) => ({ value: c.id, label: c.name, meta: c.code ?? undefined, hint: c.description ?? undefined }))} />
        </Field>
        {!mileage && method.field}
        <Field label="Receipt" className="sm:col-span-2"
          hint={linked ? "Filed in Google Drive under Receipts / year / month, named by date and description."
            : drive.configured() ? "Link Google Drive in Settings to attach receipts." : "Google Drive isn't set up yet."}>
          <div className="flex flex-wrap items-center gap-2">
            <label className={linked ? "" : "pointer-events-none opacity-50"}>
              <input type="file" accept="image/*,application/pdf" hidden onChange={(ev) => setFile(ev.target.files?.[0] ?? null)} />
              <Button asChild variant="outline" size="sm"><span><FileUp />{e && receiptLink(e) ? "Replace" : "Attach"}</span></Button>
            </label>
            {file ? <span className="text-[13px] text-ink-soft">{file.name} — files to Drive when you save</span>
              : e && receiptLink(e) ? <button type="button" onClick={() => openReceipt(receiptLink(e))} className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline">{e.receipt_name || "current receipt"}<ExternalLink className="size-3" /></button>
              : <span className="text-[13px] text-ink-faint">none</span>}
          </div>
        </Field>
      </div>
      <button type="button" className="mt-4 text-[13px] text-ink-faint hover:text-ink" onClick={() => setMore((v) => !v)}>
        {more ? "▾" : "▸"} Billing and notes
      </button>
      {more && (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Markup %" hint="Added when billed to the client"><Input type="number" step="0.5" min="0" value={f.markup_pct} onChange={set("markup_pct")} /></Field>
          <Checkbox className="sm:col-span-2" label="Billable to the client" checked={f.billable} onChange={set("billable")} />
          <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
        </div>
      )}
      {e?.invoice_id && <p className="mt-4 rounded-md bg-bg-alt px-3 py-2 text-[13px] text-ink-soft">This expense is on an invoice.</p>}
    </Dialog>
  );
}

export function IncomeDialog({ income, onClose, onSaved }: { income?: Income; onClose: () => void; onSaved: () => void }) {
  const i = income;
  const { data: clients = [] } = useQuery(pickerClientsQuery);
  const { data: projects = [] } = useQuery(pickerProjectsQuery);
  const { data: books } = useQuery(booksStateQuery);
  const method = useMethod(listOr(books?.income_payment_methods), i?.payment_method);
  const [tax, setTax] = React.useState(() => taxInit(i));
  const [f, setF] = React.useState({
    income_date: i?.income_date ?? localISO(),
    client_id: i?.client_id ?? "", project_id: i?.project_id ?? "", description: i?.description ?? "",
  });
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: ev.target.value }));
  const save = async () => {
    if (!(taxSave(tax).amount > 0)) return setError("Enter an amount.");
    setBusy(true);
    try {
      const { tax_amount: _t, ...amounts } = taxSave(tax);
      await saveIncome(i?.id, { income_date: f.income_date, ...amounts, client_id: f.client_id || null,
        project_id: f.project_id || null, description: f.description.trim() || null, payment_method: method.value || null });
      toast.success(i ? "Income saved" : "Income added");
      onSaved(); onClose();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <Dialog open size="xl" onOpenChange={(v) => !v && onClose()} title={i ? "Edit income" : "New income"}
      footer={<>{error && <div className="mr-auto text-sm text-bad">{error}</div>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy}>{i ? "Save" : "Add income"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date"><Input type="date" value={f.income_date} onChange={set("income_date")} /></Field>
        {method.field}
        <Field label="Client"><Select value={f.client_id} onChange={set("client_id")}><option value="">—</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Project"><Select value={f.project_id} onChange={set("project_id")}><option value="">—</option>{projects.map((p) => <option key={p.id} value={p.id}>{[p.number, p.title].filter(Boolean).join(" · ")}</option>)}</Select></Field>
        <Field label="Description" className="sm:col-span-2"><Textarea autoFocus rows={3} value={f.description} onChange={set("description")} placeholder="Task 1: Template exploration & mock-ups" /></Field>
        <TaxFields t={tax} onChange={setTax} />
      </div>
      {i?.invoice && <p className="mt-4 rounded-md bg-bg-alt px-3 py-2 text-[13px] text-ink-soft">From invoice {i.invoice.number}, added when it was marked paid.</p>}
    </Dialog>
  );
}
