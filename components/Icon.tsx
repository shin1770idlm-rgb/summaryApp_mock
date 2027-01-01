import type { ReactNode } from "react";
/**
 * 画面で使う簡単なアイコン（線で描いた SVG。文字の色に合わせて色が変わる）
 */
export type IconName =
  | "logo" | "dash" | "annual" | "target" | "stores" | "settings" | "export" | "import"
  | "accounting" | "tax" | "ingredients" | "vendors" | "employees" | "audit" | "logout" | "user"
  | "daily" | "shift" | "inventory" | "haccp" | "fl" | "home" | "phone"
  | "key" | "eye" | "eyeOff" | "arrow" | "userOff"
  | "chevL" | "chevR" | "today" | "undo" | "redo" | "image" | "grid" | "reset" | "yen" | "inbox" | "check" | "extend" | "alert" | "save";

const P: Record<IconName, ReactNode> = {
  logo: <><path d="M3 10l1.5-5h15L21 10" /><path d="M3 10c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3" /><path d="M5 13v7h14v-7" /><path d="M10 20v-4h4v4" /></>,
  save: <><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" /><path d="M8 3v5h7V3" /><rect x="8" y="13" width="8" height="6" rx="1" /></>,
  dash: <><rect x="3" y="3" width="7.5" height="9" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="5" rx="1.5" /><rect x="13.5" y="11" width="7.5" height="10" rx="1.5" /><rect x="3" y="15" width="7.5" height="6" rx="1.5" /></>,
  annual: <><path d="M3 21h18" /><rect x="5" y="12" width="3" height="7" rx=".5" /><rect x="10.5" y="7" width="3" height="12" rx=".5" /><rect x="16" y="3" width="3" height="16" rx=".5" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /></>,
  stores: <><path d="M4 21V10" /><path d="M20 21V10" /><path d="M2.5 10L5 4h14l2.5 6z" /><path d="M2 21h20" /><rect x="9" y="14" width="6" height="7" /></>,
  settings: <><path d="M4 6h10" /><path d="M18 6h2" /><circle cx="16" cy="6" r="2" /><path d="M4 12h3" /><path d="M11 12h9" /><circle cx="9" cy="12" r="2" /><path d="M4 18h12" /><path d="M20 18h0" /><circle cx="18" cy="18" r="2" /></>,
  export: <><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M4 17v3h16v-3" /></>,
  import: <><path d="M12 15V3" /><path d="M7 8l5-5 5 5" /><path d="M4 17v3h16v-3" /></>,
  accounting: <><circle cx="12" cy="12" r="9" /><path d="M8.5 7.5L12 12l3.5-4.5" /><path d="M12 12v5" /><path d="M9 12.5h6" /><path d="M9 15h6" /></>,
  tax: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /><path d="M9 12h6" /><path d="M9 15.5h6" /><path d="M9 19h3" /></>,
  ingredients: <><path d="M5 19c0-8 5-14 15-15-1 10-7 15-15 15z" /><path d="M5 19l7-7" /></>,
  vendors: <><circle cx="8" cy="14" r="4" /><path d="M11 11l9-9" /><path d="M16 6l2 2" /><path d="M18.5 3.5l2 2" /></>,
  employees: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.2c2.9.2 5 2.4 5 5.3" /></>,
  audit: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2.8h6V4" /><path d="M8.5 10h7" /><path d="M8.5 13.5h7" /><path d="M8.5 17h4" /></>,
  logout: <><path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4" /><path d="M10 16l-4-4 4-4" /><path d="M6 12h10" /></>,
  user: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7" /></>,
  daily: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 8h16" /><path d="M9 8v13" /><path d="M9 12.5h11" /><path d="M9 16.5h11" /></>,
  shift: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 3v4" /><path d="M16 3v4" /><path d="M7 14h4" /><path d="M13 17h4" /></>,
  inventory: <><path d="M3 8l9-5 9 5-9 5z" /><path d="M3 8v8l9 5 9-5V8" /><path d="M12 13v8" /></>,
  haccp: <><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
  fl: <><path d="M12 3a9 9 0 109 9h-9z" /><path d="M15 3.5A9 9 0 0120.5 9H15z" /></>,
  home: <><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></>,
  phone: <><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2" /></>,
  key: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 018 0v3" /><path d="M12 14.5v2.5" /></>,
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0112 5c6.4 0 10 7 10 7a17 17 0 01-3.2 4.1" /><path d="M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.5-.6 4.9-1.4" /><path d="M9.9 9.9a3 3 0 004.2 4.2" /></>,
  arrow: <><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>,
  chevL: <><path d="M15 5l-7 7 7 7" /></>,
  chevR: <><path d="M9 5l7 7-7 7" /></>,
  today: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 3v4" /><path d="M16 3v4" /><circle cx="12" cy="15.5" r="2" /></>,
  undo: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></>,
  redo: <><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 000 11H13" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.8" /><path d="M21 16l-5.5-5.5L5 20" /></>,
  grid: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /><path d="M3 15h18" /><path d="M9 3v18" /><path d="M15 3v18" /></>,
  reset: <><path d="M4 7h16" /><path d="M9 7V4.5h6V7" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v5.5" /><path d="M14 11v5.5" /></>,
  yen: <><path d="M6 3l6 8 6-8" /><path d="M12 11v10" /><path d="M7.5 13h9" /><path d="M7.5 17h9" /></>,
  inbox: <><path d="M12 3v10" /><path d="M8 9l4 4 4-4" /><path d="M3 14h5l1.5 3h5l1.5-3h5v5a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></>,
  check: <><path d="M5 12.5l4.5 4.5L19 7.5" /></>,
  extend: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 3v4" /><path d="M16 3v4" /><path d="M8 15.5h7" /><path d="M12.5 13l2.5 2.5-2.5 2.5" /></>,
  alert: <><path d="M12 3.5L2.5 20h19z" /><path d="M12 10v4.5" /><path d="M12 17.3v.2" /></>,
  userOff: <><circle cx="10" cy="8" r="3.5" /><path d="M3 20c0-3.9 3.1-7 7-7 1.4 0 2.7.4 3.8 1.1" /><path d="M16 16l5 5" /><path d="M21 16l-5 5" /></>,
};

export default function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={"ico" + (className ? " " + className : "")} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {P[name]}
    </svg>
  );
}
