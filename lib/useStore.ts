"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ext } from "./company";
import { State, USE_SEED, ensureMonth, initialState } from "./logic";
import { notify } from "./notify";
import { stable, toUnits, unitLabel } from "./sync";

const KEY = process.env.NEXT_PUBLIC_STORE_KEY || "nikkei-hyo-next-v1";   // この端末の控え（オフライン用）
const INTERVAL = Number(process.env.NEXT_PUBLIC_SYNC_INTERVAL) || 60000; // 他のユーザーの更新を確認する間隔(ms)
const DEBOUNCE = 700;                                                    // 入力が止まってから保存するまで(ms)

export type SyncStatus = "loading" | "syncing" | "saved" | "saving" | "local" | "error" | "locked";
type Remote = { revs: Record<string, number>; data: Record<string, unknown>; ext?: Ext };

const thisMonth = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; };
const addM = (ym: string, k: number) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
/**
 * サーバーから読む月の範囲：表示する月の13か月前から（昨年同日・前月の棚卸などに使う月まで）。
 * それより前の月は、その月を表示したときに読み足す（全部の月を毎回読まないので、データが増えても速い）
 */
const BACK = 13;

/**
 * 先読み：店舗の画面を開いたとき、ログインの確認と同時に日計表のデータを読み始める（確認が終わるのを待ってから読むより速い）。
 * useStore の最初の読み込みで、同じ URL の先読みがあればそれを使う（10秒より古いものは使わない）
 */
const pre = new Map<string, { at: number; p: Promise<Response> }>();
const firstUrl = (storeId: string) => `/api/stores/${storeId}/state?from=${addM(thisMonth(), -BACK)}`;
export function prefetchStore(storeId: string) {
  const u = firstUrl(storeId);
  if (pre.has(u)) return;
  const p = fetch(u, { cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json" } });
  p.catch(() => pre.delete(u));
  pre.set(u, { at: Date.now(), p });
}
const takePre = (u: string) => { const x = pre.get(u); pre.delete(u); return x && Date.now() - x.at < 10000 ? x.p : null; };

/**
 * 状態の保存：サーバー（Redis）に共有して保存する。サーバーが使えないときは、この端末のlocalStorageだけで動く。
 * - 設定と、1か月分ごとに保存し、版（rev）が合うときだけ書き込む（他の人の更新を黙って上書きしない）
 * - 一定時間ごと・画面に戻ったときに、他の人の更新を取り込む
 */
export function useStore(storeId?: string, role?: string) {
  // storeId があるときは、その店舗のデータをサーバーに共有して保存する。ないとき（単体の日計表）は、この端末だけに保存する
  // 端末の控えは役割ごとに分ける（同じ端末で店長が使ったあと、スタッフに給与の控えが見えないように）
  const cacheKey = storeId ? `${KEY}:${storeId}${role ? ":" + role : ""}` : KEY;
  const base = storeId ? `/api/stores/${storeId}/state` : "";
  const [S, setS] = useState<State>(initialState);
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [note, setNote] = useState("");
  const [ext, setExt] = useState<Ext | null>(null); // 会社設定と社員給与ページの社員（サーバーにつながっているときだけ）
  const flushRef = useRef<() => Promise<void>>(async () => {});
  const sRef = useRef(S);
  const ctx = useRef({
    mode: "local" as "local" | "server", revs: {} as Record<string, number>,
    saved: {} as Record<string, string>, busy: false, again: false, timer: 0 as unknown as ReturnType<typeof setTimeout>,
    retry: 0 as unknown as ReturnType<typeof setTimeout>, tries: 0,
    from: "", syncing: false, queue: [] as ((d: State) => void)[],
  });
  /** 読む月の範囲を付けた URL */
  const url = (revsOnly = false, from = ctx.current.from, to = "") => `${base}?from=${from}${to ? "&to=" + to : ""}${revsOnly ? "&revs=1" : ""}`;
  /** 保存に失敗したとき：少しずつ間をあけて自動で送り直す（5秒・10秒・20秒…最大60秒）。通信が戻ったときもすぐ送る */
  const scheduleRetry = () => {
    const c = ctx.current;
    clearTimeout(c.retry);
    const wait = Math.min(60000, 5000 * 2 ** Math.min(c.tries, 4));
    c.tries++;
    c.retry = setTimeout(() => void flushRef.current(), wait);
  };

  const api = useCallback((path: string, init?: RequestInit) => {
    return fetch(path, { ...init, cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json" } });
  }, []);

  const commit = (next: State) => { sRef.current = next; setS(next); };
  /**
   * 端末の控え。店舗のデータ（サーバーにつながる）は、タブを閉じると消える sessionStorage に、給与・時給・暗証を除いて置く
   * （共用の端末に個人の給与などを残さないため）。単体の日計表（サーバーなし）は、これまでどおり localStorage に置く
   */
  const box = (): Storage | null => { try { return storeId ? sessionStorage : localStorage; } catch { return null; } };
  const cacheLocal = (s: State) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const v = storeId ? { ...s, pw: "", staffs: s.staffs.map(({ sal: _s, alw: _a, alwM: _m, ...p }) => p), parts: s.parts.map(({ w: _w, wh: _h, ...p }) => p) } : s;
    try { box()?.setItem(cacheKey, JSON.stringify(v)); } catch { /* 保存できない環境では無視 */ }
  };

  /** 他のユーザーの更新を取り込む（こちらに未保存の変更がある単位は取り込まない） */
  const applyRemote = useCallback((j: Remote) => {
    const c = ctx.current;
    let next = sRef.current;
    const mine = toUnits(next);
    for (const u of Object.keys(j.data)) {
      if (c.revs[u] === j.revs[u]) continue;
      if (c.saved[u] !== undefined && mine[u] !== c.saved[u]) continue; // 未保存の変更あり
      const v = j.data[u] as Record<string, unknown>;
      if (u === "settings") next = { ...next, ...(v as object), data: next.data, month: next.month } as State;
      else next = { ...next, data: { ...next.data, [u.slice(6)]: v as never } };
      c.revs[u] = j.revs[u]; c.saved[u] = stable(v);
    }
    if (next !== sRef.current) { next = structuredClone(next); ensureMonth(next, next.month); commit(next); cacheLocal(next); }
  }, []);

  /** サーバーから読み込む。initial=true は起動時 */
  const pull = useCallback(async (initial: boolean): Promise<"ok" | "locked" | "local"> => {
    const c = ctx.current;
    let r: Response;
    try { const u = url(), hit = initial ? takePre(u) : null; r = hit ? await hit : await api(u); } catch { c.mode = "local"; setNote("サーバーに接続できません"); if (initial) setStatus("local"); return "local"; }
    if (r.status === 401) { setStatus("locked"); return "locked"; }
    if (!r.ok) {
      c.mode = "local";
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setNote(j.error === "no_access_code" ? "ACCESS_CODE が未設定です" : j.error === "not_configured" || r.status === 404 ? "データベースが未接続です" : "サーバーに接続できません");
      if (initial) setStatus("local");
      return "local";
    }
    const j = (await r.json()) as Remote;
    c.mode = "server"; setNote("");
    if (j.ext) setExt(j.ext);
    if (!initial) { applyRemote(j); return "ok"; }
    c.revs = { ...j.revs }; c.saved = {};
    if (j.data.settings) { // サーバーにデータがある：それを使う（対象月はこの端末の選択を引き継ぐ）
      const base = { ...initialState(), ...(j.data.settings as object), month: sRef.current.month } as State;
      base.data = {};
      Object.keys(j.data).forEach((u) => { if (u.startsWith("month:")) base.data[u.slice(6)] = j.data[u] as never; });
      const next = structuredClone(base);
      ensureMonth(next, next.month);
      Object.keys(j.data).forEach((u) => (c.saved[u] = stable(j.data[u])));
      // 表示する月がまだ保存されていない（空の月）ときは、空のままでは保存しない（入力したら保存する）
      const mu = "month:" + next.month;
      if (c.saved[mu] === undefined && j.revs[mu] === undefined) c.saved[mu] = stable(next.data[next.month]);
      // 前回の内容を先に出している間に入力した分は、サーバーの最新の内容の上にやり直して、保存する
      const q = c.queue; c.queue = []; c.syncing = false;
      if (q.length) { q.forEach((f) => f(next)); ensureMonth(next, next.month); }
      commit(next); cacheLocal(next);
      setStatus("saved");
      if (q.length) void flushRef.current();
    } else { // サーバーが空：この端末の内容を最初のデータとして保存する
      setStatus("saving");
      void flushRef.current();
    }
    return "ok";
  }, [api, applyRemote]);

  /** 変更のあった単位をサーバーに保存する */
  const flush = useCallback(async () => {
    const c = ctx.current;
    if (c.mode !== "server") return;
    if (c.busy) { c.again = true; return; }
    c.busy = true; setStatus("saving");
    try {
      do {
        c.again = false;
        const units = toUnits(sRef.current);
        for (const u of Object.keys(units)) {
          if (c.saved[u] === units[u]) continue;
          const r = await api(base, { method: "PUT", body: JSON.stringify({ unit: u, baseRev: c.revs[u] ?? 0, value: JSON.parse(units[u]) }) });
          if (r.status === 401) { setStatus("locked"); return; }
          if (r.status === 403) { c.saved[u] = units[u]; continue; } // 権限のない単位（スタッフの設定）は保存しない
          if (r.status === 409) { // 他のユーザーが先に更新していた：最新を取り込み、知らせる
            const j = (await r.json()) as { rev: number; value: unknown };
            if (j.value) {
              const v = j.value as Record<string, unknown>;
              let next = sRef.current;
              if (u === "settings") next = { ...next, ...(v as object), data: next.data, month: next.month } as State;
              else next = { ...next, data: { ...next.data, [u.slice(6)]: v as never } };
              next = structuredClone(next); ensureMonth(next, next.month); commit(next); cacheLocal(next);
              c.saved[u] = stable(v);
            }
            c.revs[u] = j.rev;
            notify(`他のユーザーが先に更新したため、「${unitLabel(u)}」を最新の内容に更新しました。必要なら、もう一度入力してください。`);
            continue;
          }
          if (!r.ok) { setStatus(r.status === 503 ? "local" : "error"); scheduleRetry(); return; }
          const j = (await r.json()) as { rev: number };
          c.revs[u] = j.rev; c.saved[u] = units[u];
        }
      } while (c.again);
      c.tries = 0; clearTimeout(c.retry);
      setStatus("saved");
    } catch { setStatus("error"); scheduleRetry(); } finally { c.busy = false; }
  }, [api]);

  flushRef.current = flush;
  /** サーバーにまだ送れていない変更があるか */
  const unsaved = () => { const c = ctx.current, u = toUnits(sRef.current); return Object.keys(u).some((k) => c.saved[k] !== u[k]); };

  const poll = useCallback(async () => {
    const c = ctx.current;
    if (c.mode !== "server" || c.busy || (typeof document !== "undefined" && document.hidden)) return;
    try {
      const r = await api(url(true));
      if (r.status === 401) { setStatus("locked"); return; }
      if (!r.ok) return;
      const { revs } = (await r.json()) as Remote;
      if (Object.keys(revs).some((u) => revs[u] !== c.revs[u])) await pull(false);
    } catch { /* 通信できないときは次回に */ }
  }, [api, pull]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (storeId) { try { localStorage.removeItem(cacheKey); } catch { /* 以前の版が localStorage に残した控えを消す */ } }
        const raw = box()?.getItem(cacheKey) ?? null;
        if (raw) {
          const saved = { ...initialState(), ...JSON.parse(raw) } as State;
          Object.keys(saved.data).forEach((k) => ensureMonth(saved, k));
          ensureMonth(saved, saved.month);
          commit(saved);
          // 前回の内容（この端末の控え）があれば、サーバーの読み込みを待たずに画面を出す
          if (storeId) { ctx.current.syncing = true; setStatus("syncing"); }
        } else if (!USE_SEED) {
          const n = { ...sRef.current, month: thisMonth() };
          ensureMonth(n, n.month);
          commit(n);
        }
      } catch { /* 読み込めなければ初期データのまま */ }
      if (!alive) return;
      if (!storeId) { ctx.current.mode = "local"; setStatus("local"); return; } // 単体の日計表：サーバーには接続しない
      { const m = sRef.current.month || thisMonth(); ctx.current.from = addM(m < thisMonth() ? m : thisMonth(), -BACK); }
      const res = await pull(true);
      if (res !== "ok") { ctx.current.syncing = false; ctx.current.queue = []; }
      if (res === "local" && alive) { setStatus("local"); }
    })();
    const tick = () => void poll();
    const timer = setInterval(tick, INTERVAL);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    /** 通信が戻ったら、まだ送れていない変更をすぐ送る */
    const online = () => { const c = ctx.current; if (c.mode === "server" && unsaved()) { c.tries = 0; void flushRef.current(); } };
    /** まだ送れていない変更があるのにページを閉じようとしたら、確認を出す */
    const leave = (e: BeforeUnloadEvent) => { if (ctx.current.mode === "server" && unsaved()) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("online", online);
    window.addEventListener("beforeunload", leave);
    return () => { alive = false; clearInterval(timer); clearTimeout(ctx.current.retry); document.removeEventListener("visibilitychange", tick); window.removeEventListener("focus", tick); window.removeEventListener("online", online); window.removeEventListener("beforeunload", leave); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 読んでいない古い月を表示したとき：その月の13か月前までを読み足す。
   * 読み終わるまでの空の月は保存しない（読み足した内容で置きかえる）
   */
  const loadOlder = useCallback(async (month: string) => {
    const c = ctx.current, need = addM(month, -BACK);
    if (c.mode !== "server" || !c.from || need >= c.from) return;
    const to = addM(c.from, -1);
    try {
      const r = await api(url(false, need, to));
      if (!r.ok) return;
      const j = (await r.json()) as Remote;
      c.from = need;
      // 読み足した月の「その月だけの手当」を、今の社員の情報に足す（基本給などは今の内容のまま）
      if (j.ext) setExt((x) => x && { ...x, employees: x.employees.map((e) => { const o = j.ext!.employees.find((q) => q.id === e.id)?.allowM; return o ? { ...e, allowM: { ...o, ...(e.allowM ?? {}) } } : e; }) });
      applyRemote({ revs: j.revs, data: Object.fromEntries(Object.entries(j.data).filter(([u]) => u.startsWith("month:"))) });
    } catch { /* 読めなければ、そのまま（入力すれば保存される） */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, applyRemote]);

  const update = useCallback((fn: (d: State) => void) => {
    const c = ctx.current;
    const before = sRef.current.month;
    const next = structuredClone(sRef.current);
    fn(next);
    ensureMonth(next, next.month);
    if (c.syncing) c.queue.push(fn); // 前回の内容を出している間の入力：最新を読んだあとにやり直す
    if (c.mode === "server" && next.month !== before && c.from && next.month < c.from) {
      // まだ読んでいない古い月：空の月を保存しないようにして、読み足す
      const mu = "month:" + next.month;
      if (c.revs[mu] === undefined && c.saved[mu] === undefined) c.saved[mu] = stable(next.data[next.month]);
      void loadOlder(next.month);
    } else if (c.mode === "server" && next.month !== before && addM(next.month, -BACK) < c.from) void loadOlder(next.month);
    commit(next);
    cacheLocal(next);
    if (c.mode === "server") { setStatus("saving"); clearTimeout(c.timer); c.timer = setTimeout(() => void flush(), DEBOUNCE); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush, loadOlder]);

  /**
   * 今の内容をすぐサーバーに送る（営業実績入力の「一時保存」）。
   * 送れたら true。通信できないときは false（この端末に残し、通信が戻ると自動で送る）
   */
  const saveNow = useCallback(async () => {
    const c = ctx.current;
    if (c.mode !== "server") return true;
    clearTimeout(c.timer);
    await flush();
    while (c.busy) await new Promise((r) => setTimeout(r, 80)); // 先に始まった保存が終わるまで待つ
    if (unsaved()) await flush();
    return !unsaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush]);

  return { S, update, status, note, ext, saveNow };
}
