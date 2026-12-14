"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { AllowanceType, EXTRA_SUGGEST, Employee, PayExtra, allowanceTotal, empAllowances, extrasTotal } from "@/lib/employees";

type StoreRow = { id: string; name: string; hidden: boolean; hasData: boolean; sales: number; foodRate: number; laborRate: number; last: number; days: number };
type Work = { h: number; ot: number; d: number; otPaid: number; otPay: number; stores: { id: string; h: number }[] };
type Data = { month: string; stores: StoreRow[]; work: Record<string, Work>; extras: Record<string, PayExtra[]>; rateT?: { food: number; labor: number }; ot?: { rate: number; maxOT: number; maxMOT: number; minH: number } };
type Line = { name: string; amount: string };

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
export default function PayrollPanel({ list, types, storeName, onUnauthorized, reloadKey = 0 }: { list: Employee[]; types: AllowanceType[]; storeName: (id?: string) => string; onUnauthorized: () => void; reloadKey?: number }) {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [ed, setEd] = useState<{ eid: string; lines: Line[]; msg: string } | null>(null); // 追加の支給を編集中の社員
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (m: string) => {
    setErr(""); setData(null); setEd(null);
    try {
      const r = await fetch(`/api/admin/payroll?month=${m}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { onUnauthorized(); return; }
      if (!r.ok) { setErr("給与計算のデータを読み込めませんでした。"); return; }
      setData((await r.json()) as Data);
    } catch { setErr("サーバーに接続できません。"); }
  }, [onUnauthorized]);
  useEffect(() => { void load(month); }, [load, month, reloadKey]);

  const go = (m: string) => { if (ed && !window.confirm("保存していない追加の支給があります。月を変えてよいですか？")) return; setMonth(m); };
  const startEdit = (e: Employee) => setEd({ eid: e.id, lines: (data?.extras[e.id] ?? []).map((x) => ({ name: x.name, amount: String(x.amount) })).concat((data?.extras[e.id] ?? []).length ? [] : [{ name: "インセンティブ", amount: "" }]), msg: "" });
  async function saveEdit() {
    if (!ed || !data || busy) return;
    const items: PayExtra[] = [];
    for (const l of ed.lines) {
      if (!l.name.trim() && !l.amount.trim()) continue; // 空の行は無視
      const a = amtOf(l.amount);
      if (!l.name.trim() || l.name.trim().length > 20) { setEd({ ...ed, msg: "項目名を入力してください（20文字まで）。" }); return; }
      if (!Number.isInteger(a) || Math.abs(a) > 10_000_000) { setEd({ ...ed, msg: `「${l.name.trim()}」の金額は整数（円）で入力してください（控除はマイナス）。` }); return; }
      items.push({ name: l.name.trim(), amount: a });
    }
    setBusy(true);
    try {
      const r = await fetch("/api/admin/payroll", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month, eid: ed.eid, items }) });
      if (r.status === 401) { onUnauthorized(); return; }
      const j = (await r.json().catch(() => ({}))) as { items?: PayExtra[]; message?: string };
      if (!r.ok || !j.items) { setEd({ ...ed, msg: j.message ?? "保存できませんでした。" }); return; }
      const extras = { ...data.extras };
      if (j.items.length) extras[ed.eid] = j.items; else delete extras[ed.eid];
      setData({ ...data, extras }); setEd(null);
    } finally { setBusy(false); }
  }

  const [y, mm] = month.split("-");
  /** 会社設定の基準（%）より高ければ赤、基準以下なら緑 */
  const judge = (v: number, t?: number) => (!Number.isFinite(v) || t === undefined ? "" : v * 100 > t + 1e-9 ? "rate-ng" : "rate-ok");
  const st = (id?: string) => data?.stores.find((s) => s.id === id);
  const rows = list.map((e) => {
    const allow = allowanceTotal(e, types), ex = extrasTotal(data?.extras[e.id]);
    const w = data?.work[e.id], otp = w?.otPay ?? 0;
    return { e, allow, ex, otp, gross: e.base + allow + otp + ex, w };
  });
  const sum = rows.reduce((q, r) => ({ base: q.base + r.e.base, allow: q.allow + r.allow, ot: q.ot + r.otp, ex: q.ex + r.ex, gross: q.gross + r.gross, h: q.h + (r.w?.h ?? 0) }), { base: 0, allow: 0, ot: 0, ex: 0, gross: 0, h: 0 });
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
      {err ? <p className="warn">{err}</p> : !data ? <p className="sub">読み込み中…</p> : list.length === 0 ? <p className="sub">社員がまだ登録されていません。</p> : <>
        <div className="kpis pay-kpis">
          <div className="kpi"><div className="sl">総支給の合計</div><div className="sv">{yen(sum.gross)}円</div><div className="ss">基本給 {yen(sum.base)}円 ＋ 手当 {yen(sum.allow)}円 ＋ 残業代 {yen(sum.ot)}円 ＋ 追加 {sgn(sum.ex)}</div></div>
          <div className="kpi"><div className="sl">社員の勤務時間の合計</div><div className="sv">{hn(sum.h)}h</div><div className="ss">{list.length}人・全店舗の日計表から</div></div>
        </div>
        <table className="paytable">
          <colgroup><col className="c-nm" /><col className="c-wk" /><col className="c-st" /><col className="c-yen" /><col className="c-al" /><col className="c-ot" /><col className="c-ex" /><col className="c-gr" /></colgroup>
          <thead><tr>
            <th>氏名・在籍店舗</th><th className="num">勤務時間</th>
            <th className="num">在籍店舗の実績{data.rateT && <div className="pk">基準 原価率 {data.rateT.food}%・人件費率 {data.rateT.labor}%</div>}</th>
            <th className="num">基本給</th><th>登録手当</th>
            <th className="num">残業代{data.ot && <div className="pk">時給 {yen(data.ot.rate)}円</div>}</th>
            <th>追加の支給</th><th className="num">総支給</th>
          </tr></thead>
          <tbody>{rows.map(({ e, allow, ex, otp, gross, w }) => {
            const s = st(e.store), other = (w?.stores ?? []).filter((x) => x.id !== e.store), al = empAllowances(e, types), xs = data.extras[e.id] ?? [];
            const capped = !!w && w.ot - w.otPaid > 1e-9;
            return (
              <Fragment key={e.id}>
                <tr className={ed?.eid === e.id ? "editing" : ""}>
                  <td className="nm" data-label="氏名">{e.name}{e.position !== "なし" && <span className="pk pos"> {e.position}</span>}
                    <div className="pk">{e.store ? storeName(e.store) : <span title="編集から在籍店舗を選んでください">在籍店舗 未設定</span>}</div></td>
                  <td className="num" data-label="勤務時間">{w ? <>{hn(w.h)}h<div className="pk">出勤 {w.d}日{w.ot ? `・残業 ${hn(w.ot)}h` : ""}</div>{other.length > 0 && <div className="pk">うち {other.map((x) => `${storeName(x.id)} ${hn(x.h)}h`).join("・")}</div>}</> : <span className="mute">0h</span>}</td>
                  <td className="num stx" data-label="在籍店舗の実績">{s ? (s.hasData && s.sales ? <>
                    <div className="kv"><span>売上（税抜）</span><b>{yen(s.sales)}円</b></div>
                    <div className="kv"><span>総飲食原価率</span><b className={judge(s.foodRate, data.rateT?.food)}>{pct(s.foodRate)}</b></div>
                    <div className="kv"><span>人件費率</span><b className={judge(s.laborRate, data.rateT?.labor)}>{pct(s.laborRate)}</b></div>
                    {s.last > 0 && <div className="pk">{s.last}日まで入力</div>}
                  </> : <span className="mute">入力なし</span>) : <span className="mute">–</span>}</td>
                  <td className="num" data-label="基本給">{yen(e.base)}円</td>
                  <td className="al" data-label="登録手当">
                    {al.length === 0 ? <span className="mute">–</span> : <>
                      <div className="pay-sum"><span>手当の合計</span><b>{yen(allow)}円</b></div>
                      <ul className="pay-ex">{al.map((a) => <li key={a.id}><span>{a.name}</span><b>{yen(a.amount)}円</b></li>)}</ul>
                    </>}
                  </td>
                  <td className="num" data-label="残業代">{otp > 0 ? <>{yen(otp)}円<div className="pk">{hn(w!.otPaid)}h × {yen(data.ot?.rate ?? 0)}円</div>{capped && <div className="pk warnc" title="1日・月間の最大残業時間（会社設定）を超えた分は、残業代に含めていません">上限超え {hn(w!.ot - w!.otPaid)}h は対象外</div>}</> : <span className="mute">–</span>}</td>
                  <td className="ex" data-label="追加の支給">
                    {xs.length > 0 && <ul className="pay-ex">{xs.map((x, i) => <li key={i}><span>{x.name}</span><b className={x.amount < 0 ? "ng" : ""}>{sgn(x.amount)}</b></li>)}</ul>}
                    {ed?.eid !== e.id && <button className="pay-add" onClick={() => startEdit(e)} disabled={!!ed}>{xs.length ? "編集" : "＋ 追加"}</button>}
                  </td>
                  <td className="num b gr" data-label="総支給">{yen(gross)}円</td>
                </tr>
                {ed?.eid === e.id && (
                  <tr className="pay-edit"><td colSpan={8}>
                    <div className="pay-ed">
                      <b>{e.name}さん・{y}年{+mm}月の追加の支給</b>
                      <datalist id="extra-names">{EXTRA_SUGGEST.map((n) => <option key={n} value={n} />)}</datalist>
                      {ed.lines.map((l, i) => (
                        <div className="pay-line" key={i}>
                          <input type="text" list="extra-names" maxLength={20} placeholder="項目名（例：インセンティブ）" aria-label="項目名" value={l.name} onChange={(ev) => setEd({ ...ed, msg: "", lines: ed.lines.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)) })} />
                          <input type="text" inputMode="numeric" className="amt" placeholder="金額" aria-label="金額" value={l.amount} onChange={(ev) => setEd({ ...ed, msg: "", lines: ed.lines.map((x, j) => (j === i ? { ...x, amount: ev.target.value } : x)) })} />円
                          <button onClick={() => setEd({ ...ed, msg: "", lines: ed.lines.filter((_, j) => j !== i) })} aria-label="この行を消す">削除</button>
                        </div>
                      ))}
                      {ed.lines.length < 20 && <button className="pay-addline" onClick={() => setEd({ ...ed, lines: [...ed.lines, { name: "", amount: "" }] })}>＋ 行を追加</button>}
                      {ed.msg && <div className="warn">{ed.msg}</div>}
                      <div className="tools"><button onClick={() => setEd(null)}>やめる</button><button className="primary" disabled={busy} onClick={() => void saveEdit()}>保存</button></div>
                      <p className="note">この月だけの支給です（ほかの月には入りません）。控除・差し引きはマイナスの金額で入れます。行をすべて消して保存すると、追加の支給はなくなります。</p>
                    </div>
                  </td></tr>
                )}
              </Fragment>
            );
          })}</tbody>
          <tfoot><tr>
            <th data-label="">合計（{list.length}人）</th><th className="num" data-label="勤務時間">{hn(sum.h)}h</th><th className="nolabel"></th>
            <th className="num" data-label="基本給">{yen(sum.base)}円</th><th className="num" data-label="登録手当">{yen(sum.allow)}円</th><th className="num" data-label="残業代">{sum.ot ? `${yen(sum.ot)}円` : "–"}</th>
            <th className="num" data-label="追加の支給">{sum.ex ? sgn(sum.ex) : "–"}</th><th className="num" data-label="総支給">{yen(sum.gross)}円</th>
          </tr></tfoot>
        </table>
        <p className="note">
          勤務時間は、全店舗の日計表の「社員勤怠」で、この社員とつながった行の勤務時間（休憩を除く）の合計です（ほかの店舗でも働いたときは「うち…」に内訳を出します）。
          店舗の売上（税抜）・総飲食原価率・人件費率は、在籍店舗のその月の数字で、本部ダッシュボードと同じ計算です（その月の入力済みの日まで）。総飲食原価率・人件費率は、上の会社設定の「給与計算の判定の基準」より高ければ赤、基準以下なら緑で表示します。
          基本給と登録手当は、今登録されている金額です（月ごとの履歴は持ちません）。残業代は会社設定の勤務形態で計算します：1日の最低勤務時間を超えた時間が残業で、1日の最大残業時間までを、月間の最大残業時間を超えない範囲で、残業時時給を掛けて出します（日計表の人件費と同じ決まり。複数の店舗で働いた日は合わせて判定）。上限を超えた残業は残業代に含めず「上限超え」と表示します。追加の支給（インセンティブ・調整・控除など）はその月だけの金額で、社員ごとに保存します。総支給 ＝ 基本給 ＋ 登録手当 ＋ 残業代 ＋ 追加の支給。
        </p>
      </>}
    </section>
  );
}
