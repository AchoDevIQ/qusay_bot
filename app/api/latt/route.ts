// 📎 رفع ملف مرفق لمحاضرة التطبيق (PDF، صورة، تسجيل صوتي) من السكة (طلبه 2026-12-03): الملف ينحفظ عدنا،
// ويرجع رابط عام (رقمه عشوائي ما ينحزر) ينحط بالمرفق، والتطبيق يفتحه مثل مرفقات لوحة صديقه
import { randomBytes } from "node:crypto";
import { ApiError, ensure, need } from "../../../lib/webApi.ts";
import { verifyHomeToken } from "../../../lib/webAuth.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 30 * 1024 * 1024;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/mpeg": "mp3", "audio/aac": "aac", "audio/ogg": "ogg", "audio/webm": "webm", "audio/wav": "wav" };

export async function POST(req: Request) {
  try {
    await ensure();
    const f = await req.formData();
    const uid = verifyHomeToken(String(f.get("t") ?? ""));
    need(uid !== null, "الرابط انتهى. افتح الصفحة من جديد", 401);
    const { isAdmin, can } = await import("../../../lib/data.ts");
    need(await isAdmin(uid!) || await can(uid!, "applectures"), "ما عندك صلاحية", 403);
    const file = f.get("file");
    need(file instanceof Blob && file.size > 0, "اختار ملف");
    need((file as Blob).size <= MAX, "الملف كبير، أكثر شي 30 ميگا");
    const type = String((file as Blob).type || "").split(";")[0].trim().toLowerCase();
    const ext = EXT[type];
    need(ext, "نوع الملف ما ينقبل: PDF، صورة، لو تسجيل صوتي");
    const name = `${randomBytes(12).toString("hex")}.${ext}`;
    const { files } = await import("../../../lib/files.ts");
    await files().write(`latt/${name}`, Buffer.from(await (file as Blob).arrayBuffer()), type);
    const { siteBase } = await import("../../../lib/keyboards.ts");
    return Response.json({ url: `${siteBase()}/api/latt/${name}`, type });
  } catch (e) {
    if (!(e instanceof ApiError)) console.error("latt", e);
    return Response.json({ error: e instanceof ApiError ? e.message : "صار خطأ" }, { status: e instanceof ApiError ? e.status : 500 });
  }
}
