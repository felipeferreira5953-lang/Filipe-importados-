import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_MAX_AGE,
  adminLoginBlocked,
  adminPasswordMatches,
  clearAdminLoginFailures,
  createAdminSessionValue,
  registerAdminLoginFailure,
} from "@/lib/adminSession";

export async function POST(req: Request) {
  if (!process.env.ADMIN_PASSWORD) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_PASSWORD não configurada no servidor." },
      { status: 500 }
    );
  }
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (adminLoginBlocked(ip)) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas. Espere 10 minutos." },
      { status: 429 }
    );
  }
  const { password } = (await req.json().catch(() => ({}))) as {
    password?: string;
  };
  if (!adminPasswordMatches(password)) {
    registerAdminLoginFailure(ip);
    return NextResponse.json({ ok: false, error: "Senha incorreta." }, { status: 401 });
  }
  clearAdminLoginFailures(ip);
  const value = createAdminSessionValue();
  if (!value) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_PASSWORD não configurada no servidor." },
      { status: 500 }
    );
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_MAX_AGE,
  });
  return res;
}
