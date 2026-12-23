// The vehicle log: business trips, odometer readings, and weeks with no business driving.
// Together they give the business share of the car's costs (lib/vehicle.ts).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Tables, TablesInsert } from "@/lib/database.types";
import { unwrap } from "@/lib/data/books";

export type Trip = Tables<"trips"> & { project: { id: string; number: string | null; title: string } | null };

const TRIP_SELECT = "*, project:project_id(id, number, title)";
const span = (year: number) => [`${year}-01-01`, `${year}-12-31`] as const;

export const tripKeys = {
  all: ["trips"] as const,
  year: (y: number) => ["trips", y] as const,
  first: ["trips", "first"] as const,
  log: ["trips", "log"] as const,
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

/* ---- the whole log, every year: small, and the share, the weeks and the report all need it ---- */
export const vehicleLogQuery = queryOptions({
  queryKey: tripKeys.log,
  queryFn: async () => {
    const [trips, readings, none] = await Promise.all([
      supabase.from("trips").select(TRIP_SELECT).order("trip_date").then(unwrap),
      supabase.from("vehicle_readings").select("*").order("read_on").then(unwrap),
      supabase.from("driving_weeks").select("week_start").then(unwrap),
    ]);
    return { trips: trips as unknown as Trip[], readings, none: none.map((w) => w.week_start) };
  },
});

export const addReading = async (r: TablesInsert<"vehicle_readings">) => { unwrap(await supabase.from("vehicle_readings").insert(r).select("read_on").single()); };
export const deleteReading = async (readOn: string) => { unwrap(await supabase.from("vehicle_readings").delete().eq("read_on", readOn).select("read_on")); };
export const markNoDriving = async (weekStart: string) => { unwrap(await supabase.from("driving_weeks").insert({ week_start: weekStart }).select("week_start").single()); };
export const unmarkNoDriving = async (weekStart: string) => { unwrap(await supabase.from("driving_weeks").delete().eq("week_start", weekStart).select("week_start")); };

/* expenses in the vehicle categories that aren't a share of a bigger payment, such as parking:
   they were all for the business, so they count in full */
export const directCostsQuery = (categoryIds: string[]) => queryOptions({
  queryKey: ["books", "vehicle", categoryIds],
  enabled: categoryIds.length > 0,
  queryFn: async () => unwrap(await supabase.from("expenses").select("id, expense_date, description, amount").in("category_id", categoryIds).is("shared_cost_id", null).order("expense_date")),
});

export const setVehicleCategory = async (id: string, vehicle: boolean) =>
  unwrap(await supabase.from("expense_categories").update({ vehicle }).eq("id", id).select("id"));
