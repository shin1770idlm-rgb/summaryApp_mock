import { NextResponse, type NextRequest } from "next/server";

/**
 * 1) CSRF 対策（/api）：データを変える通信（POST・PUT・PATCH・DELETE）は、このサイトの画面から送られたものだけを受け付ける。
 *    ブラウザが付ける Origin（なければ Sec-Fetch-Site）を確かめ、ほかのサイトからの送信は 403 にする。
 *    （ログインの Cookie は SameSite=Strict なので、ほかのサイトからの送信には付かないが、念のため二重に防ぐ）
 * 2) CSP（画面）：アクセスのたびに使い捨ての番号（nonce）を作り、その番号が付いたスクリプトだけを動かす。
 *    'unsafe-inline' を使わないので、万一画面に不正なスクリプトが紛れ込んでも動かない（XSS の被害を防ぐ）。
 *    Next.js は、リクエストの CSP から nonce を読み取り、自分のスクリプトに付けてくれる（画面は毎回サーバーで作る）。
 *    スタイルは、画面の部品が style 属性を使うため 'unsafe-inline' のまま（スクリプトより危険が小さい）。
 *    うまく動かないときの非常用：環境変数 CSP_MODE=relaxed で、以前の設定（script-src 'unsafe-inline'）に戻せる
 */
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/api/")) return csrf(req);
  return withCsp(req);
}

function csrf(req: NextRequest) {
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

function withCsp(req: NextRequest) {
  const dev = process.env.NODE_ENV !== "production";
  const relaxed = process.env.CSP_MODE === "relaxed";
  const nonce = btoa(crypto.randomUUID());
  const script = relaxed
    ? `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`;
  const csp = [
    "default-src 'self'",
    script,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp); // Next.js がここから nonce を読む
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: [
    "/api/:path*",
    // 画面（静的ファイル・画像・先読みは除く）
    { source: "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt)$).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] },
  ],
};
