"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyExt } from "@/lib/company";
import { CATS, bizDateOf, breakSplit, breakTotal, calc, dayStartOf, ensureMonth, hn, parseBreaks, pct, splitHours, targetsOf, yen } from "@/lib/logic";
import { useStore } from "@/lib/useStore";
import { applyDayShift, dayShiftPlan, parseShift } from "@/lib/ops";
import { clock, iso } from "@/lib/shift";
import { daySig, finState, hasSales, hasShift, hasWork, isClosed } from "@/lib/todo";
import { notify } from "@/lib/notify";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";
import SyncBadge, { syncLabel } from "./SyncBadge";
import NumInput, { AlertBar } from "./NumInput";
import HHMMInput from "./HHMMInput";
import { BreakDialog, VendorDialog } from "./Dialogs";
import Icon from "./Icon";

const WD = ["日", "月", "火", "水", "木", "金", "土"];
const WEATHER = ["晴れ", "曇り", "雨", "雪"];
const CASH_CATS = ["cf", "cd", "cs", "ch", "co"];
const CREDIT_CATS = ["rf", "rd", "ro"];

const atNoon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
/** 今の営業日（5時より前なら前の日） */
const addDay = (d: Date, k: number) => atNoon(new Date(d.getFullYear(), d.getMonth(), d.getDate() + k));
const parseD = (s: string | null) => { const m = s && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? atNoon(new Date(+m[1], +m[2] - 1, +m[3])) : null; };
const filled = (v: unknown) => v !== undefined && v !== null && v !== "" && +v !== 0;
/** 入力されているか（0 も入力として数える） */
const entered = (v: unknown) => v !== undefined && v !== null && v !== "";
/** 入力漏れを探す日数（今日の営業日の前の日から） */
const LOOKBACK = 7;

/** 営業実績入力：店舗ページの一番大きいボタンから開く、1日分（その日の営業）の入力画面。日計表と同じデータに書き込む */
export default function ReportPage({ id }: { id: string }) {
  return <StoreShell id={id} prefetch title="営業実績入力">{({ name, role }) => <Report storeId={id} storeName={name} role={role} />}</StoreShell>;
}

function Report({ storeId, storeName, role }: { storeId: string; storeName: string; role: Role }) {
  const { S: raw, update, status, note, ext, saveNow } = useStore(storeId, role);
  const full = canManage(role);
  // 今日の営業日：店舗の「営業日の切り替え時刻」（本部の全店舗設定。なし＝5時）より前は、前の日の営業
  const startH = dayStartOf(raw), today = bizDateOf(new Date(), startH);
  // 開く日：URL の ?d=YYYY-MM-DD（今日の営業日より後は開かない）。なければ今日の営業日
  const fromUrl = useRef(false), moved = useRef(false);
  const [date, setDate0] = useState<Date>(() => { try { const d = parseD(new URLSearchParams(location.search).get("d")); fromUrl.current = !!(d && d <= today); return fromUrl.current && d ? d : today; } catch { return today; } });
  const setDate = (d: Date) => { moved.current = true; setDate0(d); };
  const ds = iso(date), ym = ds.slice(0, 7), day = date.getDate();
  const ready = status !== "loading" && status !== "locked";
  // 店舗の設定を読んだら、切り替え時刻に合わせて「今日」を開き直す（日を選んでいない・URLで日を指定していないとき）
  useEffect(() => { if (ready && !fromUrl.current && !moved.current && iso(date) !== iso(today)) setDate0(today); }, [ready, startH]); // eslint-disable-line react-hooks/exhaustive-deps
  // 日計表の表示する月を、開いた日の月にする（表示の月は保存しない。ほかの人の画面にも影響しない）
  useEffect(() => { if (ready && raw.month !== ym) update((d) => { d.month = ym; }); }, [ready, ym, raw.month, update]);
  useEffect(() => { try { const u = new URL(location.href); if (iso(date) === iso(today)) u.searchParams.delete("d"); else u.searchParams.set("d", iso(date)); history.replaceState(null, "", u); } catch { /* 変えられなくても入力はできる */ } }, [ds]); // eslint-disable-line react-hooks/exhaustive-deps

  const S = useMemo(() => applyExt(raw, ext), [raw, ext]);
  const c = useMemo(() => calc(S), [S]);
  const [vendor, setVendor] = useState<{ cat: string; id: number | null } | null>(null);
  const [allMiss, setAllMiss] = useState(false); // 入力漏れの日を全部出すか（初めは新しい3日だけ）
  const [brk, setBrk] = useState<{ kind: "st" | "pt"; id: number } | null>(null);
  const [confirm, setConfirm] = useState<true | null>(null); // 入力内容の確認ダイアログ（完了の前に）
  const [saving, setSaving] = useState(false); // 一時保存の送信中

  if (!ready || S.month !== ym) {
    return (
      <main className="rp">
        <h1>営業実績入力</h1>
        <p className="sub">{status === "locked" ? "ログインの有効期限が切れたか、ログインしていません。" : syncLabel(status)}</p>
        {status === "locked" && <p><a className="btnlink" href={`/stores/${storeId}?next=report`}>店舗ページでログインする</a></p>}
      </main>
    );
  }

  const month = S.data[ym], a = month?.days?.[day] ?? {}, r = c.rows[day - 1];
  const closed = !!month?.closed?.[day];
  const dayMode = S.salesInput === "day";
  const v = (k: string) => a[k] as number | string | undefined;
  const x = (k: string) => +(a[k] ?? 0) || 0;

  /* ----- 書き込み（日計表と同じ欄。開いた日の月・日に入れる） ----- */
  const set = (key: string, value: string) => update((d) => {
    if (!d.data[ym]) ensureMonth(d, ym);
    const days = d.data[ym].days;
    (days[day] ??= {})[key] = key === "w" ? value : value === "" ? "" : +value;
  });
  const setMany = (kv: Record<string, string>) => update((d) => {
    if (!d.data[ym]) ensureMonth(d, ym);
    const o = (d.data[ym].days[day] ??= {});
    Object.entries(kv).forEach(([k, val]) => { o[k] = val === "" ? "" : +val; });
  });
  const setClosed = (on: boolean) => update((d) => { if (!d.data[ym]) ensureMonth(d, ym); if (on) d.data[ym].closed[day] = true; else delete d.data[ym].closed[day]; });

  /** 1日合計の入力：前半の欄に入れ、後半の欄は空にする（日計表の1日合計と同じ） */
  const dayIn = (k1: string, k2: string, label: string, unit: string) => {
    const hasB = filled(a[k2]);
    return <NumField label={label} unit={unit} value={hasB ? x(k1) + x(k2) : v(k1)} miss={!entered(a[k1]) && !entered(a[k2])} onChange={(val) => setMany(hasB ? { [k1]: val, [k2]: "" } : { [k1]: val })} />;
  };
  const halfRow = (k1: string, k2: string, label: string, unit: string) => (
    <div className="rp-half">
      <span className="rp-hl">{label}<small>{unit}</small></span>
      <NumField label={`${label}（前半）`} cap="前半" unit={unit} value={v(k1)} miss={!entered(a[k1])} onChange={(val) => set(k1, val)} />
      <NumField label={`${label}（後半）`} cap="後半" unit={unit} value={v(k2)} miss={!entered(a[k2])} onChange={(val) => set(k2, val)} />
    </div>
  );

  /* ----- シフト反映（日計表と同じ） ----- */
  const keys = [...S.staffs.map((p) => "s" + p.id), ...S.parts.map((p) => "p" + p.id)];
  const shiftOn = hasShift(month, day);
  const onShift = () => {
    const md = `${date.getMonth() + 1}/${day}`;
    const plan = dayShiftPlan(month, day, keys);
    if (!plan.set.length) { notify(plan.same ? `${md} の勤務時間は、すでにシフトと同じです。` : `${md} に反映するシフトはありません。`); return; }
    if (plan.over && !window.confirm(`${md} の勤務時間に、シフトを反映します。\n入力済みの ${plan.over}人 の開始・終了時間は、シフトの時間で上書きされます（休憩時間はそのままです）。よろしいですか？`)) return;
    update((d) => { if (!d.data[ym]) ensureMonth(d, ym); applyDayShift(d.data[ym], day, plan.set); });
    notify(`${md} のシフトを、${plan.set.length}人の勤務時間に反映しました。`);
  };

  /* ----- 税率別の売上：8%・10% それぞれ税込・税抜を必ず入れる（売上がない税率は 0）。税額＝税込−税抜 ----- */
  const taxRows = ([["8", "t8", "e8", 8], ["10", "t10", "e10", 10]] as const).map(([nm, ik, ek, rate]) => {
    const hasI = entered(a[ik]), hasE = entered(a[ek]), inc = x(ik), ex = x(ek), tax = inc - ex;
    const err = hasI && hasE ? (ex > inc ? "税抜が税込より大きくなっています" : ex > 0 && Math.abs(tax - ex * rate / 100) > Math.max(2, ex * 0.005) ? `税額が税抜の${rate}%（${yen(Math.floor(ex * rate / 100))}円）と合いません。金額を見直してください` : inc > 0 && ex === 0 ? "税抜が 0円 になっています" : "") : "";
    return { nm, ik, ek, rate, hasI, hasE, inc, ex, tax, done: hasI && hasE, err };
  });
  const taxDone = taxRows.every((t) => t.done);

  /* ----- 来客・現金売上・信計売上は必須（売上がなければ 0）。前半・後半の店舗は両方 ----- */
  const reqOk = (ad: Record<string, unknown>) => (dayMode
    ? [["c1", "c2"], ["g1", "g2"], ["x1", "x2"]].every(([k1, k2]) => entered(ad[k1]) || entered(ad[k2]))
    : ["c1", "c2", "g1", "g2", "x1", "x2"].every((k) => entered(ad[k])));
  const reqDone = reqOk(a);

  /* ----- 入力の状況（上の目次） ----- */
  const salesDone = hasSales(month, day) && reqDone && taxDone;
  const expN = [...CASH_CATS, ...CREDIT_CATS].reduce((n, cat) => n + (month?.vends[cat] ?? []).filter((vd) => filled(a[cat + "_" + vd.id])).length, 0);
  const workDone = hasWork(month, day);
  const allDone = closed || (salesDone && (workDone || !shiftOn));
  // salesWarn は下で（照合の結果が要るので）
  const goto = (sid: string) => document.getElementById(sid)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const isToday = ds === iso(today), isYest = ds === iso(addDay(today, -1));
  const mdw = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;

  /* ----- 直近の入力漏れ（今日の営業日の前の日から7日。使い始める前の日・店休日は数えない） ----- */
  const firstUse = (() => {
    let f = "";
    Object.entries(S.data).forEach(([k, m]) => Object.keys(m?.days ?? {}).forEach((dd) => { if (hasSales(m, +dd)) { const s2 = `${k}-${String(+dd).padStart(2, "0")}`; if (!f || s2 < f) f = s2; } }));
    return f;
  })();
  // 「完了」を使い始めた日（それより前の日は、完了していなくても漏れにしない）
  const firstFin = (() => {
    let f = "";
    Object.entries(S.data).forEach(([k, m]) => Object.keys(m?.fin ?? {}).forEach((dd) => { const s2 = `${k}-${String(+dd).padStart(2, "0")}`; if (!f || s2 < f) f = s2; }));
    return f;
  })();
  const missing: { d: Date; what: string }[] = [];
  for (let i = LOOKBACK; i >= 1; i--) {
    const d = addDay(today, -i), s2 = iso(d), m = S.data[s2.slice(0, 7)], dd = d.getDate();
    if (!firstUse || s2 < firstUse || !m || isClosed(m, dd)) continue;
    const ad = m.days?.[dd] ?? {};
    const taxOk = ["t8", "e8", "t10", "e10"].every((k) => entered(ad[k]));
    if (!hasSales(m, dd)) missing.push({ d, what: "売上・来客" });
    else if (!reqOk(ad)) missing.push({ d, what: "来客・現金売上・信計売上の一部" });
    else if (hasShift(m, dd) && !hasWork(m, dd)) missing.push({ d, what: "勤怠" });
    else if (!taxOk) missing.push({ d, what: "税率別の売上" });
    else if ((m.draft?.[dd] || (firstFin && s2 >= firstFin)) && finState(m, dd) !== "done") missing.push({ d, what: finState(m, dd) === "changed" ? "完了後に内容が変わったまま（もう一度確認して完了）" : "確認して「完了」" });
    // 一時保存のまま完了していない日は、足りない項目に「一時保存のまま」と付ける
    const last = missing[missing.length - 1];
    if (last && last.d === d && m.draft?.[dd] && finState(m, dd) !== "done" && !last.what.includes("完了")) last.what += "（一時保存のまま）";
  }
  const markClosed = (d: Date) => {
    if (!window.confirm(`${mdw(d)} を店休日にします。よろしいですか？\n（あとから営業実績入力の「営業日」で戻せます）`)) return;
    const k = iso(d).slice(0, 7), dd = d.getDate();
    update((s3) => { if (!s3.data[k]) ensureMonth(s3, k); s3.data[k].closed[dd] = true; });
    notify(`${mdw(d)} を店休日にしました。`);
  };
  const tgt = targetsOf(S);
  const unit = r && r.ac ? r.as / r.ac : NaN;
  const check = r && r.hasN && r.sum > 0; // 税率別の売上と、現計＋信計＋外売り の照合
  const salesWarn = salesDone && (taxRows.some((t) => t.err) || (check && Math.abs(r.tdiff) >= 1)); // 入っているが、金額が合わない

  /* ----- 完了：確認ダイアログで内容と送金金額を確かめてから押す。完了のあとに内容が変わると「完了後に変更あり」 ----- */
  const fin = finState(month, day), finAt = month?.fin?.[day]?.at, draftAt = month?.draft?.[day]?.at;
  const hm = (s2?: string) => { if (!s2) return ""; const t = new Date(s2); return `${t.getMonth() + 1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}`; };
  const todo = [!hasSales(month, day) ? "売上・来客" : !reqDone && "来客・現金売上・信計売上（必須）", hasSales(month, day) && !taxDone && "税率別の売上（税込・税抜）", shiftOn && !workDone && "勤怠"].filter(Boolean) as string[];
  const finish = () => {
    update((d) => {
      if (!d.data[ym]) ensureMonth(d, ym);
      const m = d.data[ym];
      (m.fin ??= {})[day] = { at: new Date().toISOString(), sig: daySig(m, day), by: role };
    });
    setConfirm(null);
    notify(`${mdw(date)}の入力を完了しました。おつかれさまでした。`);
  };
  /** 確認ダイアログの来客・売上の行（前半・後半の店舗は内訳も。入っていない欄は「未入力」） */
  const pairRow = (k: string, k1: string, k2: string, u: string): SumRow => {
    const e1 = entered(a[k1]), e2 = entered(a[k2]);
    if (dayMode) return e1 || e2 ? { k, v: `${yen(x(k1) + x(k2))}${u}` } : { k, v: "未入力", ng: true };
    if (!e1 && !e2) return { k, v: "未入力", ng: true };
    return { k, v: `${yen(x(k1) + x(k2))}${u}`, sub: `前半 ${e1 ? yen(x(k1)) + u : "未入力"}・後半 ${e2 ? yen(x(k2)) + u : "未入力"}`, ng: !e1 || !e2 };
  };
  /**
   * 一時保存：営業の途中でも、入力した分をすぐ保存して「一時保存中」にする。
   * 必須の欄がそろっていなくても押せる。あとで続きを入力・修正して、最後に「完了」
   */
  const tempSave = async () => {
    if (saving) return;
    (document.activeElement as HTMLElement | null)?.blur?.(); // 入力中の欄の値を確定させる
    await new Promise((res) => setTimeout(res, 0));
    const at = new Date().toISOString();
    update((d) => {
      if (!d.data[ym]) ensureMonth(d, ym);
      (d.data[ym].draft ??= {})[day] = { at, by: role };
    });
    setSaving(true);
    try {
      const ok = saveNow ? await saveNow() : true;
      notify(ok ? `一時保存しました（${hm(at)}）。あとで続きを入力・修正して、最後に「完了」を押してください。`
        : "通信できないため、この端末に一時保存しました。通信が戻ると自動で送ります。");
    } finally { setSaving(false); }
  };
  /** 確認ダイアログに出す経費（金額が入った取引先） */
  const expList = (cats: string[]) => cats.flatMap((cat) => (month?.vends[cat] ?? []).filter((vd) => filled(a[cat + "_" + vd.id])).map((vd) => ({ k: cat + "_" + vd.id, cat: CATS[cat as keyof typeof CATS] ?? cat, n: vd.n, v: x(cat + "_" + vd.id) })));

  /* ----- 勤怠：シフトか入力がある人を先に、ほかの人は折りたたむ ----- */
  const people = [
    ...S.staffs.map((p) => ({ p, kind: "st" as const, key: "s" + p.id })),
    ...S.parts.map((p) => ({ p, kind: "pt" as const, key: "p" + p.id })),
  ];
  const active = (key: string) => !!parseShift(month?.shifts?.[day]?.[key]) || filled(a[key + "st"]) || filled(a[key + "en"]);
  const on = people.filter((q) => active(q.key)), off = people.filter((q) => !active(q.key));
  const person = ({ p, kind, key }: (typeof people)[number]) => {
    const st = x(key + "st"), en = x(key + "en"), brs = parseBreaks(a[key + "br"]);
    const sh = splitHours(st, en), bs = breakSplit(brs, st, en);
    const work = st && en ? Math.max(0, sh.f - bs.f) + Math.max(0, sh.b - bs.b) : 0;
    const plan = month?.shifts?.[day]?.[key];
    const ps = parseShift(plan);
    const btot = breakTotal(brs);
    return (
      <div key={key} className="rp-person">
        <div className="rp-pn">
          <b>{p.n}</b>
          <small>{kind === "st" ? "社員" : "アルバイト"}{ps ? `・シフト ${clock(ps.st)}〜${clock(ps.en)}` : plan === "休" ? "・シフト 休み" : ""}</small>
        </div>
        <div className="rp-pt">
          <label><span>開始</span><HHMMInput className="rp-time" group={`rp:${key}`} label={`${p.n} 開始`} value={v(key + "st")} onChange={(val) => set(key + "st", val)} /></label>
          <span className="rp-tilde">〜</span>
          <label><span>終了</span><HHMMInput className="rp-time" group={`rp:${key}`} label={`${p.n} 終了`} value={v(key + "en")} onChange={(val) => set(key + "en", val)} /></label>
          <button type="button" className={"rp-brk" + (btot ? " on" : "")} onClick={() => setBrk({ kind, id: p.id })}>休憩{btot ? ` ${hn(btot)}h` : ""}<span aria-hidden="true">＋</span></button>
        </div>
        {work > 0 && <div className="rp-pw">勤務 {hn(work)}時間{btot ? `（休憩 ${hn(btot)}時間を除く）` : ""}</div>}
      </div>
    );
  };

  return (
    <main className="rp">
      <AlertBar />
      <StoreNav id={storeId} role={role} current="report" />
      <div className="rp-top">
        <div className="rp-title"><h1>営業実績入力</h1><span className="rp-store">{storeName}</span><SyncBadge status={status} note={note} /></div>
        <div className="rp-date" role="group" aria-label="入力する日">
          <button type="button" onClick={() => setDate(addDay(date, -1))} aria-label="前の日"><Icon name="chevL" size={22} /></button>
          <label className={"rp-dl" + (isToday ? "" : " past")}>
            <b>{date.getMonth() + 1}月{day}日（{WD[date.getDay()]}）</b>
            {isToday ? <span className="rp-chip">今日</span> : <span className="rp-chip ng">{isYest ? "昨日" : "過去の日"}</span>}
            <input type="date" value={ds} max={iso(today)} onChange={(e) => { const d = parseD(e.target.value); if (d && d <= today) setDate(d); }} aria-label="日付を選ぶ" />
          </label>
          <button type="button" onClick={() => setDate(addDay(date, 1))} disabled={date >= today} aria-label="次の日"><Icon name="chevR" size={22} /></button>
        </div>
        {!isToday && <p className="rp-past-mini">⚠ 今日ではありません（今日は {mdw(today)}）</p>}
        {!closed && <nav className="rp-steps" aria-label="入力の状況">
          <button type="button" className={salesWarn ? "warn" : salesDone ? "done" : ""} onClick={() => goto("rp-sales")}><i>{salesWarn ? "!" : salesDone ? "✓" : "1"}</i>{salesWarn ? "売上 要確認" : "売上・来客"}</button>
          <button type="button" className={expN ? "done" : ""} onClick={() => goto("rp-exp")}><i>{expN ? "✓" : "2"}</i>経費{expN ? ` ${expN}件` : ""}</button>
          <button type="button" className={workDone ? "done" : ""} onClick={() => goto("rp-work")}><i>{workDone ? "✓" : "3"}</i>勤怠</button>
        </nav>}
        {!closed && fin !== "none" && <button type="button" className={"rp-finline " + fin} onClick={() => setConfirm(true)}>
          {fin === "done" ? <>✓ 入力を完了しました（{hm(finAt)}）<u>内容を見る</u></> : <>⚠ 完了したあとに内容が変わりました<u>確認して完了</u></>}
        </button>}
        {!closed && fin === "none" && draftAt && <p className="rp-finline draft" role="status">
          一時保存中（{hm(draftAt)}）　続きを入力・修正して、最後に「完了」
        </p>}
      </div>

      {!isToday && <div className="rp-past" role="alert">
        <b>⚠ 今日ではありません。{mdw(date)}の入力です</b>
        <span>今日の営業日は {mdw(today)} です。入力漏れを直すときだけ、この日に入力してください。</span>
        <button type="button" onClick={() => setDate(today)}>今日の入力に戻る</button>
      </div>}

      {/* ----- 入力漏れ（直近7日） ----- */}
      {missing.length > 0 && <section className="rp-miss" aria-label="入力が漏れている日">
        <h2>⚠ 入力が漏れている日があります（{missing.length}日）</h2>
        <p>日付を押すと、その日の入力に移ります（今日の入力ではありません）。休みだった日は「店休日にする」を押してください。</p>
        <ul>{[...missing].reverse().filter((mm, i) => allMiss || i < 3 || iso(mm.d) === ds).map((mm) => {
          const cur = iso(mm.d) === ds;
          return (
            <li key={iso(mm.d)} className={cur ? "cur" : ""}>
              <button type="button" className="rp-miss-go" onClick={() => setDate(mm.d)} disabled={cur}><b>{mdw(mm.d)}</b><small>{mm.what}が未入力</small>{cur ? <em>入力中</em> : <i aria-hidden="true">›</i>}</button>
              <button type="button" className="rp-miss-cl" onClick={() => markClosed(mm.d)}>店休日にする</button>
            </li>
          );
        })}</ul>
        {missing.length > 3 && <button type="button" className="rp-miss-all" onClick={() => setAllMiss((v0) => !v0)}>{allMiss ? "新しい3日だけ表示 ▴" : `ほか ${missing.length - 3}日も表示 ▾`}</button>}
      </section>}

      {/* ----- 営業（店休日・天候） ----- */}
      <section className="rp-card">
        <h2>営業</h2>
        <div className="rp-open" role="radiogroup" aria-label="営業日か店休日か">
          <button type="button" role="radio" aria-checked={!closed} className={!closed ? "on" : ""} onClick={() => closed && setClosed(false)}>営業日</button>
          <button type="button" role="radio" aria-checked={closed} className={closed ? "on cl" : ""} onClick={() => !closed && setClosed(true)}>店休日</button>
        </div>
        {!closed && <div className="rp-weather" role="radiogroup" aria-label="天候">
          <span className="rp-lbl">天候</span>
          {WEATHER.map((w) => <button key={w} type="button" role="radio" aria-checked={a.w === w} className={a.w === w ? "on" : ""} onClick={() => set("w", a.w === w ? "" : w)}>{w}</button>)}
        </div>}
      </section>

      {closed ? <p className="rp-closed">店休日です。売上・経費・勤怠の入力はありません（目標も「休」になります）。</p> : <>
        {/* ----- 今日の数字（自動） ----- */}
        <section className="rp-kpi" aria-label="この日の数字">
          <div><small>実績売上(税抜)</small><b>{yen(r.as)}<i>円</i></b><span className={r.tS && r.as >= r.tS ? "ok" : ""}>目標 {yen(r.tS)}円</span></div>
          <div><small>来客</small><b>{yen(r.ac)}<i>人</i></b><span className={r.tC && r.ac >= r.tC ? "ok" : ""}>目標 {yen(r.tC)}人</span></div>
          <div><small>客単価(税抜)</small><b>{yen(unit)}<i>円</i></b><span className={unit >= tgt.unitT ? "ok" : ""}>目標 {yen(tgt.unitT)}円</span></div>
          <div><small>飲食原価率</small><b>{r.as ? pct(r.food / r.as) : "–"}</b><span className={r.as && r.food / r.as * 100 <= S.foodT ? "ok" : ""}>目標 {S.foodT}%</span></div>
          {full && <div><small>人件費率</small><b>{r.as ? pct((r.staff + r.ab) / r.as) : "–"}</b><span className={r.as && (r.staff + r.ab) / r.as * 100 <= S.laborT ? "ok" : ""}>目標 {S.laborT}%</span></div>}
        </section>

        {/* ----- 1. 売上・来客 ----- */}
        <section className="rp-card" id="rp-sales">
          <h2><i className="rp-no">1</i>売上・来客<span className="rp-req">必須</span><small>レジ締めの数字を入力</small></h2>
          <p className="rp-note">来客・現金売上・信計売上は必須です（売上がなければ 0）。</p>
          {dayMode ? <>
            <div className="rp-grid">
              {dayIn("c1", "c2", "来客", "人")}
              <UnitBox v={unit} t={tgt.unitT} />
            </div>
            <div className="rp-grid rp-row2">
              {dayIn("g1", "g2", "現金売上（税込）", "円")}
              {dayIn("x1", "x2", "信計売上（税込）", "円")}
            </div>
          </> : <div className="rp-halves">
            {halfRow("c1", "c2", "来客", "人")}
            <div className="rp-unitrow"><UnitBox v={unit} t={tgt.unitT} /></div>
            {halfRow("g1", "g2", "現金売上（税込）", "円")}
            {halfRow("x1", "x2", "信計売上（税込）", "円")}
          </div>}
          <p className="rp-note rp-sm">信計売上：クレジットカード・電子マネー・QRコード決済など、現金以外の売上</p>
          <div className="rp-grid"><NumField label="外売り（税込）" unit="円" value={v("o")} onChange={(val) => set("o", val)} hint="店の外での売上があれば" /></div>
          <h3>税率別の売上<span className="rp-req">必須</span></h3>
          <p className="rp-note">8%・10% それぞれ、レシートの税込と税抜を入力してください（その税率の売上がない日は 0）。税額は自動で計算します。</p>
          <div className="rp-taxes">
            {taxRows.map((t) => (
              <div key={t.nm} className={"rp-tax" + (t.err ? " ng" : t.done ? " ok" : "")}>
                <div className="rp-tax-h"><b>{t.nm}%対象</b>{t.done ? (t.err ? <span className="ng">要確認</span> : <span className="ok">✓</span>) : <span className="ng">未入力</span>}</div>
                <div className="rp-grid">
                  <NumField label={`${t.nm}%対象（税込）`} cap="税込" unit="円" value={v(t.ik)} onChange={(val) => set(t.ik, val)} miss={!t.hasI} />
                  <NumField label={`${t.nm}%対象（税抜）`} cap="税抜" unit="円" value={v(t.ek)} onChange={(val) => set(t.ek, val)} miss={!t.hasE} />
                </div>
                <div className="rp-taxv">
                  <span>{t.nm}%の税額</span>
                  <b>{t.done ? `${yen(t.tax)}円` : "–"}</b>
                  {t.done && t.ex > 0 && <small>（税抜の {(t.tax / t.ex * 100).toFixed(1)}%）</small>}
                </div>
                {t.err && <p className="rp-taxerr">⚠ {t.err}</p>}
              </div>
            ))}
          </div>
          {check ? (Math.abs(r.tdiff) < 1
            ? <p className="rp-match ok">✓ 税率別の合計（{yen(r.inc)}円）と、現計＋信計＋外売り（{yen(r.sum)}円）が一致しています</p>
            : <p className="rp-match ng"><b>⚠ 合計が {yen(Math.abs(r.tdiff))}円 違います</b>税率別の合計 {yen(r.inc)}円 ／ 現計＋信計＋外売り {yen(r.sum)}円。レシートの数字を見直してください。</p>)
            : null}
          <dl className="rp-sum">
            <div><dt>消費税額（8%＋10%）</dt><dd>{taxDone ? `${yen(taxRows[0].tax + taxRows[1].tax)}円` : "–"}</dd></div>
            <div><dt>実績売上(税込)</dt><dd>{yen(r.inc)}円</dd></div>
            <div><dt>実績売上(税抜)</dt><dd><b>{yen(r.as)}円</b></dd></div>
          </dl>
        </section>

        {/* ----- 2. 経費 ----- */}
        <section className="rp-card" id="rp-exp">
          <h2><i className="rp-no">2</i>経費<small>レシート・納品書の金額（税込）</small></h2>
          <ExpGroup title="現金で払った経費" cats={CASH_CATS} S={S} ym={ym} a={a} set={set} onAdd={(cat) => setVendor({ cat, id: null })} />
          <ExpGroup title="掛け払いの仕入れ（納品書）" cats={CREDIT_CATS} S={S} ym={ym} a={a} set={set} onAdd={(cat) => setVendor({ cat, id: null })} />
          <dl className="rp-sum">
            <div><dt>現金経費計</dt><dd>{yen(r.out)}円</dd></div>
            <div><dt>現金の売上合計（外売り含む）</dt><dd>{yen(r.cash)}円</dd></div>
            <div><dt>送金金額</dt><dd><b>{yen(r.remit)}円</b></dd></div>
            <div><dt>飲食原価</dt><dd>{yen(r.food)}円</dd></div>
          </dl>
        </section>

        {/* ----- 3. 勤怠 ----- */}
        <section className="rp-card" id="rp-work">
          <h2><i className="rp-no">3</i>勤怠<small>時刻は4桁（1600＝16:00、2500＝翌1:00）</small></h2>
          <button type="button" className="rp-shift" disabled={!shiftOn} onClick={onShift}>
            <Icon name="shift" size={20} />{shiftOn ? "この日のシフトを全員の勤務時間に反映" : "この日のシフトはありません"}
          </button>
          {on.length === 0 && <p className="sub">この日のシフトに入っている人はいません。勤務した人を下の「ほかのスタッフ」から入力してください。</p>}
          <div className="rp-people">{on.map(person)}</div>
          {off.length > 0 && <details className="rp-off" open={on.length === 0}>
            <summary>ほかのスタッフ（{off.length}人）</summary>
            <div className="rp-people">{off.map(person)}</div>
          </details>}
          {people.length === 0 && <p className="sub">社員・アルバイトが登録されていません。{full ? "日計表の「社員勤怠」「アルバイト勤怠」の＋から追加してください。" : "店長に追加を頼んでください。"}</p>}
        </section>
      </>}

      {closed ? <div className="rp-end done">
        <b>✓ {date.getMonth() + 1}月{day}日は店休日です。</b>
        <span>入力した内容は自動で保存され、日計表にそのまま入ります。</span>
        <a className="btnlink" href={`/stores/${storeId}/daily`}>日計表で確認する</a>
      </div> : <div className={"rp-end" + (fin === "done" ? " done" : fin === "changed" ? " chg" : "")}>
        {fin === "done" ? <b>✓ {date.getMonth() + 1}月{day}日の入力は完了しています（{hm(finAt)}）。おつかれさまでした。</b>
          : fin === "changed" ? <b className="ng">⚠ 完了したあとに内容が変わりました。もう一度確認して「完了」を押してください。</b>
          : allDone && !salesWarn ? <b>入力がそろいました。最後に内容と送金金額を確認して「完了」を押してください。</b>
          : draftAt ? <b className="ng">一時保存しています（{hm(draftAt)}）。{[...todo, salesWarn && "売上の金額の確認（合計か税額が合っていません）"].filter(Boolean).join("・")}が、まだです。営業が終わったら続きを入力して「完了」を押してください。</b>
          : <b className="ng">{[...todo, salesWarn && "売上の金額の確認（合計か税額が合っていません）"].filter(Boolean).join("・")}が、まだです。</b>}
        <button type="button" className={"rp-fin-go" + (fin === "done" ? " sub2" : "")} onClick={() => setConfirm(true)}>
          <Icon name="check" size={20} />{fin === "done" ? "完了した内容を見る" : "入力内容を確認して完了する"}
        </button>
        <span>入力した内容は自動でも保存され、日計表にそのまま入ります。営業の途中は、画面の下の「一時保存」を押すとすぐ保存され、あとで続きを入力・修正できます。「完了」は、内容を確かめたという印です。</span>
        <a className="btnlink" href={`/stores/${storeId}/daily`}>日計表で確認する</a>
      </div>}

      {/* 画面の下に固定：営業の途中でも押せる「一時保存」と「確認して完了」 */}
      {!closed && fin !== "done" && <div className="rp-savebar" role="region" aria-label="保存と完了">
        <div className="rp-savebar-in">
          <button type="button" className="rp-tmp" onClick={tempSave} disabled={saving}>
            <Icon name="save" size={18} />{saving ? "保存しています…" : "一時保存"}
            {draftAt && !saving && <small>前回 {hm(draftAt).split(" ")[1]}</small>}
          </button>
          <button type="button" className="rp-go" onClick={() => setConfirm(true)}><Icon name="check" size={18} />確認して完了</button>
        </div>
      </div>}

      {confirm && !closed && <ConfirmDialog
        title={`${mdw(date)}の入力内容`} past={!isToday} done={fin === "done"} doneAt={hm(finAt)}
        remit={r.remit} cash={r.cash} out={r.out} gen={x("g1") + x("g2")} ext={x("o")}
        problems={[...todo, ...(salesWarn ? ["売上の金額（税率別の合計か税額が合っていません）"] : [])]}
        sales={[
          { k: "天候", v: a.w ? String(a.w) : "未選択" },
          pairRow("来客", "c1", "c2", "人"),
          { k: "客単価（税抜）", v: Number.isFinite(unit) ? `${yen(Math.round(unit))}円` : "–" },
          pairRow("現金売上（税込）", "g1", "g2", "円"),
          pairRow("信計売上（税込）", "x1", "x2", "円"),
          ...(x("o") ? [{ k: "外売り（税込）", v: `${yen(x("o"))}円` }] : []),
          ...taxRows.map((t) => t.done ? { k: `${t.nm}%の売上`, v: `税込 ${yen(t.inc)}円・税抜 ${yen(t.ex)}円`, sub: `税額 ${yen(t.tax)}円`, ng: !!t.err } : { k: `${t.nm}%の売上`, v: "未入力", ng: true }),
          { k: "実績売上", v: `税抜 ${yen(r.as)}円`, sub: `税込 ${yen(r.inc)}円` },
        ]}
        cashExp={expList(CASH_CATS)} creditExp={expList(CREDIT_CATS)}
        work={on.concat(off).filter((q) => filled(a[q.key + "st"]) || filled(a[q.key + "en"])).map((q) => {
          const st = x(q.key + "st"), en = x(q.key + "en"), brs = parseBreaks(a[q.key + "br"]), sh = splitHours(st, en), bs = breakSplit(brs, st, en);
          const w = st && en ? Math.max(0, sh.f - bs.f) + Math.max(0, sh.b - bs.b) : 0;
          return { k: q.key, n: q.p.n, t: `${st ? clock(st) : "?"}〜${en ? clock(en) : "?"}`, b: breakTotal(brs), w };
        })}
        onClose={() => setConfirm(null)} onFinish={finish} />}

      {vendor && <VendorDialog key={`${vendor.cat}-${vendor.id}`} S={S} cat={vendor.cat} id={vendor.id} update={update} onClose={() => setVendor(null)} storeId={storeId} />}
      {brk && <BreakDialog key={`${brk.kind}-${brk.id}-${day}`} S={S} kind={brk.kind} id={brk.id} day={day} update={update} onClose={() => setBrk(null)} />}
    </main>
  );
}

type SumRow = { k: string; v: string; sub?: string; ng?: boolean };
/** 入力内容の確認：いちばん上に送金金額を大きく出し、確かめてから「完了」 */
function ConfirmDialog({ title, past, done, doneAt, remit, cash, out, gen, ext, problems, sales, cashExp, creditExp, work, onClose, onFinish }: {
  title: string; past: boolean; done: boolean; doneAt: string;
  remit: number; cash: number; out: number; gen: number; ext: number;
  problems: string[]; sales: SumRow[];
  cashExp: { k: string; cat: string; n: string; v: number }[]; creditExp: { k: string; cat: string; n: string; v: number }[];
  work: { k: string; n: string; t: string; b: number; w: number }[];
  onClose: () => void; onFinish: () => void;
}) {
  const [ok, setOk] = useState(false); // 送金金額を確かめたか
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  const can = problems.length === 0;
  const sum = (L: { v: number }[]) => L.reduce((t, e) => t + e.v, 0);
  const expRows = (L: { k: string; cat: string; n: string; v: number }[]) => L.map((e) => <div key={e.k}><dt>{e.n}<small>{e.cat}</small></dt><dd>{yen(e.v)}円</dd></div>);
  return (
    <div className="emp-back" onClick={onClose}>
      <div className="emp-modal rcf" role="dialog" aria-modal="true" aria-labelledby="rcf-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="rcf-h">{title}{past && <span className="rp-chip ng">過去の日</span>}</h2>

        <section className={"rcf-remit" + (remit < 0 ? " neg" : "")} aria-label="送金金額">
          <span className="rcf-rl">送金金額</span>
          <b className="rcf-rv">{yen(remit)}<small>円</small></b>
          <span className="rcf-rf">現金の売上合計 {yen(cash)}円{ext ? `（現金売上 ${yen(gen)}円＋外売り ${yen(ext)}円）` : ""} − 現金経費計 {yen(out)}円</span>
          {remit < 0 && <span className="rcf-rw">⚠ マイナスになっています。現金売上と現金経費を見直してください。</span>}
          {can && !done && <label className="rcf-ok"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />送金する現金と、この金額が合っていることを確認しました</label>}
        </section>

        {!can && <div className="rcf-ng" role="alert"><b>まだ完了できません</b>{problems.map((p) => <span key={p}>・{p}</span>)}</div>}
        {done && <p className="rcf-done">✓ {doneAt} に完了しています</p>}

        <h3>売上・来客</h3>
        <dl className="rcf-dl">{sales.map((o) => <div key={o.k} className={o.ng ? "ng" : ""}><dt>{o.k}</dt><dd>{o.v}{o.sub && <small>{o.sub}</small>}</dd></div>)}</dl>

        <h3>現金で払った経費<small>計 {yen(sum(cashExp))}円</small></h3>
        {cashExp.length ? <dl className="rcf-dl">{expRows(cashExp)}</dl> : <p className="rcf-none">なし</p>}
        <h3>掛け払いの仕入れ<small>計 {yen(sum(creditExp))}円</small></h3>
        {creditExp.length ? <dl className="rcf-dl">{expRows(creditExp)}</dl> : <p className="rcf-none">なし</p>}

        <h3>勤怠<small>{work.length}人</small></h3>
        {work.length ? <dl className="rcf-dl">{work.map((p) => <div key={p.k}><dt>{p.n}</dt><dd>{p.t}{p.b ? `・休憩 ${hn(p.b)}h` : ""}{p.w ? `・勤務 ${hn(p.w)}h` : ""}</dd></div>)}</dl> : <p className="rcf-none">なし</p>}

        <div className="rcf-acts">
          <button type="button" onClick={onClose}>{done ? "閉じる" : "戻って直す"}</button>
          {!done && <button type="button" className="primary" disabled={!can || !ok} onClick={onFinish}><Icon name="check" size={18} />完了</button>}
        </div>
        {!done && can && !ok && <p className="rcf-hint">送金金額を確かめて、上のチェックを入れると「完了」を押せます。</p>}
      </div>
    </div>
  );
}

/** 客単価（税抜）：入力した来客と売上から自動で出す */
function UnitBox({ v: u, t }: { v: number; t: number }) {
  return (
    <div className="rp-num rp-unit">
      <span className="rp-nl">客単価（税抜・自動）</span>
      <span className={"rp-unitv" + (Number.isFinite(u) ? (u >= t ? " ok" : " ng") : "")}>{Number.isFinite(u) ? yen(u) : "–"}<i>円</i></span>
      <small>目標 {yen(t)}円</small>
    </div>
  );
}

/** 大きめの数字の入力欄（足し算もできる。金額は欄を離れるとカンマ付きで表示） */
function NumField({ label, cap, unit, value, onChange, hint, placeholder, miss }: {
  label: string; cap?: string; unit: string; value: number | string | undefined; onChange: (v: string) => void; hint?: string; placeholder?: string; miss?: boolean;
}) {
  return (
    <label className={"rp-num" + (miss ? " miss" : "")}>
      <span className="rp-nl">{cap ?? label}</span>
      <span className="rp-nin"><NumInput mode="sum" label={label} value={value} onChange={onChange} placeholder={placeholder} enterKeyHint="next" /><i>{unit}</i></span>
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** 経費の分類のまとまり：分類ごとに折りたたみ、取引先の行に金額を入れる */
function ExpGroup({ title, cats, S, ym, a, set, onAdd }: {
  title: string; cats: string[]; S: ReturnType<typeof applyExt>; ym: string; a: Record<string, unknown>;
  set: (k: string, v: string) => void; onAdd: (cat: string) => void;
}) {
  const [openCat, setOpen] = useState<Record<string, boolean>>({});
  return (
    <div className="rp-exp">
      <h3>{title}</h3>
      {cats.map((cat) => {
        const vv = S.data[ym]?.vends[cat] ?? [];
        const tot = vv.reduce((s, vd) => s + (+(a[cat + "_" + vd.id] ?? 0) || 0), 0);
        const n = vv.filter((vd) => filled(a[cat + "_" + vd.id])).length;
        const isOpen = openCat[cat] ?? n > 0;
        return (
          <div key={cat} className={"rp-cat" + (isOpen ? " open" : "")}>
            <button type="button" className="rp-cath" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [cat]: !isOpen }))}>
              <span>{CATS[cat].replace(/（.*）/, "")}</span>
              <b>{tot ? `${yen(tot)}円` : ""}</b>
              <small>{n ? `${n}件` : "なし"}</small>
              <i aria-hidden="true">{isOpen ? "▴" : "▾"}</i>
            </button>
            {isOpen && <div className="rp-vends">
              {vv.map((vd) => (
                <label key={vd.id} className="rp-vend">
                  <span>{vd.n}</span>
                  <span className="rp-nin"><NumInput mode="sum" label={`${CATS[cat]} ${vd.n}`} value={a[cat + "_" + vd.id] as number | string | undefined} onChange={(val) => set(cat + "_" + vd.id, val)} enterKeyHint="next" /><i>円</i></span>
                </label>
              ))}
              {vv.length === 0 && <p className="sub">取引先がまだありません。</p>}
              <button type="button" className="rp-add" onClick={() => onAdd(cat)}>＋ 取引先を追加</button>
            </div>}
          </div>
        );
      })}
    </div>
  );
}
