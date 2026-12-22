"use client";
import { type ReactNode, useEffect, useState } from "react";
import { pct, yen } from "@/lib/logic";
import type { StoreKpi } from "@/lib/ops";
import { HQ_PERIODS, HQ_PERIOD_LABEL, type HqItem } from "@/lib/todo";
import IngMissingPanel from "./IngMissingPanel";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";
import { readCache, writeCache } from "@/lib/cachedJson";

type Row = StoreKpi & { id: string; name: string; hasData: boolean };
const thisMonth = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; };
const ratio = (a: number, b: number) => (b > 0 ? a / b : NaN);
/** 目標より良い／悪いを、色だけでなく記号でも示す */
function Judge({ v, tg, lowerIsBetter = true }: { v: number; tg: number; lowerIsBetter?: boolean }) {
  if (!Number.isFinite(v) || !tg) return <>{pct(v)}</>;
  const good = lowerIsBetter ? v * 100 <= tg : v * 100 >= tg;
  return <span className={good ? "ok" : "ng"}>{pct(v)} {good ? "○" : "▲"}</span>;
}

/** 店舗ごとの日別売上の小さな折れ線（入力済みの日まで）。ホバーで日と金額を出す */
function Spark({ daily, last }: { daily: number[]; last: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 140, H = 34, n = daily.length;
  const L = daily.slice(0, Math.max(last, 0));
  const max = Math.max(1, ...daily);
  if (!L.length) return <span className="mute">–</span>;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * (W - 4) + 2 : W / 2);
  const y = (v: number) => H - 3 - (v / max) * (H - 6);
  const d = L.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <span className="spark" onMouseLeave={() => setHover(null)}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="日別売上の推移"
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - 2) / (W - 4)) * (n - 1)); setHover(i >= 0 && i < L.length ? i : null); }}>
        <path d={d} fill="none" stroke="var(--acc)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <><line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--line)" /><circle cx={x(hover)} cy={y(L[hover])} r={4} fill="var(--acc)" stroke="var(--card)" strokeWidth={2} /></>}
      </svg>
      {hover !== null && <span className="tip">{hover + 1}日　{yen(L[hover])}円</span>}
    </span>
  );
}

/** 本部ダッシュボード：全店舗の当月の数値を並べて比べる */
export default function Dashboard({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [month, setMonth] = useState(thisMonth);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setErr("");
    // 前回の内容があれば先に出し、最新の内容が届いたら置きかえる
    const ck = `hq:dash:${month}`;
    setRows(readCache<Row[]>(ck));
    fetch(`/api/admin/dashboard?month=${month}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) { if (alive) setErr("データを読み込めませんでした。"); return; }
        const j = (await r.json()) as { stores: Row[] };
        if (alive) { setRows(j.stores); writeCache(ck, j.stores); }
      })
      .catch(() => alive && setErr("サーバーに接続できません。"));
    return () => { alive = false; };
  }, [month, onUnauthorized]);

  const R = rows ?? [];
  const tot = R.reduce((q, r) => ({
    sales: q.sales + r.sales, target: q.target + r.target, done: q.done + r.doneTarget, cust: q.cust + r.cust,
    food: q.food + r.food, labor: q.labor + r.labor, cost: q.cost + r.cost,
    stock: q.stock + (Number.isFinite(r.stockValue) ? r.stockValue : 0), counted: q.counted + (Number.isFinite(r.stockValue) ? 1 : 0),
  }), { sales: 0, target: 0, done: 0, cust: 0, food: 0, labor: 0, cost: 0, stock: 0, counted: 0 });
  const maxBar = Math.max(1, ...R.map((r) => Math.max(r.sales, r.target)));
  const [y, m] = month.split("-");

  return (
    <>
      <HqTodo onUnauthorized={onUnauthorized} />
      <IngMissingPanel onUnauthorized={onUnauthorized} />
      <div className="dash-head">
        <h2>{y}年{+m}月の全店舗</h2>
        <label className="topmonth">対象月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
      </div>
      {err && <p className="warn">{err}</p>}
      {!rows && !err && <Loading />}
      {rows && rows.length === 0 && <Empty icon="store" title="店舗がまだありません">「店舗管理」から追加してください。</Empty>}
      {rows && rows.length > 0 && <>
        <div className="kpis">
          <div className="kpi"><div className="sl">全店売上（税抜）</div><div className="sv">{yen(tot.sales)}円</div>
            <div className="ss">月間目標 {yen(tot.target)}円（{pct(ratio(tot.sales, tot.target))}）</div>
            <div className="ss">日割り目標比 {pct(ratio(tot.sales, tot.done))}</div></div>
          <div className="kpi"><div className="sl">FL比率（原価＋人件費）</div><div className="sv">{pct(ratio(tot.food + tot.labor, tot.sales))}</div>
            <div className="ss">飲食原価率 {pct(ratio(tot.food, tot.sales))}　人件費率 {pct(ratio(tot.labor, tot.sales))}</div></div>
          <div className="kpi"><div className="sl">営業利益（全店）</div><div className="sv">{yen(tot.sales - tot.cost)}円</div>
            <div className="ss">利益率 {pct(ratio(tot.sales - tot.cost, tot.sales))}　来客 {yen(tot.cust)}人</div></div>
          <div className="kpi"><div className="sl">棚卸金額（食材・飲料）</div><div className="sv">{tot.counted ? yen(tot.stock) + "円" : "未入力"}</div>
            <div className="ss">棚卸を入力した店舗 {tot.counted} ／ {R.length}</div></div>
        </div>

        <section>
          <h2>売上と月間目標</h2>
          <div className="bars" role="list">
            {R.map((r) => (
              <div key={r.id} className={"bar-row" + (hover === r.id ? " hot" : "")} role="listitem" onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}>
                <span className="bar-name">{r.name}</span>
                <span className="bar-track">
                  <span className="bar-fill" style={{ width: `${(r.sales / maxBar) * 100}%` }} />
                  {r.target > 0 && <span className="bar-target" style={{ left: `${(r.target / maxBar) * 100}%` }} title={`目標 ${yen(r.target)}円`} />}
                  {hover === r.id && <span className="tip">売上 {yen(r.sales)}円 ／ 目標 {yen(r.target)}円（{pct(ratio(r.sales, r.target))}）／ {r.last}日まで入力</span>}
                </span>
                <span className="bar-val">{pct(ratio(r.sales, r.target))}</span>
              </div>
            ))}
          </div>
          <Note>棒は当月の売上（税抜）、縦の線は月間目標。右の数字は月間目標に対する達成率です。</Note>
        </section>

        <section>
          <h2>店舗別の比較</h2>
          <div className="wrap">
            <table className="dtable">
              <thead><tr>
                <th>店舗</th><th>売上（税抜）</th><th>日割り目標比</th><th>来客</th><th>客単価</th>
                <th>飲食原価率</th><th>人件費率</th><th>FL比率</th><th>営業利益</th><th>昨年同日比</th><th>日別売上</th><th>棚卸金額</th><th>実際の原価率</th><th></th>
              </tr></thead>
              <tbody>{R.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}{!r.hasData && <div className="pk">この月のデータなし</div>}</td>
                  <td>{yen(r.sales)}円<div className="pk">{r.last ? `${r.last}日まで入力` : "未入力"}</div></td>
                  <td><Judge v={ratio(r.sales, r.doneTarget)} tg={100} lowerIsBetter={false} /></td>
                  <td>{yen(r.cust)}人</td>
                  <td>{yen(r.unit)}円</td>
                  <td><Judge v={r.foodRate} tg={r.foodT} /></td>
                  <td><Judge v={r.laborRate} tg={r.laborT} /></td>
                  <td>{pct(r.flRate)}</td>
                  <td>{yen(r.profit)}円<div className="pk">{pct(r.profitRate)}</div></td>
                  <td>{pct(ratio(r.sales, r.ly))}</td>
                  <td><Spark daily={r.daily} last={r.last} /></td>
                  <td>{Number.isFinite(r.stockValue) ? yen(r.stockValue) + "円" : <span className="mute">未入力</span>}</td>
                  <td><Judge v={r.actualRate} tg={r.foodT} /></td>
                  <td><a className="btnlink" href={`/stores/${r.id}/daily`}>開く</a></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Note>○は目標を達成、▲は未達です（原価率・人件費率は目標以下で○）。実際の原価率は、前月と当月の棚卸がある店舗だけ表示します（棚卸金額は食材・飲料のみ）。昨年同日比は、昨年同月のデータがある店舗だけ表示します。</Note>
        </section>
      </>}
    </>
  );
}

const LV = { late: "遅れ・差異", today: "要対応", info: "確認" } as const;
/**
 * 要対応：全店舗の、日計表・HACCP・棚卸・シフトの遅れ、前月の経理の未入力・差異、入金チェックの残り、原価率・人件費率の目標超え。
 * 押すとその画面へ移る。店舗ごとに開いたり閉じたりできる
 */
function HqTodo({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [data, setData] = useState<{ today: string; months: string[]; stores: { id: string; name: string; items: HqItem[] }[]; vendors?: { name: string; n: number }[]; vendorInfo?: { id: string; name: string; src: string; pending?: boolean; missing: string[] }[] } | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  /** 要対応の中身を出すか（最初は隠して、件数とボタンだけを出す） */
  const [shown, setShown] = useState(false);
  /** どれくらい前までさかのぼって出すか（この端末に覚える） */
  const PKEY = "nikkei:hq-todo-months";
  const [period, setPeriod] = useState(1);
  useEffect(() => { try { const v = Number(localStorage.getItem(PKEY)); if ((HQ_PERIODS as readonly number[]).includes(v)) setPeriod(v); } catch { /* 使えない環境では前月から */ } }, []);
  const choose = (v: number) => { setPeriod(v); try { localStorage.setItem(PKEY, String(v)); } catch { /* 覚えられなくても切り替える */ } };
  useEffect(() => {
    let alive = true;
    setErr("");
    const ck = `hq:todo:${period}`;
    setData(readCache(ck));
    fetch(`/api/admin/todo?months=${period}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => {
        if (r.status === 401) { onUnauthorized(); return; }
        if (!r.ok) { if (alive) setErr("要対応を読み込めませんでした。"); return; }
        const j = await r.json();
        if (alive) { setData(j); writeCache(ck, j); }
      })
      .catch(() => alive && setErr("サーバーに接続できません。"));
    return () => { alive = false; };
  }, [onUnauthorized, period]);
  const toggle = <button type="button" className="hqt-toggle" aria-expanded={shown} aria-controls="hqt-body" onClick={() => setShown((x) => !x)}>{shown ? "要対応を隠す ▴" : "要対応を表示 ▾"}</button>;
  const head = (cnt?: ReactNode) => (
    <h2>要対応
      {shown && data && <small>{+data.months[0].slice(0, 4)}年{+data.months[0].slice(5)}月1日 〜 {+data.today.slice(5, 7)}月{+data.today.slice(8)}日</small>}
      {!shown && cnt}
      {shown && <label className="hqt-period">表示する期間
        <select value={period} onChange={(e) => choose(Number(e.target.value))}>{HQ_PERIODS.map((v) => <option key={v} value={v}>{HQ_PERIOD_LABEL(v)}</option>)}</select>
      </label>}
      {toggle}
    </h2>
  );
  if (err) return <section className="hqtodo">{head()}{shown && <p className="warn">{err}</p>}</section>;
  if (!data) return <section className="hqtodo">{head(<span className="hqt-cnt sub">確認しています…</span>)}</section>;
  // 経理管理の取引先一覧に未登録の業者（食材管理）：会社全体の項目として、店舗の前に出す（取引先一覧に登録すると消える）
  const vItems: HqItem[] = (data.vendors ?? []).map((v) => ({ key: "vend:" + v.name, level: "today", title: `「${v.name}」が取引先一覧にありません`,
    detail: `食材管理の${v.n}品目で使っています。経理管理の取引先一覧に登録して、担当者・電話番号などを入れてください`, href: `/admin/accounting/vendors?add=${encodeURIComponent(v.name)}` }));
  // 日計表に入力があって取引先一覧に自動で追加した取引先：経理担当者が担当者・電話番号などを入れて保存すると消える
  // 取引先一覧で情報が入っていない取引先（本部が入力する対象）。多いときは先頭だけを出し、残りは取引先一覧の絞り込みへ
  const VMAX = 20, vinfo = data.vendorInfo ?? [];
  vinfo.slice(0, VMAX).forEach((v) => vItems.push({ key: "vinfo:" + v.id, level: "today", title: `「${v.name}」の取引先情報を入力してください`,
    detail: v.pending ? `${v.src ? `${v.src.includes("経理管理") ? v.src : `日計表（${v.src}）に入力があったので`}、` : ""}取引先一覧に自動で追加しました。${v.missing.length ? `未入力：${v.missing.join("・")}` : "内容を確かめて保存してください"}`
      : `未入力：${v.missing.join("・")}`, href: `/admin/accounting/vendors?edit=${encodeURIComponent(v.id)}` }));
  if (vinfo.length > VMAX) vItems.push({ key: "vinfo:more", level: "info", title: `ほかにも、情報が入っていない取引先が ${vinfo.length - VMAX}件 あります`, detail: "取引先一覧で「情報が足りない取引先だけ」を選ぶと、まとめて確認できます", href: "/admin/accounting/vendors?missing=1" });
  const S = [...(vItems.length ? [{ id: "__vendors", name: "取引先（経理）", items: vItems }] : []), ...data.stores.filter((s) => s.items.length)];
  const all = S.flatMap((s) => s.items), n = (lv: HqItem["level"]) => all.filter((i) => i.level === lv).length;
  const isOpen = (id: string) => open[id] ?? (id === "__vendors" || S.length <= 3); // 店舗が少なければ最初から開く（未登録の取引先はいつも開く）
  // 隠しているときも、件数だけは見出しの横に出す
  const cnt = all.length === 0 ? <span className="hqt-cnt ok">✓ なし</span>
    : <span className="hqt-cnt">{(["late", "today", "info"] as const).map((lv) => n(lv) > 0 && <span key={lv} className={"todo-lv lv-" + lv}>{LV[lv]} {n(lv)}件</span>)}</span>;
  if (!shown) return <section className="hqtodo hqt-closed" aria-label="要対応">{head(cnt)}</section>;
  return (
    <section className="hqtodo" aria-label="要対応" id="hqt-body">
      {head()}
      {all.length === 0 ? <p className="todo-done">✓ この期間に、対応が必要なものはありません。</p> : <>
        <div className="hqt-sum">
          {(["late", "today", "info"] as const).map((lv) => n(lv) > 0 && <span key={lv} className={"todo-lv lv-" + lv}>{LV[lv]} {n(lv)}件</span>)}
          <span className="sub">{S.filter((s) => s.id !== "__vendors").length}店舗{vItems.length ? `・取引先 ${vItems.length}件` : ""}</span>
        </div>
        <div className="hqt-stores">{S.map((s) => (
          <div key={s.id} className="hqt-store">
            <button type="button" className="hqt-sh" aria-expanded={isOpen(s.id)} onClick={() => setOpen({ ...open, [s.id]: !isOpen(s.id) })}>
              <b>{s.name}</b>
              <span className="hqt-badges">{(["late", "today", "info"] as const).map((lv) => { const k = s.items.filter((i) => i.level === lv).length; return k > 0 && <span key={lv} className={"todo-lv lv-" + lv}>{k}</span>; })}</span>
              <span className="hqt-arrow" aria-hidden="true">{isOpen(s.id) ? "▾" : "▸"}</span>
            </button>
            {isOpen(s.id) && <ul className="todo-list">{s.items.map((t) => (
              <li key={t.key}><a className={"todo-it lv-" + t.level} href={t.href}>
                <span className="todo-tx"><b>{t.title}</b>{t.detail && <small>{t.detail}</small>}</span>
                <span className="todo-go" aria-hidden="true">›</span>
              </a></li>
            ))}</ul>}
          </div>
        ))}</div>
      </>}
    </section>
  );
}
