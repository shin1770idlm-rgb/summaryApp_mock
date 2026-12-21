import { MonthData, State, ensureMonth, emptyMonth } from "@/lib/logic";
import { redis } from "./redis";
import { dataBase } from "./stores";

/** 日計表の保存と同じ「版が変わっていなければ書く」処理（state の API と同じ仕組み） */
const CAS = `
local rev = tonumber(redis.call('GET', KEYS[2]) or '0')
if rev ~= tonumber(ARGV[1]) then return {0, rev} end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], rev + 1)
return {1, rev + 1}
`;

export class EditError extends Error {
  constructor(public code: string) { super(code); }
}

/**
 * 店舗の1か月分のデータを、サーバー側で書き換えて保存する（経理管理画面から使う）。
 * 日計表を開いている人と同時に保存しても上書きしないよう、版を確かめて書き、ずれていたら読み直してやり直す。
 * 開いている日計表には、次の確認（1分ごと、または画面に戻ったとき）で反映される
 */
export async function editMonth<T>(storeId: string, month: string, fn: (m: MonthData) => T): Promise<T> {
  const P = dataBase(storeId), unit = "month:" + month;
  for (let i = 0; i < 5; i++) {
    const [raw, revRaw] = await Promise.all([redis(["GET", P + "d:" + unit]) as Promise<string | null>, redis(["GET", P + "r:" + unit]) as Promise<string | null>]);
    const S = { data: { [month]: raw ? (JSON.parse(raw) as MonthData) : emptyMonth() } } as unknown as State;
    ensureMonth(S, month);
    const m = S.data[month];
    const out = fn(m); // EditError を投げると中止
    const [ok] = (await redis(["EVAL", CAS, 2, P + "d:" + unit, P + "r:" + unit, Number(revRaw ?? 0), JSON.stringify(m)])) as [number, number];
    if (ok === 1) {
      await redis(["SADD", P + "months", month]);
      return out;
    }
  }
  throw new EditError("busy");
}

/**
 * 店舗の設定（d:settings）を、サーバー側で書き換えて保存する（本部のアルバイト給与画面の時給の変更から使う）。
 * editMonth と同じく、版を確かめて書き、ずれていたら読み直してやり直す
 */
export async function editSettings<T>(storeId: string, fn: (s: State) => T): Promise<T> {
  const P = dataBase(storeId), unit = "settings";
  for (let i = 0; i < 5; i++) {
    const [raw, revRaw] = await Promise.all([redis(["GET", P + "d:" + unit]) as Promise<string | null>, redis(["GET", P + "r:" + unit]) as Promise<string | null>]);
    if (!raw) throw new EditError("not_found");
    const s = JSON.parse(raw) as State;
    s.parts = s.parts ?? [];
    const out = fn(s); // EditError を投げると中止
    const [ok] = (await redis(["EVAL", CAS, 2, P + "d:" + unit, P + "r:" + unit, Number(revRaw ?? 0), JSON.stringify(s)])) as [number, number];
    if (ok === 1) return out;
  }
  throw new EditError("busy");
}
