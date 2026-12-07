"use client";
import { useMemo } from "react";
import { applyExt } from "@/lib/company";
import { FL, flCompare } from "@/lib/fl";
import { calc, pct, yen } from "@/lib/logic";
import { useStore } from "@/lib/useStore";
import { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";

const BADGE: Record<string, string> = {
  loading: "読み込み中…", saving: "保存中…", saved: "共有データに保存済み", error: "保存できませんでした（再試行します）",
  locked: "ログインが必要です", local: "この端末だけに保存",
};

/** FL確認（店長・本部のみ）：日計表のコストと請求金額のそれぞれで、FL比率を出して比べる */
export default function FLPage({ id }: { id: string }) {
  return <StoreShell id={id} title="FL確認">{({ name, role }) => <FLView id={id} name={name} role={role} />}</StoreShell>;
}

/** 比率と目標の比較（目標以下なら○、超えたら▲。色だけに頼らない） */
function Rate({ v, tg }: { v: number; tg: number }) {
  if (!Number.isFinite(v)) return <span className="mute">–</span>;
  const good = v * 100 <= tg;
  return <span className={good ? "ok" : "ng"}>{pct(v)} {good ? "○" : "▲"}</span>;
}

/** FL の1つの領域（日計表のコスト／請求金額） */
function FLCard({ title, sub, fl, tg, warn }: { title: string; sub: string; fl: FL; tg: { f: number; l: number; fl: number }; warn?: string }) {
  return (
    <section className="flcard">
      <h2>{title}</h2>
      <div className="flsub">{sub}</div>
      <div className="flbig"><span className="sl">FL比率</span><span className="sv"><Rate v={fl.flRate} tg={tg.fl} /></span><span className="ss">目標 {tg.fl}% ／ FLコスト {yen(fl.FL)}円</span></div>
      <div className="flrow">
        <div><span className="sl">F（食材・飲料の原価）</span><span className="sv"><Rate v={fl.fRate} tg={tg.f} /></span><span className="ss">{yen(fl.F)}円 ／ 目標 {tg.f}%</span></div>
        <div><span className="sl">L（人件費）</span><span className="sv"><Rate v={fl.lRate} tg={tg.l} /></span><span className="ss">{yen(fl.L)}円 ／ 目標 {tg.l}%</span></div>
      </div>
      <div className="ss">売上（税抜）{yen(fl.sales)}円</div>
      {warn && <div className="warn flwarn">{warn}</div>}
    </section>
  );
}

function FLView({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S: raw, update, status, ext } = useStore(id, role);
  const S = useMemo(() => applyExt(raw, ext), [raw, ext]); // 会社設定と社員給与ページの給与で人件費を出す
  const c = useMemo(() => calc(S), [S]);
  const r = useMemo(() => flCompare(S, c), [S, c]);
  const [y, mo] = S.month.split("-").map(Number);

  if (!canManage(role)) {
    return <main><StoreNav id={id} role={role} current="fl" /><h1>{name} FL確認</h1><p className="sub">FL確認（人件費を含む）は、店長と本部だけが見られます。</p></main>;
  }
  if (status === "loading" || status === "locked") {
    return (
      <main>
        <h1>{name} FL確認</h1>
        <p className="sub">{status === "locked" ? "ログインの有効期限が切れたか、ログインしていません。" : "読み込み中…"}</p>
        {status === "locked" && <p><a className="btnlink" href={`/stores/${id}`}>店舗ページでログインする</a></p>}
      </main>
    );
  }
  const d = r.daily, v = r.invoice, tg = r.target;
  const diff = (a: number, b: number) => { const x = b - a; return x === 0 ? <span className="mute">0円</span> : <span className={x > 0 ? "ng" : "ok"}>{x > 0 ? "+" : "−"}{yen(Math.abs(x))}円</span>; };
  const rateDiff = (a: number, b: number) => (Number.isFinite(a) && Number.isFinite(b) ? `${b - a >= 0 ? "+" : "−"}${(Math.abs(b - a) * 100).toFixed(1)}pt` : "–");
  return (
    <main className="wide fl">
      <AlertBar />
      <StoreNav id={id} role={role} current="fl" />
      <div className="top">
        <h1>{name} FL確認　{y}年{mo}月</h1>
        <div className="topbtns">
          <span className={"sync sync-" + status}>{BADGE[status]}</span>
          <label className="topmonth">対象月<input type="month" value={S.month} onChange={(e) => e.target.value && update((x) => { x.month = e.target.value; })} /></label>
        </div>
      </div>

      <div className="flgrid">
        <FLCard title="日計表のコストで算出" sub="日計表に入力された食材・飲料の仕入れ（現金・掛け払い）と、日計表の人件費" fl={d} tg={tg} />
        <FLCard title="請求金額の合計で算出" sub="掛け払いの食材・飲料は経理が入力した請求書の金額（請求なしは0円）。現金の仕入れと人件費は日計表の金額" fl={v} tg={tg}
          warn={r.pending ? `請求書がまだ入力されていない取引先が ${r.pending}件あります。その分は日計表の金額で仮に計算しています（経理の入力が済むと確定します）。` : undefined} />
      </div>

      <section>
        <h2>内訳の比較</h2>
        <div className="wrap">
          <table className="atable fltable">
            <thead><tr><th>項目</th><th>日計表のコスト</th><th>請求金額</th><th>差（請求金額 − 日計表）</th><th>請求金額側の根拠</th></tr></thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.key}>
                  <td className="acc-vn">{l.label}</td><td className="num">{yen(l.daily)}円</td><td className="num">{yen(l.invoice)}円</td><td className="num">{diff(l.daily, l.invoice)}</td>
                  <td className="src">{l.source}{l.pending ? <span className="tag ng">未入力 {l.pending}件（仮）</span> : null}</td>
                </tr>
              ))}
              <tr className="fltot"><td className="acc-vn">F 合計</td><td className="num">{yen(d.F)}円</td><td className="num">{yen(v.F)}円</td><td className="num">{diff(d.F, v.F)}</td><td /></tr>
              <tr className="fltot"><td className="acc-vn">L 合計</td><td className="num">{yen(d.L)}円</td><td className="num">{yen(v.L)}円</td><td className="num">{diff(d.L, v.L)}</td><td /></tr>
              <tr className="fltot"><td className="acc-vn">FL 合計</td><td className="num">{yen(d.FL)}円</td><td className="num">{yen(v.FL)}円</td><td className="num">{diff(d.FL, v.FL)}</td><td /></tr>
              <tr><td className="acc-vn">F比率</td><td className="num">{pct(d.fRate)}</td><td className="num">{pct(v.fRate)}</td><td className="num">{rateDiff(d.fRate, v.fRate)}</td><td>目標 {tg.f}%</td></tr>
              <tr><td className="acc-vn">L比率</td><td className="num">{pct(d.lRate)}</td><td className="num">{pct(v.lRate)}</td><td className="num">{rateDiff(d.lRate, v.lRate)}</td><td>目標 {tg.l}%</td></tr>
              <tr className="fltot"><td className="acc-vn">FL比率</td><td className="num">{pct(d.flRate)}</td><td className="num">{pct(v.flRate)}</td><td className="num">{rateDiff(d.flRate, v.flRate)}</td><td>目標 {tg.fl}%（飲食原価率＋人件費率の目標）</td></tr>
            </tbody>
          </table>
        </div>
        <p className="note">売上は日計表の実績売上（税抜）です。仕入れ・請求金額は、日計表と同じく入力した金額のまま計算します（請求書の金額は、日計表の仕入れと同じ基準で入力してください）。
          日計表のコストは入力済みの日までの合計、請求金額は月の請求書の金額のため、月の途中では差が出ます。月末・請求書の入力後に比べてください。目標は日計表の「月の設定」の飲食原価率・人件費率の目標です。</p>
      </section>
    </main>
  );
}
