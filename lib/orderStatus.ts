// 🚚 حالة طلب التوصيل (طلبه 2026-12-02): «تم الطباعة» = تم إرسال الطلب إلى شركة التوصيل،
// والطالب من يقرا الكيو آر بالوصل = تم الاستلام (وتنفتحله محاضراته وامتحاناته). طلب الملازم بس ما إله كيو آر، فيبقى «انرسل للشركة»
import { one, type Row } from "./db.ts";

export const SENT = "🚚 تم إرسال الطلب إلى شركة التوصيل";
export const GOT = "✅ تم الاستلام";
/** حالة طلب مطبوع: انرسل للشركة، لو استلمه الطالب (قرا الكيو آر) ويا وقته */
export async function deliveryState(o: Row): Promise<{ text: string; at: string; qr: boolean }> {
  if (Number(o.printed) !== 1) return { text: "", at: "", qr: false };
  if (o.ret) return { text: "❌ راجع", at: String(o.ret_at ?? ""), qr: false };
  const c = await one("order_codes", { order_id: o.id });
  if (c?.used_at) return { text: GOT, at: String(c.used_at), qr: true };
  return { text: SENT, at: "", qr: !!c };
}
