import { pipeline, redis } from "./redis";
import { P, dataBase, listStores } from "./stores";

/**
 * 使わなくなったデータの片付け（1回だけ）。本部のログインのときに裏で実行する。
 * - シフト希望の暗証番号（店舗ごとの "pins"）：機能を削除したため消す
 */
const DONE = P + "cleanup:pins:v1";
export async function cleanupOnce(): Promise<void> {
  try {
    if (await redis(["GET", DONE])) return; // もう片付けた
    const stores = await listStores();
    if (stores.length) await pipeline(stores.map((s) => ["DEL", dataBase(s.id) + "pins"]));
    await redis(["SET", DONE, new Date().toISOString()]);
  } catch { /* 片付けられなくても、ログインは続ける（次のログインでもう一度試す） */ }
}
