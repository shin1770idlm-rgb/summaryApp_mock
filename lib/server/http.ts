/** 返事を作る（Set-Cookie など、ヘッダーも付けられる） */
export function json(body: unknown, status = 200, cookies: string[] = []) {
  const h = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  cookies.forEach((c) => h.append("Set-Cookie", c));
  return new Response(JSON.stringify(body), { status, headers: h });
}
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try { const b = await req.json(); return b && typeof b === "object" ? (b as Record<string, unknown>) : null; } catch { return null; }
}
