import { NextResponse } from "next/server";
import { syncAutomaticInternationalEditions } from "@/lib/sync-international-editions";

export async function POST() {
  try {
    return NextResponse.json(await syncAutomaticInternationalEditions());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Falha ao sincronizar competições internacionais." },
      { status: 500 },
    );
  }
}
