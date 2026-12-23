// Staff colours: each person has one (picked in Settings, or a steady default from
// their id), used wherever their name or initials show up.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { staffQuery, type StaffProfile } from "@/lib/data/books";
import { cn, rem } from "@/lib/utils";

export const STAFF_PALETTE = ["#2F6F4E", "#B4532A", "#3B5BA9", "#8E3B8E", "#A8841A", "#2A8C8C", "#C24C2C", "#5B6B2F", "#7044B8", "#A23B5A"];

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const staffColor = (p: { id: string; color?: string | null }) => p.color || STAFF_PALETTE[hash(p.id) % STAFF_PALETTE.length];
export const staffName = (p: { full_name: string | null; email: string }) => p.full_name || p.email.split("@")[0];
export const staffInitials = (p: { full_name: string | null; email: string }) => {
  const parts = staffName(p).trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts.at(-1)![0] : parts[0].slice(0, 2)).toUpperCase();
};

export type Staff = StaffProfile & { name: string; initials: string; colour: string };
export function useStaff() {
  const { data = [] } = useQuery(staffQuery);
  return React.useMemo(() => {
    const map = new Map<string, Staff>();
    for (const p of data) map.set(p.id, { ...p, name: staffName(p), initials: staffInitials(p), colour: staffColor(p) });
    return map;
  }, [data]);
}

/* a round initials badge in the person's colour */
export function StaffAvatar({ person, size = 20, className }: { person: Pick<Staff, "name" | "initials" | "colour"> | undefined | null; size?: number; className?: string }) {
  if (!person) return null;
  return (
    <span title={person.name} className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-medium text-white", className)}
      style={{ width: rem(size), height: rem(size), fontSize: rem(size * 0.46), backgroundColor: person.colour }}>
      {person.initials}
    </span>
  );
}

/* the person's name with their colour dot */
export function StaffTag({ person, className }: { person: Staff | undefined | null; className?: string }) {
  if (!person) return null;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: person.colour }} />
      <span className="truncate">{person.name}</span>
    </span>
  );
}
