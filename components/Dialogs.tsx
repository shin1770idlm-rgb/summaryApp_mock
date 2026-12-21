"use client";
import { ReactNode, useEffect, useState } from "react";
import NumInput from "./NumInput";
import type { EmpRef } from "@/lib/company";
import { removeMember } from "@/lib/shift";
import { Brk, CATS, CAT_KEYS, CLASSES, CLS_CATS, PAY, PM_CATS, State, breakTotal, encodeBreaks, hashPw, parseBreaks, setWageFrom, wageAt } from "@/lib/logic";
import { findSimilar } from "@/lib/dupcheck";
import { vendorKey } from "@/lib/vendors";

type Update = (fn: (d: State) => void) => void;

function Modal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="ov" role="dialog" aria-modal="true">
      <div className="md"><div className="dl"><b>{title}</b>{children}</div></div>
    </div>
  );
}
const Warn = ({ text }: { text: string }) => (text ? <div className="warn">{text}</div> : null);

/* ---------- 取引先の追加・編集 ---------- */
/** 取引先一覧（本部の経理管理で登録した、会社共通の取引先）の名前。店舗にログインしていれば読める。読めなければ null */
function useRegisteredVendors(storeId?: string): string[] | null {
  const [names, setNames] = useState<string[] | null>(null);
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    fetch(`/api/stores/${encodeURIComponent(storeId)}/vendors`, { cache: "no-store", credentials: "same-origin" })
      .then(async (r) => { if (r.ok && alive) setNames(((await r.json()) as { vendors: { name: string }[] }).vendors.map((v) => v.name).sort((a, b) => a.localeCompare(b, "ja"))); })
      .catch(() => {});
    return () => { alive = false; };
  }, [storeId]);
  return names;
}

/**
 * 日計表の取引先の追加・編集。取引先名は取引先一覧から選べる（一覧にない名前もそのまま追加できる）。
 * 一覧にない名前で追加・保存しようとしたとき、一覧に近い名前があれば知らせて、一覧の名前を使うか、このまま追加するかを選んでもらう
 */
export function VendorDialog({ S, cat, id, update, onClose, storeId }: { S: State; cat: string; id: number | null; update: Update; onClose: () => void; storeId?: string }) {
  const reg = useRegisteredVendors(storeId);
  const list = S.data[S.month].vends[cat];
  const cur = id == null ? null : list.find((v) => v.id === id) ?? null;
  const [name, setName] = useState(cur?.n ?? "");
  const [pm, setPm] = useState(cur?.pm ?? "");
  const [cls, setCls] = useState(cur?.cls ?? "");
  const [warn, setWarn] = useState("");
  const [armed, setArmed] = useState(false);   // 似た名称の確認済み
  const [regSim, setRegSim] = useState<string[]>([]); // 取引先一覧にある、近い名前（一覧にない名前で追加しようとしたとき）
  const [regArmed, setRegArmed] = useState(false); // 近い名前を知らせたあと（もう一度押すと、一覧にない取引先として進む）
  const [delArmed, setDelArmed] = useState(false);
  const withPm = PM_CATS.includes(cat);
  const withCls = CLS_CATS.includes(cat);
  const act = cur ? "保存" : "追加";

  function save() {
    const n = name.trim();
    if (!n) return;
    if (withPm && !pm) { setWarn("支払い方法を選択してください。"); return; }
    // 取引先一覧にない名前なら、一覧の近い名前を知らせる（もう一度押せば、このまま追加できる）
    if (reg && !reg.some((x) => vendorKey(x) === vendorKey(n)) && !regArmed) {
      const near = findSimilar(n, reg, (x) => x);
      if (near.length) {
        setRegArmed(true); setRegSim(near.slice(0, 5));
        setWarn(`取引先一覧に近い名前の取引先があります。同じ取引先なら、下のボタンで一覧の名前を使ってください。別の取引先なら、もう一度「${act}」を押すと、一覧にない取引先として${act}します。`);
        return;
      }
    }
    // 似た名称は、この月のすべての分類の取引先から探す（ほかの分類のものは分類名を添える）
    const all = CAT_KEYS.flatMap((c) => (S.data[S.month].vends[c] ?? []).filter((v) => !(c === cat && v.id === id)).map((v) => ({ c, n: v.n })));
    const sim = findSimilar(n, all, (x) => x.n, (x) => (x.c === cat ? x.n : `${x.n}（${CATS[x.c]}）`));
    if (sim.length && !armed) {
      setArmed(true);
      setWarn(`似た名称の取引先があります：「${sim.join("」「")}」。重複していないか確認してください。このまま${act}しますか？（もう一度「${act}」を押すと${act}します）`);
      return;
    }
    update((d) => {
      const L = d.data[d.month].vends[cat];
      if (id == null) L.push({ id: Math.max(0, ...L.map((v) => v.id)) + 1, n, pm: withPm ? pm : undefined, cls: withCls && cls ? cls : undefined });
      else { const v = L.find((x) => x.id === id); if (v) { v.n = n; if (withPm) v.pm = pm; if (withCls) v.cls = cls || undefined; } }
    });
    onClose();
  }
  function remove() {
    if (!delArmed) { setDelArmed(true); return; }
    update((d) => {
      const m = d.data[d.month];
      m.vends[cat] = m.vends[cat].filter((v) => v.id !== id);
      Object.values(m.days).forEach((a) => delete a[cat + "_" + id]);
      delete m.monthly[cat + "_" + id];
    });
    onClose();
  }

  return (
    <Modal title={`${CATS[cat]}の取引先${cur ? "名を編集" : "を追加"}`}>
      <input type="text" placeholder="取引先名" maxLength={30} autoFocus value={name}
        list="vd-reg" onChange={(e) => { setName(e.target.value); setArmed(false); setRegArmed(false); setWarn(""); setRegSim([]); }}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && save()} />
      {reg && <datalist id="vd-reg">{reg.map((x) => <option key={x} value={x} />)}</datalist>}
      {reg && name.trim() && (() => {
        const t = name.trim(), same = reg.find((x) => vendorKey(x) === vendorKey(t));
        if (same === t) return <div className="vreg ok">✓ 取引先一覧にあります</div>;
        if (same) return <div className="vreg">取引先一覧では「{same}」です。<button type="button" className="linkbtn" onClick={() => { setName(same); setArmed(false); setRegArmed(false); setWarn(""); setRegSim([]); }}>「{same}」にそろえる</button></div>;
        return <div className="vreg new">取引先一覧にない取引先です（このまま{act}できます。本部の経理担当者が取引先一覧に登録します）</div>;
      })()}
      {!reg && storeId && <div className="vreg">取引先一覧を読み込んでいます…（このまま入力できます）</div>}
      {withPm && (
        <label>支払い方法
          <select value={pm} onChange={(e) => { setPm(e.target.value); if (!armed) setWarn(""); }}>
            <option value="">選択してください</option>
            {PAY.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      )}
      {withCls && (
        <label>分類
          <select value={cls} onChange={(e) => setCls(e.target.value)}>
            <option value="">選択してください</option>
            {CLASSES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
      )}
      <Warn text={warn} />
      {regSim.length > 0 && <div className="vreg-pick">{regSim.map((x) => <button key={x} type="button" onClick={() => { setName(x); setArmed(false); setRegArmed(false); setWarn(""); setRegSim([]); }}>「{x}」を使う</button>)}</div>}
      <div className="dr">
        {cur && <button style={{ marginRight: "auto" }} onClick={remove}>{delArmed ? "本当に削除" : "削除"}</button>}
        <button onClick={onClose}>キャンセル</button>
        <button onClick={save}>{armed || regArmed ? `このまま${act}` : act}</button>
      </div>
    </Modal>
  );
}

/* ---------- 社員・アルバイトの追加・編集 ---------- */
/**
 * 社員は、社員給与ページに登録された社員からプルダウンで選ぶ（給与は社員給与ページの基本給と手当を使う）。
 * employees が null のとき（サーバーにつながっていない端末だけの日計表）は、これまでどおり氏名と給与を入力する。
 * アルバイトは、氏名と時給を入力する
 */
export function PersonDialog({ S, kind, id, update, employees, onClose }: { S: State; kind: "st" | "pt"; id: number | null; update: Update; employees: EmpRef[] | null; onClose: () => void }) {
  const isSt = kind === "st";
  const list = isSt ? S.staffs : S.parts;
  const cur = id == null ? null : list.find((p) => p.id === id) ?? null;
  const linked = isSt && employees !== null; // 社員給与ページから選ぶ
  const [name, setName] = useState(cur?.n ?? "");
  const [val, setVal] = useState(cur ? String((isSt ? cur.sal : wageAt(cur, S.month)) ?? "") : ""); // 時給は表示中の月の時給
  const [emp, setEmp] = useState(cur?.emp ?? "");
  const [warn, setWarn] = useState("");
  const [delArmed, setDelArmed] = useState(false);
  const lab = isSt ? "社員" : "アルバイト";
  // まだこの店舗の社員勤怠に入っていない社員（編集中の本人は選べる）
  const used = new Set(S.staffs.filter((p) => p.emp && p.id !== id).map((p) => p.emp!));
  const choices = (employees ?? []).filter((e) => !used.has(e.id));
  const picked = (employees ?? []).find((e) => e.id === emp);

  function save() {
    if (linked) {
      if (!picked) { setWarn("社員を選んでください。"); return; }
      update((d) => {
        if (id == null) d.staffs.push({ id: Math.max(0, ...d.staffs.map((p) => p.id)) + 1, n: picked.name, emp: picked.id });
        else { const p = d.staffs.find((x) => x.id === id); if (p) { p.n = picked.name; p.emp = picked.id; delete p.sal; } }
      });
      onClose();
      return;
    }
    const n = name.trim(), v = +val;
    if (!n || val === "" || !(v >= 0)) { setWarn(`氏名と${isSt ? "給与" : "時給"}を入力してください。`); return; }
    update((d) => {
      const L = isSt ? d.staffs : d.parts;
      if (id == null) L.push({ id: Math.max(0, ...L.map((p) => p.id)) + 1, n, ...(isSt ? { sal: v } : { w: v }) });
      else { const p = L.find((x) => x.id === id); if (p) { p.n = n; if (isSt) p.sal = v; else if (v !== wageAt(p, S.month)) setWageFrom(p, S.month, v); } } // 時給を変えたら、表示中の月から（前の月は今までの時給のまま）
    });
    onClose();
  }
  function remove() {
    if (!delArmed) { setDelArmed(true); return; }
    update((d) => removeMember(d, (isSt ? "s" : "p") + id)); // シフトと勤務時間も消す
    onClose();
  }

  return (
    <Modal title={lab + (cur ? "情報を編集" : "を追加")}>
      {linked ? <>
        {cur && !cur.emp && <div className="note" style={{ margin: 0, textAlign: "left" }}>この社員は、社員給与ページとつながっていません（いまの給与 {(cur.sal ?? 0).toLocaleString("ja-JP")}円）。社員を選んで保存すると、給与は社員給与ページの基本給と手当になります。</div>}
        {cur?.missing && <div className="warn">つながっていた社員が、社員給与ページから削除されています。別の社員を選ぶか、削除してください。</div>}
        {choices.length === 0 && !picked
          ? <div className="warn">選べる社員がいません。社員給与ページ（本部）で社員を登録してください。</div>
          : <label>社員（社員給与ページに登録された社員）
              <select autoFocus value={emp} onChange={(e) => { setEmp(e.target.value); setWarn(""); }}>
                <option value="">選択してください</option>
                {choices.map((e) => <option key={e.id} value={e.id}>{e.name}{e.position && e.position !== "なし" ? `（${e.position}）` : ""}</option>)}
              </select>
            </label>}
        {picked && <div className="note" style={{ margin: 0, textAlign: "left" }}>
          役職：{picked.position && picked.position !== "なし" ? picked.position : "なし"}　／　基本給：{picked.base !== undefined ? picked.base.toLocaleString("ja-JP") + "円" : "–"}<br />
          給与は社員給与ページの基本給と手当（交通費を除く。その月だけ変えた手当があればその金額）を使い、日計表の社員人件費に入れます。変更は社員給与ページ（本部）で行います。
        </div>}
      </> : <>
        <label>氏名<input type="text" maxLength={30} autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>{isSt ? "給与（円）" : cur ? `時給（円）${Number(S.month.slice(5))}月から` : "時給（円）"}<NumInput value={val} onChange={setVal} /></label>
        {!isSt && cur && <div className="note" style={{ margin: 0, textAlign: "left" }}>時給を変えると、{S.month.slice(0, 4)}年{Number(S.month.slice(5))}月から新しい時給で計算します。それより前の月は今までの時給のままです。{cur.wh?.length ? `（時給の変更：${cur.wh.filter((x) => x.m !== "0000-01").map((x) => `${x.m.slice(0, 4)}年${Number(x.m.slice(5))}月〜 ${x.w.toLocaleString("ja-JP")}円`).join("、")}）` : ""}</div>}
        {isSt && <div className="note" style={{ margin: 0, textAlign: "left" }}>サーバーにつながっていないため、給与をここで入力します。</div>}
      </>}
      <Warn text={warn} />
      <div className="dr">
        {cur && <button style={{ marginRight: "auto" }} onClick={remove}>{delArmed ? "本当に削除" : "削除"}</button>}
        <button onClick={onClose}>キャンセル</button>
        <button onClick={save} disabled={linked && choices.length === 0 && !picked}>{cur ? "保存" : "追加"}</button>
      </div>
    </Modal>
  );
}

/* ---------- パスワード（初回は設定、以後は確認） ---------- */
export function PasswordDialog({ S, update, onOk, onClose }: { S: State; update: Update; onOk: () => void; onClose: () => void }) {
  const [pw, setPw] = useState("");
  const [warn, setWarn] = useState("");
  const first = !S.pw;

  async function submit() {
    if (!pw) { setWarn("パスワードを入力してください。"); return; }
    const h = await hashPw(pw);
    if (first) update((d) => { d.pw = h; });
    else if (S.pw !== h) { setWarn("パスワードが違います。"); return; }
    onOk();
  }
  return (
    <Modal title={first ? "パスワードを設定" : "パスワードを入力"}>
      <div className="note" style={{ margin: 0, textAlign: "left" }}>
        {first ? "編集用のパスワードを設定してください。次回からこのパスワードで編集します。" : "編集するにはパスワードが必要です。"}
      </div>
      <input type="password" autoComplete="off" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
      <Warn text={warn} />
      <div className="dr"><button onClick={onClose}>キャンセル</button><button onClick={submit}>OK</button></div>
    </Modal>
  );
}

/* ---------- 休憩時間（休憩開始〜休憩終了を、複数の時間帯で入力する） ---------- */
export function BreakDialog({ S, kind, id, day, update, onClose }: {
  S: State; kind: "st" | "pt"; id: number; day: number; update: Update; onClose: () => void;
}) {
  const key = (kind === "st" ? "s" : "p") + id + "br";
  const person = (kind === "st" ? S.staffs : S.parts).find((p) => p.id === id);
  const saved = parseBreaks(S.data[S.month].days[day]?.[key]);
  const [rows, setRows] = useState<{ s: string; e: string }[]>(saved.length ? saved.map(([s, e]) => ({ s: String(s), e: String(e) })) : [{ s: "", e: "" }]);
  const [warn, setWarn] = useState("");
  const edit = (i: number, k: "s" | "e", v: string) => { setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setWarn(""); };
  const valid = rows.filter((r) => r.s !== "" && r.e !== "" && +r.e > +r.s).map((r): Brk => [+r.s, +r.e]);
  const total = breakTotal(valid);
  const [, mm] = S.month.split("-");

  function save() {
    for (const r of rows) {
      if ((r.s === "") !== (r.e === "")) { setWarn("開始時間と終了時間の両方を入力してください。"); return; }
      if (r.s !== "" && !(+r.e > +r.s)) { setWarn("終了時間は、開始時間より後にしてください。"); return; }
    }
    update((d) => {
      const days = d.data[d.month].days;
      const a = (days[day] ??= {});
      if (valid.length) a[key] = encodeBreaks(valid); else delete a[key];
    });
    onClose();
  }

  return (
    <Modal title={`${person?.n ?? ""}　${+mm}/${day} の休憩時間`}>
      <div className="note" style={{ margin: 0 }}>休憩開始〜休憩終了の時刻を入力します（例：18 〜 18.5。18:00 〜 18:30 のようにも入れられます）。休憩が複数あるときは、行を追加します。</div>
      <div className="brk-rows">
        {rows.map((r, i) => (
          <div className="brk-row" key={i}>
            <NumInput mode="time" label="休憩開始" value={r.s} onChange={(v) => edit(i, "s", v)} />
            <span>〜</span>
            <NumInput mode="time" label="休憩終了" value={r.e} onChange={(v) => edit(i, "e", v)} />
            <button title="この行を削除" onClick={() => setRows((x) => (x.length > 1 ? x.filter((_, j) => j !== i) : [{ s: "", e: "" }]))}>×</button>
          </div>
        ))}
      </div>
      <button onClick={() => setRows((x) => [...x, { s: "", e: "" }])}>＋ 行を追加</button>
      <div className="brk-sum">合計の休憩時間　{Math.round(total * 100) / 100} 時間</div>
      <Warn text={warn} />
      <div className="dr"><button onClick={onClose}>キャンセル</button><button onClick={save}>登録</button></div>
    </Modal>
  );
}
