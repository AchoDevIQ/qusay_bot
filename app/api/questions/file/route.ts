import { ApiError, examFile } from "../../../../lib/examApi.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 📷 صورة السؤال العلمي أو جواب المدرس بصفحة «❓ الأسئلة»: بصلاحية الأسئلة (q)، وبس صور التليگرام (tg:)
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  try {
    const ref = q.get("ref") ?? "";
    if (!ref.startsWith("tg:")) throw new ApiError(403, "ملف غير معروف");
    const { body, type } = await examFile(q.get("t"), ref, "q");
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    return new Response(e instanceof ApiError ? e.message : "error", { status: e instanceof ApiError ? e.status : 500 });
  }
}
