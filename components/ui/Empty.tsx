import type { ReactNode } from "react";

/** データがまだないときの表示：小さな絵と、ひとこと、最初の操作のボタン */
export default function Empty({ title, children, action, icon = "box" }: { title: string; children?: ReactNode; action?: ReactNode; icon?: "box" | "store" | "list" | "chart" }) {
  return (
    <div className="ui-empty">
      <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" className="ui-empty-ic">
        <circle cx="32" cy="32" r="30" className="e-bg" />
        {icon === "store" ? <><path d="M16 28h32v18H16z" className="e-ln" /><path d="M14 28l4-10h28l4 10" className="e-ln" /><path d="M28 46v-9h8v9" className="e-ln" /></>
          : icon === "chart" ? <><path d="M18 46V30M28 46V22M38 46V34M48 46V18" className="e-ln e-w" /></>
          : icon === "list" ? <><path d="M22 22h22M22 32h22M22 42h14" className="e-ln" /><circle cx="17" cy="22" r="1.6" className="e-dot" /><circle cx="17" cy="32" r="1.6" className="e-dot" /><circle cx="17" cy="42" r="1.6" className="e-dot" /></>
          : <><path d="M18 26l14-7 14 7v16l-14 7-14-7z" className="e-ln" /><path d="M18 26l14 7 14-7M32 33v16" className="e-ln" /></>}
      </svg>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action && <div className="ui-empty-a">{action}</div>}
    </div>
  );
}
