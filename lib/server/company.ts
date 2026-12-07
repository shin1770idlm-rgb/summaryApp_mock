import { Company, DEFAULT_COMPANY, EmpRef, Ext } from "@/lib/company";
import { readEmployees } from "./employees";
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
export async function readExt(withPay: boolean): Promise<Ext> {
  const [company, emps] = await Promise.all([withPay ? readCompany() : Promise.resolve(null), readEmployees()]);
  const employees: EmpRef[] = emps.map((e) => (withPay ? { id: e.id, name: e.name, base: e.base, position: e.position } : { id: e.id, name: e.name }));
  return { company, employees };
}
