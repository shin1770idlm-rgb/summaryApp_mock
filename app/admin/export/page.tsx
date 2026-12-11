import { redirect } from "next/navigation";

/** データ出力は本部（全体管理）画面のタブに移動した。古いURLはそちらへ転送する */
export default function Page() {
  redirect("/?tab=export");
}
