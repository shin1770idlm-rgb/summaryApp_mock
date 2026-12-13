"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_CFG, Fridge, GROUP_LABEL, HaccpCfg, HaccpDay, HaccpItem, HaccpSign, Mark, TIME_LABEL, dayIssues, tempOk } from "@/lib/haccp";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";

const DOW = ["日", "月", "火", "水", "木", "金", "土"];
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const shift = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); return ymOf(new Date(y, mo - 1 + k, 1)); };
const fmtAt = (s?: string) => (s ? new Date(s).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const BY_LS = "haccp:by";

/** HACCP の記録（店舗のページ）：月ごとに、日々の衛生管理の確認・冷蔵冷凍庫の温度・重要管理の確認を記録する */
export default function HaccpPage({ id }: { id: string }) {
  return <StoreShell id={id} title="HACCP">{({ name, role }) => <Haccp id={id} name={name} role={role} />}</StoreShell>;
}

type Draft = { c: Record<string, Mark>; t: Record<string, string>; note: string; by: string };
const toDraft = (d: HaccpDay | undefined, by: string): Draft => ({
  c: { ...(d?.c ?? {}) }, t: Object.fromEntries(Object.entries(d?.t ?? {}).map(([k, v]) => [k, String(v)])), note: d?.note ?? "", by: d?.by ?? by,
});

function Haccp({ id, name, role }: { id: string; name: string; role: Role }) {
  const mgr = canManage(role);
  const today = new Date();
  const [month, setMonth] = useState(ymOf(today));
  const [cfg, setCfg] = useState<HaccpCfg>(DEFAULT_CFG);
  const [days, setDays] = useState<Record<number, HaccpDay>>({});
  const [sign, setSign] = useState<HaccpSign | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "login">("loading");
  const [day, setDay] = useState(today.getDate());
  const [draft, setDraft] = useState<Draft>({ c: {}, t: {}, note: "", by: "" });
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [signBy, setSignBy] = useState(""), [signNote, setSignNote] = useState("");
  const [ed, setEd] = useState<HaccpCfg | null>(null); // 設定の編集中

  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  const isCur = month === ymOf(today);
  const defBy = () => { try { return localStorage.getItem(BY_LS) ?? ""; } catch { return ""; } };

  const load = useCallback(async () => {
    setPhase("loading"); setMsg(null);
    try {
      const r = await fetch(`/api/stores/${id}/haccp?month=${month}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { cfg: HaccpCfg; days: Record<number, HaccpDay>; sign: HaccpSign | null };
      setCfg(j.cfg); setDays(j.days); setSign(j.sign); setPhase("ready");
    } catch { setPhase("error"); }
  }, [id, month]);
  useEffect(() => { void load(); }, [load]);
  // 月を変えたら、今月なら今日、それ以外は1日を開く
  useEffect(() => { setDay(isCur ? today.getDate() : 1); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setDraft(toDraft(days[day], defBy())); setDirty(false); }, [day, days]); // eslint-disable-line react-hooks/exhaustive-deps

  const locked = !!sign && !mgr; // 責任者が確認した月は、スタッフは直せない
  const set = (fn: (d: Draft) => Draft) => { setDraft((d) => fn(d)); setDirty(true); setMsg(null); };
  const tNum = (s: string) => { const x = Number(String(s).replace(/[−ー]/g, "-").replace(/[０-９．]/g, (c) => (c === "．" ? "." : String.fromCharCode(c.charCodeAt(0) - 0xfee0)))); return s.trim() !== "" && Number.isFinite(x) ? x : NaN; };
  const badT = Object.entries(draft.t).filter(([, v]) => v.trim() !== "" && !Number.isFinite(tNum(v)));

  async function saveDay() {
    if (badT.length) { setMsg({ t: "温度は数字で入力してください（例：4.5、-18）。", bad: true }); return; }
    setBusy(true); setMsg(null);
    const t: Record<string, number> = {};
    Object.entries(draft.t).forEach(([k, v]) => { const x = tNum(v); if (Number.isFinite(x)) t[k] = x; });
    try {
      const r = await fetch(`/api/stores/${id}/haccp`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "day", month, day, rec: { c: draft.c, t, note: draft.note, by: draft.by } }) });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { rec?: HaccpDay; error?: string };
      if (!r.ok || !j.rec) { setMsg({ t: j.error === "signed" ? "この月は責任者が確認済みのため、店長・本部しか直せません。" : "保存できませんでした。", bad: true }); return; }
      setDays((D) => ({ ...D, [day]: j.rec! })); setDirty(false);
      try { if (draft.by) localStorage.setItem(BY_LS, draft.by); } catch { /* 無視 */ }
      setMsg({ t: `${m}/${day} の記録を保存しました。` });
    } catch { setMsg({ t: "保存できませんでした。", bad: true }); } finally { setBusy(false); }
  }
  async function putSign(kind: "sign" | "unsign") {
    if (kind === "sign" && !signBy.trim()) { setMsg({ t: "責任者の名前を入力してください。", bad: true }); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/stores/${id}/haccp`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, month, by: signBy, note: signNote }) });
      const j = (await r.json().catch(() => ({}))) as { sign?: HaccpSign | null };
      if (!r.ok) { setMsg({ t: "保存できませんでした。", bad: true }); return; }
      setSign(j.sign ?? null); setMsg({ t: kind === "sign" ? `${y}年${m}月の記録を責任者として確認しました。` : "責任者の確認を取り消しました。" });
    } finally { setBusy(false); }
  }
  async function saveCfg() {
    if (!ed) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/stores/${id}/haccp`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "cfg", cfg: ed }) });
      const j = (await r.json().catch(() => ({}))) as { cfg?: HaccpCfg };
      if (!r.ok || !j.cfg) { setMsg({ t: "設定を保存できませんでした（項目名・冷蔵冷凍庫の名前・基準温度を確かめてください）。", bad: true }); return; }
      setCfg(j.cfg); setEd(null); setMsg({ t: "HACCPの設定を保存しました。" });
    } finally { setBusy(false); }
  }

  const stat = useMemo(() => {
    let rec = 0, bad = 0;
    for (let d = 1; d <= n; d++) { const s = dayIssues(cfg, days[d]); if (!s.missing) rec++; bad += s.bad; }
    return { rec, bad };
  }, [cfg, days, n]);
  const nav = <StoreNav id={id} role={role} current="haccp" />;
  if (phase === "login") return <main>{nav}<p className="warn">ログインの有効期限が切れました。店舗ページでログインし直してください。</p></main>;

  const groups: HaccpItem["group"][] = ["general", "important"];
  const tKeys = (f: Fridge) => Array.from({ length: cfg.times }, (_, k) => `${f.id}_${k}`);
  const wd = new Date(y, m - 1, day).getDay();

  return (
    <main className="wide hc">
      {nav}
      <div className="top"><h1>{name}　HACCP 記録</h1><div className="topbtns"><button onClick={() => window.print()}>印刷（1か月の記録表）</button></div></div>
      <section className="noprint">
        <div className="acc-bar">
          <button onClick={() => setMonth(shift(month, -1))}>◀ 前の月</button>
          <label className="inline">月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <button onClick={() => setMonth(shift(month, 1))}>次の月 ▶</button>
          {phase === "ready" && <span className="sub">記録 {stat.rec}／{n}日　{stat.bad ? <b className="ng">否・温度の逸脱 {stat.bad}件</b> : <span className="ok">否・逸脱なし</span>}</span>}
          {sign && <span className="hc-signed">✓ 責任者確認済み（{sign.by}・{fmtAt(sign.at)}）</span>}
        </div>
        {phase === "loading" && <p className="sub">読み込み中…</p>}
        {phase === "error" && <p className="warn">読み込めませんでした。</p>}
      </section>

      {phase === "ready" && <>
        {/* ----- 1日分の入力 ----- */}
        <section className="hc-day noprint">
          <div className="hc-dayhead">
            <button onClick={() => setDay(Math.max(1, day - 1))} disabled={day <= 1} aria-label="前の日">◀</button>
            <select value={day} onChange={(e) => setDay(Number(e.target.value))} aria-label="日付">
              {Array.from({ length: n }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{m}/{d}（{DOW[new Date(y, m - 1, d).getDay()]}）{days[d] ? "　記録あり" : ""}</option>)}
            </select>
            <button onClick={() => setDay(Math.min(n, day + 1))} disabled={day >= n} aria-label="次の日">▶</button>
            {isCur && day !== today.getDate() && <button onClick={() => setDay(today.getDate())}>今日</button>}
            <span className="sub">{days[day]?.at ? `最終保存 ${fmtAt(days[day].at)}` : "未記録"}</span>
          </div>
          <h2 className={wd === 0 ? "sun" : wd === 6 ? "sat" : ""}>{m}月{day}日（{DOW[wd]}）の記録</h2>
          {locked && <p className="warn">この月は責任者が確認済みのため、記録を直せるのは店長・本部だけです。</p>}
          {groups.map((gk) => {
            const L = cfg.items.filter((it) => it.group === gk);
            if (!L.length) return null;
            return (
              <div key={gk} className="hc-grp">
                <h3>{GROUP_LABEL[gk]}</h3>
                {L.map((it) => {
                  const v = draft.c[it.id];
                  const pick = (x: Mark) => set((d) => { const c = { ...d.c }; if (c[it.id] === x) delete c[it.id]; else c[it.id] = x; return { ...d, c }; });
                  return (
                    <div key={it.id} className={"hc-item" + (v === "x" ? " bad" : v === "o" ? " good" : "")}>
                      <div className="nm"><b>{it.name}</b>{it.hint && <small>{it.hint}</small>}</div>
                      <div className="mk" role="group" aria-label={it.name}>
                        <button className={v === "o" ? "on o" : ""} onClick={() => pick("o")} disabled={locked} aria-pressed={v === "o"}>○ 良</button>
                        <button className={v === "x" ? "on x" : ""} onClick={() => pick("x")} disabled={locked} aria-pressed={v === "x"}>× 否</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {cfg.fridges.length > 0 && (
            <div className="hc-grp">
              <h3>冷蔵・冷凍庫の温度</h3>
              <div className="hc-temps">
                {cfg.fridges.map((f) => tKeys(f).map((k, i) => {
                  const x = tNum(draft.t[k] ?? ""), ok = Number.isFinite(x) ? x <= f.max : null;
                  return (
                    <label key={k} className={"hc-temp" + (ok === false ? " bad" : ok ? " good" : "")}>
                      <span>{f.name}{TIME_LABEL(cfg.times, i) && `（${TIME_LABEL(cfg.times, i)}）`}<small>{f.max}℃以下</small></span>
                      <span className="in"><input inputMode="decimal" value={draft.t[k] ?? ""} disabled={locked} onChange={(e) => set((d) => ({ ...d, t: { ...d.t, [k]: e.target.value } }))} placeholder="例：4" /><span className="u">℃</span></span>
                      {ok === false && <em>基準を超えています</em>}
                    </label>
                  );
                }))}
              </div>
            </div>
          )}
          <div className="hc-grp hc-foot">
            <label>特記事項（「否」や温度の逸脱があったときの内容と対応など）
              <textarea rows={2} value={draft.note} disabled={locked} maxLength={300} onChange={(e) => set((d) => ({ ...d, note: e.target.value }))} placeholder="例：冷蔵庫が12℃だったため、扉の開閉を見直し1時間後に再確認（8℃）" />
            </label>
            <label className="by">確認者<input value={draft.by} disabled={locked} maxLength={20} onChange={(e) => set((d) => ({ ...d, by: e.target.value }))} placeholder="名前" /></label>
          </div>
          {(Object.values(draft.c).includes("x") || cfg.fridges.some((f) => tKeys(f).some((k) => tNum(draft.t[k] ?? "") > f.max))) && !draft.note.trim() && <p className="warn">「否」または温度の逸脱があります。特記事項に内容と対応を書いてください。</p>}
          {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
          <div className="tools"><button className="primary" disabled={busy || locked || !dirty} onClick={saveDay}>{busy ? "保存中…" : dirty ? "この日の記録を保存" : "保存済み"}</button></div>
        </section>

        {/* ----- 1か月の記録表（印刷にも使う） ----- */}
        <section className="hc-month">
          <h2 className="printonly">{name}　HACCP 記録表（{y}年{m}月）</h2>
          <h2 className="noprint">{y}年{m}月の記録表</h2>
          <div className="wrap">
            <table className="hc-table">
              <thead>
                <tr>
                  <th rowSpan={2} className="d">日付</th>
                  {groups.map((gk) => { const k = cfg.items.filter((it) => it.group === gk).length; return k ? <th key={gk} colSpan={k}>{GROUP_LABEL[gk]}</th> : null; })}
                  {cfg.fridges.length > 0 && <th colSpan={cfg.fridges.length * cfg.times}>温度（℃）</th>}
                  <th rowSpan={2} className="nt">特記事項</th>
                  <th rowSpan={2} className="by">確認者</th>
                </tr>
                <tr>
                  {groups.flatMap((gk) => cfg.items.filter((it) => it.group === gk).map((it) => <th key={it.id} className="it" title={it.hint}>{it.name}</th>))}
                  {cfg.fridges.flatMap((f) => tKeys(f).map((k, i) => <th key={k} className="it">{f.name}{TIME_LABEL(cfg.times, i) && <><br />{TIME_LABEL(cfg.times, i)}</>}<br /><small>{f.max}℃以下</small></th>))}
                </tr>
              </thead>
              <tbody>{Array.from({ length: n }, (_, i) => i + 1).map((d) => {
                const r = days[d], w = new Date(y, m - 1, d).getDay();
                return (
                  <tr key={d} className={(d === day ? "sel " : "") + (w === 0 ? "sun" : w === 6 ? "sat" : "")} onClick={() => { setDay(d); }} title="クリックでこの日を上で入力">
                    <td className="d">{m}/{d}（{DOW[w]}）</td>
                    {groups.flatMap((gk) => cfg.items.filter((it) => it.group === gk).map((it) => { const v = r?.c?.[it.id]; return <td key={it.id} className={"mk " + (v ?? "")}>{v === "o" ? "○" : v === "x" ? "×" : ""}</td>; }))}
                    {cfg.fridges.flatMap((f) => tKeys(f).map((k) => { const v = r?.t?.[k], ok = tempOk(f, v); return <td key={k} className={"tp" + (ok === false ? " x" : "")}>{v ?? ""}</td>; }))}
                    <td className="nt">{r?.note ?? ""}</td>
                    <td className="by">{r?.by ?? ""}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <div className="hc-signbox">
            <b>責任者の確認（月末）</b>
            {sign ? <span>{sign.by}（{new Date(sign.at).toLocaleDateString("ja-JP")}）{sign.note ? `：${sign.note}` : ""}</span> : <span className="mute">未確認</span>}
          </div>
          <p className="note noprint">○＝良、×＝否。温度は基準（◯℃以下）を超えると赤で表示します。行を押すと、その日を上で入力・修正できます。月末に責任者（店長・本部）が記録を確認し、「責任者の確認」をしてください。確認後は、スタッフは記録を直せません。印刷すると、この記録表を横向きで出せます（保健所の確認などに）。</p>
        </section>

        {mgr && (
          <section className="noprint">
            <h2>責任者の確認（{y}年{m}月）</h2>
            {sign ? (
              <div className="tools"><span>確認済み：{sign.by}（{fmtAt(sign.at)}）{sign.note ? `　${sign.note}` : ""}</span><button disabled={busy} onClick={() => putSign("unsign")}>確認を取り消す</button></div>
            ) : (
              <div className="acc-bar">
                <label className="inline">責任者<input value={signBy} maxLength={20} onChange={(e) => setSignBy(e.target.value)} placeholder="名前" /></label>
                <label className="inline">コメント<input value={signNote} maxLength={300} onChange={(e) => setSignNote(e.target.value)} placeholder="任意（例：問題なし）" style={{ width: 260 }} /></label>
                <button className="primary" disabled={busy} onClick={() => putSign("sign")}>この月の記録を確認した</button>
                {stat.rec < n && <span className="sub">記録のない日が {n - stat.rec}日あります。</span>}
              </div>
            )}
          </section>
        )}

        {mgr && (
          <section className="noprint">
            <details className="fold" open={!!ed} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !ed) setEd(structuredClone(cfg)); }}>
              <summary>HACCPの設定（確認項目・冷蔵冷凍庫）</summary>
              {ed && <CfgEditor cfg={ed} set={setEd} />}
              {ed && <div className="tools">
                <button onClick={() => setEd(structuredClone(DEFAULT_CFG))}>はじめの設定に戻す</button>
                <button onClick={() => setEd(null)}>キャンセル</button>
                <button className="primary" disabled={busy} onClick={saveCfg}>設定を保存</button>
              </div>}
              <p className="note">項目を消しても、これまでの記録は残ります（記録表には今の項目だけ表示します）。はじめの設定は、厚生労働省の「小規模な一般飲食店」向けの手引書の記録表の項目です。</p>
            </details>
          </section>
        )}
      </>}
    </main>
  );
}

/** 設定の編集：確認項目（名前・区分・説明）、冷蔵冷凍庫（名前・基準温度）、温度の記録回数 */
function CfgEditor({ cfg, set }: { cfg: HaccpCfg; set: (c: HaccpCfg) => void }) {
  const newId = (p: string) => { const used = new Set([...cfg.items.map((x) => x.id), ...cfg.fridges.map((x) => x.id)]); let i = 1; while (used.has(p + i)) i++; return p + i; };
  const upItem = (i: number, v: Partial<HaccpItem>) => set({ ...cfg, items: cfg.items.map((x, k) => (k === i ? { ...x, ...v } : x)) });
  const upF = (i: number, v: Partial<Fridge>) => set({ ...cfg, fridges: cfg.fridges.map((x, k) => (k === i ? { ...x, ...v } : x)) });
  const mv = <T,>(L: T[], i: number, d: number) => { const A = [...L]; const j = i + d; if (j < 0 || j >= A.length) return A; [A[i], A[j]] = [A[j], A[i]]; return A; };
  return (
    <div className="hc-cfg">
      <h3>確認項目</h3>
      {cfg.items.map((it, i) => (
        <div key={it.id} className="row">
          <select value={it.group} onChange={(e) => upItem(i, { group: e.target.value as HaccpItem["group"] })} aria-label="区分">
            <option value="general">一般衛生管理</option><option value="important">重要管理</option>
          </select>
          <input value={it.name} maxLength={40} onChange={(e) => upItem(i, { name: e.target.value })} placeholder="項目名" aria-label="項目名" />
          <input className="hint" value={it.hint ?? ""} maxLength={120} onChange={(e) => upItem(i, { hint: e.target.value })} placeholder="確認のしかた（任意）" aria-label="確認のしかた" />
          <button onClick={() => set({ ...cfg, items: mv(cfg.items, i, -1) })} disabled={!i} aria-label="上へ">▲</button>
          <button onClick={() => set({ ...cfg, items: mv(cfg.items, i, 1) })} disabled={i === cfg.items.length - 1} aria-label="下へ">▼</button>
          <button onClick={() => set({ ...cfg, items: cfg.items.filter((_, k) => k !== i) })}>削除</button>
        </div>
      ))}
      {cfg.items.length < 40 && <button onClick={() => set({ ...cfg, items: [...cfg.items, { id: newId("i"), name: "", group: "general" }] })}>＋ 確認項目を追加</button>}
      <h3>冷蔵・冷凍庫</h3>
      {cfg.fridges.map((f, i) => (
        <div key={f.id} className="row">
          <input value={f.name} maxLength={20} onChange={(e) => upF(i, { name: e.target.value })} placeholder="名前（例：冷蔵庫2）" aria-label="名前" />
          <label className="inline">基準<input type="number" step="0.5" value={f.max} onChange={(e) => upF(i, { max: Number(e.target.value) })} style={{ width: 80 }} />℃以下</label>
          <button onClick={() => set({ ...cfg, fridges: cfg.fridges.filter((_, k) => k !== i) })}>削除</button>
        </div>
      ))}
      {cfg.fridges.length < 10 && <button onClick={() => set({ ...cfg, fridges: [...cfg.fridges, { id: newId("f"), name: "", max: 10 }] })}>＋ 冷蔵・冷凍庫を追加</button>}
      <h3>温度の記録</h3>
      <label className="inline"><input type="radio" checked={cfg.times === 1} onChange={() => set({ ...cfg, times: 1 })} />1日1回</label>
      <label className="inline"><input type="radio" checked={cfg.times === 2} onChange={() => set({ ...cfg, times: 2 })} />1日2回（開店前・閉店後）</label>
    </div>
  );
}
