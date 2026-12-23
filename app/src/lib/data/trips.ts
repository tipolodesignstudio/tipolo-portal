// The trip log. Vehicle costs go in as expenses at what they cost; the trips give the
// business share of them: business km ÷ km driven in the year (from the odometer).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesInsert } from "@/lib/database.types";
import { unwrap } from "@/lib/data/books";

export type Trip = Tables<"trips"> & { project: { id: string; number: string | null; title: string } | null };
export type Odometer = Tables<"odometer_readings">;
export type VehicleCost = { amount: number; gst: number | null; pst: number | null; hst: number | null };

const TRIP_SELECT = "*, project:project_id(id, number, title)";
const span = (year: number) => [`${year}-01-01`, `${year}-12-31`] as const;

export const tripKeys = {
  all: ["trips"] as const,
  year: (y: number) => ["trips", y] as const,
  first: ["trips", "first"] as const,
  kilometres: ["trips", "kilometres"] as const,
  odometer: (y: number) => ["trips", "odometer", y] as const,
};

export const tripsQuery = (year: number) => queryOptions({
  queryKey: tripKeys.year(year),
  queryFn: async () => {
    const [a, b] = span(year);
    return unwrap(await supabase.from("trips").select(TRIP_SELECT).gte("trip_date", a).lte("trip_date", b)
      .order("trip_date", { ascending: false }).order("created_at", { ascending: false })) as unknown as Trip[];
  },
});

// the earliest year with a trip, so the year picker reaches back to it
export const firstTripYearQuery = queryOptions({
  queryKey: tripKeys.first,
  queryFn: async () => {
    const r = unwrap(await supabase.from("trips").select("trip_date").order("trip_date").limit(1));
    return r[0]?.trip_date ? Number(r[0].trip_date.slice(0, 4)) : null;
  },
});

export const saveTrip = async (id: string | undefined, patch: TablesInsert<"trips">) => id
  ? unwrap(await supabase.from("trips").update(patch).eq("id", id).select("id").single())
  : unwrap(await supabase.from("trips").insert(patch).select("id").single());
export const deleteTrip = async (id: string) => { unwrap(await supabase.from("trips").delete().eq("id", id).select("id")); };

export const odometerQuery = (year: number) => queryOptions({
  queryKey: tripKeys.odometer(year),
  queryFn: async () => {
    const { data, error } = await supabase.from("odometer_readings").select("*").eq("year", year).maybeSingle();
    if (error) throw new Error(error.message);
    return data as Odometer | null;
  },
});
export async function saveOdometer(year: number, patch: { start_km?: number | null; end_km?: number | null }) {
  const hit = unwrap(await supabase.from("odometer_readings").update(patch).eq("year", year).select("year"));
  if (!hit.length) unwrap(await supabase.from("odometer_readings").insert({ year, ...patch }).select("year"));
}

/* Business km ÷ km driven, for a year. Mileage and Shared costs both use this, so they always agree. */
export type Kilometres = { business: number; driven: number | null; share: number | null };
export function kilometres(business: number, odo: Pick<Odometer, "start_km" | "end_km"> | null | undefined): Kilometres {
  const start = odo?.start_km != null ? Number(odo.start_km) : null, end = odo?.end_km != null ? Number(odo.end_km) : null;
  const driven = start != null && end != null && end > start ? end - start : null;
  return { business, driven, share: driven ? Math.min(1, business / driven) : null };
}
// every year at once
export const kilometresQuery = queryOptions({
  queryKey: tripKeys.kilometres,
  queryFn: async (): Promise<Record<number, Kilometres>> => {
    const [trips, readings] = await Promise.all([
      supabase.from("trips").select("trip_date, km").then(unwrap),
      supabase.from("odometer_readings").select("*").then(unwrap),
    ]);
    const business: Record<number, number> = {};
    for (const t of trips) { const y = Number(t.trip_date.slice(0, 4)); business[y] = (business[y] ?? 0) + Number(t.km || 0); }
    const years = new Set([...Object.keys(business).map(Number), ...readings.map((r) => r.year)]);
    return Object.fromEntries([...years].map((y) => [y, kilometres(business[y] ?? 0, readings.find((r) => r.year === y))]));
  },
});

// what was spent in the year in the categories marked as vehicle costs
export const vehicleCostsQuery = (year: number, categoryIds: string[]) => queryOptions({
  queryKey: ["books", "vehicle", year, categoryIds],
  enabled: categoryIds.length > 0,
  queryFn: async () => {
    const [a, b] = span(year);
    return unwrap(await supabase.from("expenses").select("amount, gst, pst, hst").in("category_id", categoryIds)
      .gte("expense_date", a).lte("expense_date", b)) as VehicleCost[];
  },
});

export const setVehicleCategory = async (id: string, vehicle: boolean) =>
  unwrap(await supabase.from("expense_categories").update({ vehicle }).eq("id", id).select("id"));
