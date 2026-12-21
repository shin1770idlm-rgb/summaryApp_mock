"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_CFG, Fridge, GROUP_LABEL, HaccpCfg, HaccpDay, HaccpItem, HaccpSign, Mark, TIME_LABEL, dayIssues } from "@/lib/haccp";
import StoreShell, { Role, StoreNav, canManage } from "./StoreShell";
import { validRange } from "./HaccpPrintPage";
import Loading from "./ui/Loading";
import Note from "./ui/Note";

const DOW = ["日", "月", "火", "水", "木", "金", "土"];
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const shift = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); return ymOf(new Date(y, mo - 1 + k, 1)); };
const fmtAt = (s?: string) => (s ? new Date(s).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const BY_LS = "haccp:by";

/** HACCP の記録（店舗のページ）：月ごとに、日々の衛生管理の確認・冷蔵冷凍庫の温度・重要管理の確認を記録する */
export default function HaccpPage({ id }: { id: string }) {
  return <StoreShell id={id} title="HACCP">{({ name, role }) => <Haccp id={id} name={name} role={role} />}</StoreShell>;
}

type Save = "saving" | "saved" | "error";
/** 温度の文字（全角・マイナス記号も可）を数にする。空や数字でなければ NaN */
const tNum = (s: string) => { const x = Number(String(s).replace(/[−ー－]/g, "-").replace(/[０-９．]/g, (c) => (c === "．" ? "." : String.fromCharCode(c.charCodeAt(0) - 0xfee0)))); return s.trim() !== "" && Number.isFinite(x) ? x : NaN; };

function Haccp({ id, name, role }: { id: string; name: string; role: Role }) {
  const mgr = canManage(role);
  const today = new Date();
  const [month, setMonth] = useState(ymOf(today));
  const [cfg, setCfg] = useState<HaccpCfg>(DEFAULT_CFG);
  const [days, setDays] = useState<Record<number, HaccpDay>>({});
  const [sign, setSign] = useState<HaccpSign | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "login">("loading");
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [signBy, setSignBy] = useState(""), [signNote, setSignNote] = useState("");
  const [ed, setEd] = useState<HaccpCfg | null>(null); // 設定の編集中
  const [pf, setPf] = useState(""), [pt, setPt] = useState(""); // PDF 出力の期間（YYYY-MM-DD）
  const [me, setMe] = useState(""); // 入力する人の名前（確認者に自動で入る。この端末に覚える）
  const [save, setSave] = useState<Record<number, Save>>({}); // 日ごとの保存の状態
  const [tIn, setTIn] = useState<Record<string, string>>({}); // 入力中の温度（"日:キー" → 文字）
  const daysRef = useRef(days); daysRef.current = days;
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  const isCur = month === ymOf(today);
  useEffect(() => { try { setMe(localStorage.getItem(BY_LS) ?? ""); } catch { /* 無視 */ } }, []);
  // PDF の期間は、表示中の月の1日〜末日を初めに入れる
  useEffect(() => { setPf(`${month}-01`); setPt(`${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()).padStart(2, "0")}`); }, [month]);

  const load = useCallback(async () => {
    setPhase("loading"); setMsg(null); setSave({}); setTIn({});
    try {
      const r = await fetch(`/api/stores/${id}/haccp?month=${month}`, { cache: "no-store", credentials: "same-origin" });
      if (r.status === 401) { setPhase("login"); return; }
      if (!r.ok) { setPhase("error"); return; }
      const j = (await r.json()) as { cfg: HaccpCfg; days: Record<number, HaccpDay>; sign: HaccpSign | null };
      setCfg(j.cfg); setDays(j.days); setSign(j.sign); setPhase("ready");
    } catch { setPhase("error"); }
  }, [id, month]);
  useEffect(() => { void load(); }, [load]);

  const locked = !!sign && !mgr; // 責任者が確認した月は、スタッフは直せない

  /** 1日分を保存（自動保存：変えてから少し待って送る。続けて変えたらまとめて1回） */
  const saveNow = useCallback(async (d: number) => {
    const rec = daysRef.current[d];
    if (!rec) return;
    setSave((S) => ({ ...S, [d]: "saving" }));
    try {
      const r = await fetch(`/api/stores/${id}/haccp`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "day", month, day: d, rec: { c: rec.c ?? {}, t: rec.t ?? {}, note: rec.note ?? "", by: rec.by ?? "" } }) });
      if (r.status === 401) { setPhase("login"); return; }
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setSave((S) => ({ ...S, [d]: "error" }));
        setMsg({ t: j.error === "signed" ? "この月は責任者が確認済みのため、店長・本部しか直せません。" : `${m}/${d} を保存できませんでした。もう一度入力するか、ページを読み直してください。`, bad: true });
        return;
      }
      setSave((S) => ({ ...S, [d]: "saved" }));
    } catch { setSave((S) => ({ ...S, [d]: "error" })); setMsg({ t: `${m}/${d} を保存できませんでした（通信エラー）。`, bad: true }); }
  }, [id, month, m]);
  const schedule = (d: number, wait = 700) => { clearTimeout(timers.current[d]); timers.current[d] = setTimeout(() => { void saveNow(d); }, wait); };
  // ページを離れる前に、まだ送っていない記録を送る
  useEffect(() => () => { Object.entries(timers.current).forEach(([d, t]) => { clearTimeout(t); void saveNow(Number(d)); }); }, [saveNow]);

  /** その日の記録を変える（確認者が空なら、入力者の名前を入れる）→ 自動保存 */
  const patch = (d: number, fn: (r: HaccpDay) => HaccpDay, wait?: number) => {
    if (locked) return;
    setMsg(null);
    setDays((D) => { const r = fn({ ...(D[d] ?? {}) }); if (!r.by && me.trim()) r.by = me.trim(); return { ...D, [d]: r }; });
    schedule(d, wait);
  };
  /** ○ → × → 空 の順に切り替える */
  const cycle = (d: number, itId: string) => patch(d, (r) => {
    const c = { ...(r.c ?? {}) }, v = c[itId];
    if (!v) c[itId] = "o"; else if (v === "o") c[itId] = "x"; else delete c[itId];
    return { ...r, c };
  });
  /** その日の項目をすべて ○ にする（× の項目はそのあと押して直す） */
  const allGood = (d: number) => patch(d, (r) => ({ ...r, c: Object.fromEntries(cfg.items.map((it) => [it.id, "o" as Mark])) }), 200);
  const setTemp = (d: number, k: string, v: string) => {
    setTIn((T) => ({ ...T, [`${d}:${k}`]: v }));
    const x = tNum(v);
    if (v.trim() !== "" && !Number.isFinite(x)) return; // 数字になるまで保存しない
    patch(d, (r) => { const t = { ...(r.t ?? {}) }; if (Number.isFinite(x)) t[k] = Math.round(x * 10) / 10; else delete t[k]; return { ...r, t }; }, 900);
  };
  const setText = (d: number, k: "note" | "by", v: string) => patch(d, (r) => ({ ...r, [k]: v }), 1200);
  const rememberMe = (v: string) => { setMe(v); try { localStorage.setItem(BY_LS, v); } catch { /* 無視 */ } };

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
  const items = groups.flatMap((gk) => cfg.items.filter((it) => it.group === gk));
  const tKeys = (f: Fridge) => Array.from({ length: cfg.times }, (_, k) => `${f.id}_${k}`);
  const saving = Object.values(save).includes("saving");

  return (
    <main className="wide full hc">
      {nav}
      <div className="top"><h1>{name}　HACCP 記録</h1><div className="topbtns"><a className="btnlink" href={`/stores/${id}/haccp/print?from=${month}-01&to=${month}-${String(n).padStart(2, "0")}`} target="_blank" rel="noopener">PDF出力（この月の記録表）</a></div></div>
      <section className="noprint">
        <div className="acc-bar">
          <button onClick={() => setMonth(shift(month, -1))}>◀ 前の月</button>
          <label className="inline">月<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          <button onClick={() => setMonth(shift(month, 1))}>次の月 ▶</button>
          <label className="inline">入力者<input value={me} maxLength={20} onChange={(e) => rememberMe(e.target.value)} placeholder="自分の名前" style={{ width: 120 }} /></label>
          {phase === "ready" && <span className="sub">記録 {stat.rec}／{n}日　{stat.bad ? <b className="ng">否・温度の逸脱 {stat.bad}件</b> : <span className="ok">否・逸脱なし</span>}</span>}
          <span className={"hc-save" + (saving ? " on" : "")}>{saving ? "保存中…" : Object.keys(save).length ? "✓ 自動で保存しました" : ""}</span>
          {sign && <span className="hc-signed">✓ 責任者確認済み（{sign.by}・{fmtAt(sign.at)}）</span>}
        </div>
        <div className="acc-bar hc-pdf">
          <b>PDF出力</b>
          <label className="inline">期間<input type="date" value={pf} onChange={(e) => setPf(e.target.value)} /></label>〜
          <input type="date" value={pt} onChange={(e) => setPt(e.target.value)} aria-label="終了日" />
          {validRange(pf, pt)
            ? <a className="btnlink primary" href={`/stores/${id}/haccp/print?from=${pf}&to=${pt}`} target="_blank" rel="noopener">PDFを作成</a>
            : <span className="warn">期間を正しく選んでください（開始日〜終了日、最大1年）</span>}
          <span className="sub">押すと新しいタブで開きます。印刷の画面で送信先を「PDFに保存」にして保存してください。</span>
        </div>
        {phase === "loading" && <Loading />}
        {phase === "error" && <p className="warn">読み込めませんでした。</p>}
        {locked && <p className="warn">この月は責任者が確認済みのため、記録を直せるのは店長・本部だけです。</p>}
        {msg && <div className={msg.bad ? "warn" : "okmsg"}>{msg.t}</div>}
        {phase === "ready" && <Note className="hc-how">表のマスを押すと ○（良）→ ×（否）→ 空 の順に変わります。日付の「全部○」で、その日の項目をまとめて ○ にできます（否の項目だけ押して × に）。温度・特記事項・確認者はマスに直接入力します。入力すると自動で保存します（保存ボタンはありません）。確認者が空の日は、上の「入力者」の名前が入ります。</Note>}
      </section>

      {phase === "ready" && <>
        {/* ----- 1か月の記録表：ここで直接入力する（PDF は HaccpPrintPage で作る） ----- */}
        <section className="hc-month">
          <h2 className="printonly">{name}　HACCP 記録表（{y}年{m}月）</h2>
          <div className="wrap hc-wrap">
            <table className="hc-table">
              <thead>
                <tr>
                  <th rowSpan={2} className="d">日付</th>
                  {groups.map((gk) => { const k = cfg.items.filter((it) => it.group === gk).length; return k ? <th key={gk} colSpan={k}>{GROUP_LABEL[gk]}</th> : null; })}
                  {cfg.fridges.length > 0 && <th colSpan={cfg.fridges.length * cfg.times}>温度（℃）</th>}
                  <th rowSpan={2} className="nt">特記事項（否・逸脱の内容と対応）</th>
                  <th rowSpan={2} className="by">確認者</th>
                </tr>
                <tr>
                  {items.map((it) => <th key={it.id} className="it" title={it.hint}>{it.name}</th>)}
                  {cfg.fridges.flatMap((f) => tKeys(f).map((k, i) => <th key={k} className="it">{f.name}{TIME_LABEL(cfg.times, i) && <><br />{TIME_LABEL(cfg.times, i)}</>}<br /><small>{f.max}℃以下</small></th>))}
                </tr>
              </thead>
              <tbody>
                {/* 記入例（画面だけ。印刷には出さない）：2つ目の項目を「否」にした例 */}
                <tr className="hc-ex noprint" aria-label="記入例">
                  <td className="d"><span className="ex-tag">記入例</span></td>
                  {items.map((it, k) => <td key={it.id} className={"mk " + (k === 1 ? "x" : "o")}><span className="hc-mk">{k === 1 ? "×" : "○"}</span></td>)}
                  {cfg.fridges.flatMap((f) => tKeys(f).map((k, i) => <td key={k} className="tp"><span className="exv">{f.max > 0 ? 4 + i : Math.round(f.max - 3)}</span></td>))}
                  <td className="nt"><span className="exv">{items[1] ? `${items[1].name}：まな板の使い分けができていなかったため、色分けを再指導` : "冷蔵庫が12℃。扉の閉め忘れのため閉めて、1時間後に8℃を確認"}</span></td>
                  <td className="by"><span className="exv">山田</span></td>
                </tr>
                {Array.from({ length: n }, (_, i) => i + 1).map((d) => {
                const r = days[d], w = new Date(y, m - 1, d).getDay(), iss = dayIssues(cfg, r);
                const needNote = iss.bad > 0 && !(r?.note ?? "").trim();
                const sv = save[d];
                return (
                  <tr key={d} className={(isCur && d === today.getDate() ? "today " : "") + (w === 0 ? "sun" : w === 6 ? "sat" : "")}>
                    <td className="d">
                      <span className="dl">{m}/{d}（{DOW[w]}）</span>
                      {!locked && <button className="hc-all noprint" onClick={() => allGood(d)} title="この日の項目をすべて ○ にする">全部○</button>}
                      {sv && <span className={"hc-sv noprint " + sv} aria-label={sv === "saving" ? "保存中" : sv === "saved" ? "保存済み" : "保存できませんでした"}>{sv === "saving" ? "…" : sv === "saved" ? "✓" : "!"}</span>}
                    </td>
                    {items.map((it) => {
                      const v = r?.c?.[it.id];
                      return (
                        <td key={it.id} className={"mk " + (v ?? "")}>
                          <button className="hc-mk" disabled={locked} onClick={() => cycle(d, it.id)} aria-label={`${m}/${d} ${it.name}：${v === "o" ? "良" : v === "x" ? "否" : "未記録"}`}>{v === "o" ? "○" : v === "x" ? "×" : ""}</button>
                        </td>
                      );
                    })}
                    {cfg.fridges.flatMap((f) => tKeys(f).map((k) => {
                      const raw = tIn[`${d}:${k}`] ?? (r?.t?.[k] !== undefined ? String(r.t[k]) : ""), x = tNum(raw), ok = Number.isFinite(x) ? x <= f.max : null;
                      return (
                        <td key={k} className={"tp" + (ok === false ? " x" : "") + (raw.trim() && !Number.isFinite(x) ? " err" : "")}>
                          <input inputMode="decimal" value={raw} disabled={locked} onChange={(e) => setTemp(d, k, e.target.value)} aria-label={`${m}/${d} ${f.name}の温度`} />
                        </td>
                      );
                    }))}
                    <td className={"nt" + (needNote ? " need" : "")}>
                      <input value={r?.note ?? ""} disabled={locked} maxLength={300} onChange={(e) => setText(d, "note", e.target.value)} placeholder={needNote ? "否・逸脱の内容と対応を書いてください" : ""} title={r?.note ?? ""} aria-label={`${m}/${d} 特記事項`} />
                    </td>
                    <td className="by"><input value={r?.by ?? ""} disabled={locked} maxLength={20} onChange={(e) => setText(d, "by", e.target.value)} aria-label={`${m}/${d} 確認者`} /></td>
                  </tr>
                );
              })}
              </tbody>
            </table>
          </div>
          <div className="hc-signbox">
            <b>責任者の確認（月末）</b>
            {sign ? <span>{sign.by}（{new Date(sign.at).toLocaleDateString("ja-JP")}）{sign.note ? `：${sign.note}` : ""}</span> : <span className="mute">未確認</span>}
          </div>
          <Note className="noprint">○＝良、×＝否。温度は基準（◯℃以下）を超えると赤、特記事項が必要な日は特記事項の欄が赤枠になります。項目名にマウスを乗せると確認のしかたが出ます。月末に責任者（店長・本部）が記録を確認し、「責任者の確認」をしてください。確認後は、スタッフは記録を直せません。記録表は「PDF出力」で、期間を選んで PDF にできます（保健所の確認などに）。</Note>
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
              <Note>項目を消しても、これまでの記録は残ります（記録表には今の項目だけ表示します）。はじめの設定は、厚生労働省の「小規模な一般飲食店」向けの手引書の記録表の項目です。</Note>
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
