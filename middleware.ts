import { NextResponse, type NextRequest } from "next/server";

/**
 * CSRF 対策：データを変える通信（POST・PUT・PATCH・DELETE）は、このサイトの画面から送られたものだけを受け付ける。
 * ブラウザが付ける Origin（なければ Sec-Fetch-Site）を確かめ、ほかのサイトからの送信は 403 にする。
 * （ログインの Cookie は SameSite=Strict なので、ほかのサイトからの送信には付かないが、念のため二重に防ぐ）
 */
export function middleware(req: NextRequest) {
  const m = req.method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return NextResponse.next();
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin) {
    let ok = false;
    try { ok = new URL(origin).host === host; } catch { ok = false; }
    if (!ok) return NextResponse.json({ error: "bad_origin" }, { status: 403 });
  } else {
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return NextResponse.json({ error: "bad_origin" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
