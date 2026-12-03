// 🎥 رفع فيديو المحاضرة للمشغّل الخاص (Bunny Stream) من السكة (طلبه 2026-12-03، مثل لوحة صديقه):
// السيرفر يسوي مكان للفيديو بمكتبة المشغّل ويرجع توقيع رفع (24 ساعة)، والمتصفح يرفع الملف نفسه مباشرة (TUS)،
// وبعدها رقم الفيديو ينحفظ بالمحاضرة. المفتاح بخزنة الأسرار (BUNNY_STREAM_API_KEY)، ما يوصل للمتصفح أبداً.
import { createHash } from "node:crypto";
import { need } from "./webApi.ts";

/** مكتبة الفيديوهات (نفس رقم روابط المشغّل iframe.mediadelivery.net/embed/646046) */
export const BUNNY_LIBRARY = "646046";
const EXPIRE_SECS = 24 * 60 * 60;

export async function prepareVideoUpload(title: string, staging: boolean) {
  const key = process.env.BUNNY_STREAM_API_KEY?.trim();
  need(key, "مفتاح المشغّل الخاص بعده ما انحط بالسيرفر", 503);
  const r = await fetch(`https://video.bunnycdn.com/library/${BUNNY_LIBRARY}/videos`, {
    method: "POST",
    headers: { AccessKey: key!, "Content-Type": "application/json" },
    // داتا التجربة تشارك نفس المكتبة: البادئة تخلي فيديوهاتها تنعرف
    body: JSON.stringify({ title: `${staging ? "[staging] " : ""}${title}`.slice(0, 200) }),
  });
  const j = (await r.json().catch(() => ({}))) as { guid?: string };
  need(r.ok && j.guid, "المشغّل الخاص ما رد، حاول بعد شوية", 502);
  const expire = Math.floor(Date.now() / 1000) + EXPIRE_SECS;
  const signature = createHash("sha256").update(`${BUNNY_LIBRARY}${key}${expire}${j.guid}`).digest("hex");
  return { guid: j.guid!, library: BUNNY_LIBRARY, signature, expire };
}
