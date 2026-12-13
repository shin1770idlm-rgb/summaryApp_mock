/**
 * 登録するときの「似た名前」の確認（日計表の取引先登録と同じ判定 similar を使う）。
 * 全角・半角、カタカナ・ひらがな、空白・記号、「株式会社」などの違いを無視して同じとみなし、
 * 片方がもう片方を含む・1〜2文字だけ違う名前も「似た名前」として知らせる（登録を止めはしない）
 */
import { similar } from "./logic";

/** 似た名前の候補。label は画面に出す文字（「名前（補足）」など）。同じ名前のものを先に並べる */
export function findSimilar<T>(name: string, items: T[], nameOf: (t: T) => string, labelOf: (t: T) => string = nameOf): string[] {
  const n = name.trim();
  if (!n) return [];
  const key = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  return items.filter((t) => similar(nameOf(t), n))
    .sort((a, b) => Number(key(nameOf(b)) === key(n)) - Number(key(nameOf(a)) === key(n)))
    .map(labelOf);
}
