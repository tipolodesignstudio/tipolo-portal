/* Record side panels for companies and people. Two columns: related lists on the left,
   details on the right, each scrolling on its own. Details are edited in place and saved
   with the footer's Save; closing or switching records with unsaved changes asks first. */

import { TaskSection } from "@/components/tasks/TaskList";
import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays, ExternalLink, Mail, Pencil, Phone, Plus, StickyNote, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { AddressInput } from "@/components/ui/address-input";
import { Checkbox, Field, Segmented, Select, Textarea } from "@/components/ui/fields";
import { Dialog } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { date, money, relTime } from "@/lib/format";
import { categoriesQuery } from "@/lib/data/clients";
import {
  ACT_KINDS, PREFER, SOURCES, STATUS_TONE, activityQuery, addActivity, companiesQuery, companyWorkQuery, createPerson,
  deleteActivity, deleteCompany, deletePerson, describeChanges, peopleQuery, saveCompany, savePerson,
  type Company, type FieldDef, type Person,
} from "@/lib/data/crm";
import { isOpenLead, leadsQuery } from "@/lib/data/deals";
import { NewLead } from "@/pages/pipeline/Pipeline";

export type Open = { kind: "company" | "person" | "lead"; id: string } | null;

/* ---------------- drafts ---------------- */

type Draft = Record<string, string | boolean>;
const str = (v: unknown) => (v == null ? "" : String(v));
const nul = (s: string | boolean) => (typeof s === "string" ? (s.trim() ? s.trim() : null) : s);

export const COMPANY_FIELDS: FieldDef[] = [
  { key: "name", label: "Name" }, { key: "category_id", label: "Category" },
  { key: "website", label: "Website" }, { key: "phone", label: "Main phone" }, { key: "email", label: "Email" },
  { key: "street", label: "Street" }, { key: "city", label: "City" }, { key: "province", label: "Province" },
  { key: "postal_code", label: "Postal code" }, { key: "founded", label: "Founded" }, { key: "default_rate", label: "Rate" },
  { key: "tags", label: "Tags" }, { key: "about", label: "About" }, { key: "is_individual", label: "Individual" }, { key: "archived", label: "Archived" },
];
export const PERSON_FIELDS: FieldDef[] = [
  { key: "name", label: "Name" }, { key: "title", label: "Job title" }, { key: "client_id", label: "Company" },
  { key: "email", label: "Email" }, { key: "phone", label: "Phone" }, { key: "linkedin", label: "LinkedIn" },
  { key: "prefer", label: "Best way to reach" }, { key: "source", label: "How we met" },
  { key: "is_primary", label: "Main contact" }, { key: "about", label: "About" },
];

export const companyDraft = (c: Partial<Company>): Draft => ({
  name: str(c.name), client_status: c.client_status ?? "Prospect", category_id: str(c.category_id), website: str(c.website),
  phone: str(c.phone), email: str(c.email), street: str(c.street), city: str(c.city), province: str(c.province),
  postal_code: str(c.postal_code), founded: str(c.founded), default_rate: str(c.default_rate), tags: (c.tags ?? []).join(", "),
  about: str(c.about), is_individual: !!c.is_individual, archived: c.status === "archived",
});
export function companyPatch(d: Draft) {
  return {
    name: String(d.name).trim(), category_id: nul(d.category_id) as string | null,
    website: nul(d.website) as string | null, phone: nul(d.phone) as string | null, email: nul(d.email) as string | null,
    street: nul(d.street) as string | null, city: nul(d.city) as string | null, province: nul(d.province) as string | null,
    postal_code: nul(d.postal_code) as string | null, founded: nul(d.founded) as string | null,
    default_rate: String(d.default_rate).trim() === "" ? null : Number(d.default_rate),
    tags: String(d.tags).split(",").map((t) => t.trim()).filter(Boolean), about: nul(d.about) as string | null,
    is_individual: !!d.is_individual, status: d.archived ? "archived" : "active",
  };
}
export const personDraft = (p: Partial<Person>): Draft => ({
  name: str(p.name), title: str(p.title), client_id: str(p.client_id), email: str(p.email), phone: str(p.phone),
  linkedin: str(p.linkedin), prefer: str(p.prefer), source: str(p.source), is_primary: !!p.is_primary, about: str(p.about),
});
export function personPatch(d: Draft) {
  return {
    name: String(d.name).trim(), title: nul(d.title) as string | null, client_id: String(d.client_id),
    email: nul(d.email) as string | null, phone: nul(d.phone) as string | null, linkedin: nul(d.linkedin) as string | null,
    prefer: nul(d.prefer) as string | null, source: nul(d.source) as string | null, is_primary: !!d.is_primary,
    about: nul(d.about) as string | null,
  };
}
export const same = (a: Draft, b: Draft) => Object.keys(a).every((k) => a[k] === b[k]);

/* Changes in words, with ids shown as names. */
function words(defs: FieldDef[], before: Draft, after: Draft, names: Record<string, Record<string, string>>) {
  const label = (d: Draft) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, names[k]?.[String(v)] ?? v]));
  return describeChanges(defs, label(before), label(after));
}

/* ---------------- the sheet ---------------- */

/* Each panel registers how to save, so the list can ask before closing or switching. */
export type Guard = { dirty: boolean; save: () => Promise<boolean> };

export function Sheet({ open, onClose, title, sub, badge, left, right, footer }: {
  open: boolean; onClose: () => void; title: React.ReactNode; sub?: React.ReactNode; badge?: React.ReactNode;
  left: React.ReactNode; right: React.ReactNode; footer: React.ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/20" />
        <D.Content aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[65rem] flex-col border-l border-border bg-bg shadow-2xl focus:outline-none">
          <div className="flex items-start gap-3 border-b border-border bg-card px-5 py-4">
            <div className="min-w-0 flex-1">
              <D.Title className="flex items-center gap-2 font-heading text-xl"><span className="truncate">{title}</span>{badge}</D.Title>
              {sub && <div className="mt-0.5 truncate text-[0.8125rem] text-ink-soft">{sub}</div>}
            </div>
            <D.Close className="rounded-md p-1 text-ink-faint hover:bg-bg-alt hover:text-ink" aria-label="Close"><X className="size-5" /></D.Close>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_23.75rem] md:overflow-hidden">
            <div className="space-y-5 p-5 md:overflow-y-auto">{left}</div>
            <div className="border-t border-border bg-card p-5 md:overflow-y-auto md:border-l md:border-t-0">{right}</div>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-border bg-card px-5 py-3">{footer}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/* Keep editing / Discard / Save, when leaving a record with unsaved changes. */
export function UnsavedPrompt({ onKeep, onDiscard, onSave }: { onKeep: () => void; onDiscard: () => void; onSave: () => void }) {
  return (
    <Dialog open onOpenChange={(v) => !v && onKeep()} title="Unsaved changes"
      footer={<><Button variant="ghost" onClick={onKeep}>Keep editing</Button><Button variant="outline" onClick={onDiscard}>Discard</Button><Button autoFocus onClick={onSave}>Save</Button></>}>
      <p className="text-sm text-ink-soft">This record has changes that haven't been saved.</p>
    </Dialog>
  );
}

export function Section({ title, count, action, children }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex items-center gap-2 px-4 pb-2 pt-3">
        <h3 className="text-[0.8125rem] font-medium text-ink">{title}</h3>
        {count != null && <span className="text-[0.75rem] text-ink-faint">{count}</span>}
        <div className="ml-auto">{action}</div>
      </div>
      {children}
    </section>
  );
}

/* ---------------- forms (panel and Edit pop-up share them) ---------------- */

export function CompanyForm({ d, set }: { d: Draft; set: (k: string, v: string | boolean) => void }) {
  const { data: categories = [] } = useQuery(categoriesQuery);
  const t = (k: string) => ({ value: String(d[k]), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(k, e.target.value) });
  return (
    <div className="grid gap-3">
      <Field label="Name"><Input {...t("name")} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Status" hint="Follows their proposals and projects">
          <div className="flex h-9 items-center"><Badge tone={STATUS_TONE[String(d.client_status)]}>{String(d.client_status)}</Badge></div>
        </Field>
        <Field label="Category"><Select {...t("category_id")}><option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{[c.name, c.code].filter(Boolean).join(" · ")}</option>)}</Select></Field>
      </div>
      <Field label="Website"><Input {...t("website")} placeholder="example.com" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Main phone"><Input {...t("phone")} /></Field>
        <Field label="Email"><Input {...t("email")} type="email" /></Field>
      </div>
      <Field label="Street"><AddressInput value={String(d.street)} onChange={(v) => set("street", v)}
        onPick={(x) => { set("street", x.street); set("city", x.city); set("province", x.province); set("postal_code", x.postal_code); }} /></Field>
      <div className="grid grid-cols-[1fr_5rem_6.25rem] gap-3">
        <Field label="City"><Input {...t("city")} /></Field>
        <Field label="Prov."><Input {...t("province")} /></Field>
        <Field label="Postal code"><Input {...t("postal_code")} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Founded"><Input {...t("founded")} placeholder="Year" /></Field>
        <Field label="Hourly rate"><Input {...t("default_rate")} type="number" step="0.01" min="0" placeholder="Studio default" /></Field>
      </div>
      <Field label="Tags"><Input {...t("tags")} placeholder="comma, separated" /></Field>
      <Field label="About"><Textarea rows={3} {...t("about")} /></Field>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Checkbox label="Individual (not a business)" checked={!!d.is_individual} onChange={(e) => set("is_individual", e.target.checked)} />
        <Checkbox label="Archived" checked={!!d.archived} onChange={(e) => set("archived", e.target.checked)} />
      </div>
    </div>
  );
}

export function PersonForm({ d, set }: { d: Draft; set: (k: string, v: string | boolean) => void }) {
  const { data: companies = [] } = useQuery(companiesQuery);
  const t = (k: string) => ({ value: String(d[k]), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(k, e.target.value) });
  return (
    <div className="grid gap-3">
      <Field label="Name"><Input {...t("name")} /></Field>
      <Field label="Job title"><Input {...t("title")} /></Field>
      <Field label="Company"><Select {...t("client_id")}>{!d.client_id && <option value="">—</option>}{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email"><Input {...t("email")} type="email" /></Field>
        <Field label="Phone"><Input {...t("phone")} /></Field>
      </div>
      <Field label="LinkedIn"><Input {...t("linkedin")} placeholder="linkedin.com/in/…" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Best way to reach"><Select {...t("prefer")}><option value="">—</option>{PREFER.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="How we met"><Select {...t("source")}><option value="">—</option>{SOURCES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
      </div>
      <Field label="About"><Textarea rows={3} {...t("about")} /></Field>
      <Checkbox label="Main contact for the company" checked={!!d.is_primary} onChange={(e) => set("is_primary", e.target.checked)} />
    </div>
  );
}

/* ---------------- activity ---------------- */

const ICON: Record<string, React.ComponentType<{ className?: string }>> = { Note: StickyNote, Call: Phone, Email: Mail, Meeting: CalendarDays, Update: Pencil };
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

export function ActivityLog({ kind, id, clientId, people, contactId }: {
  kind: "client" | "contact" | "deal"; id: string; clientId: string | null; people?: Person[]; contactId?: string | null;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: items = [], isLoading } = useQuery(activityQuery(kind, id));
  const [type, setType] = React.useState<(typeof ACT_KINDS)[number]>("Note");
  const [body, setBody] = React.useState("");
  const [when, setWhen] = React.useState(nowLocal);
  const [who, setWho] = React.useState(contactId ?? "");
  const [busy, setBusy] = React.useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["clients"] });

  const add = async () => {
    if (!body.trim() && type === "Note") return;
    setBusy(true);
    try {
      await addActivity({ kind: type, body: body.trim(), occurred_at: new Date(when).toISOString(),
        client_id: clientId, contact_id: kind === "contact" ? id : who || null, deal_id: kind === "deal" ? id : null });
      setBody(""); setWhen(nowLocal()); refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (aid: string) => {
    if (!(await confirm({ title: "Delete entry", message: "Delete this activity entry?", confirm: "Delete", danger: true }))) return;
    try { await deleteActivity(aid); refresh(); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Section title="Activity" count={items.length}>
      <div className="space-y-2 border-b border-border/70 px-4 pb-3">
        <Segmented value={type} onChange={setType} options={ACT_KINDS.map((k) => ({ value: k, label: k }))} />
        <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder={type === "Note" ? "Note" : `${type} summary`}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add(); }} />
        <div className="flex flex-wrap items-center gap-2">
          <Input type="datetime-local" className="w-auto" value={when} onChange={(e) => setWhen(e.target.value)} />
          {people && people.length > 0 && (
            <Select className="w-auto min-w-36" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">No one in particular</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          )}
          <Button size="sm" className="ml-auto" onClick={add} disabled={busy || (type === "Note" && !body.trim())}>Log {type.toLowerCase()}</Button>
        </div>
      </div>
      <ol className="divide-y divide-border/60">
        {isLoading && <li className="px-4 py-3 text-sm text-ink-faint">Loading…</li>}
        {!isLoading && !items.length && <li className="px-4 py-3 text-sm text-ink-faint">Nothing logged yet.</li>}
        {items.map((a) => {
          const Icon = ICON[a.kind] ?? StickyNote;
          const upd = a.kind === "Update";
          return (
            <li key={a.id} className="group flex gap-3 px-4 py-2.5">
              <Icon className={cn("mt-0.5 size-4 shrink-0", upd ? "text-ink-faint" : "text-accent")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 text-[0.75rem] text-ink-faint">
                  <span className={cn("font-medium", upd ? "text-ink-faint" : "text-ink-soft")}>{a.kind}</span>
                  {kind !== "contact" && a.contact && <span>· {a.contact.name}</span>}
                  {kind !== "deal" && a.deal && <span>· {a.deal.title}</span>}
                  {kind === "contact" && a.client && <span>· {a.client.name}</span>}
                  <span title={new Date(a.occurred_at).toLocaleString()}>· {date(a.occurred_at)}{relTime(a.occurred_at) !== date(a.occurred_at) && ` (${relTime(a.occurred_at)})`}</span>
                </div>
                {a.body && <div className={cn("mt-0.5 whitespace-pre-wrap", upd ? "text-[0.78125rem] text-ink-faint" : "text-sm text-ink")}>{a.body}</div>}
              </div>
              {!upd && <button type="button" title="Delete" onClick={() => remove(a.id)} className="self-start text-ink-faint opacity-0 hover:text-bad group-hover:opacity-100"><Trash2 className="size-3.5" /></button>}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

/* ---------------- company panel ---------------- */

export function CompanyPanel({ company, guard, onClose, onOpen }: {
  company: Company; guard: React.MutableRefObject<Guard>; onClose: () => void; onOpen: (o: Open) => void;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: allPeople = [] } = useQuery(peopleQuery);
  const { data: work } = useQuery(companyWorkQuery(company.id));
  const { data: allLeads = [] } = useQuery(leadsQuery);
  const [adding, setAdding] = React.useState(false);
  const leads = allLeads.filter((x) => x.client_id === company.id && isOpenLead(x));
  const base = React.useMemo(() => companyDraft(company), [company]);
  const [d, setD] = React.useState(base);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setD(base), [base]);
  const dirty = !same(d, base);
  const people = allPeople.filter((p) => p.client_id === company.id).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));

  const save = React.useCallback(async () => {
    if (!String(d.name).trim()) { toast.error("Enter a name."); return false; }
    setBusy(true);
    try {
      const names = { category_id: Object.fromEntries(categories.map((c) => [c.id, c.name])) };
      await saveCompany(company.id, companyPatch(d), words(COMPANY_FIELDS, base, d, names));
      await qc.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Saved");
      return true;
    } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  }, [d, base, categories, company.id, qc]);
  React.useEffect(() => { guard.current = { dirty, save }; });

  const remove = async () => {
    if (!(await confirm({ title: "Delete company", danger: true, confirm: "Delete",
      message: `Delete “${company.name}”, its people and its activity? This can't be undone.` }))) return;
    try { await deleteCompany(company.id); guard.current = { dirty: false, save }; await qc.invalidateQueries({ queryKey: ["clients"] }); onClose(); toast.success("Deleted"); }
    catch (e) { toast.error((e as Error).message); }
  };

  const set = (k: string, v: string | boolean) => setD((x) => ({ ...x, [k]: v }));
  const proposals = work?.proposals ?? [];
  const projects = work?.projects ?? [];

  return (
    <Sheet open onClose={onClose} title={company.name}
      badge={<Badge tone={STATUS_TONE[company.client_status]}>{company.client_status}</Badge>}
      sub={[company.category?.name, company.city, company.last_contacted && `last contacted ${relTime(company.last_contacted)}`].filter(Boolean).join(" · ")}
      left={<>
        <Section title="People" count={people.length} action={<AddPerson clientId={company.id} onAdded={(id) => onOpen({ kind: "person", id })} />}>
          {people.length ? (
            <ul className="divide-y divide-border/60">
              {people.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onOpen({ kind: "person", id: p.id })} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-bg/60">
                    <span className="min-w-0 flex-1 truncate"><span className="font-medium">{p.name}</span>{p.is_primary && <span className="ml-1.5 text-[0.71875rem] text-accent">main</span>}
                      {p.title && <span className="ml-2 text-ink-faint">{p.title}</span>}</span>
                    <span className="hidden min-w-0 max-w-[45%] truncate text-[0.78125rem] text-ink-soft sm:block">{p.email ?? p.phone ?? ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="px-4 pb-3 text-sm text-ink-faint">No one yet.</p>}
        </Section>
        <Section title="Leads" count={leads.length} action={<Button size="sm" variant="ghost" onClick={() => setAdding(true)}><Plus />New</Button>}>
          {leads.length ? <ul className="divide-y divide-border/60">{leads.map((x) => (
            <li key={x.id}><button type="button" onClick={() => onOpen({ kind: "lead", id: x.id })} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-bg/60">
              <span className="min-w-0 flex-1 truncate">{x.title}</span>
              {x.value != null && <span className="tabular-nums text-ink-soft">{money(x.value)}</span>}
              {x.expected_close && <span className="text-[0.78125rem] text-ink-faint">{date(x.expected_close)}</span>}
            </button></li>))}</ul> : <p className="px-4 pb-3 text-sm text-ink-faint">None open.</p>}
          {adding && <NewLead clientId={company.id} onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); onOpen({ kind: "lead", id }); }} />}
        </Section>
        <Section title="Projects" count={projects.length}>
          {projects.length ? <ul className="divide-y divide-border/60">{projects.map((p) => (
            <li key={p.id}><Link to="/projects/$id" params={{ id: p.id }} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-bg/60">
              <span className="w-12 shrink-0 tabular-nums text-ink-faint">{p.number}</span><span className="min-w-0 flex-1 truncate">{p.title}</span><StatusBadge status={p.status} />
            </Link></li>))}</ul> : <p className="px-4 pb-3 text-sm text-ink-faint">None.</p>}
        </Section>
        <Section title="Proposals" count={proposals.length}>
          {proposals.length ? <ul className="divide-y divide-border/60">{proposals.map((p) => (
            <li key={p.id}><Link to="/proposals/$id" params={{ id: p.id }} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-bg/60">
              <span className="w-12 shrink-0 tabular-nums text-ink-faint">{p.number}</span><span className="min-w-0 flex-1 truncate">{p.title}</span>
              <span className="tabular-nums text-ink-soft">{money(p.subtotal)}</span><StatusBadge proposal status={p.status} />
            </Link></li>))}</ul> : <p className="px-4 pb-3 text-sm text-ink-faint">None.</p>}
        </Section>
        <TaskSection kind="client" id={company.id} link={{ client_id: company.id }} Section={Section} />
        <ActivityLog kind="client" id={company.id} clientId={company.id} people={people} />
      </>}
      right={<>
        <CompanyForm d={d} set={set} />
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 text-[0.78125rem]">
          <div><dt className="text-ink-faint">Last contacted</dt><dd className="mt-0.5">{company.last_contacted ? date(company.last_contacted) : "—"}</dd></div>
          <div><dt className="text-ink-faint">Client since</dt><dd className="mt-0.5">{date(company.created_at)}</dd></div>
        </dl>
        {company.website && <a href={/^https?:/.test(company.website) ? company.website : `https://${company.website}`} target="_blank" rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-[0.8125rem] text-accent hover:underline"><ExternalLink className="size-3.5" />Open website</a>}
        <div className="mt-6 border-t border-border pt-4">
          <Button variant="ghost" size="sm" className="text-bad hover:bg-bad-bg" onClick={remove}><Trash2 />Delete company</Button>
        </div>
      </>}
      footer={<>
        {dirty && <span className="mr-auto text-[0.78125rem] text-warn">Unsaved changes</span>}
        {dirty && <Button variant="ghost" onClick={() => setD(base)}>Revert</Button>}
        <Button onClick={save} disabled={!dirty || busy}>{busy ? "Saving…" : "Save"}</Button>
      </>} />
  );
}

function AddPerson({ clientId, onAdded }: { clientId: string; onAdded: (id: string) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const add = async () => {
    if (!name.trim()) return;
    try {
      const p = await createPerson(clientId, name);
      await qc.invalidateQueries({ queryKey: ["clients"] });
      setName(""); setOpen(false); onAdded(p.id);
    } catch (e) { toast.error((e as Error).message); }
  };
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Plus />Add</Button>;
  return (
    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <Input autoFocus className="h-8 w-44" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} />
      <Button size="sm" type="submit" disabled={!name.trim()}>Add</Button>
    </form>
  );
}

/* ---------------- person panel ---------------- */

export function PersonPanel({ person, guard, onClose, onOpen }: {
  person: Person; guard: React.MutableRefObject<Guard>; onClose: () => void; onOpen: (o: Open) => void;
}) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: companies = [] } = useQuery(companiesQuery);
  const base = React.useMemo(() => personDraft(person), [person]);
  const [d, setD] = React.useState(base);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setD(base), [base]);
  const dirty = !same(d, base);

  const save = React.useCallback(async () => {
    if (!String(d.name).trim()) { toast.error("Enter a name."); return false; }
    if (!d.client_id) { toast.error("Choose a company."); return false; }
    setBusy(true);
    try {
      const names = { client_id: Object.fromEntries(companies.map((c) => [c.id, c.name])) };
      await savePerson(person.id, person.client_id, personPatch(d), words(PERSON_FIELDS, base, d, names));
      await qc.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Saved");
      return true;
    } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  }, [d, base, companies, person.id, person.client_id, qc]);
  React.useEffect(() => { guard.current = { dirty, save }; });

  const remove = async () => {
    if (!(await confirm({ title: "Delete person", danger: true, confirm: "Delete", message: `Delete “${person.name}” and their activity? This can't be undone.` }))) return;
    try { await deletePerson(person.id); guard.current = { dirty: false, save }; await qc.invalidateQueries({ queryKey: ["clients"] }); onClose(); toast.success("Deleted"); }
    catch (e) { toast.error((e as Error).message); }
  };
  const set = (k: string, v: string | boolean) => setD((x) => ({ ...x, [k]: v }));

  return (
    <Sheet open onClose={onClose} title={person.name}
      sub={[person.title, person.client?.name, person.last_contacted && `last contacted ${relTime(person.last_contacted)}`].filter(Boolean).join(" · ")}
      left={<>
        {person.client && (
          <Section title="Company">
            <button type="button" onClick={() => onOpen({ kind: "company", id: person.client!.id })} className="block w-full truncate px-4 pb-3 text-left text-sm font-medium text-accent hover:underline">{person.client.name}</button>
          </Section>
        )}
        <div className="flex flex-wrap gap-2">
          {person.email && <Button size="sm" variant="outline" asChild><a href={`mailto:${person.email}`}><Mail />Email</a></Button>}
          {person.phone && <Button size="sm" variant="outline" asChild><a href={`tel:${person.phone.replace(/[^\d+]/g, "")}`}><Phone />Call</a></Button>}
          {person.linkedin && <Button size="sm" variant="outline" asChild><a href={/^https?:/.test(person.linkedin) ? person.linkedin : `https://${person.linkedin}`} target="_blank" rel="noreferrer"><ExternalLink />LinkedIn</a></Button>}
        </div>
        <TaskSection kind="contact" id={person.id} link={{ client_id: person.client_id, contact_id: person.id }} Section={Section} />
        <ActivityLog kind="contact" id={person.id} clientId={person.client_id} />
      </>}
      right={<>
        <PersonForm d={d} set={set} />
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 text-[0.78125rem]">
          <div><dt className="text-ink-faint">Last contacted</dt><dd className="mt-0.5">{person.last_contacted ? date(person.last_contacted) : "—"}</dd></div>
          <div><dt className="text-ink-faint">Added</dt><dd className="mt-0.5">{date(person.created_at)}</dd></div>
        </dl>
        <div className="mt-6 border-t border-border pt-4">
          <Button variant="ghost" size="sm" className="text-bad hover:bg-bad-bg" onClick={remove}><Trash2 />Delete person</Button>
        </div>
      </>}
      footer={<>
        {dirty && <span className="mr-auto text-[0.78125rem] text-warn">Unsaved changes</span>}
        {dirty && <Button variant="ghost" onClick={() => setD(base)}>Revert</Button>}
        <Button onClick={save} disabled={!dirty || busy}>{busy ? "Saving…" : "Save"}</Button>
      </>} />
  );
}

/* ---------------- Edit pop-ups (the list's Edit column) ---------------- */

export function EditDialog({ kind, record, onClose }: { kind: "company" | "person"; record: Company | Person; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: companies = [] } = useQuery(companiesQuery);
  const base = React.useMemo(() => (kind === "company" ? companyDraft(record as Company) : personDraft(record as Person)), [kind, record]);
  const [d, setD] = React.useState(base);
  const [busy, setBusy] = React.useState(false);
  const set = (k: string, v: string | boolean) => setD((x) => ({ ...x, [k]: v }));
  const go = async () => {
    if (!String(d.name).trim()) return toast.error("Enter a name.");
    setBusy(true);
    try {
      if (kind === "company") await saveCompany(record.id, companyPatch(d), words(COMPANY_FIELDS, base, d, { category_id: Object.fromEntries(categories.map((c) => [c.id, c.name])) }));
      else await savePerson(record.id, (record as Person).client_id, personPatch(d), words(PERSON_FIELDS, base, d, { client_id: Object.fromEntries(companies.map((c) => [c.id, c.name])) }));
      await qc.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Saved"); onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`Edit ${(record as { name: string }).name}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy || same(d, base)}>{busy ? "Saving…" : "Save"}</Button></>}>
      {kind === "company" ? <CompanyForm d={d} set={set} /> : <PersonForm d={d} set={set} />}
    </Dialog>
  );
}
