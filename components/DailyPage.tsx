"use client";
import App from "./App";
import StoreShell from "./StoreShell";

/** 店舗の日計表。店舗名と役割を確かめてから、日計表を表示する */
export default function DailyPage({ id }: { id: string }) {
  return <StoreShell id={id} prefetch title="日計表">{({ name, role }) => <App storeId={id} storeName={name} role={role} />}</StoreShell>;
}
