import { NextResponse } from "next/server";
import { isAdminAuthed } from "@/lib/adminSession";

export async function GET() {
  return NextResponse.json({ ok: isAdminAuthed() });
}
