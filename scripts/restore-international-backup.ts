import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const backupPath = process.argv[2];
if (!backupPath) throw new Error("Informe o caminho do backup internacional.");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const backup = JSON.parse(await readFile(path.resolve(backupPath), "utf8")) as {
    managed: Array<Record<string, unknown>>;
    overrides: Array<Record<string, unknown>>;
  };
  const internationalKeys = new Set(["estadores", "repescagem", "copa-da-federacao", "copa-de-bronze"]);
  const phases = backup.managed.filter((row) => internationalKeys.has(String(row.competition_key)));
  const matchIds = new Set<string>();
  for (const row of phases) {
    const payload = row.payload as { matches?: Array<{ id: string }> };
    for (const match of payload.matches ?? []) matchIds.add(match.id);
  }
  const overrides = backup.overrides.filter((row) => matchIds.has(String(row.external_match_id)));
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { error: phaseError } = await supabase.from("managed_phases").upsert(phases, { onConflict: "external_phase_id" });
  if (phaseError) throw phaseError;
  if (overrides.length > 0) {
    const { error: overrideError } = await supabase.from("match_result_overrides").upsert(overrides, { onConflict: "external_match_id" });
    if (overrideError) throw overrideError;
  }
  console.log(`Restauradas ${phases.length} fases e ${overrides.length} alterações de placar.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
