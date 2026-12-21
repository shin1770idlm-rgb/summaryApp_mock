"use client";
/**
 * 取引先別推移を PDF ファイルにして保存する（印刷の画面を出さない）。
 * 画面に出ている内容をそのまま写して、A4横のページに並べる。
 *  1ページ目：集計（4つの数字）とグラフ
 *  2ページ目から：月ごとの内訳の表（行の途中で切らない。どのページにも見出しの行を付ける。合計と説明は最後のページ）
 * 使うライブラリ（html-to-image / pdf-lib）は、ボタンを押したときにだけ読み込む
 */

/** A4横（297×210mm）から余白10mmを引いた中身の大きさ。写すときの幅は 1047px（96dpi）にそろえる */
const MM = 72 / 25.4;
const PAGE_W = 297 * MM, PAGE_H = 210 * MM, MARGIN = 10 * MM;
const BOX_W = PAGE_W - MARGIN * 2, BOX_H = PAGE_H - MARGIN * 2 - 5 * MM; // 下にページ番号の場所を空ける
const PX_W = 1047;
const PX_H = Math.floor((PX_W * BOX_H) / BOX_W);

/** ファイル名に使えない文字を外す */
export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|\r\n]/g, "").trim() || "取引先別推移";

/** グラフ（SVG）の色や文字の大きさを、画面に出ているものからそのまま書き込む（画像にするとき、CSS の指定が SVG に届かないことがあるため）。
 *  棒に触れるための透明な四角は、PDF には要らないので外す */
const SVG_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-opacity", "opacity", "font-size", "font-weight", "font-family"] as const;
function fixSvg(orig: HTMLElement, clone: HTMLElement) {
  const a = [...orig.querySelectorAll<SVGElement>("svg *")], b = [...clone.querySelectorAll<SVGElement>("svg *")];
  a.forEach((el, i) => {
    const c = b[i];
    if (!c) return;
    const cs = getComputedStyle(el);
    SVG_PROPS.forEach((k) => c.style.setProperty(k, cs.getPropertyValue(k)));
  });
  b.forEach((c) => { if (c.classList.contains("tr-hit")) c.remove(); });
}

/**
 * main：取引先別推移の画面（<main class="tr">）。中の section を写す
 * title：1行目に出す文字（例「取引先別推移　出力日：2026/12/21」）
 */
export async function saveTrendPdf(main: HTMLElement, title: string, fileName: string) {
  const [{ toPng, getFontEmbedCSS }, { PDFDocument, StandardFonts, rgb }] = await Promise.all([import("html-to-image"), import("pdf-lib")]);
  const sections = [...main.querySelectorAll<HTMLElement>(":scope > section")].filter((s) => !s.classList.contains("tr-filter"));
  const sum = sections.find((s) => !s.querySelector(".tr-table"));
  const tbl = sections.find((s) => s.querySelector(".tr-table"));
  if (!sum || !tbl) throw new Error("出力する内容がありません");

  // 画面の外に、PDF 用の白い紙を作る
  const host = document.createElement("div");
  host.className = "tr-pdfhost";
  host.setAttribute("aria-hidden", "true");
  document.body.appendChild(host);
  const pages: HTMLElement[] = [];
  const newPage = () => {
    const p = document.createElement("div");
    p.className = "tr tr-pdf";
    p.style.width = `${PX_W}px`;
    const h = document.createElement("div");
    h.className = "tr-ph";
    h.textContent = title;
    p.appendChild(h);
    host.appendChild(p);
    pages.push(p);
    return p;
  };
  const used = (p: HTMLElement) => p.getBoundingClientRect().height;

  try {
    // 1ページ目：集計とグラフ
    const sumC = sum.cloneNode(true) as HTMLElement;
    fixSvg(sum, sumC);
    newPage().appendChild(sumC);

    // 2ページ目から：表を行ごとに分ける。まず全部を置いて、各行の高さを測る
    const src = tbl.cloneNode(true) as HTMLElement;
    const table = src.querySelector<HTMLTableElement>(".tr-table")!;
    const thead = table.tHead, tfoot = table.tFoot;
    const body = table.tBodies[0];
    const note = src.querySelector<HTMLElement>(":scope > .note");
    const h2 = src.querySelector<HTMLElement>(":scope > h2");
    const meas = newPage();
    meas.appendChild(src);
    const rows = [...(body?.rows ?? [])];
    const rowH = rows.map((r) => r.getBoundingClientRect().height);
    const headH = thead?.getBoundingClientRect().height ?? 0;
    const footH = tfoot?.getBoundingClientRect().height ?? 0;
    const noteH = note ? note.getBoundingClientRect().height + 12 : 0;
    const topH = (meas.querySelector(".tr-ph") as HTMLElement).getBoundingClientRect().height + 6;
    const h2H = h2 ? h2.getBoundingClientRect().height + 10 : 0;
    host.removeChild(meas); pages.pop();

    // 行を詰めていく（1ページに入る分ずつ。少し余裕を持たせる）
    const room = PX_H - topH - headH - 8;
    const groups: number[][] = [];
    let cur: number[] = [], acc = h2H;
    rows.forEach((_, i) => {
      if (cur.length && acc + rowH[i] > room) { groups.push(cur); cur = []; acc = 0; }
      cur.push(i); acc += rowH[i];
    });
    // 最後のページに合計と説明が入らなければ、1ページ増やす
    if (cur.length) {
      if (acc + footH + noteH > room && cur.length > 1) {
        // 入るところまで残し、あふれる分を次のページへ
        const rest: number[] = [];
        while (cur.length > 1 && acc + footH + noteH > room) { const i = cur.pop()!; rest.unshift(i); acc -= rowH[i]; }
        groups.push(cur); cur = rest;
      }
      groups.push(cur);
    } else groups.push([]);

    groups.forEach((g, gi) => {
      const sec = src.cloneNode(false) as HTMLElement; // section だけ（中身は自分で入れる）
      if (gi === 0 && h2) sec.appendChild(h2.cloneNode(true));
      else if (h2) { const c = h2.cloneNode(true) as HTMLElement; c.append("（つづき）"); sec.appendChild(c); }
      const wrap = document.createElement("div");
      wrap.className = "wrap";
      const t = table.cloneNode(false) as HTMLTableElement;
      if (thead) t.appendChild(thead.cloneNode(true));
      const tb = document.createElement("tbody");
      g.forEach((i) => tb.appendChild(rows[i].cloneNode(true)));
      t.appendChild(tb);
      const last = gi === groups.length - 1;
      if (last && tfoot) t.appendChild(tfoot.cloneNode(true));
      wrap.appendChild(t);
      sec.appendChild(wrap);
      if (last && note) sec.appendChild(note.cloneNode(true));
      newPage().appendChild(sec);
    });

    // 文字（日本語のフォント）を一度だけ用意して、各ページを画像にする
    const fontEmbedCSS = await getFontEmbedCSS(pages[0]).catch(() => undefined);
    const pdf = await PDFDocument.create();
    pdf.setTitle(fileName);
    pdf.setCreator("店舗管理");
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < pages.length; i++) {
      const el = pages[i];
      const url = await toPng(el, { pixelRatio: 2, backgroundColor: "#ffffff", width: PX_W, height: Math.ceil(used(el)), fontEmbedCSS, cacheBust: false });
      const img = await pdf.embedPng(url);
      const page = pdf.addPage([PAGE_W, PAGE_H]);
      // 幅を合わせる（高さが入りきらないときは、高さに合わせて縮める）
      const k = Math.min(BOX_W / img.width, BOX_H / img.height);
      const w = img.width * k, h = img.height * k;
      page.drawImage(img, { x: MARGIN, y: PAGE_H - MARGIN - h, width: w, height: h });
      const no = `${i + 1} / ${pages.length}`;
      page.drawText(no, { x: PAGE_W - MARGIN - font.widthOfTextAtSize(no, 8), y: MARGIN - 2, size: 8, font, color: rgb(0.35, 0.35, 0.35) });
    }
    const bytes = await pdf.save();
    const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${safeFileName(fileName)}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  } finally {
    host.remove();
  }
}
