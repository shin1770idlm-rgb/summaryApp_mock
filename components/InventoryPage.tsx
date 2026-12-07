"use client";
import { useEffect, useMemo, useState } from "react";
import { Item, State, calc, pct, yen } from "@/lib/logic";
import { BASIS_LABEL, Basis, IngRef, Ingredient, applyIngredients, ingPrice, ingUnit } from "@/lib/ingredients";
import { ITEM_CATS, actualCost, countValue, daysIn, dayValue, lastCount, prevMonth, ymd } from "@/lib/ops";
import { useStore } from "@/lib/useStore";
import NumInput, { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";

const BADGE: Record<string, string> = {
  loading: "読み込み中…", saving: "保存中…", saved: "共有データに保存済み", error: "保存できませんでした（再試行します）",
  locked: "ログインが必要です", local: "この端末だけに保存",
};
const today = () => { const n = new Date(); return { month: `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`, day: n.getDate() }; };
const fmtDate = (date: string) => { const [, m, d] = date.split("-"); return `${+m}/${+d}`; };
const fmtQty = (v: number) => String(Math.round(v * 100) / 100);
const catOrder = (c: string) => { const i = ITEM_CATS.indexOf(c); return i < 0 ? 99 : i; };

/** 棚卸（URLは /stores/<店舗ID>/inventory） */
export default function InventoryPage({ id }: { id: string }) {
  return <StoreShell id={id} title="棚卸">{({ name, role }) => <Stocktake id={id} name={name} role={role} />}</StoreShell>;
}

function Stocktake({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S: raw, update, status } = useStore(id, role);
  const full = canManage(role);
  // 食材管理の一覧（店長・本部のみ。単価を含むため、スタッフは取らない）
  const [ings, setIngs] = useState<IngRef[] | null>(null);
  useEffect(() => {
    if (!full) return;
    let off = false;
    fetch(`/api/stores/${id}/ingredients`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j) setIngs(j.ingredients as IngRef[]); }).catch(() => {});
    return () => { off = true; };
  }, [id, full]);
  // 表示と金額の計算は、食材管理の名前・単位・単価を使う
  const S: State = useMemo(() => applyIngredients(raw, ings), [raw, ings]);
  // 食材管理で名前や単価が変わったら、保存されている品目の値もそろえる（スタッフの画面や本部の集計にも同じ値が出るように）
  useEffect(() => {
    if (!ings || status === "loading" || status === "locked") return;
    const stale = S.items.filter((it) => { const o = raw.items.find((x) => x.id === it.id); return it.ing && !it.missing && o && (o.n !== it.n || o.unit !== it.unit || o.vendor !== it.vendor || o.price !== it.price); });
    if (!stale.length) return;
    update((d) => { stale.forEach((it) => { const x = d.items.find((y) => y.id === it.id); if (x) { x.n = it.n; x.unit = it.unit; x.vendor = it.vendor; x.price = it.price; } }); });
  }, [ings, raw.items, status]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = useMemo(() => calc(S), [S]);
  const ac = useMemo(() => actualCost(S, c), [S, c]);
  const [y, mo] = S.month.split("-").map(Number);
  const n = daysIn(S.month);
  const td = today();
  const [countDay, setCountDay] = useState(S.month === td.month ? td.day : n);
  // 対象月を変えたら、棚卸の日を「今日（当月のとき）」か「月末」に戻す
  useEffect(() => { setCountDay(S.month === td.month ? td.day : n); }, [S.month]); // eslint-disable-line react-hooks/exhaustive-deps
  const vendors = useMemo(() => {
    const set = new Set<string>();
    Object.values(S.data).forEach((m) => Object.values(m.vends).forEach((L) => L.forEach((v) => v.n && v.n !== "取引先未設定" && set.add(v.n))));
    S.items.forEach((it) => it.vendor && set.add(it.vendor));
    return [...set];
  }, [S]);
  const items = useMemo(() => [...S.items].sort((a, b) => catOrder(a.cat) - catOrder(b.cat)), [S.items]);

  /* ----- 棚卸の入力 ----- */
  const counts = S.data[S.month]?.stock?.counts[countDay] ?? {};
  const setCount = (iid: number, v: string) =>
    update((d) => {
      const C = d.data[d.month].stock!.counts;
      const row = (C[countDay] ??= {});
      if (v === "") delete row[iid]; else row[iid] = +v;
      if (!Object.keys(row).length) delete C[countDay];
    });
  const countDays = Object.keys(S.data[S.month]?.stock?.counts ?? {}).map(Number).sort((a, b) => a - b);
  const dv = dayValue(S, S.month, countDay);
  const here = ymd(S.month, countDay);

  /* ----- 品目（設定。店長・本部のみ） ----- */
  const setItem = (iid: number, fn: (it: Item) => void) => update((d) => { const it = d.items.find((x) => x.id === iid); if (it) fn(it); });
  const addItem = () => update((d) => { d.items.push({ id: nextId(d), n: "", unit: "個", cat: "食材", vendor: "", price: 0 }); });
  const nextId = (d: State) => Math.max(0, ...d.items.map((x) => x.id)) + 1;
  const [delArmed, setDelArmed] = useState<number | null>(null);
  /* ----- 食材管理から追加 ----- */
  const [iq, setIq] = useState(""), [ib, setIb] = useState<Basis>("order"), [ic, setIc] = useState("食材"), [ishow, setIshow] = useState(false);
  const linked = useMemo(() => new Set(S.items.filter((x) => x.ing).map((x) => `${x.ing}|${x.basis ?? "order"}`)), [S.items]);
  const cands = useMemo(() => {
    if (!ings) return [];
    const q = iq.trim().normalize("NFKC").toLowerCase();
    return ings.filter((g) => g.active && (!q || `${g.name} ${g.detail} ${g.vendor}`.normalize("NFKC").toLowerCase().includes(q)));
  }, [ings, iq]);
  const addIng = (g: IngRef) => update((d) => {
    if (d.items.some((x) => x.ing === g.id && (x.basis ?? "order") === ib)) return;
    d.items.push({ id: nextId(d), n: g.name, unit: ingUnit(g as Ingredient, ib), cat: ic, vendor: g.vendor, price: ingPrice(g as Ingredient, ib), ing: g.id, basis: ib });
  });
  const delItem = (iid: number) => {
    if (delArmed !== iid) { setDelArmed(iid); return; }
    setDelArmed(null);
    update((d) => { d.items = d.items.filter((x) => x.id !== iid); });
  };

  if (status === "loading" || status === "locked") {
    return (
      <main>
        <h1>{name} 棚卸</h1>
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
        <h1>{name} 棚卸　{y}年{mo}月</h1>
        <div className="topbtns">
          <span className={"sync sync-" + status}>{BADGE[status]}</span>
          <label className="topmonth">対象月
            <input type="month" value={S.month} onChange={(e) => e.target.value && update((d) => { d.month = e.target.value; })} />
          </label>
        </div>
      </div>

      {S.items.length === 0 ? (
        <section><p className="sub">棚卸する品目がまだありません。{full ? "下の「品目の設定」から追加してください。" : "店長に品目の登録を依頼してください。"}</p></section>
      ) : (
        <section>
          <h2>棚卸の入力</h2>
          <div className="tools">
            <label className="inline">棚卸の日
              <select value={countDay} onChange={(e) => setCountDay(+e.target.value)}>
                {Array.from({ length: n }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{mo}月{d}日{countDays.includes(d) ? "（入力済み）" : ""}</option>)}
              </select>
            </label>
          </div>
          <div className="wrap">
            <table className="itable">
              <thead><tr><th>品目</th><th>分類</th><th>前回の棚卸</th><th>数量</th><th>単位</th>{full && <th>金額</th>}</tr></thead>
              <tbody>{items.map((it) => { const prev = lastCount(S, it.id, here); return (
                <tr key={it.id}>
                  <td>{it.n || "（名前なし）"}{it.ing && full && <span className="ingtag">{BASIS_LABEL[it.basis ?? "order"]}</span>}</td><td>{it.cat}</td>
                  <td className="mute">{prev ? `${fmtDate(prev.date)}　${fmtQty(prev.qty)}${it.unit}` : "–"}</td>
                  <td><NumInput className="qin" value={counts[it.id] as number | undefined} onChange={(v) => setCount(it.id, v)} /></td>
                  <td>{it.unit}</td>
                  {full && <td>{counts[it.id] !== undefined ? yen((+counts[it.id] || 0) * it.price) + "円" : ""}</td>}
                </tr>
              ); })}</tbody>
              {full && dv.n > 0 && (
                <tfoot><tr><td colSpan={5}>{mo}月{countDay}日の棚卸金額（{dv.n}品目）{ITEM_CATS.filter((k) => dv.byCat[k]).map((k) => `　${k} ${yen(dv.byCat[k])}円`).join("")}</td><td><b>{yen(dv.total)}円</b></td></tr></tfoot>
              )}
            </table>
          </div>
          <p className="note">数えていない品目は空のままにしてください。月末の棚卸を入れると、下の「棚卸を反映した原価」が計算されます。</p>
          {countDays.length > 0 && (
            <p className="note">この月の棚卸：{countDays.map((d) => (
              <button key={d} className={"linkbtn" + (d === countDay ? " on" : "")} onClick={() => setCountDay(d)}>
                {mo}/{d}{full ? `（${yen(dayValue(S, S.month, d).total)}円）` : ""}
              </button>
            ))}</p>
          )}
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
          <p className="note">実際の原価 ＝ 月初在庫 ＋ 当月の仕入 − 月末在庫。前月と当月の両方の棚卸があるときに計算します。消耗品は含めません。{Number.isFinite(countValue(S, S.month, false)) && `当月の棚卸金額（消耗品を含む）：${yen(countValue(S, S.month, false))}円`}</p>
        </section>
      )}

      {full && (
        <section>
          <h2>品目の設定</h2>
          <datalist id="vendor-list">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
          <div className="wrap">
            <table className="itable edit">
              <thead><tr><th>品目名</th><th>分類</th><th>単位</th><th>取引先</th><th>単価（税抜）</th><th></th></tr></thead>
              <tbody>{S.items.map((it) => it.ing ? (
                <tr key={it.id} className="linked">
                  <td>{it.n}<div className="ingnote"><span className="ingtag">食材管理・{BASIS_LABEL[it.basis ?? "order"]}で数える</span>{it.missing && <span className="warn-s">食材管理から削除されています（最後の単価で計算）</span>}</div></td>
                  <td><select value={it.cat} onChange={(e) => setItem(it.id, (x) => { x.cat = e.target.value; })}>{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select></td>
                  <td>{it.unit}</td>
                  <td>{it.vendor || "–"}</td>
                  <td className="num">{(Math.round(it.price * 100) / 100).toLocaleString("ja-JP")}円</td>
                  <td><button className={delArmed === it.id ? "danger" : ""} onClick={() => delItem(it.id)} onBlur={() => setDelArmed(null)}>{delArmed === it.id ? "本当に削除" : "削除"}</button></td>
                </tr>
              ) : (
                <tr key={it.id}>
                  <td><input type="text" maxLength={40} value={it.n} onChange={(e) => setItem(it.id, (x) => { x.n = e.target.value; })} /></td>
                  <td><select value={it.cat} onChange={(e) => setItem(it.id, (x) => { x.cat = e.target.value; })}>{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select></td>
                  <td><input type="text" maxLength={8} className="short" value={it.unit} onChange={(e) => setItem(it.id, (x) => { x.unit = e.target.value; })} /></td>
                  <td><input type="text" maxLength={40} list="vendor-list" value={it.vendor} onChange={(e) => setItem(it.id, (x) => { x.vendor = e.target.value; })} /></td>
                  <td><NumInput className="qin" value={it.price} onChange={(v) => setItem(it.id, (x) => { x.price = +v || 0; })} /></td>
                  <td><button className={delArmed === it.id ? "danger" : ""} onClick={() => delItem(it.id)} onBlur={() => setDelArmed(null)}>{delArmed === it.id ? "本当に削除" : "削除"}</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="tools"><button className="primary" onClick={() => setIshow(!ishow)}>{ishow ? "食材管理からの追加を閉じる" : "＋ 食材管理から追加"}</button><button onClick={addItem}>＋ 品目を手入力で追加</button></div>
          {ishow && (
            <div className="ingpick">
              {ings === null ? <p className="sub">食材管理の一覧を読み込み中…</p> : ings.length === 0 ? <p className="sub">食材管理に食材がまだありません。本部の「食材管理」で登録してください。</p> : (<>
                <div className="acc-bar">
                  <label className="inline">検索<input type="text" value={iq} onChange={(e) => setIq(e.target.value)} placeholder="商品名・業者名" /></label>
                  <label className="inline">数え方<select value={ib} onChange={(e) => setIb(e.target.value as Basis)}><option value="order">発注単位（納品価格で計算）</option><option value="use">使用単位（使用単位あたりの価格で計算）</option></select></label>
                  <label className="inline">分類<select value={ic} onChange={(e) => setIc(e.target.value)}>{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select></label>
                  <span className="sub">{cands.length}品目</span>
                </div>
                <div className="wrap ingpick-list">
                  <table className="itable">
                    <thead><tr><th>商品名</th><th>業者名</th><th>単位</th><th>単価</th><th></th></tr></thead>
                    <tbody>{cands.slice(0, 50).map((g) => { const done = linked.has(`${g.id}|${ib}`); return (
                      <tr key={g.id}>
                        <td>{g.name}{g.detail && <div className="pk">{g.detail}</div>}</td><td>{g.vendor || "–"}</td>
                        <td>{ingUnit(g as Ingredient, ib)}</td>
                        <td className="num">{(Math.round(ingPrice(g as Ingredient, ib) * 100) / 100).toLocaleString("ja-JP")}円</td>
                        <td>{done ? <span className="mute">追加済み</span> : <button onClick={() => addIng(g)}>追加</button>}</td>
                      </tr>
                    ); })}</tbody>
                  </table>
                </div>
                {cands.length > 50 && <p className="note">先頭の50品目を表示しています。検索で絞り込んでください。</p>}
              </>)}
            </div>
          )}
          <p className="note">単価は棚卸金額の計算に使います。食材管理から追加した品目は、名前・単位・取引先・単価が食材管理と連動します（食材管理で単価を変えると、棚卸金額もその単価で計算されます）。「発注単位」で数えると納品価格、「使用単位」で数えると使用単位あたりの価格で計算します。手入力の品目は、ここで単価を入力してください。</p>
        </section>
      )}
    </main>
  );
}
