// Add or delete a manual measurement (body fat, grip, hs-CRP, strength session).
//
// The dashboard has no login and its anon key is public, so writes are gated by an entry PIN kept
// in the ENTRY_PIN function secret. With no PIN set, every write is refused.
//
// Body: { "pin": "...", "metric": "grip_left", "value": 36, "measured_on": "2027-06-30",
//         "source": "manual", "note": "" }           -> adds a row
//       { "pin": "...", "action": "delete", "id": 12 } -> deletes a row

import { getServiceClient } from "../_shared/supabase.ts";
import { json, handlePreflight } from "../_shared/cors.ts";

const RANGES: Record<string, [number, number]> = {
  body_fat: [3, 60],
  grip_left: [1, 120],
  grip_right: [1, 120],
  hs_crp: [0, 100],
  strength_session: [1, 300],
};
const SOURCES = new Set(["manual", "neko", "other"]);

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  const pre = handlePreflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  let body: any;
  try {
    body = await req.json();
  } catch (_) {
    return json({ error: "invalid json" }, 400);
  }

  const expected = Deno.env.get("ENTRY_PIN") ?? "";
  if (!expected) return json({ error: "Entry is not enabled: set the ENTRY_PIN secret first." }, 403);
  if (!same(String(body?.pin ?? ""), expected)) return json({ error: "Wrong PIN." }, 401);

  try {
    const client = getServiceClient();

    if (body.action === "delete") {
      const id = Number(body.id);
      if (!Number.isInteger(id)) return json({ error: "bad id" }, 400);
      const { error } = await client.from("measurements").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    const metric = String(body?.metric ?? "");
    const range = RANGES[metric];
    if (!range) return json({ error: "unknown metric" }, 400);
    const value = Number(body?.value);
    if (!Number.isFinite(value) || value < range[0] || value > range[1]) {
      return json({ error: `value must be between ${range[0]} and ${range[1]}` }, 400);
    }
    const measuredOn = String(body?.measured_on ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(measuredOn) || Number.isNaN(Date.parse(measuredOn))) {
      return json({ error: "measured_on must be YYYY-MM-DD" }, 400);
    }
    const source = SOURCES.has(body?.source) ? body.source : "manual";
    const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim().slice(0, 200) : null;

    const { error } = await client
      .from("measurements")
      .insert({ measured_on: measuredOn, metric, value, source, note });
    if (error) throw new Error(error.message);
    return json({ ok: true });
  } catch (e) {
    console.error("add-measurement error", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
