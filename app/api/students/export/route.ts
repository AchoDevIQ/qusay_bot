// 📊 تصدير قائمة الطلاب Excel: نتيجة البحث والفلاتر الحالية، ينزل ملف بالجهاز (طلبه 2026-12-02)
import { studentsCsv } from "../../../../lib/studentApi.ts";
import { ensure } from "../../../../lib/webApi.ts";
import { verifyInitData } from "../../../../lib/webAuth.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await ensure();
  const u = new URL(req.url);
  const uid = verifyInitData(`tk:${u.searchParams.get("t") ?? ""}`);
  const no = (m: string, s: number) => new Response(m, { status: s, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  if (uid === null) return no("هذا الرابط انتهى. افتح الصفحة من جديد", 401);
  try {
    let f: unknown = {};
    try { f = JSON.parse(u.searchParams.get("f") ?? "{}"); } catch { /* بلا فلاتر */ }
    const r = await studentsCsv(uid, u.searchParams.get("q") ?? "", f);
    return new Response(r.body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${r.name}"`, "Cache-Control": "no-store" } });
  } catch (e) { return no(`⚠️ ${(e as Error).message || "صار خطأ"}`, Number((e as { status?: number }).status) || 400); }
}
