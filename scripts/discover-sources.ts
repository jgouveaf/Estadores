import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { officialSources } from "../src/data/sources";

function meta(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [new RegExp(`<meta[^>]+property=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"), new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${escaped}["']`, "i")];
  return patterns.map((pattern) => html.match(pattern)?.[1]).find(Boolean) ?? null;
}

async function discover() {
  const outputDir = path.join(process.cwd(), "data", "raw", "discovery");
  await mkdir(outputDir, { recursive: true });
  const records = [];
  for (const source of officialSources.filter((item) => item.url.startsWith("http"))) {
    try {
      const response = await fetch(source.url, { redirect: "follow", headers: { "user-agent": "UniversoEstadoresMigration/0.1 (authorized public-source audit)" } });
      const body = await response.text();
      records.push({ key:source.key, requestedUrl:source.url, finalUrl:response.url, status:response.status, title:meta(body,"og:title") ?? body.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ?? null, imageUrl:meta(body,"og:image"), sha256:createHash("sha256").update(body).digest("hex"), capturedAt:new Date().toISOString(), limitation:source.url.includes("copafacil.com") ? "Conteúdo esportivo carregado pelo aplicativo Flutter; requer adaptador de navegador/API." : undefined });
      await writeFile(path.join(outputDir, `${source.key}.html`), body, "utf8");
    } catch (error) {
      records.push({ key:source.key, requestedUrl:source.url, finalUrl:source.url, status:0, title:null, imageUrl:null, sha256:"", capturedAt:new Date().toISOString(), limitation:error instanceof Error ? error.message : String(error) });
    }
  }
  await writeFile(path.join(outputDir, "manifest.json"), JSON.stringify({ extractorVersion:"0.1.0", records }, null, 2), "utf8");
  console.log(`Descoberta concluída: ${records.filter((record) => record.status >= 200 && record.status < 400).length}/${records.length} fontes acessíveis.`);
}
discover().catch((error) => { console.error(error); process.exitCode = 1; });

