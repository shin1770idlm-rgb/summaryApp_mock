/** スマートフォンのホーム画面に置いたとき（アプリのように開く）の設定。本部と店舗で、開く最初のページを変える */
export function manifestOf(o: { name: string; short: string; start: string; scope: string }) {
  return {
    name: o.name, short_name: o.short, start_url: o.start, scope: o.scope, display: "standalone", orientation: "any",
    background_color: "#f4f6f8", theme_color: "#1f4fa3", lang: "ja",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
export const manifestResponse = (m: object) => new Response(JSON.stringify(m), { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
