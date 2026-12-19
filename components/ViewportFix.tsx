"use client";
import { useEffect } from "react";

// iPhone・iPad の Safari は、文字が 16px より小さい入力欄をタップすると画面を自動で拡大し、
// そのまま戻らない（ログインのパスワード欄をタップした後、画面が少し拡大されたままになる）。
// iPhone・iPad のときだけ viewport に maximum-scale=1 を足して、この自動拡大を止める。
// iOS 10 以降は maximum-scale を付けても、指で広げる拡大はそのまま使える。
// Android は入力欄で自動拡大しないうえ、maximum-scale=1 を付けると指で拡大できなくなるので付けない。
export function isIOS(ua: string, platform: string, touchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return platform === "MacIntel" && touchPoints > 1; // iPadOS（パソコン用の表示で開いている場合）
}

export function withMaxScale(content: string): string {
  if (/maximum-scale/i.test(content)) return content.replace(/maximum-scale\s*=\s*[\d.]+/i, "maximum-scale=1");
  return content.trim() ? `${content}, maximum-scale=1` : "width=device-width, initial-scale=1, maximum-scale=1";
}

export default function ViewportFix() {
  useEffect(() => {
    if (!isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints || 0)) return;
    let m = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!m) { m = document.createElement("meta"); m.name = "viewport"; document.head.appendChild(m); }
    const next = withMaxScale(m.content || "");
    if (next !== m.content) m.content = next;
  }, []);
  return null;
}
