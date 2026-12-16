import { NextRequest, NextResponse } from "next/server";
import { syncAutomaticInternationalEditions } from "@/lib/sync-international-editions";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({})) as { year?: unknown; keys?: unknown };
    const year = typeof body.year === "number" && Number.isInteger(body.year) ? body.year : undefined;
    const keys = Array.isArray(body.keys) && body.keys.every((key) => typeof key === "string")
      ? body.keys
      : undefined;
    return NextResponse.json(await syncAutomaticInternationalEditions({ year, keys }));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Falha ao sincronizar competições internacionais." },
      { status: 500 },
    );
  }
}
