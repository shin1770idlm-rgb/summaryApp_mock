import { members } from "@/lib/shift";
import { State, initialState } from "@/lib/logic";
import { redis } from "./redis";

/**
 * シフト希望の提出で使う、店舗のスタッフの確認。
 * （シフト希望の暗証番号の機能は削除した。以前の暗証番号は「店舗のデータの接頭辞 + pins」に残っていても使わない）
 */
/** 店舗のスタッフ（社員・アルバイト）のキーの一覧 */
export async function memberKeys(P: string): Promise<Set<string>> {
  const set = (await redis(["GET", P + "d:settings"])) as string | null;
  const S = { ...initialState(), ...(set ? JSON.parse(set) : {}), data: {} } as State;
  return new Set(members(S).map((m) => m.key));
}
