"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyExt } from "@/lib/company";
import { calc, monthlyTotal, swap, yen } from "@/lib/logic";
import { useStore } from "@/lib/useStore";
import SyncBadge, { syncLabel } from "./SyncBadge";
import DayTable from "./DayTable";
import { BreakDialog, PasswordDialog, PersonDialog, VendorDialog } from "./Dialogs";
import Monthly from "./Monthly";
import { AlertBar } from "./NumInput";
import Icon from "./Icon";
import PanelDialog from "./PanelDialog";
import Pies from "./Pies";
import Settings from "./Settings";
import Summary, { Kpi } from "./Summary";
import { Role, StoreNav, canManage } from "./StoreShell";
import { notify } from "@/lib/notify";
import { applyDayShift, dayShiftPlan, parseShift } from "@/lib/ops";
import Note from "./ui/Note";
import TodayPanel from "./TodayPanel";

type PersonTarget = { kind: "st" | "pt"; id: number | null };

export default function App({ storeId, storeName, role = "manager" }: { storeId?: string; storeName?: string; role?: Role }) {
  const { S: raw, update, status, note, ext } = useStore(storeId, storeId ? role : undefined);
  // 表示と計算には、会社設定（勤務形態）と社員給与ページの給与を当てはめた状態を使う（保存は raw に対して行う）
  const S = useMemo(() => applyExt(raw, ext), [raw, ext]);
  const full = canManage(role); // スタッフは、給与・人件費・目標などの設定を見られない
  const c = useMemo(() => calc(S), [S]);
  const [vendor, setVendor] = useState<{ cat: string; id: number | null } | null>(null);
  const [person, setPerson] = useState<PersonTarget | null>(null);
  const [brk, setBrk] = useState<{ kind: "st" | "pt"; id: number; day: number } | null>(null);
  const [auth, setAuth] = useState<{ run: () => void } | null>(null); // パスワード確認のあとに実行する処理
  const [showPay, setShowPay] = useState(false);                     // 給与の表示（保存しない）
  const [panel, setPanel] = useState<"pies" | "monthly" | null>(null); // 円グラフ・月次の経費のダイアログ

  /* ----- 元に戻す・やり直し（日計表の入力欄・店休日・シフト反映。最大50件）-----
   * 変えたマスだけを記録して戻すので、ほかの人が同じ月の別のマスに入れた内容は消さない。
   * 同じマスに続けて入力した分（1文字ずつの入力）は、1回にまとめる */
  type Chg = { m: string; d: number; k: string; a: unknown; b: unknown };
  const hist = useRef<Chg[][]>([]), fut = useRef<Chg[][]>([]), lastCell = useRef({ id: "", at: 0 });
  const [hN, setHN] = useState(0), [fN, setFN] = useState(0);
  const record = (chg: Chg[]) => {
    const ch = chg.filter((c) => c.a !== c.b);
    if (!ch.length) return;
    const now = Date.now(), id = ch.length === 1 ? `${ch[0].m}|${ch[0].d}|${ch[0].k}` : "";
    const top = hist.current[hist.current.length - 1];
    if (id && lastCell.current.id === id && now - lastCell.current.at < 4000 && top?.length === 1) top[0].b = ch[0].b; // 同じマスへの続けての入力
    else { hist.current.push(ch); if (hist.current.length > 50) hist.current.shift(); }
    lastCell.current = { id, at: now };
    fut.current = []; setHN(hist.current.length); setFN(0);
  };
  const cellSet = (d: typeof raw, c: Pick<Chg, "m" | "d" | "k">, v: unknown) => {
    const m = d.data[c.m]; if (!m) return;
    if (c.k === "__closed") { if (v) m.closed[c.d] = true; else delete m.closed[c.d]; return; }
    const a = (m.days[c.d] ??= {});
    if (v === undefined) delete a[c.k]; else a[c.k] = v as never;
  };
  /** 記録した変更を戻す（dir=-1）・やり直す（dir=1）。戻した月を表示する */
  const replay = (chg: Chg[], dir: -1 | 1) => update((d) => { chg.forEach((c) => cellSet(d, c, dir < 0 ? c.a : c.b)); d.month = chg[0].m; });
  const undo = () => { const c = hist.current.pop(); if (!c) return; fut.current.push(c); lastCell.current = { id: "", at: 0 }; replay(c, -1); setHN(hist.current.length); setFN(fut.current.length); notify("1つ前の入力に戻しました。"); };
  const redo = () => { const c = fut.current.pop(); if (!c) return; hist.current.push(c); lastCell.current = { id: "", at: 0 }; replay(c, 1); setHN(hist.current.length); setFN(fut.current.length); };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return; // 入力欄の中では、文字の取り消し（ブラウザの機能）を優先
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); } else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  });

  const setVal = (day: number, key: string, value: string) =>
    update((d) => {
      const days = d.data[d.month].days;
      const before = days[day]?.[key];
      (days[day] ??= {})[key] = key === "w" ? value : value === "" ? "" : +value;
      record([{ m: d.month, d: day, k: key, a: before, b: days[day][key] }]);
    });
  /** 1つの入力で、同じ日の複数の欄を変える（売上を1日合計で入力：前半の欄に入れて後半を空にする）。変わった欄だけを記録する */
  const setVals = (day: number, kv: Record<string, string>) =>
    update((d) => {
      const a = (d.data[d.month].days[day] ??= {});
      const chg: Chg[] = [];
      Object.entries(kv).forEach(([key, value]) => {
        const before = a[key], next = value === "" ? "" : +value;
        if ((before ?? "") === next) return;
        a[key] = next;
        chg.push({ m: d.month, d: day, k: key, a: before, b: next });
      });
      record(chg);
    });
  /** 日計表の「シフト反映」：その日のシフトを、社員・アルバイトの開始・終了にそのまま写す（入力済みでも上書き。休憩はそのまま） */
  const keys = [...S.staffs.map((p) => "s" + p.id), ...S.parts.map((p) => "p" + p.id)];
  const month = S.data[S.month];
  const shiftDays = useMemo(() => new Set(Object.entries(month?.shifts ?? {})
    .filter(([, row]) => keys.some((k) => parseShift(row[k]))).map(([d]) => +d)), [month, keys.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const onShift = (day: number) => {
    const md = `${+S.month.split("-")[1]}/${day}`;
    const plan = dayShiftPlan(month, day, keys);
    if (!plan.set.length) { notify(plan.same ? `${md} の勤務時間は、すでにシフトと同じです。` : `${md} に反映するシフトはありません。`); return; }
    if (plan.over && !window.confirm(`${md} の勤務時間に、シフトを反映します。\n入力済みの ${plan.over}人 の開始・終了時間は、シフトの時間で上書きされます（休憩時間はそのままです）。よろしいですか？`)) return;
    update((d) => {
      const m = d.data[d.month], ks = plan.set.flatMap(({ key }) => [key + "st", key + "en"]);
      const before = ks.map((k) => m.days[day]?.[k]);
      applyDayShift(m, day, plan.set);
      record(ks.map((k, i) => ({ m: d.month, d: day, k, a: before[i], b: m.days[day][k] })));
    });
    notify(`${md} のシフトを、${plan.set.length}人の勤務時間に反映しました。`);
  };
  const setClosed = (day: number, closed: boolean) =>
    update((d) => { const m = d.data[d.month], before = !!m.closed[day]; if (closed) m.closed[day] = true; else delete m.closed[day]; record([{ m: d.month, d: day, k: "__closed", a: before, b: closed }]); });
  const moveVendor = (cat: string, id: number, dir: -1 | 1) =>
    update((d) => { const L = d.data[d.month].vends[cat]; swap(L, L.findIndex((v) => v.id === id), dir); });
  const movePerson = (kind: "st" | "pt", id: number, dir: -1 | 1) =>
    !full ? notify("並び替えは、店長または本部が行います。") : update((d) => { const L = kind === "st" ? d.staffs : d.parts; swap(L, L.findIndex((p) => p.id === id), dir); });

  /** 追加はそのまま、編集（✎）はパスワード確認のあとにダイアログを開く */
  const onPerson = (kind: "st" | "pt", id: number | null) =>
    !full ? notify("社員・アルバイトの追加と編集は、店長または本部が行います。")
      : id == null ? setPerson({ kind, id }) : setAuth({ run: () => setPerson({ kind, id }) });
  /** 詳細情報（給与・時給、支払い方法、分類、人件費の金額）の表示はパスワード確認が必要。非表示にするときは不要 */
  const togglePay = () => (showPay ? setShowPay(false) : setAuth({ run: () => setShowPay(true) }));
  const onVendor = (cat: string, id: number | null) => setVendor({ cat, id });
  const [yy, mm] = S.month.split("-");
  const ymLabel = `${yy}年${+mm}月`;


  if (status === "loading" || status === "locked") { // 読み込みが終わるまで（サーバー側の描画とも同じ見た目）
    return (
      <main>
        <h1>{storeName ? `${storeName} 日計表` : "日計表"}</h1>
        <p className="sub">{status === "locked" ? "ログインの有効期限が切れたか、ログインしていません。" : syncLabel(status)}</p>
        {status === "locked" && storeId && <p><a className="btnlink" href={`/stores/${storeId}`}>店舗ページでログインする</a></p>}
      </main>
    );
  }

  return (
    <main>
      <AlertBar />
      {storeId && <StoreNav id={storeId} role={role} current="daily" />}
      <div className="top">
        <h1>{storeName ?? S.store} 日計表　{ymLabel}</h1>
        <div className="topbtns">
          <span className="undo-btns">
            <button type="button" onClick={undo} disabled={!hN} title="1つ前の入力に戻す（Ctrl+Z）">↩ 戻る</button>
            <button type="button" onClick={redo} disabled={!fN} title="戻した入力をやり直す（Ctrl+Y）">進む ↪</button>
          </span>
          <SyncBadge status={status} note={note} />
          <label className="topmonth">対象月
            <input type="month" value={S.month} onChange={(e) => e.target.value && update((d) => { d.month = e.target.value; })} />
          </label>
          {full && <button className="paybtn" onClick={togglePay}>{showPay ? "詳細情報非表示" : "詳細情報表示"}</button>}
        </div>
      </div>

      <TodayPanel S={S} c={c} onJump={(d) => window.dispatchEvent(new CustomEvent("dt-jump", { detail: d }))} />
      {full && <Settings S={S} update={update} />}{/* 月の設定：画面の上に常に出す（編集はダイアログで） */}
      <Kpi S={S} c={c} />
      {full ? <>
        <section><h2>月間サマリー</h2><Summary S={S} c={c} /></section>
        {/* 円グラフ・月次の経費はボタンで開くダイアログに出す */}
        <div className="dt-tools">
          <button type="button" onClick={() => setPanel("pies")}><Icon name="fl" size={20} /> 円グラフ<small>経費の割合・仕入れの分類別内訳</small></button>
          <button type="button" onClick={() => setPanel("monthly")}><Icon name="tax" size={20} /> 月次の経費<small>月額合計 {yen(monthlyTotal(S.data[S.month]))}円</small></button>
        </div>
      </> : <Note>スタッフとしてログインしています。売上・来客・経費・勤務時間を入力できます（人件費と各種設定は、店長と本部だけが見られます）。</Note>}

      <section>
        <h2>日計表</h2>
        <DayTable S={S} c={c} showPay={full && showPay} hideLabor={!full} setVal={setVal} setVals={setVals} setClosed={setClosed} onVendor={onVendor} onPerson={onPerson} onBreak={(kind, id, day) => setBrk({ kind, id, day })}
          moveVendor={moveVendor} movePerson={movePerson} onShift={onShift} shiftDays={shiftDays} />
      </section>

      {panel === "pies" && <PanelDialog wide title={`円グラフ（経費の割合・仕入れの分類別内訳）　${ymLabel}`} onClose={() => setPanel(null)}><Pies S={S} c={c} /></PanelDialog>}
      {panel === "monthly" && <PanelDialog wide title={`月次の経費（月額）　${ymLabel}`} onClose={() => setPanel(null)}>
        <Monthly S={S} showDetail={showPay} update={update} onVendor={onVendor} onMove={moveVendor} readOnly={!full} />
      </PanelDialog>}
      {vendor && <VendorDialog key={`${vendor.cat}-${vendor.id}`} S={S} cat={vendor.cat} id={vendor.id} update={update} onClose={() => setVendor(null)} />}
      {brk && <BreakDialog key={`${brk.kind}-${brk.id}-${brk.day}`} S={S} kind={brk.kind} id={brk.id} day={brk.day} update={update} onClose={() => setBrk(null)} />}
      {person && <PersonDialog key={`${person.kind}-${person.id}`} S={S} kind={person.kind} id={person.id} update={update} employees={ext?.employees ?? null} onClose={() => setPerson(null)} />}
      {auth && <PasswordDialog S={S} update={update} onOk={() => { const f = auth.run; setAuth(null); f(); }} onClose={() => setAuth(null)} />}
    </main>
  );
}
