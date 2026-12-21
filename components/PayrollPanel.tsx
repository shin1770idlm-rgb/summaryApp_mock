"use client";
import { useCallback, useEffect, useState } from "react";
import { ALLOWANCE_SUGGEST, AllowanceType, EXTRA_SUGGEST, Employee, PayEdit, PayExtra, PayReg, PayRow, buildPayRows, empAllowances, isCommute, payAllowOf, payDiff, payParts } from "@/lib/employees";
import Loading from "./ui/Loading";
import Note from "./ui/Note";
import Empty from "./ui/Empty";

type StoreRow = { id: string; name: string; hidden: boolean; hasData: boolean; sales: number; foodRate: number; laborRate: number; last: number; days: number };
type Work = { h: number; ot: number; d: number; otPaid: number; otPay: number; stores: { id: string; h: number }[] };
type Data = { month: string; stores: StoreRow[]; work: Record<string, Work>; extras: Record<string, PayExtra[]>; edits?: Record<string, PayEdit>; reg?: PayReg | null; rateT?: { food: number; labor: number }; ot?: { rate: number; maxOT: number; maxMOT: number; minH: number; holiday?: number } };
type Line = { name: string; amount: string };
/** 編集ダイアログ：基本給（社員の登録を変える）・その月の手当（override：登録手当から変えた）・追加の支給・備考 */
type Dlg = { eid: string; base: string; commute: Line[]; allow: Line[]; override: boolean; lines: Line[]; note: string; msg: string };
const toLines = (L: { name: string; amount: number }[]) => L.map((x) => ({ name: x.name, amount: String(x.amount) }));
const fmtAt = (at: string) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

const yen = (n: number) => Math.round(n).toLocaleString("ja-JP");
const pct = (v: number) => (Number.isFinite(v) ? (v * 100).toFixed(1) + "%" : "–");
const hn = (v: number) => (Math.round(v * 100) / 100).toLocaleString("ja-JP", { maximumFractionDigits: 2 });
const thisMonth = () => { const d = new Date(Date.now() + 9 * 36e5); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const shift = (m: string, k: number) => { const [y, mm] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mm - 1 + k, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const amtOf = (v: string) => (v.trim() === "" ? NaN : Number(v.normalize("NFKC").replace(/[,\s円¥]/g, "").replace(/^[−ー]/, "-")));

/**
 * 給与計算（社員給与ページの下）：選んだ月の、社員ごとの勤務時間・在籍店舗の売上・総飲食原価率・人件費率と、
 * 基本給 ＋ 登録手当 ＋ その月だけの追加の支給（インセンティブなど）＝ 総支給
 */
export default function PayrollPanel({ list, types, storeName, onUnauthorized, onEmployeeChanged, reloadKey = 0 }: { list: Employee[]; types: AllowanceType[]; storeName: (id?: string) => string; onUnauthorized: () => void; onEmployeeChanged?: () => Promise<void> | void; reloadKey?: number }) {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [ed, setEd] = useState<Dlg | null>(null); // 編集ダイアログを開いている社員
  const [busy, setBusy] = useState(false);
  const [conf, setConf] = useState<"confirm" | "view" | null>(null); // 登録の確認／登録した内容の表示
  const [regMsg, setRegMsg] = useState("");

  const load = useCallback(async (m: string) => {
    setErr(""); setData(null); setEd(null); setConf(null); setRegMsg(""); setNoteDraft({}); setNoteSt({});
    try {
      const r = await fetch(`/api/admin/payroll?month=${m}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) { setErr("給与計算のデータを読み込めませんでした。"); return; }
      setData((await r.json()) as Data);
    } catch { setErr("サーバーに接続できません。"); }
  }, [onUnauthorized]);
  useEffect(() => { void load(month); }, [load, month, reloadKey]);

  const go = (m: string) => setMonth(m);
  const startEdit = (e: Employee) => {
    const xs = data?.extras[e.id] ?? [], edt = data?.edits?.[e.id];
    const full = payAllowOf(e, types, edt);
    // 交通費：その月に登録した交通費、なければ社員に登録している通勤手当など（名前に「通勤」「交通」）。手当の欄にはそれ以外を出す
    setEd({ eid: e.id, base: String(e.base), commute: toLines(edt?.commute ?? full.filter((a) => isCommute(a.name))), allow: toLines(full.filter((a) => !isCommute(a.name))), override: !!edt?.allow, lines: xs.length ? toLines(xs) : [], note: edt?.note ?? "", msg: "" });
  };
  const closeEdit = () => { if (busy) return; setEd(null); };
  useEffect(() => {
    if (!ed && !conf) return;
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") { if (ed) closeEdit(); else setConf(null); } };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  /** 行の金額を確かめる（allowNeg：マイナス（控除）を許す） */
  function parseLines(L: Line[], what: string, allowNeg: boolean): { name: string; amount: number }[] | string {
    const out: { name: string; amount: number }[] = [];
    for (const l of L) {
      if (!l.name.trim() && !l.amount.trim()) continue; // 空の行は無視
      const a = amtOf(l.amount);
      if (!l.name.trim() || l.name.trim().length > 20) return `${what}の項目名を入力してください（20文字まで）。`;
      if (!Number.isInteger(a) || Math.abs(a) > 10_000_000 || (!allowNeg && a < 0)) return `「${l.name.trim()}」の金額は${allowNeg ? "整数（円）で入力してください（控除はマイナス）" : "0以上の整数（円）で入力してください"}。`;
      out.push({ name: l.name.trim(), amount: a });
    }
    return out;
  }
  async function saveEdit() {
    if (!ed || !data || busy) return;
    const cm = parseLines(ed.commute, "交通費", false); if (typeof cm === "string") { setEd({ ...ed, msg: cm }); return; }
    const al = parseLines(ed.allow, "手当", false); if (typeof al === "string") { setEd({ ...ed, msg: al }); return; }
    const items = parseLines(ed.lines, "追加の支給", true); if (typeof items === "string") { setEd({ ...ed, msg: items }); return; }
    if (ed.note.trim().length > 200) { setEd({ ...ed, msg: "備考は200文字までにしてください。" }); return; }
    const emp = list.find((x) => x.id === ed.eid), nb = amtOf(ed.base);
    if (!Number.isInteger(nb) || nb < 0 || nb > 10_000_000) { setEd({ ...ed, msg: "基本給は0〜10,000,000円の整数で入力してください。" }); return; }
    setBusy(true);
    try {
      // 基本給を変えたときは、先に社員の登録の基本給を変える（社員一覧・ほかの月の給与計算にも反映）
      if (emp && nb !== emp.base) {
        const rb = await fetch(`/api/admin/employees/${ed.eid}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ base: nb }) });
        if (rb.status === 401) { onUnauthorized(); return; }
        if (!rb.ok) { const jb = (await rb.json().catch(() => ({}))) as { errors?: { base?: string } }; setEd({ ...ed, msg: jb.errors?.base ?? "基本給を保存できませんでした。" }); return; }
        await onEmployeeChanged?.();
      }
      const r = await fetch("/api/admin/payroll", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, eid: ed.eid, items, commute: cm, allow: ed.override ? al : null, note: ed.note }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { items?: PayExtra[]; edit?: PayEdit; message?: string };
      if (!r.ok || !j.items) { setEd({ ...ed, msg: j.message ?? "保存できませんでした。" }); return; }
      const extras = { ...data.extras }, edits = { ...(data.edits ?? {}) };
      if (j.items.length) extras[ed.eid] = j.items; else delete extras[ed.eid];
      if (j.edit && (j.edit.allow || j.edit.commute || j.edit.note)) edits[ed.eid] = j.edit; else delete edits[ed.eid];
      setData({ ...data, extras, edits }); setNoteDraft((d) => { const n = { ...d }; delete n[ed.eid]; return n; }); setEd(null);
    } finally { setBusy(false); }
  }
  /* ----- カードの備考（インセンティブの下）：入力して欄から離れると保存する ----- */
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [noteSt, setNoteSt] = useState<Record<string, "saving" | "saved" | "error">>({});
  async function saveNote(e: Employee, v: string) {
    if (!data) return;
    const note = v.trim();
    if (note.length > 200) { setNoteSt((x) => ({ ...x, [e.id]: "error" })); return; }
    setNoteSt((x) => ({ ...x, [e.id]: "saving" }));
    try {
      const r = await fetch("/api/admin/payroll", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, eid: e.id, items: data.extras[e.id] ?? [], note }) }); // 備考だけを送る（手当・交通費はサーバーで今の内容を残す）
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { edit?: PayEdit };
      if (!r.ok) { setNoteSt((x) => ({ ...x, [e.id]: "error" })); return; }
      setData((d) => { if (!d) return d; const edits = { ...(d.edits ?? {}) }; if (j.edit && (j.edit.allow || j.edit.commute || j.edit.note)) edits[e.id] = j.edit; else delete edits[e.id]; return { ...d, edits }; });
      setNoteDraft((d) => { const n = { ...d }; delete n[e.id]; return n; });
      setNoteSt((x) => ({ ...x, [e.id]: "saved" }));
    } catch { setNoteSt((x) => ({ ...x, [e.id]: "error" })); }
  }
  async function register() {
    if (!data || busy) return;
    setBusy(true); setRegMsg("");
    try {
      const r = await fetch("/api/admin/payroll/register", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { reg?: PayReg };
      if (!r.ok || !j.reg) { setRegMsg("登録できませんでした。通信の状態を確かめて、もう一度お試しください。"); return; }
      setData({ ...data, reg: j.reg }); setConf(null);
      setRegMsg(`${+month.slice(5)}月の給与を登録しました（${j.reg.rows.length}人・総支給の合計 ${yen(j.reg.total)}円）。`);
    } catch { setRegMsg("サーバーに接続できません。"); } finally { setBusy(false); }
  }

  const [y, mm] = month.split("-");
  /** 会社設定の基準（%）より高ければ赤、基準以下なら緑 */
  const judge = (v: number, t?: number) => (!Number.isFinite(v) || t === undefined ? "" : v * 100 > t + 1e-9 ? "rate-ng" : "rate-ok");
  const st = (id?: string) => data?.stores.find((s) => s.id === id);
  const prow = data ? buildPayRows(list, types, data.work, data.extras, data.edits ?? {}, storeName) : [];
  const rows = list.map((e, i) => ({ e, p: prow[i], allow: prow[i]?.allowTotal ?? 0, ex: prow[i]?.exTotal ?? 0, otp: prow[i]?.otPay ?? 0, gross: prow[i]?.gross ?? 0, w: data?.work[e.id] }));
  const sum = rows.reduce((q, r) => ({ base: q.base + r.e.base, allow: q.allow + r.allow, ot: q.ot + r.otp, ex: q.ex + r.ex, gross: q.gross + r.gross, h: q.h + (r.w?.h ?? 0), d: q.d + (r.w?.d ?? 0) }), { base: 0, allow: 0, ot: 0, ex: 0, gross: 0, h: 0, d: 0 });
  const reg = data?.reg ?? null, changed = payDiff(reg, prow);
  // 所定の出勤日数（その月の日数 − 会社設定の社員公休日数）
  const mDays = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const workDays = data?.ot?.holiday !== undefined ? Math.max(0, mDays - data.ot.holiday) : null;
  const sgn = (n: number) => `${n < 0 ? "−" : ""}${yen(Math.abs(n))}円`;

  return (
    <section className="payroll">
      <div className="pay-head">
        <h2>給与計算（{y}年{+mm}月）</h2>
        <div className="pay-month">
          <button onClick={() => go(shift(month, -1))} aria-label="前の月">◀</button>
          <input type="month" value={month} onChange={(e) => e.target.value && go(e.target.value)} aria-label="対象月" />
          <button onClick={() => go(shift(month, 1))} aria-label="次の月">▶</button>
          {month !== thisMonth() && <button className="pay-now" onClick={() => go(thisMonth())}>今月</button>}
        </div>
      </div>
      {data && list.length > 0 && (<>
        <ol className="pay-steps" aria-label="給与の登録の進み具合">
          {(["入力・確認", "登録の確認", "登録済み"] as const).map((l, i) => {
            const at = conf === "confirm" ? 1 : reg && !changed.length ? 2 : 0; // 今いる段階
            return <li key={l} className={i < at ? "done" : i === at ? "on" : ""} aria-current={i === at ? "step" : undefined}><b>{i < at ? "✓" : i + 1}</b>{l}{i === 0 && reg && changed.length ? <small>（登録後に変更あり）</small> : null}</li>;
          })}
        </ol>
        <div className="pay-reg">
          {reg ? <span className={"pay-regst " + (changed.length ? "chg" : "ok")}>{changed.length ? `登録後に変更あり（${changed.length}人）` : "✓ 登録済み"}<small>{fmtAt(reg.at)} 登録・{reg.rows.length}人・{yen(reg.total)}円</small></span>
            : <span className="pay-regst none">この月の給与はまだ登録していません</span>}
          {reg && <button type="button" onClick={() => setConf("view")}>登録した内容を見る</button>}
          <button type="button" className="primary" onClick={() => setConf("confirm")} disabled={busy}>{reg ? "登録し直す" : "この月の給与を登録"}</button>
        </div>
      </>)}
      {regMsg && <p className={regMsg.includes("でき") && !regMsg.includes("登録しました") ? "warn" : "okmsg"}>{regMsg}</p>}
      {err ? <p className="warn">{err}</p> : !data ? <Loading /> : list.length === 0 ? <Empty icon="list" title="社員がまだ登録されていません" /> : <>
        <div className="kpis pay-kpis">
          <div className="kpi"><div className="sl">総支給の合計</div><div className="sv">{yen(sum.gross)}円</div><div className="ss">基本給 {yen(sum.base)}円 ＋ 手当 {yen(sum.allow)}円 ＋ 残業代 {yen(sum.ot)}円 ＋ 追加 {sgn(sum.ex)}</div></div>
          <div className="kpi"><div className="sl">残業代の合計</div><div className="sv">{yen(sum.ot)}円</div><div className="ss">追加の支給の合計 {sgn(sum.ex)}</div></div>
          <div className="kpi"><div className="sl">社員の勤務時間の合計</div><div className="sv">{hn(sum.h)}h</div><div className="ss">{list.length}人・出勤 延べ {sum.d}日・全店舗の日計表から</div></div>
        </div>
        {(data.rateT || workDays !== null || data.ot) && <p className="pay-base">
          {workDays !== null && <span>所定の出勤日数 <b>{workDays}日</b></span>}
          {data.ot && <span>残業時時給 <b>{yen(data.ot.rate)}円</b></span>}
          {data.rateT && <span>判定の基準 総飲食原価率 <b>{data.rateT.food}%</b>・人件費率 <b>{data.rateT.labor}%</b></span>}
        </p>}
        <div className="pay-grid">{rows.map(({ e, p, otp, gross, w }) => {
          const s = st(e.store), other = (w?.stores ?? []).filter((x) => x.id !== e.store), note = p?.note ?? "", pp = payParts({ allow: p?.allow ?? [], extras: data.extras[e.id] ?? [] });
          const capped = !!w && w.ot - w.otPaid > 1e-9, over = workDays !== null && (w?.d ?? 0) > workDays;
          return (
            <article key={e.id} className={"pay-card" + (ed?.eid === e.id ? " editing" : "") + (changed.includes(e.id) ? " changed" : "")}>
              <header className="pc-head">
                <div className="pc-nm"><b>{e.name}</b>{e.position !== "なし" && <span className="pc-pos">{e.position}</span>}
                  <button type="button" className="pc-edit" onClick={() => startEdit(e)} aria-label={`${e.name}の基本給・手当・追加の支給・備考を編集`}>✎ 編集</button></div>
                <div className="pc-store">{e.store ? storeName(e.store) : <span className="warnc" title="編集から在籍店舗を選んでください">在籍店舗 未設定</span>}</div>
                <div className="pc-gross"><span>総支給</span><b>{yen(gross)}円</b></div>
              </header>
              <div className="pc-sec">
                <h4>勤務</h4>
                <div className="kv"><span>勤務時間</span><b>{hn(w?.h ?? 0)}h</b></div>
                <div className="kv"><span>出勤日数</span><b className={over ? "warnc" : ""} title={over ? "所定の出勤日数を超えています（休日出勤）" : undefined}>{w?.d ?? 0}日{workDays !== null && <small> / {workDays}日</small>}</b></div>
                {!!w?.ot && <div className="kv"><span>残業</span><b>{hn(w.ot)}h</b></div>}
                {other.length > 0 && <div className="pk">うち {other.map((x) => `${storeName(x.id)} ${hn(x.h)}h`).join("・")}</div>}
              </div>
              <div className="pc-sec">
                <h4>在籍店舗の実績{s?.last ? <small>（{s.last}日まで入力）</small> : null}</h4>
                {s && s.hasData && s.sales ? <>
                  <div className="kv"><span>売上（税抜）</span><b>{yen(s.sales)}円</b></div>
                  <div className="kv"><span>総飲食原価率</span><b className={judge(s.foodRate, data.rateT?.food)}>{pct(s.foodRate)}</b></div>
                  <div className="kv"><span>人件費率</span><b className={judge(s.laborRate, data.rateT?.labor)}>{pct(s.laborRate)}</b></div>
                </> : <div className="pk">{s ? "この月の入力はまだありません。" : "在籍店舗が未設定です。"}</div>}
              </div>
              <div className="pc-sec">
                <h4>給与の内訳</h4>
                {/* 表示の順：基本給 → 残業代 → 交通費 → 手当 → インセンティブ */}
                <div className="kv"><span>基本給</span><b>{yen(e.base)}円</b></div>
                <div className="kv"><span>残業代</span><b>{otp > 0 ? `${yen(otp)}円` : "–"}</b></div>
                {otp > 0 && <div className="pk r">{hn(w!.otPaid)}h × {yen(data.ot?.rate ?? 0)}円</div>}
                {capped && <div className="pk r warnc" title="1日・月間の最大残業時間（会社設定）を超えた分は、残業代に含めていません">上限超え {hn(w!.ot - w!.otPaid)}h は対象外</div>}
                <div className="kv"><span>交通費</span><b>{pp.commute.length ? sgn(pp.commuteTotal) : "–"}</b></div>
                {pp.commute.length > 1 && <ul className="pay-ex sub">{pp.commute.map((a, i) => <li key={i}><span>{a.name}</span><b>{sgn(a.amount)}</b></li>)}</ul>}
                <div className="kv"><span>手当{p?.allowChanged && <span className="pc-tag">この月だけ変更</span>}</span><b>{pp.allow.length ? `${yen(pp.allowTotal)}円` : "–"}</b></div>
                {pp.allow.length > 0 && <ul className="pay-ex sub">{pp.allow.map((a, i) => <li key={i}><span>{a.name}</span><b>{yen(a.amount)}円</b></li>)}</ul>}
                <div className="kv"><span>インセンティブ</span><b className={pp.incentiveTotal < 0 ? "ng" : ""}>{pp.incentive.length ? sgn(pp.incentiveTotal) : "–"}</b></div>
                {pp.incentive.length > 0 && <ul className="pay-ex sub">{pp.incentive.map((x, i) => <li key={i}><span>{x.name}</span><b className={x.amount < 0 ? "ng" : ""}>{sgn(x.amount)}</b></li>)}</ul>}
                <label className="pc-notel"><span>備考</span>{noteSt[e.id] && <small className={"pc-nst " + noteSt[e.id]}>{noteSt[e.id] === "saving" ? "保存中…" : noteSt[e.id] === "saved" ? "保存しました" : "保存できませんでした"}</small>}</label>
                <textarea className="pc-notein" rows={2} maxLength={200} placeholder="自由に入力できます（200文字まで）" aria-label={`${e.name}の備考`}
                  value={noteDraft[e.id] ?? note} onChange={(ev) => setNoteDraft((d) => ({ ...d, [e.id]: ev.target.value }))}
                  onBlur={() => { const v = noteDraft[e.id]; if (v !== undefined && v.trim() !== note) void saveNote(e, v); }} />
              </div>
              {changed.includes(e.id) && <div className="pc-chg">登録した内容から変わっています（登録し直すと反映されます）</div>}
            </article>
          );
        })}</div>
        <Note>
          勤務時間・出勤日数は、全店舗の日計表の「社員勤怠」で、この社員とつながった行の合計です（勤務時間は休憩を除く。ほかの店舗でも働いたときは「うち…」に内訳を出します）。出勤日数の「/ ◯日」は所定の出勤日数（その月の日数 − 会社設定の社員公休日数）で、超えた日（休日出勤）があるときは橙色で表示します。
          店舗の売上（税抜）・総飲食原価率・人件費率は、在籍店舗のその月の数字で、本部ダッシュボードと同じ計算です（その月の入力済みの日まで）。総飲食原価率・人件費率は、上の会社設定の「給与計算の判定の基準」より高ければ赤、基準以下なら緑で表示します。
          基本給は今登録されている金額で、「✎ 編集」から変えられます（社員の登録の基本給が変わります）。手当は社員に登録している手当で、「✎ 編集」でその月だけ変えられます（「この月だけ変更」）。残業代は会社設定の勤務形態で計算します：1日の最低勤務時間を超えた時間が残業で、1日の最大残業時間までを、月間の最大残業時間を超えない範囲で、残業時時給を掛けて出します（日計表の人件費と同じ決まり。複数の店舗で働いた日は合わせて判定）。上限を超えた残業は残業代に含めず「上限超え」と表示します。追加の支給（インセンティブ・調整・控除など）と備考はその月だけの内容で、社員ごとに保存します。総支給 ＝ 基本給 ＋ 手当 ＋ 残業代 ＋ 追加の支給。全員の確認が終わったら「この月の給与を登録」を押し、一覧で支給額を確かめて登録すると、その月の給与として保存されます（あとで変えたときは「登録後に変更あり」と出るので、登録し直してください）。
        </Note>
      </>}

      {/* ----- 編集ダイアログ：その月の手当・追加の支給・備考 ----- */}
      {ed && data && (() => {
        const e = list.find((x) => x.id === ed.eid); if (!e) return null;
        const w = data.work[e.id], otp = w?.otPay ?? 0;
        const n = (L: Line[]) => L.reduce((q, l) => { const a = amtOf(l.amount); return q + (Number.isFinite(a) ? a : 0); }, 0);
        const bv = amtOf(ed.base), baseOk = Number.isInteger(bv) && bv >= 0, bNow = baseOk ? bv : e.base, bChg = baseOk && bv !== e.base;
        const pre = bNow + n(ed.commute) + n(ed.allow) + otp + n(ed.lines);
        const setA = (L: Line[]) => setEd({ ...ed, allow: L, override: true, msg: "" });
        const setC = (L: Line[]) => setEd({ ...ed, commute: L, msg: "" });
        const setL = (L: Line[]) => setEd({ ...ed, lines: L, msg: "" });
        const lineRows = (L: Line[], set: (L: Line[]) => void, dl: string, neg?: boolean) => <>
          {L.map((l, i) => (
            <div className="pay-line" key={i}>
              <input type="text" list={dl} maxLength={20} placeholder="項目名" aria-label="項目名" value={l.name} onChange={(ev) => set(L.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
              <input type="text" inputMode="numeric" className="amt" placeholder={neg ? "金額（控除は−）" : "金額"} aria-label="金額" value={l.amount} onChange={(ev) => set(L.map((x, j) => (j === i ? { ...x, amount: ev.target.value } : x)))} />円
              <button onClick={() => set(L.filter((_, j) => j !== i))} aria-label="この行を消す">×</button>
            </div>
          ))}
          {L.length < 20 && <button className="pay-addline" onClick={() => set([...L, { name: "", amount: "" }])}>＋ 行を追加</button>}
        </>;
        return (
          <div className="emp-back" onClick={closeEdit}>
            <div className="emp-modal pay-dlg" role="dialog" aria-modal="true" aria-label={`${e.name}の給与を編集`} onClick={(ev) => ev.stopPropagation()}>
              <h2>{e.name}　{y}年{+mm}月の給与を編集</h2>
              <datalist id="extra-names">{EXTRA_SUGGEST.map((x) => <option key={x} value={x} />)}</datalist>
              <datalist id="allow-names">{[...types.map((t) => t.name), ...ALLOWANCE_SUGGEST].filter((x, i, a) => a.indexOf(x) === i).map((x) => <option key={x} value={x} />)}</datalist>
              <datalist id="commute-names">{["通勤手当", "交通費", "交通費（実費）", "定期代", "ガソリン代", "駐車場代"].map((x) => <option key={x} value={x} />)}</datalist>
              <div className="pay-dsec pay-base">
                <div className="pay-dh"><b>基本給（月額）</b><span className="sub">社員に登録している基本給です。変えると社員一覧の基本給も同じになり、この月以降の給与計算に使います（登録済みの月の給与は変わりません）</span></div>
                <div className="pay-line"><input type="text" inputMode="numeric" className="amt" aria-label="基本給（月額）" value={ed.base} onChange={(ev) => setEd({ ...ed, base: ev.target.value, msg: "" })} />円
                  {bChg && <span className="pay-bchg">今の {yen(e.base)}円 → {yen(bv)}円（{bv > e.base ? "+" : "−"}{yen(Math.abs(bv - e.base))}円）</span>}</div>
              </div>
              <div className="pay-dsec">
                <div className="pay-dh"><b>交通費</b><span className="sub">この月の交通費（通勤手当・定期代・実費など）。社員に登録している通勤手当がはじめから入っています</span></div>
                {lineRows(ed.commute, setC, "commute-names")}
              </div>
              <div className="pay-dsec">
                <div className="pay-dh"><b>手当</b>{ed.override ? <><span className="pc-tag">この月だけ変更</span><button type="button" className="linkbtn" onClick={() => setEd({ ...ed, allow: toLines(empAllowances(e, types).filter((a) => !isCommute(a.name)).map((a) => ({ name: a.name, amount: a.amount }))), override: false, msg: "" })}>登録の手当に戻す</button></> : <span className="sub">社員に登録している手当（通勤手当は交通費の欄。変えるとこの月だけの手当になります）</span>}</div>
                {lineRows(ed.allow, setA, "allow-names")}
              </div>
              <div className="pay-dsec">
                <div className="pay-dh"><b>インセンティブ・追加の支給（調整・控除など）</b><span className="sub">この月だけ。控除はマイナス</span></div>
                {lineRows(ed.lines, setL, "extra-names", true)}
              </div>
              <div className="pay-dsec">
                <label className="pay-dh"><b>備考</b><span className="sub">200文字まで</span></label>
                <textarea rows={3} maxLength={200} value={ed.note} onChange={(ev) => setEd({ ...ed, note: ev.target.value, msg: "" })} placeholder="例：12月から時短勤務、賞与は別途 など" aria-label="備考" />
              </div>
              <div className="pay-dsum">基本給 {yen(bNow)}円 ＋ 残業代 {yen(otp)}円 ＋ 交通費 {yen(n(ed.commute))}円 ＋ 手当 {yen(n(ed.allow))}円 ＋ インセンティブ・追加 {sgn(n(ed.lines))} ＝ <b>総支給 {yen(pre)}円</b></div>
              {ed.msg && <div className="warn">{ed.msg}</div>}
              <div className="tools"><button onClick={closeEdit} disabled={busy}>キャンセル</button><button className="primary" disabled={busy} onClick={() => void saveEdit()}>{busy ? "保存中…" : "保存"}</button></div>
              <Note>基本給は社員の登録を変えます（社員情報の「編集」と同じ）。残業代は日計表の勤怠から計算します。ここで変えた交通費・手当・追加の支給・備考は、この月だけのものです。</Note>
            </div>
          </div>
        );
      })()}

      {/* ----- 登録の確認（一覧で支給額を確かめる）／登録した内容 ----- */}
      {conf && data && (() => {
        const L: PayRow[] = conf === "view" && reg ? reg.rows : prow, tot = L.reduce((q, r) => q + r.gross, 0);
        const t = (k: "base" | "allowTotal" | "otPay" | "exTotal") => L.reduce((q, r) => q + r[k], 0);
        const pt = (k: "commuteTotal" | "allowTotal" | "incentiveTotal") => L.reduce((q, r) => q + payParts(r)[k], 0);
        const m2 = (n: number) => `${n < 0 ? "−" : ""}${yen(Math.abs(n))}`;
        return (
          <div className="emp-back" onClick={() => !busy && setConf(null)}>
            <div className="emp-modal pay-conf" role="dialog" aria-modal="true" aria-label="給与の登録" onClick={(ev) => ev.stopPropagation()}>
              <h2>{conf === "view" ? `${y}年${+mm}月の登録した給与` : `${y}年${+mm}月の給与を登録`}</h2>
              <p className="sub">{conf === "view" ? `${reg ? fmtAt(reg.at) : ""} に登録した内容です。` : "各社員の支給額を確かめてから「この内容で登録」を押してください。"}{conf === "confirm" && reg ? "（前の登録を置きかえます）" : ""}</p>
              <div className="wrap"><table className="atable pay-ctable">
                <thead><tr><th className="l">氏名</th><th className="l">在籍店舗</th><th>勤務</th><th>基本給</th><th>残業代</th><th>交通費</th><th>手当</th><th>インセンティブ</th><th>総支給</th><th className="l">備考</th></tr></thead>
                <tbody>{L.map((r) => (
                  <tr key={r.eid} className={conf === "confirm" && changed.includes(r.eid) && reg ? "chg" : ""}>
                    <td className="l"><b>{r.name}</b></td><td className="l">{r.storeName || "–"}</td>
                    <td>{hn(r.h)}h・{r.d}日</td><td>{yen(r.base)}</td>
                    <td>{r.otPay ? yen(r.otPay) : "–"}</td>
                    {(() => { const q = payParts(r), m = (n: number) => `${n < 0 ? "−" : ""}${yen(Math.abs(n))}`, tip = (L: { name: string; amount: number }[]) => L.map((a) => `${a.name} ${m(a.amount)}円`).join("\n"); return <>
                      <td title={tip(q.commute)}>{q.commute.length ? m(q.commuteTotal) : "–"}</td>
                      <td title={tip(q.allow)}>{q.allow.length ? m(q.allowTotal) : "–"}{r.allowChanged && <small className="pc-tag">変更</small>}</td>
                      <td className={q.incentiveTotal < 0 ? "ng" : ""} title={tip(q.incentive)}>{q.incentive.length ? m(q.incentiveTotal) : "–"}</td>
                    </>; })()}
                    <td className="b">{yen(r.gross)}</td>
                    <td className="l nt">{r.note || ""}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><th className="l" colSpan={3}>合計（{L.length}人）</th><th>{yen(t("base"))}</th><th>{yen(t("otPay"))}</th><th>{m2(pt("commuteTotal"))}</th><th>{m2(pt("allowTotal"))}</th><th>{m2(pt("incentiveTotal"))}</th><th className="b">{yen(tot)}円</th><th /></tr></tfoot>
              </table></div>
              <Note>金額の単位は円です。交通費・手当・インセンティブにマウスを合わせると内訳が出ます。{conf === "confirm" && reg && changed.length > 0 ? "色の付いた行は、前の登録から変わった社員です。" : ""}</Note>
              <div className="tools">
                <button onClick={() => setConf(null)} disabled={busy}>{conf === "view" ? "閉じる" : "キャンセル"}</button>
                {conf === "confirm" && <button className="primary" disabled={busy} onClick={() => void register()}>{busy ? "登録中…" : "この内容で登録"}</button>}
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
