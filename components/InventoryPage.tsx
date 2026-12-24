"use client";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { Item, State, calc, pct, yen } from "@/lib/logic";
import { BASIS_LABEL, Basis, IngRef, Ingredient, MISSING_LABEL, SORT_KEYS, SORT_LABEL, STORAGES, SortKey, applyIngredients, groupOf, ingMissing, ingPrice, ingUnit, itemCat, itemSt, sortItems } from "@/lib/ingredients";
import { ITEM_CATS, actualCost, countValue, daysIn, dayValue, lastCount, prevMonth, ymd } from "@/lib/ops";
import { useStore } from "@/lib/useStore";
import SyncBadge from "./SyncBadge";
import IngRegisterDialog, { AddOpt } from "./IngRegisterDialog";
import { notify } from "@/lib/notify";
import NumInput, { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

const today = () => { const n = new Date(); return { month: `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`, day: n.getDate() }; };
const fmtDate = (date: string) => { const [, m, d] = date.split("-"); return `${+m}/${+d}`; };
const fmtQty = (v: number) => String(Math.round(v * 100) / 100);

/** 棚卸（URLは /stores/<店舗ID>/inventory） */
export default function InventoryPage({ id }: { id: string }) {
  return <StoreShell id={id} prefetch title="棚卸">{({ name, role }) => <Stocktake id={id} name={name} role={role} />}</StoreShell>;
}

function Stocktake({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S: raw, update, status } = useStore(id, role);
  const full = canManage(role);
  // 食材管理の一覧（店長・本部のみ。単価を含むため、スタッフは取らない）
  const [ings, setIngs] = useState<IngRef[] | null>(null);
  const [ingCats, setIngCats] = useState<string[]>([]);
  useEffect(() => {
    if (!full) return;
    let off = false;
    fetch(`/api/stores/${id}/ingredients`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j) { setIngs(j.ingredients as IngRef[]); setIngCats(Array.isArray(j.cats) ? j.cats : []); } }).catch(() => {});
    return () => { off = true; };
  }, [id, full]);
  // 表示と金額の計算は、食材管理の名前・単位・単価を使う
  const S: State = useMemo(() => applyIngredients(raw, ings), [raw, ings]);
  // 食材管理で名前や単価が変わったら、保存されている品目の値もそろえる（スタッフの画面や本部の集計にも同じ値が出るように）
  useEffect(() => {
    if (!ings || status === "loading" || status === "locked") return;
    const stale = S.items.filter((it) => { const o = raw.items.find((x) => x.id === it.id); return it.ing && !it.missing && o && (o.n !== it.n || o.unit !== it.unit || o.vendor !== it.vendor || o.price !== it.price || (o.icat ?? "") !== it.icat || (o.st ?? "") !== it.st); });
    if (!stale.length) return;
    update((d) => { stale.forEach((it) => { const x = d.items.find((y) => y.id === it.id); if (x) { x.n = it.n; x.unit = it.unit; x.vendor = it.vendor; x.price = it.price; x.icat = it.icat; x.st = it.st; } }); });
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
  /* ----- 棚卸表の並び替え（この端末に覚える）。1番目の並び方で同じなら2番目、3番目…の順で並べる ----- */
  const sortKeyLS = `nikkei:inv-sort:${id}`;
  const [sortKeys, setSortKeys] = useState<SortKey[]>(["cat", "st", "vendor", "name"]);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(sortKeyLS) ?? "null"); if (Array.isArray(v) && v.length === 4 && SORT_KEYS.every((k) => v.includes(k))) setSortKeys(v); } catch { /* 使えなければ初期値のまま */ }
  }, [sortKeyLS]);
  const saveSort = (k: SortKey[]) => { setSortKeys(k); try { localStorage.setItem(sortKeyLS, JSON.stringify(k)); } catch { /* 保存できなくても並び替えはできる */ } };
  const setPrimary = (k: SortKey) => saveSort([k, ...sortKeys.filter((x) => x !== k)]);
  const moveSort = (i: number, d: number) => { const L = [...sortKeys], j = i + d; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; saveSort(L); };
  /* ----- 自由な順番（店舗で共通。品目の並びをそのまま使う）。店長・本部が「並べ替え」で ◀ ▶ やドラッグで動かす ----- */
  const custom = S.stockOrder === "custom";
  const items = useMemo(() => (custom ? S.items : sortItems(S.items, sortKeys, ingCats, ITEM_CATS)), [custom, S.items, sortKeys, ingCats]);
  /** 分類などの見出し（「分類へ移る」のボタン用。並びの順） */
  const groups = useMemo(() => (custom || sortKeys[0] === "name" ? [] : [...new Set(items.map((it) => groupOf(sortKeys[0], it)))]), [custom, items, sortKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 数量の欄で Enter：次の品目の欄へ（Shift+Enter で前へ）。最後の品目では欄から離れる */
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = e.target as HTMLInputElement;
    if (e.key !== "Enter" || e.nativeEvent.isComposing || !el.classList?.contains("qin")) return;
    e.preventDefault();
    const L = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>("input.qin"));
    const nx = L[L.indexOf(el) + (e.shiftKey ? -1 : 1)];
    if (nx) { nx.focus(); nx.select(); nx.scrollIntoView({ block: "center", behavior: "smooth" }); } else el.blur();
  };
  const [arrange, setArrange] = useState(false); // 並べ替え中（◀ ▶ を出す）
  const [dragId, setDragId] = useState<number | null>(null);
  /** 品目の並び（保存される配列）を、ids の順にそろえる */
  const reorderBy = (d: State, ids: number[]) => { const pos = new Map(ids.map((x, i) => [x, i])); d.items.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9)); };
  /** 並び方を選ぶ。「自由な順番」を初めて選んだときは、今の並びをそのまま自由な順番の始まりにする */
  const chooseOrder = (v: string) => {
    if (v === "custom") {
      const ids = items.map((x) => x.id);
      update((d) => { if (d.stockOrder !== "keys") reorderBy(d, ids); d.stockOrder = "custom"; });
      return;
    }
    if (custom) update((d) => { d.stockOrder = "keys"; });
    setArrange(false);
    setPrimary(v as SortKey);
  };
  /** 自由な順番を、条件（分類ごと・業者ごと…）で並べ直してから、細かく直せるようにする */
  const resortCustom = (k: SortKey) => {
    if (!window.confirm(`今の自由な順番を、「${SORT_LABEL[k]}」で並べ直します。よろしいですか？`)) return;
    const ids = sortItems(S.items, [k, ...SORT_KEYS.filter((x) => x !== k)], ingCats, ITEM_CATS).map((x) => x.id);
    update((d) => reorderBy(d, ids));
  };
  /** 品目を to 番目（0から）へ動かす */
  const moveItem = (iid: number, to: number) => update((d) => {
    const i = d.items.findIndex((x) => x.id === iid);
    if (i < 0) return;
    const [x] = d.items.splice(i, 1);
    d.items.splice(Math.max(0, Math.min(to, d.items.length)), 0, x);
  });

  /* ----- 棚卸の入力 ----- */
  const counts = S.data[S.month]?.stock?.counts[countDay] ?? {};
  // 入力の画面：名前で探す・まだ数えていない品目だけ出す（並べ替え中は全部出す）
  const [sq, setSq] = useState("");
  // 「まだの品目だけ」：押したときにまだだった品目を覚えておく（入力した品目が、打っている途中で消えないように）
  const [leftIds, setLeftIds] = useState<Set<number> | null>(null);
  const onlyLeft = leftIds !== null;
  const setOnlyLeft = (on: boolean) => setLeftIds(on ? new Set(items.filter((it) => counts[it.id] === undefined).map((it) => it.id)) : null);
  const nq = sq.trim().normalize("NFKC").toLowerCase();
  const vis = items.filter((it) => (!nq || `${it.n} ${it.vendor} ${itemCat(it)}`.normalize("NFKC").toLowerCase().includes(nq)) && (!leftIds || leftIds.has(it.id)));
  const doneN = items.filter((it) => counts[it.id] !== undefined).length;
  const step = (iid: number, cur: unknown, d: number) => setCount(iid, String(Math.max(0, Math.round(((+(cur as number) || 0) + d) * 100) / 100)));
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
  // 品目の設定はふだんは閉じておき、ボタンで開く（品目がまだないときは開いておく）
  const [showSet, setShowSet] = useState(false);
  const setOpen = showSet || S.items.length === 0;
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
  /**
   * 食材管理の全商品を棚卸表に登録（本部だけ）：使用中の食材のうち、まだ棚卸表にない（発注単位で数える）ものを全部足す。
   * 分類は、食材管理の分類が「飲料」なら飲料、「消耗品」なら消耗品、それ以外は食材にする
   */
  const admin = role === "admin";
  const [bulkAsk, setBulkAsk] = useState(false);
  const bulkCands = useMemo(() => (ings ?? []).filter((g) => g.active && !S.items.some((x) => x.ing === g.id)), [ings, S.items]);
  const addAll = () => {
    const L = bulkCands;
    if (!L.length) { notify("食材管理の使用中の食材は、すべて棚卸表に登録済みです。", "info"); setBulkAsk(false); return; }
    update((d) => {
      let id = nextId(d);
      L.forEach((g) => {
        if (d.items.some((x) => x.ing === g.id)) return;
        const cat = g.cat === "飲料" ? "飲料" : g.cat === "消耗品" ? "消耗品" : "食材";
        d.items.push({ id: id++, n: g.name, unit: ingUnit(g as Ingredient, "order"), cat, vendor: g.vendor, price: ingPrice(g as Ingredient, "order"), ing: g.id, basis: "order" });
      });
    });
    setBulkAsk(false);
    notify(`食材管理の ${L.length}品目 を棚卸表に登録しました。`);
  };
  /* ----- 食材の登録（食材管理に新しく登録。金額などは未入力でもよい） ----- */
  const [reg, setReg] = useState(false);
  const ingBy = useMemo(() => new Map((ings ?? []).map((g) => [g.id, g])), [ings]);
  const regVendors = useMemo(() => [...new Set([...(ings ?? []).map((g) => g.vendor), ...vendors].filter(Boolean))].sort((a, b) => a.localeCompare(b, "ja")), [ings, vendors]);
  const onRegistered = (g: IngRef, add: AddOpt) => {
    setIngs((L) => [...(L ?? []), g]);
    setReg(false);
    if (add) update((d) => {
      if (d.items.some((x) => x.ing === g.id && (x.basis ?? "order") === add.basis)) return;
      d.items.push({ id: nextId(d), n: g.name, unit: ingUnit(g as Ingredient, add.basis), cat: add.cat, vendor: g.vendor, price: ingPrice(g as Ingredient, add.basis), ing: g.id, basis: add.basis });
    });
    const miss = ingMissing(g);
    notify(`「${g.name}」を食材管理に登録しました${add ? "（棚卸の品目にも追加しました）" : ""}。${miss.length ? `${miss.map((k) => MISSING_LABEL[k]).join("・")}は本部が入力します。` : ""}`);
  };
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
    <main className="wide full">
      <AlertBar />
      <StoreNav id={id} role={role} current="inventory" />
      {/* 食材の登録（画面上部の「＋ 食材を登録」で開く。会社共通の食材管理に登録し、そのまま棚卸の品目にも追加できる） */}
      {bulkAsk && (
        <div className="emp-back" onClick={() => setBulkAsk(false)}>
          <div className="emp-modal inv-bulk" role="dialog" aria-label="食材管理の全商品を登録" onClick={(e) => e.stopPropagation()}>
            <h2>食材管理の全商品を棚卸表に登録</h2>
            <p>{bulkCands.length ? <>食材管理の使用中の食材のうち、棚卸表にまだない <b>{bulkCands.length}品目</b> を登録します。</> : "食材管理の使用中の食材は、すべて棚卸表に登録済みです。"}</p>
            <p className="sub">数え方は発注単位（納品価格で計算）です。分類は、食材管理の分類が飲料・消耗品ならその分類、それ以外は食材にします。登録後に「品目の設定」で変えられます。</p>
            <div className="tools"><button onClick={() => setBulkAsk(false)}>やめる</button>{bulkCands.length > 0 && <button className="primary" onClick={addAll}>{bulkCands.length}品目を登録</button>}</div>
          </div>
        </div>
      )}
      {reg && ings && <IngRegisterDialog id={id} ings={ings} cats={ingCats} vendors={regVendors} onClose={() => setReg(false)} onDone={onRegistered} />}
      <div className="top">
        <h1>{name} 棚卸　{y}年{mo}月</h1>
        <div className="topbtns">
          <SyncBadge status={status} />
          {admin && <button type="button" className="inv-all" onClick={() => setBulkAsk(true)} disabled={ings === null} title="食材管理の使用中の食材を、まとめて棚卸表に登録します（本部だけ）">食材管理の全商品を登録</button>}
          {full && <button type="button" className="primary inv-reg" onClick={() => setReg(true)} disabled={ings === null} title={ings === null ? "食材管理の一覧を読み込み中です" : "食材管理にない食材を登録します"}>＋ 食材を登録</button>}
          <label className="topmonth">対象月
            <input type="month" value={S.month} onChange={(e) => e.target.value && update((d) => { d.month = e.target.value; })} />
          </label>
        </div>
      </div>

      {S.items.length === 0 ? (
        <section><p className="sub">棚卸する品目がまだありません。{full ? "画面上部の「＋ 食材を登録」か、下の「品目の設定」から追加してください。" : "店長に品目の登録を依頼してください。"}</p></section>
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
          <div className="sortbar">
            <label className="inline">並び順
              <select value={custom ? "custom" : sortKeys[0]} onChange={(e) => chooseOrder(e.target.value)} disabled={custom && !full} title={custom && !full ? "自由な順番は、店長が決めています" : undefined}>
                {(full || custom) && <option value="custom">自由な順番（店舗で共通）</option>}
                {SORT_KEYS.map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
              </select>
            </label>
            {custom ? (full && <div className="arr-tools">
              <button className={arrange ? "primary" : ""} aria-pressed={arrange} onClick={() => setArrange(!arrange)}>{arrange ? "並べ替えを終える" : "↕ 並べ替える"}</button>
              {arrange && <label className="inline">条件で並べ直す
                <select value="" onChange={(e) => e.target.value && resortCustom(e.target.value as SortKey)}><option value="">選ぶ…</option>{SORT_KEYS.map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}</select>
              </label>}
            </div>) : <div className="sortchips" aria-label="並び替えの優先順">{sortKeys.map((k, i) => (
              <span key={k} className={"sortchip" + (i === 0 ? " on" : "")}>
                <button aria-label={`${SORT_LABEL[k]}の優先を上げる`} disabled={i === 0} onClick={() => moveSort(i, -1)}>←</button>
                <b>{i + 1}</b>{SORT_LABEL[k]}
                <button aria-label={`${SORT_LABEL[k]}の優先を下げる`} disabled={i === sortKeys.length - 1} onClick={() => moveSort(i, 1)}>→</button>
              </span>
            ))}</div>}
          </div>
          {custom && arrange && <Note className="arr-note"><span className="arr-h">◀ ▶ で1つ前・1つ後へ、「⇤先頭」「末尾⇥」で端へ</span><span className="arr-v">▲ ▼ で1つ上・1つ下へ、「⤒先頭」「⤓末尾」で端へ</span>動かせます。パソコンでは品目を押したまま動かして（ドラッグして）入れ替えることもできます。並べ替えた順番はすぐ保存され、この店舗の全員の棚卸と、本部の棚卸表（PDF）に使われます。</Note>}
          {!custom && sortKeys[0] !== "name" && groups.length > 1 && (
            <nav className="stjump" aria-label="分類へ移る">
              {groups.map((g, i) => <button key={g} type="button" onClick={() => document.getElementById("stg-" + i)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{g}</button>)}
            </nav>
          )}
          {!(custom && arrange) && (
            <div className="st-find">
              <input type="search" value={sq} onChange={(e) => setSq(e.target.value)} placeholder="品目名・業者で探す" aria-label="品目を探す" />
              <label className="inline st-left"><input type="checkbox" checked={onlyLeft} onChange={(e) => setOnlyLeft(e.target.checked)} />まだの品目だけ</label>
              <div className="st-prog" title="この棚卸の日に数量を入れた品目"><div className="tp-bar"><i style={{ width: `${items.length ? (doneN / items.length) * 100 : 0}%` }} /></div><span>{doneN} / {items.length}品目{doneN === items.length && items.length ? " ✓" : ""}</span></div>
            </div>
          )}
          {!(custom && arrange) && vis.length === 0 && <p className="sub">{onlyLeft && !nq ? "✓ この棚卸の日は、すべての品目を入力済みです。" : "当てはまる品目はありません。"}</p>}
          <div className={"stgrid" + (custom && arrange ? " arranging" : "")} onKeyDown={onGridKey}>{(custom && arrange ? items : vis).map((it, idx, list) => { const prev = lastCount(S, it.id, here); const v = counts[it.id];
            const gk = sortKeys[0], g = groupOf(gk, it), newGroup = !custom && gk !== "name" && (idx === 0 || groupOf(gk, list[idx - 1]) !== g);
            const ng = newGroup ? list.filter((x) => groupOf(gk, x) === g).length : 0;
            return [newGroup && <div key={"g" + it.id} id={"stg-" + groups.indexOf(g)} className="stgh">{g}<span>{ng}品目</span></div>, (
            <div key={it.id} className={"stc" + (v !== undefined ? " done" : "") + (dragId === it.id ? " dragging" : "")}
              draggable={custom && arrange} onDragStart={(e) => { setDragId(it.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragId(null)}
              onDragOver={(e) => { if (custom && arrange && dragId !== null) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); if (dragId !== null && dragId !== it.id) moveItem(dragId, S.items.findIndex((x) => x.id === it.id)); setDragId(null); }}>
              {custom && arrange && (
                <div className="arr">
                  <span className="arr-no">{idx + 1}</span>
                  <button aria-label={`${it.n}を前へ`} title="前へ" disabled={idx === 0} onClick={() => moveItem(it.id, idx - 1)}><span className="arr-h">◀</span><span className="arr-v">▲</span></button>
                  <button aria-label={`${it.n}を後ろへ`} title="後ろへ" disabled={idx === items.length - 1} onClick={() => moveItem(it.id, idx + 1)}><span className="arr-h">▶</span><span className="arr-v">▼</span></button>
                  <button className="arr-end" aria-label={`${it.n}を先頭へ`} title="先頭へ" disabled={idx === 0} onClick={() => moveItem(it.id, 0)}><span className="arr-h">⇤先頭</span><span className="arr-v">⤒先頭</span></button>
                  <button className="arr-end" aria-label={`${it.n}を末尾へ`} title="末尾へ" disabled={idx === items.length - 1} onClick={() => moveItem(it.id, items.length - 1)}><span className="arr-h">末尾⇥</span><span className="arr-v">⤓末尾</span></button>
                </div>
              )}
              {full && !(custom && arrange) && <button type="button" className={"st-del" + (delArmed === it.id ? " danger" : "")} title="棚卸表から削除（数えた記録も表示されなくなります）" aria-label={`${it.n}を棚卸表から削除`} tabIndex={-1}
                onClick={() => delItem(it.id)} onBlur={() => setDelArmed(null)}>{delArmed === it.id ? "削除する" : "×"}</button>}
              <div className="stn">
                <div className="nm">{it.n || "（名前なし）"}</div>
                <div className="stm"><span className="nw">前回 {prev ? `${fmtDate(prev.date)} ${fmtQty(prev.qty)}${it.unit}` : "–"}</span></div>
                <div className="stm sub2">{[itemCat(it), it.st, it.vendor].filter(Boolean).join("・")}</div>
              </div>
              <div className="stq">
                <button type="button" className="inv-step" aria-label={`${it.n}を1減らす`} tabIndex={-1} onClick={() => step(it.id, v, -1)} disabled={!(+(v as number) > 0)}>−</button>
                <NumInput className="qin" mode="sum" enterKeyHint="next" label={`${it.n}の数量`} value={v as number | undefined} onChange={(x) => setCount(it.id, x)} />
                <button type="button" className="inv-step" aria-label={`${it.n}を1増やす`} tabIndex={-1} onClick={() => step(it.id, v, 1)}>＋</button><span className="u">{it.unit}</span>
                {full && <div className="amt">{v !== undefined ? yen((+v || 0) * it.price) + "円" : ""}</div>}
              </div>
            </div>
          )]; })}</div>
          {full && dv.n > 0 && (
            <div className="sttot">{mo}月{countDay}日の棚卸金額（{dv.n}品目）{ITEM_CATS.filter((k) => dv.byCat[k]).map((k) => `　${k} ${yen(dv.byCat[k])}円`).join("")}　<b>合計 {yen(dv.total)}円</b></div>
          )}
          <Note>数えていない品目は空のままにしてください。月末の棚卸を入れると、下の「棚卸を反映した原価」が計算されます。</Note>
          {countDays.length > 0 && (
            <Note>この月の棚卸：{countDays.map((d) => (
              <button key={d} className={"linkbtn" + (d === countDay ? " on" : "")} onClick={() => setCountDay(d)}>
                {mo}/{d}{full ? `（${yen(dayValue(S, S.month, d).total)}円）` : ""}
              </button>
            ))}</Note>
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
          <Note>実際の原価 ＝ 月初在庫 ＋ 当月の仕入 − 月末在庫。前月と当月の両方の棚卸があるときに計算します。消耗品は含めません。{Number.isFinite(countValue(S, S.month, false)) && `当月の棚卸金額（消耗品を含む）：${yen(countValue(S, S.month, false))}円`}</Note>
        </section>
      )}

      {full && (
        <section className={"setsec" + (setOpen ? "" : " closed")}>
          <div className="sethead"><h2>品目の設定</h2>
            <button aria-expanded={setOpen} onClick={() => setShowSet(!showSet)}>{setOpen ? "品目の設定を閉じる" : `品目の設定を開く（${S.items.length}品目）`}</button>
          </div>
          {setOpen && (<>
          <datalist id="vendor-list">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
          <div className="stgrid set">{S.items.map((it) => it.ing ? (
            <div key={it.id} className="stc set linked">
              <div className="row1"><span className="nm">{it.n}</span><button className={"del" + (delArmed === it.id ? " danger" : "")} onClick={() => delItem(it.id)} onBlur={() => setDelArmed(null)}>{delArmed === it.id ? "本当に削除" : "削除"}</button></div>
              <div className="ingnote"><span className="ingtag">食材管理・{BASIS_LABEL[it.basis ?? "order"]}</span>{it.missing && <span className="warn-s">食材管理から削除済み（最後の単価で計算）</span>}
                {(() => { const g = it.ing ? ingBy.get(it.ing) : undefined; const m = g ? ingMissing(g) : []; return m.length > 0 && <span className="warn-s">{m.map((k) => MISSING_LABEL[k]).join("・")}が未入力（本部が入力します{m.includes("price") ? "。それまで0円で計算" : ""}）</span>; })()}</div>
              <div className="row2">
                <select value={it.cat} onChange={(e) => setItem(it.id, (x) => { x.cat = e.target.value; })} aria-label="分類">{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select>
                <span className="vd">{it.vendor || "–"}</span>
                <span className="pr">{(Math.round(it.price * 100) / 100).toLocaleString("ja-JP")}円／{it.unit}</span>
              </div>
            </div>
          ) : (
            <div key={it.id} className="stc set">
              <div className="row1"><input type="text" maxLength={40} className="nmi" placeholder="品目名" aria-label="品目名" value={it.n} onChange={(e) => setItem(it.id, (x) => { x.n = e.target.value; })} /><button className={"del" + (delArmed === it.id ? " danger" : "")} onClick={() => delItem(it.id)} onBlur={() => setDelArmed(null)}>{delArmed === it.id ? "本当に削除" : "削除"}</button></div>
              <div className="row2">
                <select value={it.cat} onChange={(e) => setItem(it.id, (x) => { x.cat = e.target.value; })} aria-label="分類">{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select>
                <input type="text" maxLength={40} className="vdi" list="vendor-list" placeholder="取引先" aria-label="取引先" value={it.vendor} onChange={(e) => setItem(it.id, (x) => { x.vendor = e.target.value; })} />
              </div>
              <div className="row2">
                <label className="lb">単価<NumInput className="qin" value={it.price} onChange={(v) => setItem(it.id, (x) => { x.price = +v || 0; })} />円／</label>
                <input type="text" maxLength={8} className="ui" aria-label="単位" value={it.unit} onChange={(e) => setItem(it.id, (x) => { x.unit = e.target.value; })} />
              </div>
              <div className="row2">
                <label className="lb">保存方法<select value={it.st ?? ""} onChange={(e) => setItem(it.id, (x) => { if (e.target.value) x.st = e.target.value; else delete x.st; })}><option value="">未設定</option>{STORAGES.map((k) => <option key={k}>{k}</option>)}</select></label>
              </div>
            </div>
          ))}</div>
          <div className="tools"><button className="primary" onClick={() => setIshow(!ishow)}>{ishow ? "食材管理からの追加を閉じる" : "＋ 食材管理から追加"}</button><button onClick={addItem}>＋ 品目を手入力で追加</button></div>
          {ishow && (
            <div className="ingpick">
              {ings === null ? <Loading label="食材管理の一覧を読み込み中…" /> : ings.length === 0 ? <Empty icon="list" title="食材管理に食材がまだありません">本部の「食材管理」で登録してください。</Empty> : (<>
                <div className="acc-bar">
                  <label className="inline">検索<input type="text" value={iq} onChange={(e) => setIq(e.target.value)} placeholder="商品名・業者名" /></label>
                  <label className="inline">数え方<select value={ib} onChange={(e) => setIb(e.target.value as Basis)}><option value="order">発注単位（納品価格で計算）</option><option value="use">使用単位（使用単位あたりの価格で計算）</option></select></label>
                  <label className="inline">分類<select value={ic} onChange={(e) => setIc(e.target.value)}>{ITEM_CATS.map((k) => <option key={k}>{k}</option>)}</select></label>
                  <span className="sub">{cands.length}品目</span>
                </div>
                <div className="stgrid pick">{cands.map((g) => { const done = linked.has(`${g.id}|${ib}`); return (
                  <div key={g.id} className="stc">
                    <div className="stn">
                      <div className="nm">{g.name}</div>
                      <div className="stm">{g.vendor || "–"}{g.detail ? `　${g.detail}` : ""}</div>
                    </div>
                    <div className="stq">
                      <span className="pr">{g.price === null ? <span className="warn-s">金額未入力</span> : `${(Math.round(ingPrice(g as Ingredient, ib) * 100) / 100).toLocaleString("ja-JP")}円／${ingUnit(g as Ingredient, ib)}`}</span>
                      {done ? <span className="mute">追加済み</span> : <button onClick={() => addIng(g)}>追加</button>}
                    </div>
                  </div>
                ); })}</div>
              </>)}
            </div>
          )}
          <Note>食材管理にない食材は、画面上部の「＋ 食材を登録」で商品名・業者・分類・保存方法を入れて登録できます（金額・発注単位・使用単位は分かれば入力。未入力のときは本部が入力し、それまで棚卸の金額は0円で計算します）。単価は棚卸金額の計算に使います。食材管理から追加した品目は、名前・単位・取引先・単価が食材管理と連動します（食材管理で単価を変えると、棚卸金額もその単価で計算されます）。「発注単位」で数えると納品価格、「使用単位」で数えると使用単位あたりの価格で計算します。手入力の品目は、ここで単価を入力してください。</Note>
          </>)}
        </section>
      )}
    </main>
  );
}
