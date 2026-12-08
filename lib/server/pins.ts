import { members } from "@/lib/shift";
import { State, initialState } from "@/lib/logic";
import { redis } from "./redis";

/**
 * シフト希望の暗証番号（スタッフごと）。店長・本部が設定し、スタッフは提出のときに入力する。
 * 保存はソルト付きの scrypt（lib/server/password.ts）。キーは「店舗のデータの接頭辞 + pins」のハッシュ（スタッフのキー → ハッシュ）
 */
export const pinKey = (P: string) => P + "pins";
export const PIN_RE = /^\d{4,8}$/;
/** 店舗のスタッフ（社員・アルバイト）のキーの一覧 */
export async function memberKeys(P: string): Promise<Set<string>> {
  const set = (await redis(["GET", P + "d:settings"])) as string | null;
  const S = { ...initialState(), ...(set ? JSON.parse(set) : {}), data: {} } as State;
  return new Set(members(S).map((m) => m.key));
}
