"use client";
import { useEffect, useMemo, useState } from "react";
import { Item, Order, State, calc, ensureMonth, pct, yen } from "@/lib/logic";
import { notify } from "@/lib/notify";
import { ITEM_CATS, actualCost, allOrders, countValue, daysIn, orderSheet, prevMonth, stockStatus, ymd } from "@/lib/ops";
import { useStore } from "@/lib/useStore";
import NumInput, { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";

const BADGE: Record<string, string> = {
  loading: "読み込み中…", saving: "保存中…", saved: "共有データに保存済み", error: "保存できませんでした（再試行します）",
  locked: "ログインが必要です", local: "この端末だけに保存",
};
const ST_LABEL = { req: "発注依頼", ord: "発注済み", rcv: "入荷済み" } as const;
const today = () => { const n = new Date(); return { month: `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`, day: n.getDate() }; };
const fmtDate = (date: string) => { const [, m, d] = date.split("-"); return `${+m}/${+d}`; };
const fmtQty = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "–");

export default function InventoryPage({ id }: { id: string }) {
  return <StoreShell id={id} title="在庫・発注">{({ name, role }) => <Inventory id={id} name={name} role={role} />}</StoreShell>;
}

function Inventory({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S, update, status } = useStore(id, role);
  const full = canManage(role);
  const c = useMemo(() => calc(S), [S]);
  const st = useMemo(() => stockStatus(S), [S]);
  const orders = useMemo(() => allOrders(S), [S]);
  const ac = useMemo(() => actualCost(S, c), [S, c]);
  const [y, mo] = S.month.split("-").map(Number);
  const n = daysIn(S.month);
  const td = today();
  const [countDay, setCountDay] = useState(S.month === td.month ? td.day : n);
  // 対象月を変えたら、棚卸の日を「今日（当月のとき）」か「月末」に戻す
  useEffect(() => { setCountDay(S.month === td.month ? td.day : n); }, [S.month]); // eslint-disable-line react-hooks/exhaustive-deps
  const [qty, setQty] = useState<Record<number, string>>({});
  const [showDone, setShowDone] = useState(false);
  const vendors = useMemo(() => {
    const set = new Set<string>();
    Object.values(S.data).forEach((m) => Object.values(m.vends).forEach((L) => L.forEach((v) => v.n && v.n !== "取引先未設定" && set.add(v.n))));
    S.items.forEach((it) => it.vendor && set.add(it.vendor));
    return [...set];
  }, [S]);

  /* ----- 発注 ----- */
  /** 今日の日付で、発注依頼（店長・本部は発注済み）を追加する */
  function addOrders(lines: { itemId: number; qty: number }[]) {
    const L = lines.filter((l) => l.qty > 0);
    if (!L.length) { notify("発注する数量を入力してください。"); return; }
    const t = today();
    update((d: State) => {
      ensureMonth(d, t.month);
      const O = d.data[t.month].stock!.orders;
      let next = Math.max(0, ...Object.values(d.data).flatMap((m) => (m.stock?.orders ?? []).map((o) => o.id))) + 1;
      L.forEach((l) => O.push({ id: next++, day: t.day, itemId: l.itemId, qty: l.qty, st: "req" }));
    });
    setQty({});
    notify(`${L.length}件の発注依頼を追加しました。`);
  }
  const setOrder = (month: string, oid: number, fn: (o: Order) => void) =>
    update((d) => { const o = d.data[month]?.stock?.orders.find((x) => x.id === oid); if (o) fn(o); });
  const delOrder = (month: string, oid: number) =>
    update((d) => { const s = d.data[month]?.stock; if (s) s.orders = s.orders.filter((x) => x.id !== oid); });

  const open = orders.filter((o) => o.st !== "rcv");
  const itemOf = (iid: number) => S.items.find((x) => x.id === iid);
  const byVendor = useMemo(() => {
    const g: Record<string, typeof open> = {};
    open.forEach((o) => { const v = itemOf(o.itemId)?.vendor || "取引先未設定"; (g[v] ??= []).push(o); });
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, S.items]);

  async function copySheet(vendor: string) {
    const L = byVendor[vendor].filter((o) => o.st === "req");
    if (!L.length) { notify("発注依頼の品目がありません（発注済みのものは含めません）。"); return; }
    const t = today();
    const lines = L.map((o) => ({ it: itemOf(o.itemId)!, qty: o.qty })).filter((l) => l.it);
    const text = orderSheet(name, vendor, lines, ymd(t.month, t.day));
    try { await navigator.clipboard.writeText(text); notify("発注書をコピーしました。LINE・メールなどに貼り付けて送ってください。"); }
    catch { notify("コピーできませんでした。お使いのブラウザでは、文面を手で選んでコピーしてください。"); }
  }
  const markOrdered = (vendor: string) => {
    const L = byVendor[vendor].filter((o) => o.st === "req");
    update((d) => L.forEach((o) => { const x = d.data[o.month]?.stock?.orders.find((q) => q.id === o.id); if (x) x.st = "ord"; }));
  };

  /* ----- 棚卸 ----- */
  const counts = S.data[S.month]?.stock?.counts[countDay] ?? {};
  const setCount = (iid: number, v: string) =>
    update((d) => {
      const C = d.data[d.month].stock!.counts;
      const row = (C[countDay] ??= {});
      if (v === "") delete row[iid]; else row[iid] = +v;
      if (!Object.keys(row).length) delete C[countDay];
    });
  const countDays = Object.keys(S.data[S.month]?.stock?.counts ?? {}).map(Number).sort((a, b) => a - b);

  /* ----- 品目（設定。店長・本部のみ） ----- */
  const setItem = (iid: number, fn: (it: Item) => void) => update((d) => { const it = d.items.find((x) => x.id === iid); if (it) fn(it); });
  const addItem = () => update((d) => { d.items.push({ id: Math.max(0, ...d.items.map((x) => x.id)) + 1, n: "", unit: "個", cat: "食材", vendor: "", price: 0, par: 0, min: 0 }); });
  const [delArmed, setDelArmed] = useState<number | null>(null);
  const delItem = (iid: number) => {
    if (delArmed !== iid) { setDelArmed(iid); return; }
    setDelArmed(null);
    update((d) => { d.items = d.items.filter((x) => x.id !== iid); });
  };

  const low = st.filter((x) => x.low);

  if (status === "loading" || status === "locked") {
    return (
      <main>
        <h1>{name} 在庫・発注</h1>
        <p className="sub">{status === "locked" ? "ログインの有効期限が切れたか、ログインしていません。" : "読み込み中…"}</p>
        {status === "locked" && <p><a className="btnlink" href={`/stores/${id}`}>店舗ページでログインする</a></p>}
      </main>
    );
  }

  return (
    <main className="wide">
      <AlertBar />
      <StoreNav id={id} role={role} current="inventory" />
      <div className="top">
        <h1>{name} 在庫・発注　{y}年{mo}月</h1>
        <div className="topbtns">
          <span className={"sync sync-" + status}>{BADGE[status]}</span>
          <label className="topmonth">対象月
            <input type="month" value={S.month} onChange={(e) => e.target.value && update((d) => { d.month = e.target.value; })} />
          </label>
        </div>
      </div>

      {S.items.length === 0 && (
        <section><p className="sub">在庫を管理する品目がまだありません。{full ? "下の「品目の設定」から追加してください。" : "店長に品目の登録を依頼してください。"}</p></section>
      )}

      {low.length > 0 && (
        <section className="alertbox">
          <h2>発注点を下回っている品目（{low.length}）</h2>
          <p className="ss">{low.map((x) => `${x.it.n}（残り ${fmtQty(x.now)}${x.it.unit}）`).join("、")}</p>
          <button className="primary" onClick={() => addOrders(low.map((x) => ({ itemId: x.it.id, qty: x.suggest })))}>おすすめ数量で、まとめて発注依頼を出す</button>
        </section>
      )}

      {S.items.length > 0 && (
        <section>
          <h2>在庫と発注依頼</h2>
          <div className="wrap">
            <table className="itable">
              <thead><tr><th>品目</th><th>分類</th><th>取引先</th><th>最後の棚卸</th><th>今の在庫（見込み）</th><th>未入荷</th><th>適正在庫 / 発注点</th><th>状態</th><th>発注数</th></tr></thead>
              <tbody>{st.map((x) => (
                <tr key={x.it.id} className={x.low ? "lowrow" : ""}>
                  <td>{x.it.n || "（名前なし）"}</td><td>{x.it.cat}</td><td>{x.it.vendor || "–"}</td>
                  <td>{x.last ? `${fmtDate(x.last.date)}　${fmtQty(x.last.qty)}${x.it.unit}` : "未棚卸"}</td>
                  <td>{fmtQty(x.now)}{Number.isFinite(x.now) ? x.it.unit : ""}</td>
                  <td>{x.pending ? `${fmtQty(x.pending)}${x.it.unit}` : "–"}</td>
                  <td>{x.it.par} / {x.it.min}{x.it.unit}</td>
                  <td>{x.low ? <span className="tag ng">要発注</span> : Number.isFinite(x.now) ? <span className="tag ok">OK</span> : <span className="tag">–</span>}</td>
                  <td><NumInput className="qin" value={qty[x.it.id] ?? (x.suggest || "")} onChange={(v) => setQty({ ...qty, [x.it.id]: v })} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="tools">
            <button className="primary" onClick={() => addOrders(st.map((x) => ({ itemId: x.it.id, qty: +(qty[x.it.id] ?? x.suggest) || 0 })))}>入力した数量で発注依頼を出す</button>
          </div>
          <p className="note">今の在庫（見込み）＝ 最後の棚卸の数量 ＋ そのあとに入荷した数量。発注点以下になると「要発注」になり、適正在庫まで戻る数量をおすすめします（未入荷の分は差し引きます）。</p>
        </section>
      )}

      <section>
        <h2>発注一覧</h2>
        {Object.keys(byVendor).length === 0 && <p className="sub">入荷待ちの発注はありません。</p>}
        {Object.entries(byVendor).map(([v, L]) => (
          <div key={v} className="vendorbox">
            <div className="vhead"><b>{v}</b>
              {full && <><button onClick={() => copySheet(v)}>発注書をコピー</button><button onClick={() => markOrdered(v)}>依頼分を発注済みにする</button></>}
            </div>
            <table className="otable"><tbody>{L.map((o) => { const it = itemOf(o.itemId); return (
              <tr key={o.month + o.id}>
                <td>{fmtDate(o.date)}</td><td>{it?.n ?? "（削除された品目）"}</td><td>{o.qty}{it?.unit}</td>
                {full && <td>{it ? yen(o.qty * it.price) + "円" : ""}</td>}
                <td><span className={"tag " + (o.st === "req" ? "warnt" : "")}>{ST_LABEL[o.st]}</span></td>
                <td className="obtns">
                  {full && o.st === "req" && <button onClick={() => setOrder(o.month, o.id, (x) => { x.st = "ord"; })}>発注済み</button>}
                  <button onClick={() => { const t = today(); setOrder(o.month, o.id, (x) => { x.st = "rcv"; x.rcvDay = t.month === o.month ? t.day : daysIn(o.month); }); }}>入荷</button>
                  {(full || o.st === "req") && <button onClick={() => delOrder(o.month, o.id)}>取消</button>}
                </td>
              </tr>
            ); })}</tbody></table>
          </div>
        ))}
        <label className="inline"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> 入荷済みも表示する</label>
        {showDone && (
          <table className="otable"><tbody>{orders.filter((o) => o.st === "rcv").slice(0, 100).map((o) => { const it = itemOf(o.itemId); return (
            <tr key={o.month + o.id}><td>{fmtDate(o.date)}</td><td>{it?.n ?? "（削除された品目）"}</td><td>{o.qty}{it?.unit}</td><td>入荷 {fmtDate(ymd(o.month, o.rcvDay ?? o.day))}</td></tr>
          ); })}</tbody></table>
        )}
        <p className="note">発注の流れ：スタッフが発注依頼 → 店長が発注書をコピーして取引先へ送り「発注済み」→ 届いたら「入荷」。仕入れの金額は、これまでどおり日計表に入力します。</p>
      </section>

      {S.items.length > 0 && (
        <section>
          <h2>棚卸</h2>
          <div className="tools">
            <label className="inline">棚卸の日
              <select value={countDay} onChange={(e) => setCountDay(+e.target.value)}>
                {Array.from({ length: n }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{mo}月{d}日{countDays.includes(d) ? "（入力済み）" : ""}</option>)}
              </select>
            </label>
          </div>
          <div className="wrap">
            <table className="itable">
              <thead><tr><th>品目</th><th>単位</th><th>数量</th>{full && <th>金額</th>}</tr></thead>
              <tbody>{S.items.map((it) => (
                <tr key={it.id}><td>{it.n || "（名前なし）"}</td><td>{it.unit}</td>
                  <td><NumInput className="qin" value={counts[it.id] as number | undefined} onChange={(v) => setCount(it.id, v)} /></td>
                  {full && <td>{counts[it.id] !== undefined ? yen((+counts[it.id] || 0) * it.price) + "円" : ""}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="note">月末の棚卸を入れると、下の「棚卸を反映した原価」が計算されます。数えていない品目は空のままにしてください。</p>
        </section>
      )}

      {full && S.items.length > 0 && (
        <section>
          <h2>棚卸を反映した原価（食材・飲料）</h2>
          <div className="sum">
            <div className="sc"><div className="sl">月初在庫（{+prevMonth(S.month).split("-")[1]}月の棚卸）</div><div className="sv">{Number.isFinite(ac.open) ? yen(ac.open) + "円" : "未入力"}</div></div>
            <div className="sc"><div className="sl">当月の仕入（日計表）</div><div className="sv">{yen(ac.buy)}円</div></div>
            <div className="sc"><div className="sl">月末在庫（{mo}月の棚卸）</div><div className="sv">{Number.isFinite(ac.close) ? yen(ac.close) + "円" : "未入力"}</div></div>
            <div className="sc"><div className="sl">実際の原価率</div>
              <div className={"sv " + (ac.ok && Number.isFinite(ac.rate) ? (ac.rate * 100 <= S.foodT ? "ok" : "ng") : "")}>{ac.ok ? pct(ac.rate) : "–"}</div>
              <div className="ss">原価 {ac.ok ? yen(ac.cost) + "円" : "–"}　／　日計表の飲食原価率 {pct(c.t.as ? c.t.food / c.t.as : NaN)}　／　目標 {S.foodT}%</div></div>
          </div>
          <p className="note">実際の原価 ＝ 月初在庫 ＋ 当月の仕入 − 月末在庫。前月と当月の両方の棚卸があるときに計算します。消耗品の在庫は含めません。{Number.isFinite(countValue(S, S.month, false)) && `当月の棚卸金額（消耗品を含む）：${yen(countValue(S, S.month, false))}円`}</p>
        </section>
      )}

      {full && (
        <section>
          <h2>品目の設定</h2>
          <datalist id="vendor-list">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
          <div className="wrap">
            <table className="itable edit">
              <thead><tr><th>品目名</th><th>分類</th><th>単位</th><th>取引先</th><th>単価（税抜）</th><th>適正在庫</th><th>発注点</th><th></th></tr></thead>
              <tbody>{S.items.map((it) => (
                <tr key={it.id}>
                  <td><input type="text" maxLength={40} value={it.n} onChange={(e) => setItem(it.id, (x) => { x.n = e.target.value; })} /></td>
                  <td><select value={it.cat} onChange={(e) => setItem(it.id, (x) => { x.cat = e.target.value; })}>{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select></td>
                  <td><input type="text" maxLength={8} className="short" value={it.unit} onChange={(e) => setItem(it.id, (x) => { x.unit = e.target.value; })} /></td>
                  <td><input type="text" maxLength={40} list="vendor-list" value={it.vendor} onChange={(e) => setItem(it.id, (x) => { x.vendor = e.target.value; })} /></td>
                  <td><NumInput className="qin" value={it.price} onChange={(v) => setItem(it.id, (x) => { x.price = +v || 0; })} /></td>
                  <td><NumInput className="qin" value={it.par} onChange={(v) => setItem(it.id, (x) => { x.par = +v || 0; })} /></td>
                  <td><NumInput className="qin" value={it.min} onChange={(v) => setItem(it.id, (x) => { x.min = +v || 0; })} /></td>
                  <td><button className={delArmed === it.id ? "danger" : ""} onClick={() => delItem(it.id)} onBlur={() => setDelArmed(null)}>{delArmed === it.id ? "本当に削除" : "削除"}</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="tools"><button onClick={addItem}>＋ 品目を追加</button></div>
          <p className="note">取引先は、日計表に登録した取引先から選べます（新しい名前も入力できます）。発注書は取引先ごとにまとめます。</p>
        </section>
      )}
    </main>
  );
}
