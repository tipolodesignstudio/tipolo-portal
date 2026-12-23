import { Select } from "@/components/ui/fields";
import { cn } from "@/lib/utils";
import { useProjectTypes, type ProjectType } from "@/lib/data/projectTypes";

/* the type's letter on its colour */
export function TypeIcon({ type, className }: { type: Pick<ProjectType, "letter" | "color" | "name"> | undefined; className?: string }) {
  if (!type) return null;
  return (
    <span title={type.name} style={{ backgroundColor: type.color }}
      className={cn("inline-grid size-6 shrink-0 place-items-center rounded-md text-[0.6875rem] font-semibold leading-none text-white", className)}>
      {type.letter}
    </span>
  );
}

/* a project type by key: icon and name */
export function ProjectTypeLabel({ value, iconOnly }: { value: string | null | undefined; iconOnly?: boolean }) {
  const { get } = useProjectTypes();
  const t = get(value);
  if (!t) return <span className="text-ink-faint">{value || "—"}</span>;
  return <span className="inline-flex items-center gap-2"><TypeIcon type={t} />{!iconOnly && <span className="text-[0.8125rem] text-ink-soft">{t.name}</span>}</span>;
}

/* the picker: active types, plus the current one if it's been archived */
export function ProjectTypeSelect({ value, onChange, className, all }: { value: string; onChange: (v: string) => void; className?: string; all?: string }) {
  const { types, active } = useProjectTypes();
  const shown = types.filter((t) => !t.archived || t.key === value);
  return (
    <Select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      {all != null && <option value="">{all}</option>}
      {(shown.length ? shown : active).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
      {value && !types.some((t) => t.key === value) && <option value={value}>{value}</option>}
    </Select>
  );
}
