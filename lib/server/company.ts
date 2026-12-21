import { Company, DEFAULT_COMPANY, EmpRef, Ext } from "@/lib/company";
import { type PayEdit, isCommute, payAllowOf } from "@/lib/employees";
import { readAllowanceTypes, readEmployees } from "./employees";
import { readEdits } from "./payroll";
import { redis } from "./redis";
import { P } from "./stores";

/** 会社設定（全店舗で共通）。本部だけが変更できる */
export const COMPANY = P + "company";

export async function readCompany(): Promise<Company> {
  const raw = (await redis(["GET", COMPANY])) as string | null;
  return { ...DEFAULT_COMPANY, ...(raw ? (JSON.parse(raw) as Partial<Company>) : {}) };
}

/**
 * 店舗の画面に渡す、会社設定と社員の一覧。
 * withPay=false（スタッフ）のときは、給与・会社設定（残業時給など）を含めない。住所・年齢・性別は誰にも渡さない
 */
export async function readExt(withPay: boolean, months: string[] = []): Promise<Ext> {
  const [company, emps, types, edits] = await Promise.all([
    withPay ? readCompany() : Promise.resolve(null), readEmployees(),
    withPay ? readAllowanceTypes() : Promise.resolve([]),
    // その月だけ手当を変えた社員（社員給与ページの給与計算の「✎ 編集」）。渡された月だけ読む
    withPay ? Promise.all(months.map((m) => readEdits(m).catch(() => ({})))) : Promise.resolve([]),
  ]);
  /** 手当の月額（交通費は除く。社員給与ページの「手当」と同じ） */
  const sumAllow = (L: { name: string; amount: number }[]) => L.filter((a) => !isCommute(a.name)).reduce((q, a) => q + a.amount, 0);
  const employees: EmpRef[] = emps.map((e) => {
    if (!withPay) return { id: e.id, name: e.name };
    const allowM: Record<string, number> = {};
    months.forEach((m, i) => { const ed = (edits as Record<string, PayEdit>[])[i]?.[e.id]; if (ed?.allow) allowM[m] = sumAllow(ed.allow); });
    return { id: e.id, name: e.name, base: e.base, allow: sumAllow(payAllowOf(e, types)), ...(Object.keys(allowM).length ? { allowM } : {}), position: e.position };
  });
  return { company, employees };
}
