import { Company, DEFAULT_COMPANY, EmpRef, Ext } from "@/lib/company";
import { type PayEdit, isCommute, payAllowOf } from "@/lib/employees";
import { ALLOW_TYPES, EMP, allowTypesFrom, employeesFrom } from "./employees";
import { editKey, editsFrom } from "./payroll";
import { pipeline, redis } from "./redis";
import { P } from "./stores";

/** 会社設定（全店舗で共通）。本部だけが変更できる */
export const COMPANY = P + "company";

export async function readCompany(): Promise<Company> {
  const raw = (await redis(["GET", COMPANY])) as string | null;
  return { ...DEFAULT_COMPANY, ...(raw ? (JSON.parse(raw) as Partial<Company>) : {}) };
}

/** 会社設定・社員・手当の種類・月ごとの手当の変更を読むコマンド（ほかの読み込みと同じ pipeline に入れて、1回の通信で読める） */
export const extCmds = (withPay: boolean, months: string[] = []): (string | number)[][] =>
  withPay ? [["GET", COMPANY], ["HGETALL", EMP], ["GET", ALLOW_TYPES], ...months.map((m) => ["HGETALL", editKey(m)])] : [["HGETALL", EMP]];
/** extCmds の結果から、店舗の画面に渡す形にする */
export function extFrom(withPay: boolean, months: string[], res: unknown[]): Ext {
  const raw = res[0] as string | null;
  const company: Company | null = withPay ? { ...DEFAULT_COMPANY, ...(raw ? (JSON.parse(raw) as Partial<Company>) : {}) } : null;
  const emps = employeesFrom(withPay ? res[1] : res[0]);
  const types = withPay ? allowTypesFrom(res[2]) : [];
  const edits = withPay ? months.map((_, i) => { try { return editsFrom(res[3 + i]); } catch { return {}; } }) : [];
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
/**
 * 店舗の画面に渡す、会社設定と社員の一覧（1回の通信で読む）。
 * withPay=false（スタッフ）のときは、給与・会社設定（残業時給など）を含めない。住所・年齢・性別は誰にも渡さない
 */
export async function readExt(withPay: boolean, months: string[] = []): Promise<Ext> {
  return extFrom(withPay, months, await pipeline(extCmds(withPay, months)));
}
