"use client";
import { useEffect, useMemo, useState } from "react";
import { useShiftWin } from "@/lib/useShiftWin";
import { toast } from "@/lib/toast";
import { useStore } from "@/lib/useStore";
import { TIMES, WD, clock, extOf, iso, isHoliday, lab, members, openPeriods, periodLabel, pkey, range } from "@/lib/shift";
import StoreShell, { ROLE_LABEL, Role, canManage } from "./StoreShell";
import Icon from "./Icon";
import { clearCache } from "./StorePage";
import Loading from "./ui/Loading";

const ERR: Record<string, string> = {
  closed: "提出期間外です。", bad_time: "時間の形式が正しくありません。", no_staff: "スタッフが見つかりません。",
  unauthorized: "ログインの有効期限が切れました。ページを読み込み直して、ログインし直してください。",
};

/** スタッフのシフト希望の提出（shift-next の提出画面と同じ流れ） */
export default function SubmitPage({ id }: { id: string }) {
  return <StoreShell id={id} prefetch title="シフト希望の提出">{({ name, role }) => <Submit id={id} name={name} role={role} />}</StoreShell>;
}

function Submit({ id, name, role }: { id: string; name: string; role: Role }) {
  const { S, status } = useStore(id, role);
  const sw = useShiftWin(id); // 提出期間（本部の「シフト提出期間の設定」）
  // 受付中の期間（1週間で月末に区切った週などは、2つ以上あることがある。そのときはスタッフが選ぶ）
  const opens = useMemo(() => (sw ? openPeriods(undefined, sw) : []), [sw]);
  const [pi, setPi] = useState(0);
  const cur = opens[Math.min(pi, opens.length - 1)] ?? null;
  /** 提出が終わったときの「提出完了」の表示 */
  const [done, setDone] = useState<{ name: string; n: number; at: Date } | null>(null);
  const [sid, setSid] = useState("");
  const [v, setV] = useState<Record<string, { a?: string; b?: string }>>({});
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [ask, setAsk] = useState<Record<string, string> | null>(null);
  const [prev, setPrev] = useState<Record<string, { at: string; days: Record<string, string> }>>({});
  const mgr = canManage(role);          // 店長・本部は全員分の提出内容を読み込める
  useEffect(() => { try { setSid(localStorage.getItem("sid:" + id) || ""); } catch { /* 使えない環境では何もしない */ } }, [id]);
  const key = cur && sw ? pkey(cur.y, cur.m, cur.h, sw) : "";
  useEffect(() => {
    if (!key || !mgr) return; // スタッフには全員分は返らない（選んだ名前の分だけ読み込む）
    fetch(`/api/stores/${id}/requests?key=${key}`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => j && setPrev(j.requests)).catch(() => {});
  }, [id, key, mgr]);
  // スタッフ：名前を選んだら、その人の前回の提出内容を読み込む
  useEffect(() => {
    if (mgr || !sid || !key) return;
    let off = false;
    fetch(`/api/stores/${id}/requests`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "mine", staffKey: sid, key }) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j) setPrev((o) => { const n = { ...o }; if (j.mine) n[sid] = j.mine; else delete n[sid]; return n; }); }).catch(() => {});
    return () => { off = true; };
  }, [id, key, sid, mgr]);
  // 自分が前に出した内容を、入力欄に戻す
  useEffect(() => {
    const p = prev[sid];
    if (!p) return;
    const o: Record<string, { a: string; b: string }> = {};
    Object.entries(p.days).forEach(([k, x]) => { const [a, b] = x.split("-"); o[k] = { a, b }; });
    setV(o);
  }, [sid, prev]);

  const M = members(S);
  // 提出画面からはほかの画面へ移れないようにする（ページの切り替えは出さない。ログアウトしても、ログインのあとこの画面に戻る）
  const logout = async () => {
    await fetch(`/api/stores/${id}/logout`, { method: "POST", credentials: "same-origin" }).catch(() => {});
    clearCache(id);
    window.location.replace(`/stores/${id}?next=submit`);
  };
  const nav = (
    <div className="sb-head">
      <span className="sb-logo"><Icon name="shift" size={20} /></span>
      <span className="sb-tx"><b>{name}</b><small>シフト希望の提出</small></span>
      <span className={"role role-" + role}>{ROLE_LABEL[role]}</span>
      <button className="hq-logout" onClick={logout}><Icon name="logout" size={16} />ログアウト</button>
    </div>
  );
  if (status === "loading" || !sw) return <main>{nav}<Loading /></main>;
  if (!cur) return <main className="sx">{nav}<h1>{name}　シフト希望の提出</h1><p className="sub">現在、提出できる期間はありません。</p></main>;
  const ds = range(cur.y, cur.m, cur.h, sw), plabel = periodLabel(cur, sw);
  const nameOf = M.find((p) => p.key === sid)?.n || "";
  const set = (k: string, t: "a" | "b", x: string) => setV((o) => ({ ...o, [k]: { ...o[k], [t]: x } }));
  const send = () => {
    if (!sid || !nameOf) return setMsg({ t: "名前を選んでください。", bad: true });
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
  const doSend = async (days: Record<string, string>) => {
    setAsk(null);
    const r = await fetch(`/api/stores/${id}/requests`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ staffKey: sid, key, days }) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
    if (r.ok) {
      try { localStorage.setItem("sid:" + id, sid); } catch { /* 無視 */ }
      const at = new Date();
      setPrev((o) => ({ ...o, [sid]: { at: at.toISOString(), days } }));
      setMsg({ t: `提出しました（${Object.keys(days).length}日分）。` });
      setDone({ name: nameOf, n: Object.keys(days).length, at }); // 提出完了のメッセージを、画面の真ん中に出す
      toast(`${nameOf}さんのシフト希望を提出しました`);
    } else setMsg({ t: j.message ?? ERR[j.error ?? ""] ?? "提出できませんでした。", bad: true });
  };
  const opts = <><option value="">—</option>{TIMES.map((t) => <option key={t} value={t}>{lab(t)}</option>)}</>;
  const mine = prev[sid];
  return (
    <main className="sx narrow">
      {nav}
      <h1>{name}　シフト希望の提出</h1>
      <section className="fin">
        {opens.length > 1 && (
          <div className="sb-pick" role="radiogroup" aria-label="提出する期間">
            <span className="sub">受付中の期間が{opens.length}つあります。出す期間を選んでください。</span>
            {opens.map((q, i) => <button key={i} type="button" role="radio" aria-checked={q === cur} className={q === cur ? "on" : ""} onClick={() => { setPi(i); setV({}); setMsg(null); }}>{periodLabel(q, sw)}</button>)}
          </div>
        )}
        <h2>{plabel}</h2>
        <div className="sub">提出期限：{cur.b.getMonth() + 1}月{cur.b.getDate()}日（{WD[cur.b.getDay()]}）まで{sw && extOf(cur, sw) > 0 && <span className="sx-ext">期限が延長されました</span>}。期限内なら何度でも出し直せます（最後に提出した内容が有効です）。</div>
        <label className="r">名前
          <select value={sid} onChange={(e) => { setSid(e.target.value); setV({}); setMsg(null); }}>
            <option value="">選択してください</option>
            {M.map((p) => <option key={p.key} value={p.key}>{p.n}</option>)}
          </select>
        </label>
        {!M.length && <div className="warn">スタッフが登録されていません。店長に連絡してください。</div>}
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
        <button className="primary" onClick={send}>提出内容を確認する</button>
        <div className="sub">出勤しない日は、開始・終了を「—」のままにしてください。ボタンを押すと、希望シフトの一覧が出ます。確かめてから送信してください。</div>
      </section>
      {done && (
        <div className="back" onClick={() => setDone(null)}>
          <div className="modal sb-done" role="alertdialog" aria-labelledby="sb-done-h" onClick={(e) => e.stopPropagation()}>
            <div className="sb-done-ic" aria-hidden="true">✓</div>
            <b id="sb-done-h" className="sb-done-h">提出が完了しました</b>
            <p className="big1"><b>{done.name}</b> さんの {plabel} のシフト希望</p>
            <p className="sub">{done.n ? `${done.n}日分の出勤希望` : "出勤希望なし（全日休み）"}を、{done.at.getMonth() + 1}月{done.at.getDate()}日 {done.at.getHours()}:{String(done.at.getMinutes()).padStart(2, "0")} に受け付けました。<br />提出期限（{cur.b.getMonth() + 1}月{cur.b.getDate()}日（{WD[cur.b.getDay()]}））までは、何度でも出し直せます（最後に提出した内容が有効です）。</p>
            <div className="acts"><button className="primary" autoFocus onClick={() => setDone(null)}>OK</button></div>
          </div>
        </div>
      )}
      {ask && (() => {
        const n = Object.keys(ask).length;
        const hrs = Object.values(ask).reduce((t, x) => { const [a, b] = x.split("-"); return t + (+b - +a); }, 0);
        return (
          <div className="back" onClick={() => setAsk(null)}>
            <div className="modal sb-conf" role="dialog" aria-modal="true" aria-labelledby="sb-conf-h" onClick={(e) => e.stopPropagation()}>
              <b id="sb-conf-h" className="sb-conf-h">希望シフトの確認</b>
              <p className="sub"><b className="ink">{nameOf}</b> さん・{plabel}</p>
              <div className="sb-conf-sum"><span>出勤希望 <b>{n}日</b></span><span>合計 <b>{hrs % 1 ? hrs.toFixed(1) : hrs}時間</b></span><span>休み <b>{ds.length - n}日</b></span></div>
              <ul className="sb-conf-list">
                {ds.map((d) => {
                  const k = iso(d), w = d.getDay(), x = ask[k];
                  const [a, b] = x ? x.split("-") : ["", ""];
                  return (
                    <li key={k} className={x ? "on" : "off"}>
                      <span className={"dl " + (w === 0 || isHoliday(d) ? "sun" : w === 6 ? "sat" : "")}>{d.getMonth() + 1}/{d.getDate()}（{WD[w]}）</span>
                      {x ? <span className="tm">{clock(+a)} 〜 {clock(+b)}<small>{+b - +a}時間</small></span> : <span className="tm off">休み</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="sub">内容を確かめてから「この内容で送信する」を押してください。直すときは「戻って直す」を押します。ご自身の名前ではない場合も、戻って名前を選び直してください。</p>
              <div className="acts">
                <button onClick={() => setAsk(null)}>戻って直す</button>
                <button className="primary" autoFocus onClick={() => doSend(ask)}>この内容で送信する</button>
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
}
