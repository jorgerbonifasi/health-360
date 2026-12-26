// Daily sun and heat from Open-Meteo (free, no API key): for each date, the hour with the highest
// UV index and the warmest hour of the day. Coordinates are rounded to ~1 km before they are sent.

export interface DaySun {
  uv: number;
  uvHour: number;
  temp: number;
  tempHour: number;
}

export interface Place {
  lat: number;
  lon: number;
  label: string;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export async function fetchSun(place: Place, signal?: AbortSignal): Promise<Map<string, DaySun>> {
  const url =
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${round2(place.lat)}&longitude=${round2(place.lon)}` +
    "&hourly=temperature_2m,uv_index&forecast_days=16&timezone=auto";
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Forecast unavailable (${res.status})`);
  const body = (await res.json()) as { hourly?: { time: string[]; temperature_2m: (number | null)[]; uv_index: (number | null)[] } };
  const h = body.hourly;
  if (!h) throw new Error("Forecast unavailable");

  const days = new Map<string, DaySun>();
  h.time.forEach((t, i) => {
    const date = t.slice(0, 10);
    const hour = Number(t.slice(11, 13));
    const uv = h.uv_index[i] ?? 0;
    const temp = h.temperature_2m[i];
    let d = days.get(date);
    if (!d) days.set(date, (d = { uv: 0, uvHour: 12, temp: -Infinity, tempHour: 15 }));
    if (uv > d.uv) {
      d.uv = uv;
      d.uvHour = hour;
    }
    // Warmest daytime hour only, so a mild night never beats the afternoon.
    if (temp != null && hour >= 6 && hour <= 21 && temp > d.temp) {
      d.temp = temp;
      d.tempHour = hour;
    }
  });
  return days;
}

export const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

export function uvLabel(uv: number): string {
  if (uv < 3) return "low";
  if (uv < 6) return "moderate";
  if (uv < 8) return "high";
  if (uv < 11) return "very high";
  return "extreme";
}
