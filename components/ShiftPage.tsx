"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyExt } from "@/lib/company";
import { State, calc, ensureMonth, ptStepOf, setMonthTarget, setWageFrom, targetsOf } from "@/lib/logic";
import { notify } from "@/lib/notify";
import {
  CN, JC, PAL, Period, WD, cost, hhmmText, hrs, iso, isHoliday, members, nameFs, nh, nowPeriod, parseHHMM, pkey, shiftText, toHHMM,
  range, removeMember, shiftCost, shiftPeriod, win, extState, yearPay, yenS, yenK, ymOf, type Member, DEFAULT_WIN, periodLabel as pLabel,
} from "@/lib/shift";
import { useStore } from "@/lib/useStore";
import { useShiftWinState } from "@/lib/useShiftWin";
import { ZOOM_MAX, ZOOM_MIN, useTableZoom } from "@/lib/useTableZoom";
import SyncBadge from "./SyncBadge";
import { AlertBar } from "./NumInput";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";
import TimeField from "./TimeField";
import HHMMInput from "./HHMMInput";
import Icon from "./Icon";
import ShiftJpgDialog, { JpgCost } from "./ShiftJpgDialog";
import ShiftDutyBulkDialog, { DUTY_NONE, dutyChanges } from "./ShiftDutyBulkDialog";
import ShiftExtDialog from "./ShiftExtDialog";

/** 開始・終了の入力（文字）を確かめる。ok なら数値の a・b、だめなら msg */
function span(sa: string, sb: string): { ok: true; a: number; b: number } | { ok: false; msg: string } {
  const a = parseHHMM(sa), b = parseHHMM(sb); // 4桁の数字（1600＝16:00）
  if (a.err) return { ok: false, msg: `開始：${a.err}` };
  if (b.err) return { ok: false, msg: `終了：${b.err}` };
  if (b.v! <= a.v!) return { ok: false, msg: "終了は開始より後の時刻を入力してください（日をまたぐときは2400以降：2500＝翌1:00）。" };
  return { ok: true, a: a.v!, b: b.v! };
}
/** 勤務時間の表示（小数第2位まで） */
const hrsTxt = (h: number) => String(Math.round(h * 100) / 100);

/**
 * 全シフト一括設定の入力欄（1つのマスに開始・終了の2つ）。4桁の数字（1600＝16:00）。
 * 4桁を打つと次の欄へ自動で移る（開始→終了→次の日の開始…）。Enter でも次の欄へ（Shift+Enter で前へ）
 */
function GridInput({ value, label, bad, onChange, onMove, step }: { value: string; label: string; bad: boolean; onChange: (v: string) => void; onMove: (el: HTMLInputElement, dir: 1 | -1) => void; step?: number }) {
  return <HHMMInput text value={value} label={label} invalid={bad} onChange={onChange} onMove={onMove} onFull={(el) => onMove(el, 1)} step={step}
    onRound={(a, b) => notify(`${label}：${hhmmText(a)} を ${hhmmText(b)} に繰り上げました（時給は${step}分単位で計算するため）`, "info")} />;
}

type Req = Record<string, { at: string; days: Record<string, string> }>;
const pal = (c: number) => JC[((c % PAL) + PAL) % PAL];
const nameBg = (p: { bg?: number }) => (p.bg != null ? { background: pal(p.bg)[0], color: pal(p.bg)[1] } : undefined);
const rt = (c: number, sl: number) => (sl > 0 ? ((c / sl) * 100).toFixed(1) + "%" : "—");
const rt0 = (c: number, sl: number) => (sl > 0 ? Math.round((c / sl) * 100) + "%" : "—"); // 表を縮小したとき用（小数なし）

/** 縮小（全体を見渡す段階）のときのマスの文字：始まりの時刻だけ。ちょうどの時は「13」、それ以外は「17:30」 */
const shortStart = (t: string) => { const [hh, mm] = (t.split("-")[0] || "").split(":"); return mm && mm !== "00" ? <>{hh}<sup>{mm}</sup></> : hh; };

export default function ShiftPage({ id }: { id: string }) {
  return <StoreShell id={id} prefetch title="シフト表">{({ name, role }) => <Shift id={id} name={name} role={role} />}</StoreShell>;
}

/** 色を選ぶボタンの列 */
function ColorPick({ value, onPick, allowNone }: { value: number | null; onPick: (c: number | null) => void; allowNone?: boolean }) {
  return (
    <div className="colors">
      {allowNone && <button type="button" className={value == null ? "on" : ""} onClick={() => onPick(null)}>なし</button>}
      {JC.map((c, k) => <button key={k} type="button" className={value === k ? "on" : ""} style={{ background: c[0], color: c[1] }} onClick={() => onPick(k)}>{CN[k]}</button>)}
    </div>
  );
}

function Shift({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S: raw, update, status, ext } = useStore(id, role);
  const [shiftWin, setShiftWin] = useShiftWinState(id);
  const [extOpen, setExtOpen] = useState<false | "set" | "close">(false); // 提出期間の延長のダイアログ（close＝延長を途中で締め切る確認から開く）
  // 表示と計算には、会社設定と社員給与ページの給与を当てはめた状態を使う（元に戻す・保存は raw に対して行う）
  const S = useMemo(() => applyExt(raw, ext), [raw, ext]);
  const full = canManage(role);
  // 期間の日数（1週間・10日ごと・半月・1か月）と提出期限は店舗ごと（本部の全店舗設定）
  const cfg = shiftWin ?? DEFAULT_WIN, half = cfg.unit === "half";
  const [P, setP] = useState<Period>(nowPeriod);
  // 設定を読み込んだら、今日を含む期間を出す（日数が半月でない店舗のため）
  const unitKey = shiftWin ? `${shiftWin.unit}:${shiftWin.wd}` : "";
  useEffect(() => { if (unitKey) setP(nowPeriod(shiftWin!)); }, [unitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const ym = ymOf(P.y, P.m);
  const ready = status !== "loading" && status !== "locked";

  // 表示中の期間の月を「対象月」にする（日計表の目標・人件費の計算と合わせるため）
  useEffect(() => { if (ready && S.month !== ym) update((d) => { d.month = ym; }); }, [ready, ym, S.month, update]);

  /* ----- 元に戻す・やり直し（最大50件。同じ入力欄への続けての入力は1回にまとめる） ----- */
  const zm = useTableZoom("nk:shiftZoom", "table.shift"); // シフト表だけの拡大・縮小（スマホは2本指で広げる／つまむ）
  const hist = useRef<State[]>([]), fut = useRef<State[]>([]), lastTag = useRef({ t: "", at: 0 });
  const [hN, setHN] = useState(0), [fN, setFN] = useState(0);
  const sRef = useRef(raw); sRef.current = raw;
  const ymRef = useRef(ym); ymRef.current = ym;
  const edit = useCallback((fn: (d: State) => void, tag?: string) => {
    const now = Date.now(), lt = lastTag.current;
    if (!(tag && lt.t === tag && now - lt.at < 1500)) { hist.current.push(sRef.current); if (hist.current.length > 50) hist.current.shift(); }
    lastTag.current = { t: tag || "", at: now };
    fut.current = []; setHN(hist.current.length); setFN(0);
    update((d) => { ensureMonth(d, d.month); ensureMonth(d, ymRef.current); fn(d); });
  }, [update]);
  const restore = (to: State) => update((d) => { const mo = d.month; Object.assign(d, structuredClone(to)); d.month = mo; });
  const undo = () => { const prev = hist.current.pop(); if (!prev) return; fut.current.push(sRef.current); lastTag.current = { t: "", at: 0 }; restore(prev); setHN(hist.current.length); setFN(fut.current.length); };
  const redo = () => { const nxt = fut.current.pop(); if (!nxt) return; hist.current.push(sRef.current); lastTag.current = { t: "", at: 0 }; restore(nxt); setHN(hist.current.length); setFN(fut.current.length); };
  useEffect(() => {
    if (!full) return;
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); } else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  });

  /* ----- 画面の状態 ----- */
  const [dlg, setDlg] = useState<{ key: string; d: Date; a: string; b: string; t: string } | null>(null); // a・b：入力中の4桁の数字（1730＝17:30）
  const [last, setLast] = useState({ a: 13, b: 22 });
  // 一括入力（1人のスタッフに、選んだ日へ同じ勤務時間を入れる）
  // スタッフごとの一括入力。mode＝time：勤務時間（ポジションも一緒に入れられる）、duty：ポジションだけ。pos＝入れるポジション（""＝変えない、DUTY_NONE＝ポジションなし）
  const [bulk, setBulk] = useState<{ key: string; n: string; a: string; b: string; days: number[]; mode: "time" | "duty"; pos: string } | null>(null);
  const [dutyBulk, setDutyBulk] = useState(false); // ポジションの一括設定
  const [ask, setAsk] = useState<{ text: string; run: () => void } | null>(null); // 確認（ブラウザの confirm は使わない）
  const [ed, setEd] = useState<{ key: string; n: string; kind: "st" | "pt"; bg: number | null; fs: number | ""; linked?: boolean } | null>(null);
  const [nn, setNn] = useState(""), [nr, setNr] = useState<"pt" | "st">("pt"), [nw, setNw] = useState("1200"), [nbg, setNbg] = useState<number | null>(null), [nemp, setNemp] = useState("");
  const [nd, setNd] = useState(""), [pick, setPick] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]), [bw, setBw] = useState("");
  const [per, setPer] = useState(10), [jpgOpen, setJpgOpen] = useState(false);
  const [jpgCost, setJpgCost] = useState<JpgCost>({ cost: false, rate: false }); // JPGに人件費を入れるか（前回の選び方を覚える）
  const [req, setReq] = useState<Req>({});
  // 全シフト一括設定：表のマスに直接入力する（g：入力中の文字 キー→日→[開始, 終了]、orig：始めたときの値、err：誤りのあるマス）
  const [grid, setGrid] = useState<{ g: Record<string, Record<number, [string, string]>>; orig: Record<string, Record<number, string>>; err: string[] } | null>(null);
  // 表示の段階（縮小しても文字は小さくしすぎず、中身を減らして見切れないようにする）。一括設定中はいつもふだんの表示
  const zl = grid ? "n" : zm.level;
  const yc = zl === "n" ? yenS : yenK; // 縮小中の金額は「16.4万」のように短く
  // 全シフト一括設定の途中で、ページを閉じる・移動しようとしたら確認する
  useEffect(() => {
    if (!grid) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h);
  }, [grid]);
  useEffect(() => { try { const v = +(localStorage.getItem("jpgPer:" + id) || ""); if (v >= 1) setPer(v); } catch { /* 無視 */ } }, [id]);
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem("jpgCost:" + id) || "null"); if (v && typeof v === "object") setJpgCost({ cost: v.cost === true, rate: v.rate === true }); } catch { /* 無視 */ } }, [id]);

  const key = pkey(P.y, P.m, P.h, cfg);
  const loadReq = useCallback(() => {
    fetch(`/api/stores/${id}/requests?key=${key}`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => setReq(j?.requests ?? {})).catch(() => {});
  }, [id, key]);
  useEffect(() => { loadReq(); }, [loadReq]);
  const c = useMemo(() => calc(S), [S]);
  const M = useMemo(() => members(S), [S]);
  const ds = range(P.y, P.m, P.h, cfg);
  const sc = useMemo(() => shiftCost(S, c, P.y, P.m), [S, c, P.y, P.m]);

  if (!ready) {
    return (
      <main>
        <h1>{name} シフト表</h1>
        <p className="sub">{status === "locked" ? "ログインの有効期限が切れたか、ログインしていません。" : "読み込み中…"}</p>
        {status === "locked" && <p><a className="btnlink" href={`/stores/${id}`}>店舗ページでログインする</a></p>}
      </main>
    );
  }

  const [wa, wb] = win(P.y, P.m, P.h, cfg); // 提出期間（本部の全店舗設定で店舗ごとに決める。延長していれば延ばした後）
  const xs = extState(P, cfg), extN = xs.cur; // 表示中の期間の延長（延ばした日数・途中で締め切ったか・いま延長分の受付中か）
  const hmS = (d: Date) => `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const tStep = ptStepOf(S); // 時給を加算する単位（本部の「アルバイト給与」で店舗ごと）。区切りでない時刻は、この単位に繰り上げて入れる
  const md = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日`;
  const cell = (p: Member, d: Date) => S.data[ym]?.shifts?.[d.getDate()]?.[p.key] || "";
  const dutyName = (p: Member, d: Date) => S.data[ym]?.duty?.[d.getDate()]?.[p.key] || "";
  const dutyC = (n: string) => S.duties.find((x) => x.name === n);
  const sum = (p: Member, f: (v: string) => number) => ds.reduce((a, d) => a + f(cell(p, d)), 0);
  const selected = M.filter((p) => sel.includes(p.key));
  const allOn = M.length > 0 && selected.length === M.length;
  const periodLabel = pLabel(P, cfg).replace(/（.*$/, "");

  /* ----- シフトの入力 ----- */
  const open = (p: Member, d: Date) => {
    if (!full) return;
    const v = cell(p, d), [a, b] = v.includes("-") ? v.split("-").map(Number) : [last.a, last.b];
    setDlg({ key: p.key, d, a: toHHMM(a), b: toHHMM(b), t: `${p.n}　${d.getMonth() + 1}月${d.getDate()}日` });
  };
  const put = (v: string) => {
    if (!dlg) return;
    const day = dlg.d.getDate(), k = dlg.key;
    edit((x) => {
      const m = x.data[ym];
      const row = (m.shifts![day] ??= {});
      if (v) row[k] = v; else delete row[k];
      if (!v.includes("-") && m.duty![day]) delete m.duty![day][k];
    });
    const t = span(dlg.a, dlg.b);
    if (v.includes("-") && t.ok) setLast({ a: t.a, b: t.b });
    setDlg(null);
  };
  /** 一括入力を開く（最後に使った勤務時間を初期値にする） */
  const openBulk = (p: Member, mode: "time" | "duty" = "time") => setBulk({ key: p.key, n: p.n, a: toHHMM(last.a), b: toHHMM(last.b), days: [], mode, pos: mode === "duty" ? S.duties[0]?.name ?? "" : "" });
  /** 一括入力を反映する：選んだ日に「開始-終了」を入れる（v が "休" なら休み）。その日の入力は上書き */
  const applyBulk = (v: string) => {
    if (!bulk || !bulk.days.length) return;
    const { key, days, pos } = bulk;
    const withPos = v.includes("-") && !!pos; // 勤務時間と一緒にポジションも入れる
    edit((x) => {
      const m = x.data[ym];
      days.forEach((day) => {
        (m.shifts![day] ??= {})[key] = v;
        if (v === "休" && m.duty![day]) delete m.duty![day][key];
        if (withPos) { const row = (m.duty![day] ??= {}); if (pos === DUTY_NONE) delete row[key]; else row[key] = pos; }
      });
    });
    const t = span(bulk.a, bulk.b);
    if (v.includes("-") && t.ok) setLast({ a: t.a, b: t.b });
    notify(`${bulk.n}さんの${days.length}日分に「${v === "休" ? "休み" : t.ok ? `${hhmmText(t.a)}〜${hhmmText(t.b)}` : v}」${withPos ? (pos === DUTY_NONE ? "（ポジションなし）" : `（${pos}）`) : ""}を入れました。`);
    setBulk(null);
  };
  /** スタッフごとのポジションの一括設定：選んだ日の、勤務時間があるシフトに、選んだポジションを入れる（その日のポジションは置き換え） */
  const applyBulkDuty = () => {
    if (!bulk || !bulk.pos) return;
    const { key, n, pos } = bulk, days = bulk.days.filter((d) => hrs(S.data[ym]?.shifts?.[d]?.[key]) > 0);
    if (!days.length) return;
    edit((x) => {
      const m = x.data[ym];
      days.forEach((day) => { const row = (m.duty![day] ??= {}); if (pos === DUTY_NONE) delete row[key]; else row[key] = pos; });
    });
    notify(`${n}さんの${days.length}日分のポジションを「${pos === DUTY_NONE ? "ポジションなし" : pos}」にしました（「戻る」で取り消せます）。`);
    setBulk(null);
  };
  /** ポジションの一括設定を反映する：選んだ日の、勤務時間があるシフトに、スタッフごとに選んだポジションを入れる（「戻る」で取り消せる） */
  const applyDutyBulk = (plan: Record<string, string>, days: number[], over: boolean) => {
    const m0 = S.data[ym], ch = dutyChanges(m0?.shifts, m0?.duty, plan, days, over);
    if (!ch.length) { setDutyBulk(false); return; }
    edit((x) => {
      const m = x.data[ym];
      ch.forEach(({ day, key, to }) => { const row = (m.duty![day] ??= {}); if (to) row[key] = to; else delete row[key]; });
    });
    const ppl = new Set(ch.map((c) => c.key)).size;
    notify(`${ppl}人・${ch.length}件のシフトのポジションを設定しました（「戻る」で取り消せます）。`);
    setDutyBulk(false);
  };
  const setDuty = (p: Member, d: Date, v: string) => edit((x) => {
    const row = (x.data[ym].duty![d.getDate()] ??= {});
    if (v) row[p.key] = v; else delete row[p.key];
  });

  /* ----- スタッフ ----- */
  const orderNow = () => M.map((p) => p.key);
  const move = (i: number, j: number) => { if (j < 0 || j >= M.length) return; edit((x) => { const o = orderNow(); [o[i], o[j]] = [o[j], o[i]]; x.order = o; }); };
  const del = (p: Member) => setAsk({ text: `${p.n}さんを削除しますか？シフトと、日計表の勤務時間も消えます。`, run: () => { edit((x) => removeMember(x, p.key)); setSel((s) => s.filter((k) => k !== p.key)); } });
  // 社員は、社員給与ページに登録された社員から選ぶ（給与は社員給与ページの基本給と手当）
  const usedEmp = new Set(S.staffs.map((p) => p.emp).filter(Boolean) as string[]);
  const empChoices = (ext?.employees ?? []).filter((e) => !usedEmp.has(e.id));
  const addStaff = () => {
    if (nr === "st") {
      const e = empChoices.find((x) => x.id === nemp);
      if (!e) { notify("追加する社員を選んでください。"); return; }
      edit((x) => {
        const nid = Math.max(0, ...x.staffs.map((q) => q.id)) + 1;
        x.staffs.push({ id: nid, n: e.name, emp: e.id, ...(nbg != null ? { bg: nbg } : {}) });
        x.order = [...orderNow(), "s" + nid];
      });
      setNemp(""); setNbg(null);
      return;
    }
    const n = nn.trim(); if (!n) return;
    edit((x) => {
      const nid = Math.max(0, ...x.parts.map((q) => q.id)) + 1;
      x.parts.push({ id: nid, n, w: Math.max(0, +nw || 0), ...(nbg != null ? { bg: nbg } : {}) });
      x.order = [...orderNow(), "p" + nid];
    });
    setNn(""); setNbg(null);
  };
  const saveEd = () => {
    if (!ed) return;
    edit((x) => {
      const k = ed.key;
      const L = k.startsWith("s") ? x.staffs : x.parts, t = L.find((q) => q.id === +k.slice(1));
      if (!t) return;
      if (!t.emp) t.n = ed.n.trim(); // 社員給与ページとつながった社員の氏名は、社員給与ページで変える
      if (ed.fs) t.fs = ed.fs; else delete t.fs;
      if (ed.bg == null) delete t.bg; else t.bg = ed.bg;
    });
    setEd(null);
  };
  const setWage = (p: Member, v: string) => edit((x) => { const t = x.parts.find((q) => q.id === p.id); if (t) setWageFrom(t, x.month, Math.max(0, +v || 0)); }, "wage:" + p.key); // 表示中の月から（前の月は今までの時給）

  /* ----- ポジション ----- */
  const addDuty = () => {
    const n = nd.trim(); if (!n) return;
    if (S.duties.some((x) => x.name === n)) { notify("同じ名前のポジションがすでにあります。"); return; }
    edit((x) => { const u = x.duties.map((q) => q.c % PAL); let k = 0; while (k < PAL && u.includes(k)) k++; x.duties.push({ name: n, c: k < PAL ? k : x.duties.length % PAL }); });
    setNd("");
  };
  const delDuty = (n: string) => setAsk({ text: `「${n}」を削除しますか？このポジションを設定していたシフトは、ポジションが未選択に戻ります。`, run: () => edit((x) => {
    x.duties = x.duties.filter((q) => q.name !== n);
    Object.values(x.data).forEach((m) => Object.values(m.duty ?? {}).forEach((row) => Object.keys(row).forEach((k) => { if (row[k] === n) delete row[k]; })));
  }) });

  /* ----- 全シフト一括設定（表のマスに直接入力し、「登録」でまとめて反映） ----- */
  const startGrid = () => {
    const g: Record<string, Record<number, [string, string]>> = {}, orig: Record<string, Record<number, string>> = {};
    M.forEach((p) => {
      g[p.key] = {}; orig[p.key] = {};
      ds.forEach((d) => {
        const v = cell(p, d), n = d.getDate();
        orig[p.key][n] = v;
        g[p.key][n] = v.includes("-") ? (v.split("-").map(toHHMM) as [string, string]) : ["", ""]; // 4桁の数字で入力する
      });
    });
    setGrid({ g, orig, err: [] });
    setTimeout(() => (document.querySelector(".gmode input[data-gi]") as HTMLInputElement | null)?.focus(), 50);
  };
  const setG = (k: string, n: number, i: 0 | 1, v: string) => setGrid((x) => {
    if (!x) return x;
    const cur = x.g[k]?.[n] ?? ["", ""], nx: [string, string] = i ? [cur[0], v] : [v, cur[1]]; // 設定中に増えたスタッフも入力できる
    return { ...x, g: { ...x.g, [k]: { ...x.g[k], [n]: nx } }, err: x.err.filter((e) => e !== `${k}:${n}`) };
  });
  /** Enter：右の欄へ（開始→終了→次の日の開始…）。一番右まで行ったら、次のスタッフの一番左へ */
  const gridMove = (el: HTMLInputElement, dir: 1 | -1) => {
    const L = [...document.querySelectorAll<HTMLInputElement>(".gmode input[data-gi]")], i = L.indexOf(el), nx = L[i + dir];
    if (nx) { nx.focus(); nx.select(); }
    else if (dir === 1) (document.querySelector(".gbar .gsave") as HTMLButtonElement | null)?.focus(); // 最後の欄の次は「登録」
  };
  /** マスの入力を確かめて、保存する値にする（null：誤り。"" は空、"休" は休みのまま） */
  const gridValue = (k: string, n: number): string | null => {
    const [a, b] = grid!.g[k][n], o = grid!.orig[k]?.[n] ?? "";
    if (!a && !b) return o === "休" ? "休" : "";
    if (!a || !b) return null;
    const t = span(a, b);
    return t.ok ? `${t.a}-${t.b}` : null;
  };
  const gridChanges = () => {
    if (!grid) return { ch: [] as { k: string; n: number; v: string }[], err: [] as string[] };
    const ch: { k: string; n: number; v: string }[] = [], err: string[] = [];
    Object.keys(grid.g).forEach((k) => Object.keys(grid.g[k]).forEach((ns) => {
      const n = +ns, v = gridValue(k, n);
      if (v === null) err.push(`${k}:${n}`);
      else if (v !== (grid.orig[k]?.[n] ?? "")) ch.push({ k, n, v });
    }));
    return { ch, err };
  };
  /** 登録：誤りがなければ、変わったマスだけをまとめて反映する（「戻る」1回で取り消せる） */
  const saveGrid = () => {
    if (!grid) return;
    const { ch, err } = gridChanges();
    if (err.length) {
      setGrid({ ...grid, err });
      notify(`${err.length}か所のシフトに誤りがあります（赤い枠）。開始と終了を両方入れ、終了は開始より後の時刻にしてください（4桁の数字。2500＝翌1:00）。`);
      setTimeout(() => (document.querySelector(".gmode td.gerr input") as HTMLInputElement | null)?.focus(), 30);
      return;
    }
    if (ch.length) edit((x) => {
      const m = x.data[ym];
      ch.forEach(({ k, n, v }) => {
        const row = (m.shifts![n] ??= {});
        if (v) row[k] = v; else delete row[k];
        if (!v.includes("-") && m.duty![n]) delete m.duty![n][k];
      });
    });
    setGrid(null);
    notify(ch.length ? `シフトを登録しました（${ch.length}か所を変更）。` : "変更はありませんでした。");
  };
  const cancelGrid = () => {
    if (gridChanges().ch.length) setAsk({ text: "全シフト一括設定で入力した内容を取り消して、元の表示に戻します。よろしいですか？", run: () => setGrid(null) });
    else setGrid(null);
  };

  /* ----- 一括操作 ----- */
  const resetFor = (list: Member[], label: string) => {
    if (!list.length) return;
    setAsk({ text: `${label}の${periodLabel}のシフト（時間とポジション）をすべて消します。よろしいですか？（「戻る」で取り消せます）`, run: () => edit((x) => {
      const m = x.data[ym];
      list.forEach((p) => ds.forEach((d) => { delete m.shifts![d.getDate()]?.[p.key]; delete m.duty![d.getDate()]?.[p.key]; }));
    }) });
  };
  const setWages = () => {
    if (bw === "") { notify("変更後の時給を入力してください。"); return; }
    const w = Math.max(0, +bw || 0), t = selected.filter((p) => p.kind === "pt");
    if (!t.length) { notify("アルバイトが選択されていません（社員は時給を設定しません）。"); return; }
    const skip = selected.length - t.length;
    setAsk({ text: `選択中のアルバイト${t.length}人の時給を${Number(ym.slice(5))}月から${w}円に変更します（それより前の月は今までの時給のまま）。${skip ? `（社員${skip}人は対象外です）` : ""}よろしいですか？`, run: () => edit((x) => {
      x.parts.forEach((q) => { if (t.some((p) => p.id === q.id)) setWageFrom(q, x.month, w); }); // 表示中の月から
    }) });
  };
  const reflectReq = (list: Member[] = M) => {
    if (!list.some((p) => req[p.key])) { notify("反映できる希望がありません（提出済みのスタッフがいません）。"); return; }
    setAsk({ text: `提出された希望を、${list.length === M.length ? "全スタッフ" : `選択中の${list.length}人`}のシフト表に反映します。同じ日の既存のシフトは上書きされます。よろしいですか？`, run: () => edit((x) => {
      list.forEach((p) => { const q = req[p.key]; if (!q) return; Object.entries(q.days).forEach(([k, v]) => {
        const [yy, mm, dd] = k.split("-").map(Number); const mk = ymOf(yy, mm - 1);
        ensureMonth(x, mk); (x.data[mk].shifts![dd] ??= {})[p.key] = v;
      }); });
    }) });
  };
  /* ----- JPG出力：設定した人数ごとに画像を分ける（日付の見出しは、どの画像にも入れる）。
   * 共有用の画像なので、勤務時間（人ごとの合計時間）の列は出さない（マスのシフトの時間・ポジション・出勤人数は出す）。
   * 人件費（予定）・人件費率は、本部・店長が選んだときだけ、最後の画像の出勤人数の下に入れる ----- */
  const exportJpg = async (ds: Date[], PER: number, jc: JpgCost = { cost: false, rate: false }) => {
    setPer(PER); try { localStorage.setItem("jpgPer:" + id, String(PER)); } catch { /* 無視 */ }
    const JC2 = full ? jc : { cost: false, rate: false };
    if (full) { setJpgCost(JC2); try { localStorage.setItem("jpgCost:" + id, JSON.stringify(JC2)); } catch { /* 無視 */ } }
    const costRows = (JC2.cost ? 1 : 0) + (JC2.rate ? 1 : 0);
    const jpc = ds.reduce((a, d) => a + sc.dayCost(d), 0), jpt = ds.reduce((a, d) => a + sc.tgt(d), 0);
    const NW = 116, CW = 76, RH = 46, HH = 44, TT = 56, pad = 16, k = 2;
    const pages = Math.max(1, Math.ceil(M.length / PER));
    const full0 = range(P.y, P.m, P.h, cfg), all = ds.length === full0.length;
    const base = `shift_${P.y}-${String(P.m + 1).padStart(2, "0")}_` + (half ? String(P.h + 1) : `${full0[0].getDate()}-${full0[full0.length - 1].getDate()}`) + (all ? "" : `_${ds[0].getDate()}-${ds[ds.length - 1].getDate()}`);
    const F = '"Hiragino Sans","Yu Gothic",Meiryo,sans-serif';
    for (let pg = 0; pg < pages; pg++) {
      const list = M.slice(pg * PER, (pg + 1) * PER), isLast = pg === pages - 1, n = list.length;
      const W = pad * 2 + NW + CW * ds.length, H = pad * 2 + TT + HH + RH * n + (isLast ? 34 + costRows * 34 + (costRows ? 30 : 0) : 0) + 44;
      const cv = document.createElement("canvas"); cv.width = W * k; cv.height = H * k;
      const g = cv.getContext("2d"); if (!g) return; g.scale(k, k);
      const tx = (t: string, x: number, y: number, f: string, co: string, al: CanvasTextAlign = "center", mw?: number) => { g.font = f + " " + F; g.fillStyle = co; g.textAlign = al; g.textBaseline = "middle"; g.fillText(t, x, y, mw); };
      const ln = (y: number) => { g.strokeStyle = "#7f93a0"; g.lineWidth = 2; g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke(); };
      const box = (x: number, y: number, w: number, h: number, co: string) => { g.fillStyle = co; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, 5); else g.rect(x, y, w, h); g.fill(); };
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      let y = pad;
      tx(`${name}　${periodLabel}（${ds[0].getDate()}日〜${ds[ds.length - 1].getDate()}日）シフト表${pages > 1 ? `（${pg + 1}/${pages}）` : ""}`, W / 2, y + TT / 2, "700 20px", "#000"); y += TT; const top = y;
      tx("スタッフ", pad + NW / 2, y + HH / 2, "500 12px", "#000");
      ds.forEach((d, i) => { const x = pad + NW + i * CW, w = d.getDay(); tx(WD[w], x + CW / 2, y + 13, "500 12px", isHoliday(d) || w === 0 ? "#c0392b" : "#000"); tx(String(d.getDate()), x + CW / 2, y + 31, "700 15px", "#000"); });
      y += HH; ln(y);
      list.forEach((p) => {
        const fg = p.bg != null ? pal(p.bg)[1] : "#000";
        if (p.bg != null) { g.fillStyle = pal(p.bg)[0]; g.fillRect(pad, y, NW, RH); }
        tx(p.n, pad + NW / 2, y + RH / 2 - 7, "500 " + Math.round(nameFs(p) * 1.15) + "px", fg, "center", NW - 8);
        tx(p.kind === "st" ? "社員" : "アルバイト", pad + NW / 2, y + RH / 2 + 11, "400 11px", fg);
        ds.forEach((d, i) => {
          const v = cell(p, d), x = pad + NW + i * CW, dn = dutyName(p, d), u = dutyC(dn);
          if (!v) return;
          if (v === "休") { box(x + 3, y + 4, CW - 6, RH - 8, "#c9d1d6"); tx("休", x + CW / 2, y + RH / 2, "500 13px", "#000"); return; }
          const q = u ? pal(u.c) : JC[0]; box(x + 3, y + 4, CW - 6, RH - 8, q[0]);
          tx(shiftText(v), x + CW / 2, y + RH / 2 - (u ? 7 : 0), "700 11px", q[1], "center", CW - 8); if (u) tx(dn, x + CW / 2, y + RH / 2 + 10, "500 11px", q[1], "center", CW - 10);
        });
        y += RH; ln(y);
      });
      if (isLast) { // 出勤人数は全員分なので、最後の画像にだけ入れる
        tx(pages > 1 ? "出勤人数（全員）" : "出勤人数", pad + NW / 2, y + 17, "500 12px", "#000");
        ds.forEach((d, i) => { const m = M.filter((p) => hrs(cell(p, d)) > 0).length; tx(m + "人", pad + NW + i * CW + CW / 2, y + 17, "500 12px", "#000"); });
        y += 34;
        if (JC2.cost) { // 人件費（予定）：社員の日割り＋アルバイトの予定の給与
          ln(y); g.fillStyle = "#f4f6f8"; g.fillRect(pad, y + 1, W - pad * 2, 33);
          tx("人件費（予定）", pad + NW / 2, y + 17, "500 12px", "#000");
          ds.forEach((d, i) => tx(yenS(sc.dayCost(d)), pad + NW + i * CW + CW / 2, y + 17, "500 12px", "#000", "center", CW - 6));
          y += 34;
        }
        if (JC2.rate) { // 人件費率：人件費（予定）÷ 目標売上
          ln(y); g.fillStyle = "#f4f6f8"; g.fillRect(pad, y + 1, W - pad * 2, 33);
          tx("人件費率", pad + NW / 2, y + 17, "700 12px", "#000");
          ds.forEach((d, i) => tx(rt(sc.dayCost(d), sc.tgt(d)), pad + NW + i * CW + CW / 2, y + 17, "700 13px", "#000"));
          y += 34;
        }
        if (costRows) ln(y); // 人件費の行を入れたときは、下を線で閉じる
      }
      g.strokeStyle = "#7f93a0"; g.lineWidth = 2;
      for (let i = 0; i <= ds.length; i++) { const lx = pad + NW + i * CW; g.beginPath(); g.moveTo(lx, top); g.lineTo(lx, y); g.stroke(); }
      if (isLast && costRows) { // 出力する日の合計
        y += 4;
        tx(`${ds[0].getDate()}日〜${ds[ds.length - 1].getDate()}日の合計　` + [JC2.cost && `人件費（予定）${yenS(jpc)}`, JC2.rate && `人件費率 ${rt(jpc, jpt)}`].filter(Boolean).join("・"), pad, y + 16, "700 13px", "#000", "left", W - pad * 2);
        y += 30;
      }
      let x = pad;
      S.duties.forEach((t) => { const q = pal(t.c); g.font = "700 12px " + F; const w = Math.max(64, g.measureText(t.name).width + 20); box(x, y + 8, w, 22, q[0]); tx(t.name, x + w / 2, y + 19, "700 12px", q[1]); x += w + 8; });
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/jpeg", 0.92));
      if (!blob) return;
      const link = document.createElement("a"); link.href = URL.createObjectURL(blob);
      link.download = pages > 1 ? `${base}_${pg + 1}.jpg` : `${base}.jpg`; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      if (!isLast) await new Promise((r) => setTimeout(r, 400));
    }
  };

  const go = (n: number) => setP((p) => shiftPeriod(p, n, cfg));
  const empInput = S.data[ym]?.shiftEmp;
  const h0 = sc.h0, h1 = sc.h1, pt = ds.reduce((a, d) => a + sc.tgt(d), 0), pc = ds.reduce((a, d) => a + sc.dayCost(d), 0);
  let TP = 0, AT = 0;
  // 勤務時間の列：半月の店舗は 前半（1〜15日）・後半（16日〜末日）・1か月（表示中の期間に関係なく、その月のシフトから）。
  // ほかの店舗は 表示中の期間・1か月
  const ds0 = half ? range(P.y, P.m, 0) : ds, ds1 = half ? range(P.y, P.m, 1) : [], dsM = range(P.y, P.m, 0, { ...cfg, unit: "month" });
  const hc = half ? 3 : 2;
  const hsum = (p: Member, L: Date[]) => L.reduce((a, d) => a + hrs(cell(p, d)), 0);
  let TH0 = 0, TH1 = 0, THM = 0;
  const fy = P.m >= 11 ? P.y : P.y - 1;
  const cols = 2 + ds.length + hc + (full ? 2 : 0);

  return (
    <main className="sx">
      <AlertBar />
      <StoreNav id={id} role={role} current="shift" />
      <div className="sx-title"><h1>{name}　シフト表</h1><SyncBadge status={status} /></div>

      {full && (
        <div className="sx-top">
          <section className="fin">
            <h2>{P.y}年{P.m + 1}月の人件費</h2>
            <label className="r">目標売上（月間・円・税抜）<input type="number" min="0" step="10000" value={targetsOf(S, ym).salesT || ""}
              onChange={(e) => edit((x) => setMonthTarget(x, ym, { s: Math.max(0, +e.target.value || 0) }), "fin:sales")} /></label>
            <label className="r">社員の人件費（月間・円）<input type="number" min="0" step="10000" value={empInput ?? (sc.empM || "")}
              onChange={(e) => edit((x) => { if (e.target.value === "") delete x.data[ym].shiftEmp; else x.data[ym].shiftEmp = Math.max(0, +e.target.value || 0); }, "fin:emp")} /></label>
            <div className="sub">目標売上は日計表の「月間売上目標」と共通です。社員の人件費は、空にすると日計表の社員給与の合計（{yenS(c.totSal)}）を使います。</div>
            <div className="wrapx"><table>
              <thead><tr><th /><th>前半<br />1〜15日（{sc.nd0}日）</th><th>後半<br />16日〜末日（{sc.nd1}日）</th><th>月間合計<br />（{sc.ndm}日）</th></tr></thead>
              <tbody>
                <tr><td className="l">目標売上（日割り）</td><td className="pay">{yenS(h0.sales)}</td><td className="pay">{yenS(h1.sales)}</td><td className="pay">{yenS(h0.sales + h1.sales)}</td></tr>
                <tr><td className="l">アルバイト（自動）</td><td className="pay">{yenS(h0.part)}</td><td className="pay">{yenS(h1.part)}</td><td className="pay">{yenS(h0.part + h1.part)}</td></tr>
                <tr><td className="l">社員（勤務時間で配分）</td><td className="pay">{yenS(h0.emp)}</td><td className="pay">{yenS(h1.emp)}</td><td className="pay">{yenS(h0.emp + h1.emp)}</td></tr>
                <tr><td className="l b">人件費合計</td><td className="pay">{yenS(h0.total)}</td><td className="pay">{yenS(h1.total)}</td><td className="pay">{yenS(h0.total + h1.total)}</td></tr>
                <tr><td className="l b">人件費率</td>{([[h0.total, h0.sales], [h1.total, h1.sales], [h0.total + h1.total, h0.sales + h1.sales]] as [number, number][]).map(([a, b], i) => <td key={i} className="pay big2">{rt(a, b)}</td>)}</tr>
              </tbody>
            </table></div>
          </section>
          <div className="sx-col">
            <section className="fin">
              <h2>ポジションの設定</h2>
              <div className="chips">
                {S.duties.map((x) => (
                  <span key={x.name} className="chip" style={{ background: pal(x.c)[0], color: pal(x.c)[1] }}>
                    {x.name}
                    <button className="mv" aria-label={x.name + "の色を変更"} onClick={() => setPick(pick === x.name ? null : x.name)}>色</button>
                    <button className="mv" aria-label={x.name + "を削除"} onClick={() => delDuty(x.name)}>✕</button>
                  </span>
                ))}
              </div>
              {pick && S.duties.some((x) => x.name === pick) && <>
                <div className="sub">「{pick}」の色を選んでください</div>
                <ColorPick value={S.duties.find((x) => x.name === pick)!.c % PAL} onPick={(k) => { edit((x) => { x.duties.find((q) => q.name === pick)!.c = k ?? 0; }); setPick(null); }} />
              </>}
              <div className="add">
                <input type="text" value={nd} onChange={(e) => setNd(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addDuty()} placeholder="ポジション名を入力" maxLength={10} />
                <button className="primary" onClick={addDuty}>ポジションを追加</button>
              </div>
            </section>
            <section className="fin">
              <h2>スタッフの追加</h2>
              <div className="add">
                {nr === "pt"
                  ? <input type="text" value={nn} onChange={(e) => setNn(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addStaff()} placeholder="スタッフ名を入力" maxLength={20} style={nbg != null ? nameBg({ bg: nbg }) : undefined} />
                  : <select value={nemp} onChange={(e) => setNemp(e.target.value)} aria-label="追加する社員" style={nbg != null ? nameBg({ bg: nbg }) : undefined}>
                      <option value="">{empChoices.length ? "社員を選ぶ" : "選べる社員がいません"}</option>
                      {empChoices.map((e) => <option key={e.id} value={e.id}>{e.name}{e.position && e.position !== "なし" ? `（${e.position}）` : ""}</option>)}
                    </select>}
                <select value={nr} onChange={(e) => setNr(e.target.value as "pt" | "st")}><option value="pt">アルバイト</option><option value="st">社員</option></select>
                {nr === "pt" && <input type="number" min="0" step="10" className="wage" value={nw} onChange={(e) => setNw(e.target.value)} placeholder="時給(円)" aria-label="時給（円）" />}
                <button className="primary" onClick={addStaff}>スタッフを追加</button>
              </div>
              <div className="sub">名前の列の背景色（任意）</div>
              <ColorPick allowNone value={nbg} onPick={setNbg} />
              <div className="sub">社員は、社員給与ページ（本部）に登録された社員から選びます。給与は社員給与ページの基本給と手当を使います。スタッフは日計表と共通です。</div>
            </section>
          </div>
        </div>
      )}

      {/* シフト表の上の操作（2行）。1行目：期間の切り替え・戻る/進む・JPG出力。2行目（店長・本部）：全員へのまとめての操作と、選んだスタッフへの操作 */}
      <div className={"stb" + (grid ? " gon" : "")}>
        <div className="stb-row">
          <div className="stb-nav" role="group" aria-label="表示する期間">
            <button className="stb-arrow" disabled={!!grid} onClick={() => go(-1)} aria-label="前の期間" title="前の期間"><Icon name="chevL" size={18} /></button>
            <div className="stb-period">{pLabel(P, cfg)}</div>
            <button className="stb-arrow" disabled={!!grid} onClick={() => go(1)} aria-label="次の期間" title="次の期間"><Icon name="chevR" size={18} /></button>
          </div>
          <button className="stb-btn" disabled={!!grid} onClick={() => setP(nowPeriod(cfg))} title="今日を含む期間を表示します"><Icon name="today" size={17} />現在シフト</button>
          <span className="stb-sp" />
          {full && <div className="stb-seg" role="group" aria-label="元に戻す・やり直し">
            <button className="stb-btn" disabled={!hN || !!grid} onClick={undo} title="直前の操作を取り消します（Ctrl+Z）"><Icon name="undo" size={17} />戻る</button>
            <button className="stb-btn" disabled={!fN || !!grid} onClick={redo} title="取り消した操作をやり直します（Ctrl+Y）"><Icon name="redo" size={17} />進む</button>
          </div>}
          <button className="stb-btn" disabled={!M.length || !!grid} onClick={() => setJpgOpen(true)} title="出力する日と1枚あたりの人数を決めて、シフト表を画像にします"><Icon name="image" size={17} />JPG出力</button>
        </div>
        {full && (
          <div className="stb-row stb-act">
            <div className="stb-grp">
              <span className="stb-lb">全員</span>
              <button className={"stb-btn stb-main" + (grid ? " on" : "")} disabled={!!grid || !M.length} onClick={startGrid} title="表のマスに開始・終了の時間を直接入力して、まとめて登録します"><Icon name="grid" size={17} />{grid ? "一括設定中…" : "全シフト一括設定"}</button>
              <button className="stb-btn" disabled={!!grid || !M.length} onClick={() => setDutyBulk(true)} title="入力されたシフトのポジションを、スタッフごとにまとめて設定します"><Icon name="check" size={17} />ポジション一括設定</button>
              <button className={"stb-btn" + (extN ? " stb-ext" : "")} disabled={!!grid || !shiftWin} onClick={() => setExtOpen("set")} title="表示中の期間の、シフト希望の提出期限を延ばします"><Icon name="extend" size={17} />提出期間を延長{extN > 0 && <span className="stb-badge">{xs.closed ? "締切済" : `+${extN}日`}</span>}</button>
              {xs.inExt && <button className="stb-btn stb-close" disabled={!!grid} onClick={() => setExtOpen("close")} title="延長中の受付を、延長後の期限を待たずにいま締め切ります"><Icon name="alert" size={17} />延長を締め切る</button>}
              <button className="stb-btn stb-danger" disabled={!!grid || !M.length} onClick={() => resetFor(M, "全スタッフ")} title="表示中の期間の、全員のシフト（時間とポジション）を消します"><Icon name="reset" size={17} />表示中を一括リセット</button>
            </div>
            <div className={"stb-grp stb-sel" + (selected.length ? " has" : "")}>
              <span className="stb-lb">選択中 <b>{selected.length}</b>人</span>
              <label className="stb-wage"><Icon name="yen" size={15} /><input className="num" type="number" min="0" step="10" value={bw} onChange={(e) => setBw(e.target.value)} placeholder="時給" aria-label="一括で変更する時給（円）" disabled={!!grid} /></label>
              <button className="stb-btn" disabled={!selected.length || !!grid} onClick={setWages} title="選択中のアルバイトの時給を、左の金額に変えます"><Icon name="check" size={17} />時給を変更</button>
              <button className="stb-btn" disabled={!selected.length || !!grid} onClick={() => reflectReq(selected)} title="選択中のスタッフに、出されたシフト希望をそのまま入れます"><Icon name="inbox" size={17} />希望を反映</button>
              <button className="stb-btn stb-danger" disabled={!selected.length || !!grid} onClick={() => resetFor(selected, `選択中の${selected.length}人`)} title="選択中のスタッフの、表示中の期間のシフトを消します"><Icon name="reset" size={17} />リセット</button>
            </div>
          </div>
        )}
      </div>

      {grid && (
        <div className="gbar" role="status">
          <div className="gmsg"><b>全シフト一括設定中</b>　表のマスに開始（左）と終了（右）の時刻を4桁の数字で入力し（1600＝16:00、1615＝16:15、翌1時は2500）、「登録」を押してください。4桁を打つと次の欄へ自動で移り（開始→終了→次の日の開始…）、一番右まで行くと次のスタッフの一番左へ移ります（Enter でも次へ、Shift+Enter で戻る）。両方を空にするとシフトなしになります（「休」はそのまま）。</div>
          <div className="gacts"><button className="primary gsave" onClick={saveGrid}>登録</button><button onClick={cancelGrid}>キャンセル</button></div>
        </div>
      )}
      <div className={"sx-zoom" + (zm.z !== 1 ? " on" : "")} role="group" aria-label="シフト表の大きさ">
        <span className="sx-zoom-l">表の大きさ</span>
        <button type="button" onClick={() => zm.step(-1)} disabled={zm.z <= ZOOM_MIN} aria-label="縮小">−</button>
        <button type="button" className="sx-zoom-v" onClick={() => zm.set(1)} title="元の大きさ（100%）に戻す">{Math.round(zm.z * 100)}%</button>
        <button type="button" onClick={() => zm.step(1)} disabled={zm.z >= ZOOM_MAX} aria-label="拡大">＋</button>
        <button type="button" className="sx-zoom-fit" onClick={zm.fit} title="表の横幅を画面に合わせる（期間の全日を1画面に）">全体</button>
        <span className="sx-zoom-h">{full && zm.z > 1.001 && !grid ? "拡大中は氏名の横のボタンを隠しています（並べ替え・編集は100%で）" : full && zm.z < 0.9 ? "縮小中は氏名の横のボタンを隠しています（並べ替え・編集は100%で）" : "表の上で2本指を広げる／つまむと拡大・縮小"}</span>
      </div>
      <div ref={zm.ref} className={"wrapx scroll zl-" + zl + (zl === "n" && zm.z > 1.001 ? " zin" : "") + (grid ? " gmode" : "")} style={{ "--zi": 1 / zm.z } as Record<string, number>}><table style={zm.z !== 1 ? { zoom: zm.z } : undefined} className={"shift" + (full ? " mg" : "")}>
        {zl === "n" && <colgroup><col className="c-name" style={{ width: full ? 250 : 124 }} /><col style={{ width: 72 }} />{ds.map((d) => <col key={+d} />)}{half && <col style={{ width: 50 }} />}<col style={{ width: 50 }} /><col style={{ width: 56 }} />{full && <><col style={{ width: 78 }} /><col style={{ width: 98 }} /></>}</colgroup>}
        <thead>
          <tr>
            <th>{full ? <label className="nm"><input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? [] : M.map((p) => p.key))} aria-label="全員を選択" />スタッフ</label> : "スタッフ"}</th>
            <th>{full ? "時給(円)" : "区分"}</th>
            {ds.map((d) => <th key={+d} className={d.getDay() === 0 || isHoliday(d) ? "sun" : d.getDay() === 6 ? "sat" : ""}>{WD[d.getDay()]}<b>{d.getDate()}</b></th>)}
            {half ? <>
              <th className={"hh tc" + (P.h === 0 ? " curh" : "")}>前半h<br /><span className="tiny">1〜15日</span></th>
              <th className={"hh tc" + (P.h === 1 ? " curh" : "")}>後半h<br /><span className="tiny">16日〜</span></th>
            </> : <th className="hh tc curh">期間h<br /><span className="tiny">{ds[0].getDate()}〜{ds[ds.length - 1].getDate()}日</span></th>}
            <th className="hh tc">月合計h</th>
            {full && <><th className="tc">支給額</th><th className="tc">年間給与合計<br /><span className="tiny">{fy}/12〜{fy + 1}/11</span></th></>}
          </tr>
          {full && <tr className="tgrow zo-x"><td className="name">目標売上</td><td />{ds.map((d) => <td key={+d} className="sm">{targetsOf(S, ym).salesT ? yc(sc.tgt(d)) : "—"}</td>)}<td colSpan={hc + 2} className="sm">{targetsOf(S, ym).salesT ? yc(pt) : "—"}</td></tr>}
        </thead>
        <tbody>
          {M.length === 0 && <tr><td colSpan={cols} className="sub">スタッフがいません。{full ? "上の「スタッフの追加」から追加してください。" : ""}</td></tr>}
          {M.map((p, i) => {
            const t = sum(p, hrs), n = sum(p, nh), pay = p.kind === "st" ? 0 : (t + n * 0.25) * p.w;
            const ya = full && p.kind === "pt" ? yearPay(S, p, P.y, P.m) : 0;
            const h0 = hsum(p, ds0), h1 = hsum(p, ds1), hm = half ? h0 + h1 : hsum(p, dsM);
            TP += pay; AT += ya; TH0 += h0; TH1 += h1; THM += hm;
            return (
              <tr key={p.key}>
                <td className="name" style={nameBg(p)}><div className="nrow">
                  <label className="nm">
                    {full && <input type="checkbox" checked={sel.includes(p.key)} onChange={() => setSel((v) => (v.includes(p.key) ? v.filter((x) => x !== p.key) : [...v, p.key]))} aria-label={`${p.n}を選択`} />}
                    <span style={{ fontSize: nameFs(p) }}>{p.n}</span>
                  </label>
                  {full && !grid && <div className="nb">
                    <button className="mv" disabled={!i} onClick={() => move(i, i - 1)} aria-label="上へ">▲</button>
                    <button className="mv" disabled={i === M.length - 1} onClick={() => move(i, i + 1)} aria-label="下へ">▼</button>
                    <button className="mv" onClick={() => openBulk(p)} title="勤務時間と日付を選んで、まとめて入力します">一括</button>
                    <button className="mv" onClick={() => setEd({ key: p.key, n: p.n, kind: p.kind, bg: p.bg ?? null, fs: p.fs ?? "", linked: p.kind === "st" && !!S.staffs.find((q) => q.id === p.id)?.emp })}>編集</button>
                    <button className="mv" onClick={() => del(p)}>削除</button>
                  </div>}
                </div></td>
                <td>{full ? (p.kind === "st" ? <span className="h">社員</span> : <input className="num w" type="number" min="0" step="10" value={p.w} onChange={(e) => setWage(p, e.target.value)} />) : <span className="h">{p.kind === "st" ? "社員" : "アルバイト"}</span>}</td>
                {grid ? ds.map((d) => {
                  const n = d.getDate(), [a, b] = grid.g[p.key]?.[n] ?? ["", ""], er = grid.err.includes(`${p.key}:${n}`), off = grid.orig[p.key]?.[n] === "休" && !a && !b;
                  const md = `${p.n} ${d.getMonth() + 1}月${n}日`;
                  return (
                    <td key={+d} className={"gcell" + (er ? " gerr" : "") + (off ? " goff" : "")}><div className="gin">
                      <GridInput value={a} label={`${md} 開始`} bad={er} step={tStep} onChange={(v) => setG(p.key, n, 0, v)} onMove={gridMove} />
                      <i aria-hidden="true">-</i>
                      <GridInput value={b} label={`${md} 終了`} bad={er} step={tStep} onChange={(v) => setG(p.key, n, 1, v)} onMove={gridMove} />
                    </div></td>
                  );
                }) : ds.map((d) => {
                  const v = cell(p, d), dn = dutyName(p, d), u = dutyC(dn), w = hrs(v) > 0;
                  const style = w && u ? { background: pal(u.c)[0], color: pal(u.c)[1] } : undefined;
                  return (
                    <td key={+d}><div className="cw">
                      <button className="c" data-k={v ? (v === "休" ? "o" : "w") : ""} style={style} disabled={!full}
                        title={full && p.kind === "st" && w ? `社員人件費 ${yc(sc.empOf(p, d))}` : undefined} onClick={() => open(p, d)}>{v.includes("-") ? (zl === "o" ? <span className="cv" title={shiftText(v)}>{shortStart(shiftText(v))}</span> : <>{shiftText(v).split("-").map((x, i) => <span key={i} className="cv">{x}</span>)}</>) : v || (full && zl !== "o" ? "＋" : "")}</button>
                      {w && (full
                        ? <select className="du" value={dn} aria-label="ポジション" style={style} onChange={(e) => setDuty(p, d, e.target.value)}>
                            <option value="">ポジション</option>{S.duties.map((x) => <option key={x.name}>{x.name}</option>)}
                          </select>
                        : dn ? <span className="du ro" style={style}>{dn}</span> : null)}
                    </div></td>
                  );
                })}
                {/* 深夜（22時以降）の時間は、表示中の期間の欄に添える */}
                <td className={"h tc" + (!half || P.h === 0 ? " curh" : "")}>{h0}h{(!half || P.h === 0) && n > 0 && <><br /><small>深夜{n}h</small></>}</td>
                {half && <td className={"h tc" + (P.h === 1 ? " curh" : "")}>{h1}h{P.h === 1 && n > 0 && <><br /><small>深夜{n}h</small></>}</td>}
                <td className="h mt tc">{hm}h</td>
                {full && <><td className="pay tc">{p.kind === "st" ? "—" : yc(pay)}</td><td className="pay tc">{p.kind === "st" ? "—" : yc(ya)}</td></>}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr><td className="name">出勤人数</td><td />{ds.map((d) => <td key={+d} className="h">{M.filter((p) => hrs(cell(p, d)) > 0).length}人</td>)}<td colSpan={hc} className="tc" />{full && <><td className="tc" /><td className="tc" /></>}</tr>
          {full && <>
            <tr className="zo-x"><td className="name">アルバイト合計時間</td><td />{ds.map((d) => <td key={+d} className="sm">{sc.albaH(d)}h</td>)}<td colSpan={hc + 2} className="sm">{ds.reduce((a, d) => a + sc.albaH(d), 0)}h</td></tr>
            <tr className="zo-x"><td className="name">社員人件費</td><td />{ds.map((d) => <td key={+d} className="sm">{sc.empDay(d) ? yc(sc.empDay(d)) : "—"}</td>)}<td colSpan={hc + 2} className="sm">{yc(ds.reduce((x, d) => x + sc.empDay(d), 0))}</td></tr>
            <tr className="zo-x"><td className="name">人件費（予定）</td><td />{ds.map((d) => <td key={+d} className="sm">{yc(sc.dayCost(d))}</td>)}<td colSpan={hc + 2} className="sm">{yc(pc)}</td></tr>
            <tr><td className="name">人件費率</td><td />{ds.map((d) => <td key={+d} className="pay">{zl === "o" ? rt0(sc.dayCost(d), sc.tgt(d)) : rt(sc.dayCost(d), sc.tgt(d))}</td>)}<td colSpan={hc + 2} className="pay tc">{rt(pc, pt)}</td></tr>
            <tr className="zo-x"><td className="name">合計</td><td /><td colSpan={ds.length} /><td className={"h" + (!half || P.h === 0 ? " curh" : "")}>{TH0}h</td>{half && <td className={"h" + (P.h === 1 ? " curh" : "")}>{TH1}h</td>}<td className="h mt">{THM}h</td><td className="pay">{yc(TP)}</td><td className="pay">{yc(AT)}</td></tr>
          </>}
        </tfoot>
      </table></div>

      {full && <section className="fin">
        <h2>{periodLabel}のシフト希望</h2>
        <div className="sub">提出期間：{md(wa)}〜{md(wb)}{xs.closed ? <span className="sx-ext ng">延長を {hmS(xs.closed)} に締め切り</span> : extN > 0 && <span className="sx-ext">{xs.inExt ? "延長中" : "延長"} +{extN}日</span>} <button type="button" className="linkbtn" onClick={() => setExtOpen("set")} disabled={!shiftWin}>提出期間を延長</button>{xs.inExt && <button type="button" className="linkbtn sx-closebtn" onClick={() => setExtOpen("close")}>延長を締め切る</button>}　提出済み {M.filter((p) => req[p.key]).length}/{M.length}人　（スタッフはシフト希望の提出ページ（/stores/{id}/submit）から出します）</div>
        <div className="wrapx"><table className="req">
          <thead><tr><th>スタッフ</th>{ds.map((d) => <th key={+d}>{d.getDate()}</th>)}</tr></thead>
          <tbody>{M.map((p) => (
            <tr key={p.key}><td className="name" style={nameBg(p)}><span style={{ fontSize: nameFs(p) }}>{p.n}</span>{!req[p.key] && <span className="warn">　未提出</span>}</td>
              {ds.map((d) => <td key={+d} className="sm">{shiftText(req[p.key]?.days[iso(d)] || "")}</td>)}</tr>
          ))}</tbody>
        </table></div>
        <div className="acts">
          {full && <button className="primary" onClick={() => reflectReq()}>希望をシフト表に反映</button>}
          <button onClick={loadReq}>最新の状態に更新</button>
        </div>
      </section>}

      {ed && <div className="back" onClick={() => setEd(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <b>スタッフの編集</b>
        <label className="r">名前<input type="text" value={ed.n} maxLength={20} disabled={!!ed.linked} onChange={(e) => setEd({ ...ed, n: e.target.value })} /></label>
        {ed.linked && <div className="sub">社員の氏名は、社員給与ページ（本部）で変更します。</div>}
        <label className="r">名前の文字サイズ<select value={ed.fs} onChange={(e) => setEd({ ...ed, fs: e.target.value === "" ? "" : +e.target.value })}>
          <option value="">自動（1行に収まる大きさ）</option>{[8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20].map((n) => <option key={n} value={n}>{n}px</option>)}</select></label>
        <div className="sub">表示例：<span style={{ fontSize: ed.fs || 13 }}>{ed.n}</span></div>
        <div className="r">区分<span>{ed.kind === "st" ? "社員" : "アルバイト"}</span></div>
        <div className="sub">名前の列の背景色</div>
        <ColorPick allowNone value={ed.bg} onPick={(k) => setEd({ ...ed, bg: k })} />
        <div className="acts">
          <button className="primary" disabled={!ed.n.trim()} onClick={saveEd}>保存</button>
          <button onClick={() => setEd(null)}>キャンセル</button>
        </div>
      </div></div>}

      {dutyBulk && <ShiftDutyBulkDialog ds={ds} members={M.map((p) => ({ key: p.key, n: p.n }))} picked={sel.filter((k) => M.some((p) => p.key === k))}
        shifts={S.data[ym]?.shifts} duty={S.data[ym]?.duty} duties={S.duties} period={periodLabel}
        onApply={applyDutyBulk} onClose={() => setDutyBulk(false)} />}
      {bulk && (() => {
        const sh = (d: number) => (S.data[ym]?.shifts?.[d] ?? {})[bulk.key];
        const work = (d: number) => hrs(sh(d)) > 0; // 勤務時間があるシフト（ポジションを設定できる日）
        const dm = bulk.mode === "duty";
        const can = (d: number) => !dm || work(d);
        const has = (d: number) => bulk.days.includes(d);
        const toggle = (d: number) => { if (!can(d)) return; setBulk({ ...bulk, days: has(d) ? bulk.days.filter((x) => x !== d) : [...bulk.days, d].sort((a, b) => a - b) }); };
        const pick = (f: (d: Date) => boolean) => setBulk({ ...bulk, days: ds.filter((d) => f(d) && can(d.getDate())).map((d) => d.getDate()) });
        const byW = (w: number) => { const L = ds.filter((d) => d.getDay() === w && can(d.getDate())).map((d) => d.getDate()); const on = L.length > 0 && L.every(has); setBulk({ ...bulk, days: on ? bulk.days.filter((x) => !L.includes(x)) : [...new Set([...bulk.days, ...L])].sort((a, b) => a - b) }); };
        const setMode = (mode: "time" | "duty") => setBulk({ ...bulk, mode, pos: mode === "duty" ? (bulk.pos || S.duties[0]?.name || "") : "", days: mode === "duty" ? bulk.days.filter(work) : bulk.days });
        const bt = span(bulk.a, bulk.b), ok = bt.ok, over = bulk.days.filter((d) => !!sh(d)).length;
        const dCnt = bulk.days.filter(work).length, dOver = bulk.days.filter((d) => work(d) && !!S.data[ym]?.duty?.[d]?.[bulk.key]).length;
        const posOpts = <>{S.duties.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}<option value={DUTY_NONE}>ポジションなし</option></>;
        return (
          <div className="back" onClick={() => setBulk(null)}><div className="modal bulk" onClick={(e) => e.stopPropagation()}>
            <b>一括入力　{bulk.n}</b>
            <div className="sub">{periodLabel}</div>
            <div className="bk-tabs" role="tablist" aria-label="一括で入れるもの">
              <button type="button" role="tab" aria-selected={!dm} className={!dm ? "on" : ""} onClick={() => setMode("time")}>勤務時間</button>
              <button type="button" role="tab" aria-selected={dm} className={dm ? "on" : ""} onClick={() => setMode("duty")}>ポジション</button>
            </div>
            {!dm ? <>
              <div className="row tf-row">
                <TimeField label="開始" group="bulk" step={tStep} value={bulk.a} autoFocus onChange={(t) => setBulk((x) => x && { ...x, a: t })} />
                <TimeField label="終了" group="bulk" step={tStep} value={bulk.b} onChange={(t) => setBulk((x) => x && { ...x, b: t })} />
              </div>
              <div className={ok ? "sub" : "warn"}>{bt.ok ? `${hhmmText(bt.a)}〜${hhmmText(bt.b)}　勤務 ${hrsTxt(bt.b - bt.a)} 時間` : bt.msg}</div>
              {S.duties.length > 0 && <label className="bk-pos">ポジション
                <select value={bulk.pos} onChange={(e) => setBulk({ ...bulk, pos: e.target.value })} aria-label="一緒に入れるポジション">
                  <option value="">変えない</option>{posOpts}
                </select>
              </label>}
            </> : !S.duties.length ? <p className="warn">ポジションがまだありません。先に「ポジションの設定」でポジションを追加してください。</p> : <>
              <label className="bk-pos">ポジション
                <select value={bulk.pos} autoFocus onChange={(e) => setBulk({ ...bulk, pos: e.target.value })} aria-label="入れるポジション">{posOpts}</select>
              </label>
              <div className="sub">勤務時間が入っている日だけ選べます（休み・シフトなしの日は選べません）。</div>
            </>}
            <div className="bk-quick">
              <button onClick={() => pick(() => true)}>全日</button>
              <button onClick={() => pick((d) => d.getDay() >= 1 && d.getDay() <= 5 && !isHoliday(d))}>平日</button>
              <button onClick={() => pick((d) => d.getDay() === 0 || d.getDay() === 6 || isHoliday(d))}>土日祝</button>
              <button onClick={() => setBulk({ ...bulk, days: [] })}>選択を解除</button>
            </div>
            <div className="bk-wd">{[1, 2, 3, 4, 5, 6, 0].map((w) => <button key={w} className={w === 0 ? "sun" : w === 6 ? "sat" : ""} onClick={() => byW(w)}>{WD[w]}曜</button>)}</div>
            <div className="bk-days">{ds.map((d) => { const n = d.getDate(), w = d.getDay(), cur = sh(n), du = S.data[ym]?.duty?.[n]?.[bulk.key], off = !can(n); return (
              <label key={n} className={"bk-d" + (has(n) ? " on" : "") + (off ? " off" : "") + (w === 0 || isHoliday(d) ? " sun" : w === 6 ? " sat" : "")}>
                <input type="checkbox" checked={has(n)} disabled={off} onChange={() => toggle(n)} />
                <span className="dn">{n}日（{WD[w]}）</span>
                <span className="cv">{cur ? shiftText(cur) : "—"}{work(n) && S.duties.length > 0 && <em className="bk-du">{du || "未選択"}</em>}</span>
              </label>
            ); })}</div>
            {!dm ? <>
              <div className="sub">{bulk.days.length}日を選択中{over ? `（うち${over}日はすでに入力があり、上書きします）` : ""}</div>
              <div className="acts">
                <button className="primary" disabled={!ok || !bulk.days.length} onClick={() => bt.ok && applyBulk(`${bt.a}-${bt.b}`)}>選択した日に反映</button>
                <button disabled={!bulk.days.length} onClick={() => applyBulk("休")}>選択した日を休みにする</button>
                <button onClick={() => setBulk(null)}>キャンセル</button>
              </div>
            </> : <>
              <div className="sub">{dCnt}日を選択中{dOver ? `（うち${dOver}日はすでにポジションがあり、置き換えます）` : ""}</div>
              <div className="acts">
                <button className="primary" disabled={!dCnt || !bulk.pos} onClick={applyBulkDuty}>選択した日に設定</button>
                <button onClick={() => setBulk(null)}>キャンセル</button>
              </div>
            </>}
          </div></div>
        );
      })()}

      {dlg && <div className="back" onClick={() => setDlg(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <b>{dlg.t}</b>
        {(() => {
          const t = span(dlg.a, dlg.b), save = () => { if (t.ok) put(`${t.a}-${t.b}`); };
          return <>
            <div className="row tf-row">
              <TimeField label="開始" group="dlg" step={tStep} value={dlg.a} autoFocus onChange={(v) => setDlg((x) => x && { ...x, a: v })} />
              <TimeField label="終了" group="dlg" step={tStep} value={dlg.b} onChange={(v) => setDlg((x) => x && { ...x, b: v })} onEnter={save} />
            </div>
            <div className={t.ok ? "sub" : "warn"}>{t.ok ? `${hhmmText(t.a)}〜${hhmmText(t.b)}　勤務 ${hrsTxt(t.b - t.a)} 時間${dlg.key.startsWith("p") ? `　給与 ${yenS(cost(`${t.a}-${t.b}`, M.find((x) => x.key === dlg.key)?.w || 0))}` : ""}` : t.msg}</div>
            <div className="sub tf-note">4桁の数字で入力します（1600＝16:00、1615＝16:15）。24時以降は翌日（2500＝翌1:00）。開始を4桁打つと終了へ移ります。</div>
          </>;
        })()}
        <div className="acts">
          <button className="primary" disabled={!span(dlg.a, dlg.b).ok} onClick={() => { const t = span(dlg.a, dlg.b); if (t.ok) put(`${t.a}-${t.b}`); }}>保存</button>
          <button onClick={() => put("休")}>休み</button>
          <button onClick={() => put("")}>クリア</button>
          <button onClick={() => setDlg(null)}>キャンセル</button>
        </div>
      </div></div>}

      {extOpen && shiftWin && <ShiftExtDialog storeId={id} p={P} cfg={shiftWin} initial={extOpen} unsub={M.filter((p) => !req[p.key]).length} onClose={() => setExtOpen(false)} onDone={(w, msg) => { setShiftWin(w); if (msg) notify(msg, "ok"); }} />}
      {jpgOpen && <ShiftJpgDialog days={ds} staff={M.length} perInit={per} title={periodLabel} canCost={full} costInit={jpgCost} onClose={() => setJpgOpen(false)} onExport={exportJpg} />}
      {ask && <div className="back" onClick={() => setAsk(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <b>確認</b>
        <p>{ask.text}</p>
        <div className="acts">
          <button className="primary" onClick={() => { const f = ask.run; setAsk(null); f(); }}>OK</button>
          <button onClick={() => setAsk(null)}>キャンセル</button>
        </div>
      </div></div>}
    </main>
  );
}
