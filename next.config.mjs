/** @type {import('next').NextConfig} */
const dev = process.env.NODE_ENV !== "production";

/**
 * ブラウザ向けの安全設定（セキュリティヘッダー）。
 * - CSP は middleware.ts で、アクセスごとの nonce 付きで付ける（ここでは付けない）
 * - X-Frame-Options：ほかのサイトの中に埋め込ませない（クリックジャッキング対策。CSP の frame-ancestors と二重）
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true }, // ESLintの設定を置いていないため、ビルド時のlintは行わない
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
