import { json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** シフト希望の暗証番号の機能は削除した（このAPIは使わない） */
export async function GET() { return json({ error: "gone" }, 410); }
export async function PUT() { return json({ error: "gone" }, 410); }
