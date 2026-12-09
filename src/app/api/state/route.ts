import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const BUCKET = "public-media";
const OBJECT_PATH = "state/overrides.json";

function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

async function isAdminRequest(request: NextRequest): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!url || !publishableKey || !token) return false;

  const authClient = createClient(url, publishableKey, { auth: { persistSession: false } });
  const { data, error } = await authClient.auth.getUser(token);
  return !error && data.user?.app_metadata?.role === "admin";
}

export async function GET() {
  const supabase = getAdminSupabase();
  if (!supabase) {
    return NextResponse.json({ customSeasons: [], matchOverrides: {}, ruleOverrides: {} });
  }

  const { data, error } = await supabase.storage.from(BUCKET).download(OBJECT_PATH);
  if (error || !data) {
    return NextResponse.json({ customSeasons: [], matchOverrides: {}, ruleOverrides: {} });
  }

  try {
    const text = await data.text();
    const parsed = JSON.parse(text);
    return NextResponse.json({
      customSeasons: Array.isArray(parsed.customSeasons) ? parsed.customSeasons : [],
      matchOverrides: parsed.matchOverrides && typeof parsed.matchOverrides === "object" ? parsed.matchOverrides : {},
      ruleOverrides: parsed.ruleOverrides && typeof parsed.ruleOverrides === "object" ? parsed.ruleOverrides : {},
    });
  } catch {
    return NextResponse.json({ customSeasons: [], matchOverrides: {}, ruleOverrides: {} });
  }
}

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Acesso restrito a administradores." }, { status: 403 });
  }
  const supabase = getAdminSupabase();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase service key não configurada." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      customSeasons?: unknown[];
      matchOverrides?: Record<string, unknown>;
      ruleOverrides?: Record<string, unknown>;
    };

    // Load existing state first so we merge across competitions
    let existing: {
      customSeasons: Array<{ id: string }>;
      matchOverrides: Record<string, unknown>;
      ruleOverrides: Record<string, unknown>;
    } = { customSeasons: [], matchOverrides: {}, ruleOverrides: {} };

    const { data: currentBlob } = await supabase.storage.from(BUCKET).download(OBJECT_PATH);
    if (currentBlob) {
      try {
        const parsed = JSON.parse(await currentBlob.text());
        existing = {
          customSeasons: Array.isArray(parsed.customSeasons) ? parsed.customSeasons : [],
          matchOverrides: parsed.matchOverrides ?? {},
          ruleOverrides: parsed.ruleOverrides ?? {},
        };
      } catch {
        // ignore corrupt state
      }
    }

    // Merge customSeasons by id
    const seasonMap = new Map<string, { id: string }>();
    for (const s of existing.customSeasons) {
      if (s && typeof s.id === "string") seasonMap.set(s.id, s);
    }
    for (const s of (body.customSeasons ?? []) as Array<{ id?: string }>) {
      if (s && typeof s.id === "string") seasonMap.set(s.id, s as { id: string });
    }

    const merged = {
      updatedAt: new Date().toISOString(),
      customSeasons: [...seasonMap.values()],
      matchOverrides: { ...existing.matchOverrides, ...(body.matchOverrides ?? {}) },
      ruleOverrides: { ...existing.ruleOverrides, ...(body.ruleOverrides ?? {}) },
    };

    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(OBJECT_PATH, JSON.stringify(merged), {
        contentType: "application/json",
        upsert: true,
      });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, updatedAt: merged.updatedAt });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao salvar estado." },
      { status: 500 },
    );
  }
}
