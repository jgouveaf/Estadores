import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const BASE = "https://www.rsssfbrasil.com";
const USER_AGENT = "UniversoEstadoresHistoricalResearch/1.0 (authorized public-source audit)";

function fileName(url: string): string {
  const value = new URL(url).pathname
    .replace(/^\/+/, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "");
  return value || "index";
}

async function fetchText(url: string): Promise<{ ok: boolean; status: number; finalUrl: string; body: string }> {
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT },
    redirect: "follow",
  });
  const body = await response.text();
  return { ok: response.ok, status: response.status, finalUrl: response.url, body };
}

async function main() {
  const rawDir = path.join(process.cwd(), "data", "raw", "rsssf-sweep");
  await mkdir(rawDir, { recursive: true });
  const records: Array<{
    url: string;
    finalUrl: string;
    status: number;
    sha256: string;
    file: string;
    capturedAt: string;
  }> = [];

  const index = await fetchText(`${BASE}/historical.htm`);
  await writeFile(path.join(rawDir, "historical-index.html"), index.body, "utf8");
  records.push({
    url: `${BASE}/historical.htm`,
    finalUrl: index.finalUrl,
    status: index.status,
    sha256: createHash("sha256").update(index.body).digest("hex"),
    file: "historical-index.html",
    capturedAt: new Date().toISOString(),
  });

  const links = new Set<string>();
  for (const match of index.body.matchAll(/href=["']([^"'#]+)["']/gi)) {
    const href = match[1];
    try {
      const url = new URL(href, `${BASE}/historical.htm`);
      if (url.origin !== new URL(BASE).origin) continue;
      if (!url.pathname.includes("tables")) continue;
      if (!/(20\d{2}|19\d{2}|21\d{2})/.test(url.pathname)) continue;
      links.add(url.toString());
    } catch {
      // Ignore malformed links.
    }
  }

  for (let year = 2000; year <= 2026; year += 1) {
    for (const level of ["", "l2", "l3", "l4"]) {
      links.add(`${BASE}/tablesae/br${year}${level}.htm`);
    }
  }

  let success = 0;
  let failures = 0;
  for (const url of [...links].sort()) {
    try {
      const result = await fetchText(url);
      if (!result.ok) {
        failures += 1;
        continue;
      }
      const name = fileName(url) + ".html";
      await writeFile(path.join(rawDir, name), result.body, "utf8");
      records.push({
        url,
        finalUrl: result.finalUrl,
        status: result.status,
        sha256: createHash("sha256").update(result.body).digest("hex"),
        file: name,
        capturedAt: new Date().toISOString(),
      });
      success += 1;
    } catch {
      failures += 1;
    }
  }

  await writeFile(
    path.join(rawDir, "manifest.json"),
    JSON.stringify({
      extractorVersion: "rsssf-sweep-v1",
      base: BASE,
      capturedAt: new Date().toISOString(),
      candidateUrls: links.size,
      success,
      failures,
      records,
    }, null, 2),
    "utf8",
  );
  console.log(JSON.stringify({
    candidateUrls: links.size,
    success,
    failures,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
