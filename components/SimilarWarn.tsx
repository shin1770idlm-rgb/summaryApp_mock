"use client";

/**
 * 似た名前があるときの注意（日計表・経理管理の取引先登録と同じ形）：
 * 似た名前を並べ、「このまま◯◯」で登録を続けるか、「やめる」で戻るかを選んでもらう
 */
export default function SimilarWarn({ what, names, act = "追加", onGo, onCancel, max = 8 }: { what: string; names: string[] | null; act?: string; onGo: () => void; onCancel: () => void; max?: number }) {
  if (!names || !names.length) return null;
  const shown = names.slice(0, max), rest = names.length - shown.length;
  return (
    <div className="warn simwarn" role="alert">
      <div>似た名前の{what}がすでにあります：「{shown.join("」「")}」{rest > 0 ? `ほか${rest}件` : ""}。重複していないか確認してください。このまま{act}しますか？</div>
      <div className="simbtns"><button className="primary" onClick={onGo}>このまま{act}</button><button onClick={onCancel}>やめる</button></div>
    </div>
  );
}
