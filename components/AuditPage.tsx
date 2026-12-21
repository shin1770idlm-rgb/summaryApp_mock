"use client";
import { useEffect, useMemo, useState } from "react";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

type Entry = { at: string; who: string; action: string; detail?: string; ip: string };

/** 操作ログ（本部のみ）：ログイン・個人情報の閲覧・パスワードや設定の変更・出力などの記録 */
export default function AuditPage() {
  const [phase, setPhase] = useState<"loading" | "login" | "error" | "ready">("loading");
  const [list, setList] = useState<Entry[]>([]);
  const [q, setQ] = useState("");
  useEffect(() => {
    fetch("/api/admin/audit", { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.status === 401) { setPhase("login"); return; } if (!r.ok) { setPhase("error"); return; } setList(((await r.json()) as { entries: Entry[] }).entries); setPhase("ready"); })
      .catch(() => setPhase("error"));
  }, []);
  const view = useMemo(() => { const k = q.trim(); return k ? list.filter((e) => `${e.who} ${e.action} ${e.detail ?? ""}`.includes(k)) : list; }, [list, q]);
  const head = <div className="top"><h1>操作ログ</h1><a className="btnlink" href="/">← 本部（全体管理）へ</a></div>;
  if (phase === "login") return <main><h1>操作ログ</h1><p className="sub">このページは本部だけが使えます。本部（全体管理）でログインしてください。</p><p><a className="btnlink primary" href="/">本部のログインへ</a></p></main>;
  if (phase === "error") return <main>{head}<p className="warn big">読み込めませんでした。</p></main>;
  if (phase === "loading") return <main>{head}<Loading /></main>;
  return (
    <main className="wide">
      {head}
      <section>
        <div className="acc-bar"><label className="inline">絞り込み<input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="担当者名・操作・店舗ID" /></label><span className="sub">{view.length}件（新しい順・最大500件を表示）</span></div>
        <div className="wrap">
          <table className="atable auditt">
            <thead><tr><th>日時</th><th>だれが</th><th>操作</th><th className="acc-vn">内容</th><th>接続元</th></tr></thead>
            <tbody>{view.map((e, i) => (
              <tr key={i} className={/失敗/.test(e.action) ? "bad" : ""}>
                <td>{new Date(e.at).toLocaleString("ja-JP")}</td><td>{e.who}</td><td>{e.action}</td><td className="acc-vn">{e.detail ?? ""}</td><td className="mute">{e.ip}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <Note>ログイン（失敗も含む）、社員給与の閲覧・変更、パスワードの変更、店舗の追加・変更・削除、会社設定・手当の変更、税理士提出シート・棚卸表・CSVの出力、年間一覧・目標設定・送金一覧の閲覧（同じ人・同じ画面は30分に1回）を記録します（最新5000件まで保存）。接続元は IP アドレスをハッシュにした値で、同じ値なら同じ接続元です。本部の担当者名は、ログインのときに入力した名前です。</Note>
      </section>
    </main>
  );
}
