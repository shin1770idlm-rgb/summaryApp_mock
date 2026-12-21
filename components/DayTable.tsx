import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CATS, Calc, DOW, PM_CATS, State, ach, breakTotal, hn, parseBreaks, pct, targetsOf, yen } from "@/lib/logic";
import NumInput from "./NumInput";
import { FitText, VendorName } from "./VendorName";

type Row = {
  sp?: boolean;                 // 空白の区切り行
  label?: ReactNode | null;     // 左の結合セル（nullなら出さない）
  rs?: number;                  // 結合する行数
  vt?: boolean;                 // 縦書きにする
  l2?: ReactNode | null;        // 取引先名・氏名などの列（null なら出さない＝上のセルが結合している）
  rs2?: number;                 // l2 を結合する行数
  l3?: ReactNode;               // l2 の右の小さい列（「勤務時間」「休憩時間」など、行の名前）
  g?: boolean;                  // 上に区切り線
  bk?: "top" | "mid" | "bot" | "one"; // 分類ごとの枠（上端・途中・下端・1行だけ）
  cell?: (r: any) => ReactNode; // eslint-disable-line @typescript-eslint/no-explicit-any
  tot?: ReactNode;              // 一番右（月合計）の列
};

type Props = {
  S: State; c: Calc; showPay: boolean; hideLabor?: boolean;
  setVal: (day: number, key: string, value: string) => void;
  setVals?: (day: number, kv: Record<string, string>) => void; // 1つの入力で複数の欄を変える（1日合計の入力：前半に入れて後半を空にする）
  setClosed: (day: number, closed: boolean) => void;
  onVendor: (cat: string, id: number | null) => void;
  onPerson: (kind: "st" | "pt", id: number | null) => void;
  onBreak: (kind: "st" | "pt", id: number, day: number) => void;
  moveVendor: (cat: string, id: number, dir: -1 | 1) => void;
  movePerson: (kind: "st" | "pt", id: number, dir: -1 | 1) => void;
  onShift?: (day: number) => void; // その日のシフトを勤務時間に反映する
  shiftDays?: Set<number>;         // シフトが入っている日
};

/** 縦書き風に、1文字ずつ縦に積む（フォントに依存せず、どの環境でも同じ見た目になる）。括弧は縦書き用の字形にする */
const VCH: Record<string, string> = { "（": "︵", "）": "︶", "(": "︵", ")": "︶" };
const vtext = (s: string) => <span className="vchars" role="img" aria-label={s}>{[...s].map((ch, i) => <span key={i}>{VCH[ch] ?? ch}</span>)}</span>;

// 列の幅(px)。固定して、1日〜8日が横スクロールなしで入るようにする
const COL_L1 = 24, COL_L2A = 78, COL_L2B = 46, COL_L2 = COL_L2A + COL_L2B, COL_DAY = 110, COL_TOT = 84;

const wk = (w: number) => (w === 0 ? "sun" : w === 6 ? "sat" : "");
const okp = (v: number) => (Number.isFinite(v) ? <span className={v >= 1 ? "ok" : "ng"}>{pct(v)}</span> : "–");

/** スマートフォンなど幅の狭い画面か（1日ずつの表示を最初から使う） */
const narrow = () => { try { return window.matchMedia("(max-width: 700px)").matches; } catch { return false; } };

export default function DayTable({ S, c, showPay, hideLabor, setVal, setVals, setClosed, onVendor, onPerson, onBreak, moveVendor, movePerson, onShift, shiftDays }: Props) {
  const t = c.t, mo = +S.month.split("-")[1], month = S.data[S.month];
  /**
   * 1日ずつの表示（スマートフォン向け）。null なら全日を横に並べる。
   * 1日ずつのときは、選んだ日の列だけを画面の幅いっぱいに出し、表の中の縦スクロールもなくす（入力中に画面が動かないように）
   */
  const [one, setOne] = useState<number | null>(null);
  const days = c.rows.map((r) => r.d);
  const last = days[days.length - 1] ?? 1;
  const today = () => { const n = new Date(); const ym = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; return ym === S.month ? n.getDate() : 1; };
  useEffect(() => { if (narrow()) setOne(today()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // iPhone・iPad で入力欄を押したときの自動の拡大は、全画面で止めている（components/ViewportFix.tsx）
  useEffect(() => { setOne((d) => (d == null ? d : Math.min(Math.max(d, 1), last))); }, [last]);
  const shown = one == null ? c.rows : c.rows.filter((r) => r.d === one);
  /** 今日（表示中の月が今月のときだけ）。今日の列を薄く色付けし、開いたときに今日の列までスクロールする */
  const todayD = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}` === S.month ? n.getDate() : 0; })();
  const tdc = (r: { d: number; w: number }) => [wk(r.w), r.d === todayD ? "today" : ""].filter(Boolean).join(" ") || undefined;
  const goDay = (d: number) => setOne(Math.min(Math.max(d, 1), last));
  const x = (r: any, k: string) => +r.a[k] || 0; // eslint-disable-line @typescript-eslint/no-explicit-any
  const sumKey = (k: string) => c.rows.reduce((s, r) => s + (+r.a[k] || 0), 0);

  /**
   * いつもと比べて極端な値か：同じ月のほかの日（0より大きい値が3日以上あるとき）の中央値と比べ、4倍より大きいか、4分の1より小さいとき。
   * 桁の打ち間違いなどに気づけるように、欄を黄色にして目安を出す（入力は止めない）
   */
  const medians = new Map<string, number | null>();
  const median = (k: string) => {
    if (medians.has(k)) return medians.get(k)!;
    const v = c.rows.map((r) => +r.a[k] || 0).filter((n) => n > 0).sort((a, b) => a - b);
    const m = v.length >= 3 ? v[Math.floor(v.length / 2)] : null;
    medians.set(k, m);
    return m;
  };
  const oddWarn = (k: string, v: unknown): string | undefined => {
    if (/^[sp]\d+(st|en)$/.test(k)) return undefined;
    const n = Number(v), m = median(k);
    if (!m || !Number.isFinite(n) || n <= 0) return undefined;
    if (n > m * 4) return `いつもより大きい値です（この月の目安 ${yen(m)}）。桁を確かめてください。`;
    if (n < m / 4) return `いつもより小さい値です（この月の目安 ${yen(m)}）。桁を確かめてください。`;
    return undefined;
  };
  const inp = (r: any, k: string, cls?: string) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <NumInput className={cls} mode={/^[sp]\d+(st|en)$/.test(k) ? "time" : "sum"} value={r.a[k] as number | string | undefined} onChange={(v) => setVal(r.d, k, v)} warn={oddWarn(k, r.a[k])} />
  );
  /** 前半・後半を横に並べた入力欄（pays があれば、その下に給与を出す） */
  const pair = (r: any, k1: string, k2: string, _step?: string, pays?: [number, number]) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <>{([[k1, "前半"], [k2, "後半"]] as const).map(([k, cap], i) => (
      <span key={k} className="hp"><i>{cap}</i>{inp(r, k, "h")}{pays && <b className="pay">{yen(pays[i])}円</b>}</span>
    ))}</>
  );
  /** 前半・後半の入力欄だけ（見出しは別の行に出す）。pays があれば、その下に給与を出す */
  const bare = (r: any, k1: string, k2: string, pays?: [number, number]) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <>{[k1, k2].map((k, i) => <span key={k} className="hp">{inp(r, k, "h")}{pays && <b className="pay">{yen(pays[i])}円</b>}</span>)}</>
  );
  const capCells = (a = "前半", b = "後半") => () => <><span className="hp cap">{a}</span><span className="hp cap">{b}</span></>;
  /** 昨年同日（保存済みの昨年データ）を、前半・後半の数値だけで表示する */
  const lyPair = (r: any, k1: string, k2: string) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <>{([[k1, "前半"], [k2, "後半"]] as const).map(([k, cap]) => (
      <span key={k} className="hp"><i>{cap}</i><b className="u">{r.hasLy ? yen(r[k]) : "–"}</b></span>
    ))}</>
  );
  const lyTot = (k1: string, k2: string) => (c.hasLy ? `${yen(t[k1])} / ${yen(t[k2])}` : "–");
  const mv = (on: (d: -1 | 1) => void) => (
    <span className="mvs"><button className="mv" title="上へ" onClick={() => on(-1)}>▲</button><button className="mv" title="下へ" onClick={() => on(1)}>▼</button></span>
  );
  const C = (label: string, cell: (r: any) => ReactNode, tot: ReactNode, g?: boolean): Row => ({ label, cell, tot, g }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const H = (label: string, k1: string, k2: string): Row => ({ label, cell: (r) => pair(r, k1, k2), tot: `${yen(t[k1])} / ${yen(t[k2])}` });
  const I = (label: string, k: string): Row => ({ label, cell: (r) => inp(r, k), tot: yen(t[k]) });
  /**
   * 売上の入力タイプ（本部の「全店舗設定」で店舗ごとに選ぶ）。day＝1日合計で入力（来客・現計・信計を前半・後半に分けない）、half＝前半・後半に分けて入力。
   * 1日合計のときは前半の欄（g1・x1）に1日の金額を入れる。前半・後半で入力した日は、2つを足した金額を出し、直すと前半の欄に入れて後半を空にする
   */
  const dayMode = S.salesInput === "day";
  const dayIn = (r: any, k1: string, k2: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const hasB = r.a[k2] !== undefined && r.a[k2] !== "" && x(r, k2) !== 0;
    return <NumInput mode="sum" value={hasB ? x(r, k1) + x(r, k2) : (r.a[k1] as number | string | undefined)}
      onChange={(v) => (setVals ? setVals(r.d, hasB ? { [k1]: v, [k2]: "" } : { [k1]: v }) : setVal(r.d, k1, v))} />;
  };
  const D1 = (label: string, k1: string, k2: string): Row => ({ label, cell: (r) => dayIn(r, k1, k2), tot: yen(t[k1] + t[k2]) });

  /** 枠で囲むための印を付ける */
  const boxed = (rows: Row[]): Row[] => rows.map((r, i) => ({ ...r, bk: rows.length === 1 ? "one" : i === 0 ? "top" : i === rows.length - 1 ? "bot" : "mid" }));

  /** 取引先ごとに行を持つ経費ブロック（左の結合セルに項目名と＋ボタン） */
  const block = (cat: string): Row[] => {
    const vv = month?.vends[cat] ?? [];
    const withPm = PM_CATS.includes(cat);
    const out: Row[] = [
      ...vv.map((v): Row => {
        const tag = [withPm ? v.pm : "", v.cls].filter(Boolean).join("・"); // 支払い方法・分類は詳細情報表示のときだけ
        return {
          label: null,
          l2: <VendorName name={v.n} sub={showPay && tag ? <div className="pm">（{tag}）</div> : null}
            onEdit={() => onVendor(cat, v.id)} onMove={(d) => moveVendor(cat, v.id, d)} />,
          cell: (r) => inp(r, cat + "_" + v.id), tot: yen(sumKey(cat + "_" + v.id)),
        };
      }),
      { label: null, l2: "合計", cell: (r) => yen(r[cat]), tot: yen(t[cat]) },
    ];
    out[0] = { ...out[0], label: <>{vtext(CATS[cat])}<button className="pl" title="取引先を追加" onClick={() => onVendor(cat, null)}>＋</button></>, vt: true, rs: out.length, g: true };
    return boxed(out);
  };

  /**
   * 前日と同じ勤務にする：前日の社員・アルバイトの開始・終了時間と休憩を、この日のまだ入力していない人にだけ写す（入力済みの人はそのまま）
   */
  const copyKeys = (r: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const prev = c.rows.find((x) => x.d === r.d - 1);
    if (!prev) return null;
    const kv: Record<string, string> = {};
    ([["s", S.staffs], ["p", S.parts]] as const).forEach(([pre, L]) => L.forEach((m) => {
      const sk = pre + m.id + "st", ek = pre + m.id + "en", bk = pre + m.id + "br";
      const has = (a: any, k: string) => a[k] !== undefined && a[k] !== ""; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (has(r.a, sk) || has(r.a, ek) || !has(prev.a, sk) || !has(prev.a, ek)) return;
      kv[sk] = String(prev.a[sk]); kv[ek] = String(prev.a[ek]);
      if (has(prev.a, bk) && !has(r.a, bk)) kv[bk] = String(prev.a[bk]);
    }));
    return kv;
  };
  const copyBtn = (r: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!setVals || r.d === 1) return null;
    const kv = copyKeys(r), n = kv ? Object.keys(kv).filter((k) => k.endsWith("st")).length : 0;
    return <button className="shbtn cpbtn" disabled={!n} title={n ? `${mo}/${r.d - 1} の勤務時間（開始・終了・休憩）を、この日にまだ入力していない ${n}人 に写します` : "写せる勤務がありません（前日が未入力か、この日は入力済み）"}
      onClick={() => kv && setVals(r.d, kv)}>前日と同じ勤務{n ? `（${n}人）` : ""}</button>;
  };

  /** 社員勤怠・アルバイト勤怠ブロック（給与・時給・人件費の金額は「詳細情報表示」を押したときだけ出す） */
  const labor = (kind: "st" | "pt"): Row[] => {
    const L = kind === "st" ? S.staffs : S.parts, pre = kind === "st" ? "s" : "p";
    const key = kind === "st" ? "staff" : "ab", hk = kind === "st" ? "staffH" : "partH", hr = kind === "st" ? "staffR" : "partR", nm = kind === "st" ? "社員人件費" : "アルバイト人件費";
    const out: Row[] = [
      // 社員勤怠の一番上：その日のシフトを、社員・アルバイト全員の勤務時間にそのまま反映するボタン
      kind === "st" && onShift
        ? { label: null, l2: "氏名", cell: (r) => {
            const has = !!shiftDays?.has(r.d);
            return <button className="shbtn" disabled={!has} title={has ? `${mo}/${r.d} のシフトを、社員・アルバイトの開始・終了時間に反映します` : "この日のシフトはありません"} onClick={() => onShift(r.d)}>シフト反映</button>;
          }, tot: "" }
        : { label: null, l2: "氏名", cell: (r) => (kind === "pt" ? copyBtn(r) : ""), tot: "" }, // アルバイト勤怠の一番上：前日と同じ勤務（社員・アルバイト全員）
      ...L.flatMap((m): Row[] => {
        const q = (kind === "st" ? c.st[m.id] : c.pt[m.id]) as { h: number; cost: number; rest: number; ot?: number; d?: number };
        const sk = pre + m.id + "st", ek = pre + m.id + "en", bkKey = pre + m.id + "br";
        // 氏名のセルを3行ぶん結合し、その右に「開始・終了の見出し」「勤務時間」「休憩時間」の3行を並べる
        const name = <VendorName stacked name={m.n} editTitle="編集（パスワードが必要です）" onEdit={() => onPerson(kind, m.id)} onMove={(d) => movePerson(kind, m.id, d)}
          sub={<>
            {m.missing && <div className="warn" title="社員給与ページから削除された社員です。✎ から別の社員を選ぶか、削除してください。">社員給与ページに未登録</div>}
            {showPay && <div className="pay">{kind === "st" ? `給与 ${yen(m.sal || 0)}円` : `時給 ${yen(m.w || 0)}円`}</div>}
          </>} />;
        return [
          { label: null, l2: name, rs2: 3, l3: "", cell: capCells("開始時間", "終了時間"), tot: "" },
          {
            label: null, l2: null, l3: "勤務時間",
            // 開始時刻と終了時刻を入力する（例：15 と 24）。22時までを前半、22時以降を後半として自動で分ける
            cell: (r) => kind === "st"
              ? <>{bare(r, sk, ek)}{showPay && <div className="pay">{yen(r.sc[m.id] || 0)}円</div>}</>
              : <>{bare(r, sk, ek)}{showPay && <><div className="pay">前半 {yen(r.pcs[m.id]?.f || 0)}円</div><div className="pay">後半 {yen(r.pcs[m.id]?.b || 0)}円</div></>}</>,
            tot: <>
              <div>勤務時間 {hn(q.h)}h</div>
              {kind === "st" && <><div>残業時間 {hn(q.ot ?? 0)}h</div><div>出勤日数 {q.d ?? 0}日</div></>}
              {showPay && <div className="pay">給与 {yen(q.cost)}円</div>}
            </>,
          },
          {
            // 休憩時間：＋ボタンでダイアログを開き、休憩開始〜休憩終了を入力する。登録すると、＋の隣にその日の合計が出る
            label: null, l2: null, l3: "休憩時間",
            cell: (r) => {
              const tot = breakTotal(parseBreaks(r.a[bkKey]));
              return <div className="brk"><button className="pl" title="休憩時間を入力" onClick={() => onBreak(kind, m.id, r.d)}>＋</button>{tot > 0 && <span className="brk-t">{hn(tot)}h</span>}</div>;
            },
            tot: <div>休憩時間 {hn(q.rest)}h</div>,
          },
        ];
      }),
      ...(showPay ? [{ label: null, l2: nm, cell: (r: any) => yen(r[key]), tot: yen(t[key]) } as Row] : []), // eslint-disable-line @typescript-eslint/no-explicit-any
      // その日の全員の、前半（22時まで）と後半（22時以降）の合計勤務時間
      {
        label: null, l2: <div className="vn-txt"><FitText text={(kind === "st" ? "社員" : "アルバイト") + " 前半・後半の合計"} max={10} min={7} /></div>,
        cell: (r) => <>
          <span className="hp"><i>前半</i><b className="u">{hn(r[hk + "f"])}h</b></span>
          <span className="hp"><i>後半</i><b className="u">{hn(r[hk + "b"])}h</b></span>
        </>,
        tot: `前半 ${hn(t[hk + "f"])}h / 後半 ${hn(t[hk + "b"])}h`,
      },
      // その日の全員の合計勤務時間（人件費率の行の上）
      // 合計勤務時間は、勤務中の休憩を除いた時間。その下に、休憩の合計を出す
      { label: null, l2: (kind === "st" ? "社員" : "アルバイト") + "合計勤務時間", cell: (r) => `${hn(r[hk])}h`, tot: `${hn(t[hk])}h` },
      { label: null, l2: (kind === "st" ? "社員" : "アルバイト") + "合計休憩時間", cell: (r) => `${hn(r[hr])}h`, tot: `${hn(t[hr])}h` },
      { label: null, l2: nm + "率", cell: (r) => pct(r.as ? r[key] / r.as : NaN), tot: pct(t.as ? t[key] / t.as : NaN) },
    ];
    out[0] = { ...out[0], label: <>{vtext(kind === "st" ? "社員勤怠" : "アルバイト勤怠")}<button className="pl" title="追加" onClick={() => onPerson(kind, null)}>＋</button></>, vt: true, rs: out.length, g: true };
    return boxed(out);
  };

  /** 客単価：目標（客単価目標・税抜）以上なら緑、下回れば赤 */
  const uT = targetsOf(S).unitT;
  const uc = (v: number) => (Number.isFinite(v) ? (v >= uT ? "ok" : "ng") : "");
  const uval = (v: number) => <span className={uc(v)}>{yen(v)}</span>;
  const unit = (r: any, a: string, b: string, cc: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const v = x(r, cc) ? ((x(r, a) + x(r, b)) * c.tx) / x(r, cc) : NaN;
    return <span className="hp"><i>{cc === "c1" ? "前半" : "後半"}</i><b className="u">{uval(v)}</b></span>;
  };
  /** 率を目標と比べ、超えたら赤、以内なら緑 */
  /** 粗利益：マイナスなら赤 */
  const gross = (v: number) => <span className={v < 0 ? "ng" : undefined}>{yen(v)}</span>;
  const rate = (v: number, has: boolean, tg: number) => (Number.isFinite(v) && has ? <span className={v * 100 <= tg ? "ok" : "ng"}>{pct(v)}</span> : pct(v));
  const lyHalf = (label: string, k1: string, k2: string): Row => ({ label, cell: (r) => lyPair(r, k1, k2), tot: lyTot(k1, k2) });
  const lyTotal = (label: string, f: (r: any) => number, tot: number): Row => ({ label, cell: (r) => (r.hasLy ? yen(f(r)) : "–"), tot: c.hasLy ? yen(tot) : "–" }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const lyUnit = (r: any, a: string, b: string, cap: string) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <span key={cap} className="hp"><i>{cap}</i><b className="u">{r.hasLy && r[b] ? yen(r[a] / r[b]) : "–"}</b></span>
  );
  const half = (r: any, a: string, b: string, cap: string) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <span key={cap} className="hp"><i>{cap}</i><b className="u">{yen(x(r, a) + x(r, b))}</b></span>
  );

  /**
   * 実績売上（税込）。税抜＋消費税額 が 現計＋信計＋外売り と違うときは「≠」と差額を付けて知らせる
   * （以前のデータで8%・10%の内訳を入れた日は、内訳の合計と 現計＋信計＋外売り の差）
   */
  const diffMark = (diff: number) => <small className="tdiff">≠{diff > 0 ? "+" : "−"}{yen(Math.abs(diff))}</small>;
  const incCell = (r: any) => (Math.abs(r.tdiff) >= 1 // eslint-disable-line @typescript-eslint/no-explicit-any
    ? <span className="ng" title={r.hasE
      ? `実績売上(税抜)＋消費税額（${yen(r.inc)}円）が、現計＋信計＋外売り（${yen(r.sum)}円）と ${yen(Math.abs(r.tdiff))}円 違います`
      : `内訳8%と内訳10%の合計（${yen(r.sum + r.tdiff)}円）が、現計＋信計＋外売り（${yen(r.sum)}円）と ${yen(Math.abs(r.tdiff))}円 違います`}>{yen(r.inc)}{diffMark(r.tdiff)}</span>
    : <>{yen(r.inc)}</>);
  /** 実績売上（税抜）の入力欄。未入力の日は、現計＋信計＋外売り から計算した税抜（今の計算に使っている金額）を薄く出す */
  const exIn = (r: any) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <NumInput mode="sum" value={r.a.ex as number | string | undefined} placeholder={!r.hasE && r.as ? yen(r.as) : undefined} onChange={(v) => setVal(r.d, "ex", v)} />
  );
  const sp: Row = { sp: true };
  const joined = (cats: string[]): Row[] => cats.flatMap((cat, i) => (i ? [sp, ...block(cat)] : block(cat)));
  const tu1 = t.c1 ? ((t.g1 + t.x1) * c.tx) / t.c1 : NaN, tu2 = t.c2 ? ((t.g2 + t.x2) * c.tx) / t.c2 : NaN;

  const rows: Row[] = [
    C("目標来客", (r) => (r.cl ? "休" : yen(r.tC)), yen(t.tC), true),
    // 来客も売上の入力タイプに合わせる：1日合計のときは1日の来客数を1つの欄で入力する（前半の欄に入れる）
    dayMode ? D1("来客", "c1", "c2") : { label: "来客", cell: (r) => pair(r, "c1", "c2"), tot: `${yen(t.c1)} / ${yen(t.c2)}` },
    C("実績来客", (r) => yen(r.ac), yen(t.ac)),
    C("来客達成率", (r) => okp(ach(r.ac, r.tC)), okp(ach(t.ac, t.doneC))),
    ...(dayMode ? [] : [lyHalf("昨年来客", "lyc1", "lyc2")]),
    lyTotal("昨年来客計", (r) => r.lyc, t.lyc),
    C("昨年来客対比", (r) => okp(ach(r.ac, r.lyc)), okp(ach(t.ac, t.doneLyc))),
    C("目標売上(税抜)", (r) => (r.cl ? "休" : yen(r.tS)), yen(t.tS), true),
    ...(dayMode
      ? [D1("現計(税込)", "g1", "g2"), D1("信計(税込)", "x1", "x2")]
      : [H("現計(税込)", "g1", "g2"), H("信計(税込)", "x1", "x2"),
        { label: "売上計(税込)", cell: (r: any) => <>{half(r, "g1", "x1", "前半")}{half(r, "g2", "x2", "後半")}</>, tot: `${yen(t.g1 + t.x1)} / ${yen(t.g2 + t.x2)}` } as Row]), // eslint-disable-line @typescript-eslint/no-explicit-any
    sp, // 外売りの上下は空白の行で区切る
    { ...I("外売り(税込)", "o"), g: true },
    sp,
    { ...I("消費税額", "ct"), g: true },
    { label: "実績売上(税抜)", cell: exIn, tot: yen(t.as) },
    C("実績売上(税込)", incCell, Math.abs(t.tdiff) >= 1
      ? <span className="ng" title="実績売上(税込) と 現計＋信計＋外売り の差の合計">{yen(t.inc)}{diffMark(t.tdiff)}</span> : yen(t.inc)),
    C("売上達成率", (r) => okp(ach(r.as, r.tS)), okp(ach(t.as, t.doneS))),
    ...(dayMode ? [] : [lyHalf("昨年売上(税抜)", "ly1", "ly2")]), // 1日合計の入力では、売上を前半・後半に分けた行は出さない
    lyTotal("昨年売上計", (r) => r.ly, t.ly),
    C("昨年売上対比", (r) => okp(ach(r.as, r.ly)), okp(ach(t.as, t.doneLy))),
    C("客単価(税抜)", (r) => uval(r.ac && r.as ? r.as / r.ac : NaN), uval(t.ac ? t.as / t.ac : NaN), true),
    ...(dayMode ? [] : [
      C("詳細客単価", (r) => <>{unit(r, "g1", "x1", "c1")}{unit(r, "g2", "x2", "c2")}</>, <>{uval(tu1)} / {uval(tu2)}</>),
      { label: "昨年客単価", cell: (r) => <>{lyUnit(r, "ly1", "lyc1", "前半")}{lyUnit(r, "ly2", "lyc2", "後半")}</>,
        tot: c.hasLy ? `${yen(t.lyc1 ? t.ly1 / t.lyc1 : NaN)} / ${yen(t.lyc2 ? t.ly2 / t.lyc2 : NaN)}` : "–" } as Row,
    ]),
    lyTotal("昨年客単価計", (r) => (r.lyc ? r.ly / r.lyc : NaN), t.lyc ? t.ly / t.lyc : NaN),
    sp,
    C("飲食原価", (r) => yen(r.food), yen(t.food), true), // 食材＋飲料（現金・掛け払い）
    // 人件費：社員＋アルバイト。FL：(飲食原価＋人件費) ÷ 実績売上(税抜)（目標は 飲食原価率目標＋人件費率目標）。
    // 粗利益（人件費含む）：実績売上(税抜) − 飲食原価 − 人件費（マイナスは赤）。どれもスタッフには出さない
    ...(hideLabor ? [] : [
      C("人件費", (r) => yen(r.staff + r.ab), yen(t.staff + t.ab)),
      C("FL", (r) => rate(r.as ? (r.food + r.staff + r.ab) / r.as : NaN, r.as > 0, S.foodT + S.laborT), rate(t.as ? (t.food + t.staff + t.ab) / t.as : NaN, t.as > 0, S.foodT + S.laborT)),
      C("粗利益（人件費含む）", (r) => gross(r.as - r.food - r.staff - r.ab), gross(t.as - t.food - t.staff - t.ab)),
    ]),
    sp,
    C("現金経費計", (r) => yen(r.out), yen(t.out), true),
    C("現金売上(税込)", (r) => yen(r.cash), yen(t.cash)),
    C("送金金額", (r) => yen(r.remit), yen(t.remit)),
    sp,
    ...joined(["cf", "cd", "cs", "ch", "co"]),
    sp,
    ...joined(["rf", "rd", "ro"]),
    sp,
    C("飲食原価", (r) => yen(r.food), yen(t.food), true),
    C("当日飲食原価率", (r) => rate(r.as ? r.food / r.as : NaN, r.as > 0, S.foodT), rate(t.as ? t.food / t.as : NaN, t.as > 0, S.foodT)),
    sp,
    ...labor("st"),
    sp,
    ...labor("pt"),
    ...(showPay ? [C("人件費計", (r) => yen(r.staff + r.ab), yen(t.staff + t.ab), true)] : []),
    ...(hideLabor ? [] : [C("人件費率", (r) => rate(r.as ? (r.staff + r.ab) / r.as : NaN, r.as > 0, S.laborT), rate(t.as ? (t.staff + t.ab) / t.as : NaN, t.as > 0, S.laborT), !showPay)]),
  ];

  const head = (label: string, cell: (r: any) => ReactNode, isDate = true, cls?: string) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <tr className={cls}><th colSpan={3} className={isDate ? "dh" : undefined}>{label}</th>
      {shown.map((r) => <th key={r.d} className={(isDate ? "dh " : "") + (tdc(r) ?? "")}>{cell(r)}</th>)}
      {one == null && <th className="tot">{label === "日付" ? "月合計" : ""}</th>}</tr>
  );

  // 表の上にも横スクロールバーを出す（下のバーと同期）
  const topRef = useRef<HTMLDivElement>(null);
  const botRef = useRef<HTMLDivElement>(null);
  const tblRef = useRef<HTMLTableElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = tblRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.scrollWidth));
    ro.observe(el);
    setW(el.scrollWidth);
    return () => ro.disconnect();
  }, [one]);
  /**
   * Enter で、同じ日の次の入力欄（下の行）へ移る。Shift+Enter で前の入力欄へ。
   * 日本語入力の変換を確定する Enter では動かない
   */
  // 開いたとき（全日表示）に、今日の列が見えるところまで横にスクロールする
  useEffect(() => {
    if (one != null || !todayD) return;
    const box = botRef.current, th = tblRef.current?.querySelector<HTMLElement>("th.today");
    if (!box || !th) return;
    const left = th.offsetLeft - (COL_L1 + COL_L2) - COL_DAY; // 左の固定列のぶんと、前日を1日ぶん見せる
    box.scrollLeft = Math.max(0, left);
  }, [one, todayD, S.month]);
  // 「今日の列へ」（TodayPanel）：その日の列を見せて、最初の入力欄を選ぶ
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<number>).detail;
      if (one != null) setOne(d);
      requestAnimationFrame(() => {
        const box = botRef.current, tbl = tblRef.current;
        const th = tbl?.querySelector<HTMLElement>(`td[data-d="${d}"]`);
        if (one == null && box && th) box.scrollLeft = Math.max(0, th.offsetLeft - (COL_L1 + COL_L2) - COL_DAY);
        tbl?.closest("section")?.scrollIntoView({ behavior: "smooth", block: "start" });
        const first = tbl?.querySelector<HTMLInputElement>(`td[data-d="${d}"] input[type=text]`);
        setTimeout(() => first?.focus({ preventScroll: true }), 350);
      });
    };
    window.addEventListener("dt-jump", on);
    return () => window.removeEventListener("dt-jump", on);
  }, [one]);
  /** Ctrl（Mac は ⌘）＋ ← → で、同じ行の前の日・次の日の欄へ移る */
  const onSide = (e: KeyboardEvent<HTMLTableElement>, el: HTMLElement) => {
    const td = el.closest("td[data-d]") as HTMLElement | null, tbl = tblRef.current;
    if (!td || !tbl) return false;
    const sel = "input:not([type=checkbox]), select";
    const mine = Array.from(td.querySelectorAll<HTMLElement>(sel)).indexOf(el);
    const d = +td.dataset.d! + (e.key === "ArrowRight" ? 1 : -1);
    const tr = td.parentElement, ntd = tr?.querySelector<HTMLElement>(`td[data-d="${d}"]`);
    const next = ntd ? Array.from(ntd.querySelectorAll<HTMLElement>(sel))[Math.max(0, mine)] : null;
    if (!next) return false;
    e.preventDefault();
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  };
  const onEnter = (e: KeyboardEvent<HTMLTableElement>) => {
    if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && ((e.nativeEvent as globalThis.KeyboardEvent).ctrlKey || (e.nativeEvent as globalThis.KeyboardEvent).metaKey) && one == null) { onSide(e, e.target as HTMLElement); return; }
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
    const el = e.target as HTMLElement;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    const td = el.closest("td[data-d]") as HTMLElement | null, tbl = tblRef.current;
    if (!td || !tbl) return;
    const list = Array.from(tbl.querySelectorAll<HTMLElement>(`td[data-d="${td.dataset.d}"] input, td[data-d="${td.dataset.d}"] select`))
      .filter((x) => !(x as HTMLInputElement).disabled && !(x as HTMLInputElement).readOnly && (x as HTMLInputElement).type !== "checkbox" && x.offsetParent !== null);
    const i = list.indexOf(el), next = list[i + (e.shiftKey ? -1 : 1)];
    e.preventDefault();
    if (!next) { el.blur(); return; }
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const sync = (from: "top" | "bot") => () => {
    const a = from === "top" ? topRef.current : botRef.current, b = from === "top" ? botRef.current : topRef.current;
    if (a && b && b.scrollLeft !== a.scrollLeft) b.scrollLeft = a.scrollLeft;
  };

  return (
    <div className={"tblbox" + (one != null ? " oneday" : "")}>
      <div className="dt-mode">
        {one != null ? (
          <div className="dt-days" role="group" aria-label="表示する日">
            <button type="button" className="dt-step" onClick={() => goDay(one - 1)} disabled={one <= 1} aria-label="前の日">◀</button>
            <select value={one} onChange={(e) => goDay(+e.target.value)} aria-label="日付">
              {c.rows.map((r) => <option key={r.d} value={r.d}>{mo}/{r.d}（{DOW[r.w]}）{r.cl ? " 休" : ""}</option>)}
            </select>
            <button type="button" className="dt-step" onClick={() => goDay(one + 1)} disabled={one >= last} aria-label="次の日">▶</button>
          </div>
        ) : <span className="dt-hint">全日を横に並べて表示しています</span>}
        <button type="button" className="dt-toggle" onClick={() => setOne(one == null ? today() : null)}>{one == null ? "1日ずつ表示" : "全日表示"}</button>
      </div>
      {one == null && <div className="topscroll" ref={topRef} onScroll={sync("top")}><div style={{ width: w, height: 1 }} /></div>}
      <div className="wrap" ref={botRef} onScroll={sync("bot")}>
        <table ref={tblRef} onKeyDown={onEnter} style={{ tableLayout: "fixed", width: one != null ? "100%" : COL_L1 + COL_L2 + COL_DAY * c.rows.length + COL_TOT }}>
          {one != null ? (
            <colgroup>
              <col style={{ width: 24 }} /><col style={{ width: "25%" }} /><col style={{ width: "19%" }} /><col />
            </colgroup>
          ) : (
            <colgroup>
              <col style={{ width: COL_L1 }} /><col style={{ width: COL_L2A }} /><col style={{ width: COL_L2B }} />
              {c.rows.map((r) => <col key={r.d} style={{ width: COL_DAY }} />)}
              <col style={{ width: COL_TOT }} />
            </colgroup>
          )}
          <thead>
            {head("日付", (r) => `${mo}/${r.d}`, true, "hd1")}
            {head("曜日", (r) => DOW[r.w], true, "hd2")}
            {head("店休日", (r) => <input type="checkbox" checked={r.cl} onChange={(e) => setClosed(r.d, e.target.checked)} />, false)}
            {head("天候", (r) => (
              <select value={(r.a.w as string) ?? ""} onChange={(e) => setVal(r.d, "w", e.target.value)}>
                {["", "晴れ", "曇り", "雨", "雪"].map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ), false)}
          </thead>
          <tbody>
            {rows.map((s, i) =>
              s.sp ? (
                <tr key={i} className="sp"><th colSpan={shown.length + (one == null ? 4 : 3)} /></tr>
              ) : (
                <tr key={i} className={[s.g ? "grp" : "", s.bk ? "bk bk-" + s.bk : ""].filter(Boolean).join(" ") || undefined}>
                  {s.l2 !== undefined ? (
                    <>
                      {s.label !== null && <th rowSpan={s.rs || 1} className={s.vt ? "vt" : undefined}>{s.label}</th>}
                      {s.l2 !== null && <th className="v2" colSpan={s.l3 !== undefined ? 1 : 2} rowSpan={s.rs2 || 1}>{s.l2}</th>}
                      {s.l3 !== undefined && <th className="v3">{s.l3}</th>}
                    </>
                  ) : (
                    <th colSpan={3}>{s.label}</th>
                  )}
                  {shown.map((r) => <td key={r.d} data-d={r.d} className={tdc(r)}>{s.cell?.(r)}</td>)}
                  {one == null && <td className="tot">{s.tot}</td>}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
