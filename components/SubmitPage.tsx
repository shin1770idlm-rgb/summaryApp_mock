"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/useStore";
import { TIMES, WD, iso, isHoliday, lab, members, openPeriod, pkey, range } from "@/lib/shift";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";

const ERR: Record<string, string> = {
  closed: "提出期間外です。", bad_time: "時間の形式が正しくありません。", no_staff: "スタッフが見つかりません。",
  no_pin: "この名前の暗証番号がまだ設定されていません。店長に設定を依頼してください。", bad_pin: "暗証番号が違います。",
  unauthorized: "ログインの有効期限が切れました。店舗ページでログインし直してください。",
};

/** スタッフのシフト希望の提出（shift-next の提出画面と同じ流れ） */
export default function SubmitPage({ id }: { id: string }) {
  return <StoreShell id={id} title="シフト希望の提出">{({ name, role }) => <Submit id={id} name={name} role={role} />}</StoreShell>;
}

function Submit({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S, status } = useStore(id, role);
  const [cur] = useState(() => openPeriod() || null);
  const [sid, setSid] = useState("");
  const [v, setV] = useState<Record<string, { a?: string; b?: string }>>({});
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [ask, setAsk] = useState<Record<string, string> | null>(null);
  const [prev, setPrev] = useState<Record<string, { at: string; days: Record<string, string> }>>({});
  const mgr = canManage(role);          // 店長・本部は暗証番号なしで、だれの分でも提出できる
  const [pin, setPin] = useState("");   // スタッフ本人の暗証番号（保存しない）
  useEffect(() => { try { setSid(localStorage.getItem("sid:" + id) || ""); } catch { /* 使えない環境では何もしない */ } }, [id]);
  const key = cur ? pkey(cur.y, cur.m, cur.h) : "";
  useEffect(() => {
    if (!key || !mgr) return; // スタッフには全員分は返らない（本人の分は暗証番号を入れて読み込む）
    fetch(`/api/stores/${id}/requests?key=${key}`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => j && setPrev(j.requests)).catch(() => {});
  }, [id, key, mgr]);
  // 自分が前に出した内容を、入力欄に戻す
  useEffect(() => {
    const p = prev[sid];
    if (!p) return;
    const o: Record<string, { a: string; b: string }> = {};
    Object.entries(p.days).forEach(([k, x]) => { const [a, b] = x.split("-"); o[k] = { a, b }; });
    setV(o);
  }, [sid, prev]);

  const M = members(S);
  const nav = <StoreNav id={id} role={role} current="shift" />;
  if (status === "loading") return <main>{nav}<p className="sub">読み込み中…</p></main>;
  if (!cur) return <main className="sx">{nav}<h1>{name}　シフト希望の提出</h1><p className="sub">現在、提出できる期間はありません。</p></main>;
  const ds = range(cur.y, cur.m, cur.h);
  const nameOf = M.find((p) => p.key === sid)?.n || "";
  const set = (k: string, t: "a" | "b", x: string) => setV((o) => ({ ...o, [k]: { ...o[k], [t]: x } }));
  const send = () => {
    if (!sid || !nameOf) return setMsg({ t: "名前を選んでください。", bad: true });
    if (!mgr && !/^\d{4,8}$/.test(pin)) return setMsg({ t: "暗証番号（4〜8桁の数字）を入力してください。", bad: true });
    const days: Record<string, string> = {}; let bad = 0;
    ds.forEach((d) => {
      const k = iso(d), { a = "", b = "" } = v[k] || {};
      if (!a && !b) return;
      if (!a || !b || +b <= +a) { bad++; return; }
      days[k] = a + "-" + b;
    });
    if (bad) return setMsg({ t: `${bad}日分の時間が正しくありません。開始と終了の両方を選び、終了を開始より後にしてください。`, bad: true });
    setAsk(days);
  };
  /** 本人の前回の提出内容を読み込む（スタッフは暗証番号が必要） */
  const loadMine = async () => {
    if (!sid) return setMsg({ t: "名前を選んでください。", bad: true });
    if (!mgr && !/^\d{4,8}$/.test(pin)) return setMsg({ t: "暗証番号（4〜8桁の数字）を入力してください。", bad: true });
    const r = await fetch(`/api/stores/${id}/requests`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "mine", staffKey: sid, key, pin }) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; message?: string; mine?: { at: string; days: Record<string, string> } | null };
    if (!r.ok) return setMsg({ t: j.message ?? ERR[j.error ?? ""] ?? "読み込めませんでした。", bad: true });
    if (j.mine) { setPrev((o) => ({ ...o, [sid]: j.mine! })); setMsg({ t: "前回の提出内容を読み込みました。" }); }
    else setMsg({ t: "この期間はまだ提出していません。" });
  };
  const doSend = async (days: Record<string, string>) => {
    setAsk(null);
    const r = await fetch(`/api/stores/${id}/requests`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ staffKey: sid, key, days, pin }) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
    if (r.ok) { try { localStorage.setItem("sid:" + id, sid); } catch { /* 無視 */ } setPrev((o) => ({ ...o, [sid]: { at: new Date().toISOString(), days } })); }
    setMsg(r.ok ? { t: `提出しました（${Object.keys(days).length}日分）。` } : { t: j.message ?? ERR[j.error ?? ""] ?? "提出できませんでした。", bad: true });
  };
  const opts = <><option value="">—</option>{TIMES.map((t) => <option key={t} value={t}>{lab(t)}</option>)}</>;
  const mine = prev[sid];
  return (
    <main className="sx narrow">
      {nav}
      <h1>{name}　シフト希望の提出</h1>
      <section className="fin">
        <h2>{cur.y}年{cur.m + 1}月 {cur.h ? "後半" : "前半"}（{ds[0].getDate()}日〜{ds[ds.length - 1].getDate()}日）</h2>
        <div className="sub">提出期限：{cur.b.getMonth() + 1}月{cur.b.getDate()}日（{WD[cur.b.getDay()]}）まで。期限内なら何度でも出し直せます（最後に提出した内容が有効です）。</div>
        <label className="r">名前
          <select value={sid} onChange={(e) => { setSid(e.target.value); setV({}); setPin(""); setMsg(null); }}>
            <option value="">選択してください</option>
            {M.map((p) => <option key={p.key} value={p.key}>{p.n}</option>)}
          </select>
        </label>
        {!M.length && <div className="warn">スタッフが登録されていません。店長に連絡してください。</div>}
        {!mgr && (
          <label className="r">暗証番号
            <input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setMsg(null); }} placeholder="4〜8桁の数字" />
          </label>
        )}
        {!mgr && <div className="sub">暗証番号は、なりすまし防止のためのものです。店長から伝えられた自分の番号を入力してください。<button className="linkbtn" onClick={loadMine}>前回の提出内容を読み込む</button></div>}
        {mine && <div className="sub">前回の提出：{new Date(mine.at).toLocaleString("ja-JP")}（{Object.keys(mine.days).length}日分）。内容を入力欄に戻しています。</div>}
        <div className="days">
          {ds.map((d) => {
            const k = iso(d), w = d.getDay();
            return (
              <div className="drow" key={k}>
                <span className={"dl " + (w === 0 || isHoliday(d) ? "sun" : w === 6 ? "sat" : "")}>{d.getDate()}日（{WD[w]}）</span>
                <select value={v[k]?.a || ""} onChange={(e) => set(k, "a", e.target.value)} aria-label="開始">{opts}</select>
                <span>〜</span>
                <select value={v[k]?.b || ""} onChange={(e) => set(k, "b", e.target.value)} aria-label="終了">{opts}</select>
              </div>
            );
          })}
        </div>
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        <button className="primary" onClick={send}>希望を提出</button>
        <div className="sub">出勤しない日は、開始・終了を「—」のままにしてください。</div>
      </section>
      {ask && (
        <div className="back" onClick={() => setAsk(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <b>提出前の確認</b>
            <p className="big1"><b>{nameOf}</b> さんとして提出します。</p>
            <p className="sub">{Object.keys(ask).length}日分の出勤希望を提出します。ご自身の名前ではない場合は、「戻る」を押して名前を選び直してください。</p>
            <div className="acts">
              <button className="primary" onClick={() => doSend(ask)}>私は{nameOf}です。提出する</button>
              <button onClick={() => setAsk(null)}>戻る</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
