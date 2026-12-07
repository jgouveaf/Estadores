import { createClient } from "@/lib/supabase/server";

export interface DashboardStats {
  clubs: number;
  competitions: number;
  seasons: number;
  matches: number;
  connected: boolean;
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const supabase = await createClient();
  if (!supabase) return { clubs: 0, competitions: 0, seasons: 0, matches: 0, connected: false };
  const tables = ["clubs", "competitions", "seasons", "matches"] as const;
  const results = await Promise.all(tables.map((table) => supabase.from(table).select("id", { count: "exact", head: true })));
  const [clubs, competitions, seasons, matches] = results.map((result) => result.count ?? 0);
  return { clubs, competitions, seasons, matches, connected: results.every((result) => !result.error) };
}

