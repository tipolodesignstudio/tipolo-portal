// Driving distance between two places, from Geoapify (the same key as address lookup).
type Point = { lat: number; lon: number };

async function geocode(text: string, key: string): Promise<Point> {
  const u = new URL("https://api.geoapify.com/v1/geocode/search");
  u.search = new URLSearchParams({ text, apiKey: key, filter: "countrycode:ca", bias: "proximity:-122.85,49.28", format: "json", limit: "1" }).toString();
  const r = await fetch(u);
  if (!r.ok) throw new Error(r.status === 401 ? "The address lookup key was refused. Check it in Settings." : `Couldn't find “${text}” (${r.status})`);
  const hit = ((await r.json()) as { results?: Point[] }).results?.[0];
  if (!hit) throw new Error(`Couldn't find “${text}”`);
  return { lat: hit.lat, lon: hit.lon };
}

/* km by road, one way; places can be picked suggestions (with a point) or plain text */
export async function drivingKm(from: { text: string; at?: Point }, to: { text: string; at?: Point }, key: string) {
  const [a, b] = await Promise.all([from.at ?? geocode(from.text, key), to.at ?? geocode(to.text, key)]);
  const u = new URL("https://api.geoapify.com/v1/routing");
  u.search = new URLSearchParams({ waypoints: `${a.lat},${a.lon}|${b.lat},${b.lon}`, mode: "drive", apiKey: key }).toString();
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Couldn't work out the route (${r.status})`);
  const m = ((await r.json()) as { features?: { properties?: { distance?: number } }[] }).features?.[0]?.properties?.distance;
  if (m == null) throw new Error("No driving route between those places");
  return Math.round(m / 100) / 10;
}
