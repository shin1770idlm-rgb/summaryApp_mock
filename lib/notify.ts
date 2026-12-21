import { toast, type ToastKind } from "./toast";

/**
 * 画面に短い知らせを出す（トースト）。注意（「〜できません」「〜してください」など）は赤い印、それ以外は緑の ✓。
 * window.alert は埋め込み環境で止められることがあるため使わない
 */
export function notify(msg: string, kind?: ToastKind) {
  toast(msg, kind ?? (/できません|ください|ありません|失敗|エラー|違います|足りません/.test(msg) ? "error" : "ok"));
}
