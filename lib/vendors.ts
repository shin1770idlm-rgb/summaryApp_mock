/**
 * 業者一覧（本部・会社共通）：業者名・担当者・電話番号・備考。画面とサーバーで共通の定義と入力の確認。
 */
/** auto：日計表に入力があって自動で追加した取引先（src：どの店舗・月・分類から。done：経理担当者が情報を入れて保存した） */
export type VendorAuto = { src: string; at: number; done?: boolean };
/**
 * 取引先の情報。name 取引先名・contact 担当者・phone 電話番号（代表）・contactPhone 担当者電話番号・email メール・
 * payMethod 支払い方法・closeDay 締め日・payDay 支払日・bankName 銀行名・bankBranch 支店名・acctType 口座種別・acctNo 口座番号・acctHolder 口座名義（カナ）・
 * feeBy 振込手数料の負担・invoiceNo 適格請求書発行事業者の登録番号（T＋13桁）・note 備考。
 * 前からある取引先には新しい項目がないので、読むときに空欄でそろえる（normVendor）
 */
export type VendorFields = {
  name: string; contact: string; phone: string; contactPhone: string; email: string;
  payMethod: string; closeDay: string; payDay: string;
  bankName: string; bankBranch: string; acctType: string; acctNo: string; acctHolder: string; feeBy: string;
  invoiceNo: string; note: string;
};
export type VendorRec = VendorFields & { id: string; createdAt: number; updatedAt: number; auto?: VendorAuto };
export const VENDOR_FIELDS: (keyof VendorFields)[] = ["name", "contact", "phone", "contactPhone", "email", "payMethod", "closeDay", "payDay", "bankName", "bankBranch", "acctType", "acctNo", "acctHolder", "feeBy", "invoiceNo", "note"];
export const EMPTY_VENDOR: VendorFields = Object.fromEntries(VENDOR_FIELDS.map((k) => [k, ""])) as VendorFields;
/** 前の形（取引先名・担当者・電話番号・備考だけ）の取引先も、全部の項目がある形にそろえる */
export const normVendor = (v: Partial<VendorRec> & { id: string; name: string }): VendorRec =>
  ({ ...EMPTY_VENDOR, createdAt: 0, updatedAt: 0, ...v, ...Object.fromEntries(VENDOR_FIELDS.map((k) => [k, typeof v[k] === "string" ? v[k] : ""])) }) as VendorRec;

/** 支払い方法の選択肢（経理管理の支払い方法と同じ並び＋現金・その他） */
export const VENDOR_PAY = ["振り込み", "引き落とし", "クレジットカード", "現金", "その他"] as const;
export const ACCT_TYPES = ["普通", "当座", "貯蓄"] as const;
export const FEE_BY = ["当方負担", "先方負担"] as const;
/** 締め日・支払日の入力候補（自由に入力もできる） */
export const CLOSE_DAYS = ["月末", "5日", "10日", "15日", "20日", "25日", "都度"];
export const PAY_DAYS = ["翌月末", "翌月5日", "翌月10日", "翌月15日", "翌月20日", "翌月25日", "当月末", "翌々月末", "都度"];
/** 自動で追加して、まだ経理担当者が情報を入れていない取引先 */
export const vendorPending = (v: Pick<VendorRec, "auto">) => !!v.auto && !v.auto.done;
/** 足りない情報（担当者・電話番号） */
export const vendorMissing = (v: Partial<VendorFields>) => {
  const e = (k: keyof VendorFields) => !(v[k] ?? "").trim();
  // 現金・クレジットカード払いの取引先は、締め日・支払日はいらない
  const noTerm = v.payMethod === "現金" || v.payMethod === "クレジットカード";
  return [e("contact") && "担当者", e("phone") && e("contactPhone") && "電話番号", e("payMethod") && "支払い方法", !noTerm && e("closeDay") && "締め日", !noTerm && e("payDay") && "支払日",
    v.payMethod === "振り込み" && (e("bankName") || e("acctNo") || e("acctHolder")) && "振込先"].filter(Boolean) as string[];
};
/** 振込先を1行で（銀行名 支店名 種別 口座番号 名義） */
export const bankLine = (v: Partial<VendorFields>) => [v.bankName, v.bankBranch, v.acctType, v.acctNo, v.acctHolder].filter((x) => x && x.trim()).join(" ");
export type VendorInput = VendorFields;
export const VENDOR_MAX = 1000;
export const VENDOR_LIMITS: Record<keyof VendorFields, number> = {
  name: 60, contact: 40, phone: 30, contactPhone: 30, email: 120, payMethod: 20, closeDay: 30, payDay: 30,
  bankName: 40, bankBranch: 40, acctType: 10, acctNo: 12, acctHolder: 60, feeBy: 10, invoiceNo: 20, note: 500,
};

/** 比べるための業者名（全角半角・大文字小文字・空白・「株式会社」などの違いを無視） */
export const vendorKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)/g, "").replace(/[\s　・･]/g, "");

/** 電話番号を整える（全角→半角、ハイフンのような記号は「-」にそろえる）。使える文字：数字・+・-・()・空白 */
export function normPhone(s: string) {
  return s.normalize("NFKC").replace(/[‐‑‒–—―ー−]/g, "-").replace(/\s+/g, " ").trim();
}
export const phoneOk = (s: string) => !s || (/^[0-9+\-() ]+$/.test(s) && (s.match(/\d/g)?.length ?? 0) >= 4 && (s.match(/\d/g)?.length ?? 0) <= 15);
/** 電話をかけるリンク用（数字と + だけ） */
export const telHref = (s: string) => "tel:" + s.replace(/[^0-9+]/g, "");

export function checkVendor(b: Record<string, unknown> | null): { ok: true; value: VendorInput } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const str = (k: keyof VendorFields) => {
    const v = typeof b?.[k] === "string" ? (b[k] as string).replace(k === "note" ? /[\u0000-\u0009\u000b-\u001f]/g : /[\u0000-\u001f]/g, " ").trim() : "";
    if (v.length > VENDOR_LIMITS[k]) e[k] = `${VENDOR_LIMITS[k]}文字までにしてください。`;
    return v;
  };
  const oneOf = (k: keyof VendorFields, L: readonly string[], label: string) => { const v = str(k); if (v && !L.includes(v)) e[k] = `${label}は選択肢から選んでください。`; return v; };
  const name = str("name"), contact = str("contact"), note = str("note");
  const phone = normPhone(str("phone")), contactPhone = normPhone(str("contactPhone"));
  const email = str("email").normalize("NFKC");
  const payMethod = oneOf("payMethod", VENDOR_PAY, "支払い方法"), acctType = oneOf("acctType", ACCT_TYPES, "口座種別"), feeBy = oneOf("feeBy", FEE_BY, "振込手数料");
  const closeDay = str("closeDay"), payDay = str("payDay"), bankName = str("bankName"), bankBranch = str("bankBranch");
  const acctNo = str("acctNo").normalize("NFKC").replace(/[\s-]/g, ""), acctHolder = str("acctHolder").normalize("NFKC");
  const invoiceNo = str("invoiceNo").normalize("NFKC").toUpperCase().replace(/[\s-]/g, "");
  if (!name) e.name = "取引先名を入力してください。";
  if (!e.phone && !phoneOk(phone)) e.phone = "電話番号は数字・ハイフン・＋・かっこで入力してください（数字4〜15桁）。";
  if (!e.contactPhone && !phoneOk(contactPhone)) e.contactPhone = "担当者電話番号は数字・ハイフン・＋・かっこで入力してください（数字4〜15桁）。";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = "メールアドレスの形を確かめてください。";
  if (acctNo && !/^\d{1,8}$/.test(acctNo)) e.acctNo = "口座番号は数字8桁までで入力してください。";
  if (invoiceNo && !/^T\d{13}$/.test(invoiceNo)) e.invoiceNo = "登録番号は「T」と数字13桁で入力してください（例：T1234567890123）。";
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: { name, contact, phone, contactPhone, email, payMethod, closeDay, payDay, bankName, bankBranch, acctType, acctNo, acctHolder, feeBy, invoiceNo, note } };
}

/**
 * 食材管理で使っているのに、業者一覧（取引先一覧）にない業者名（使用中の食材だけ）。n はその業者の品目数。
 * 本部ダッシュボードの「要対応」に出し、業者一覧に登録すると消える
 */
export function unregisteredVendors(ings: { vendor: string; active: boolean }[], vendors: { name: string }[]): { name: string; n: number }[] {
  const have = new Set(vendors.map((v) => vendorKey(v.name)));
  const m = new Map<string, { name: string; n: number }>();
  for (const g of ings) {
    const name = g.vendor.trim();
    if (!g.active || !name || have.has(vendorKey(name))) continue;
    const k = vendorKey(name), cur = m.get(k);
    if (cur) cur.n++; else m.set(k, { name, n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "ja"));
}

/**
 * 日計表での使われ方（取引先一覧の「日計表」の詳細）。店舗・経費の項目ごとに1行。
 * pm：支払い方法（日計表で選んだもの）・cls：取引先の分類・last：登録がある一番新しい月・amounts：months の各月の金額（その月に登録がなければ null）
 */
export type VendorUse = { store: string; storeName: string; cat: string; catName: string; pm: string; cls: string; last: string; amounts: (number | null)[] };
export type VendorUsage = { months: string[]; byKey: Record<string, VendorUse[]> };
