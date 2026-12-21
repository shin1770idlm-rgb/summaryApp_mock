/** 返事を作る（Set-Cookie など、ヘッダーも付けられる） */
export function json(body: unknown, status = 200, cookies: string[] = []) {
  const h = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  cookies.forEach((c) => h.append("Set-Cookie", c));
  return new Response(JSON.stringify(body), { status, headers: h });
}
/** 受け取る JSON の大きさの上限（大きすぎる送信でサーバーを重くさせない。日計表の保存は別の上限） */
const MAX_JSON = 1_000_000;
/** JSON の本文を読む（大きすぎる・JSON でない・オブジェクトでないときは null） */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > MAX_JSON) return null;
    const t = await req.text();
    if (t.length > MAX_JSON) return null;
    const b = JSON.parse(t);
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch { return null; }
}
