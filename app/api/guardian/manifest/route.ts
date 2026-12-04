// 📲 ملف «التطبيق» لتلفون ولي الأمر (طلبه 2026-11-29): الأيقونة على الشاشة الرئيسية تفتح برابطه هو (d)،
// لأن الآيفون يحفظ الأيقونة بذاكرة منفصلة عن سفاري، فبلا الرابط ما تعرف منو ولي الأمر («الرابط قديم»)
import { kidTitle } from "../../../../lib/guardianKid.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const d = new URL(req.url).searchParams.get("d") ?? "";
  const ok = /^d-?\d+\.[\w-]+\.[\w-]+$/.test(d);
  const start = ok ? `/store/guardian?d=${encodeURIComponent(d)}` : "/store/guardian";
  // 👦👧 اسم الأيقونة «درجات ابني» لو «درجات بنتي» حسب الطالب (طلبه 2026-12-04)
  const title = ok ? await kidTitle(d) : "درجات ابني";
  return Response.json({
    name: `${title} - قصي العميري`, short_name: title, id: start, start_url: start, scope: "/store/guardian",
    display: "standalone", dir: "rtl", lang: "ar", background_color: "#F5F6FA", theme_color: "#141F33",
    // أندرويد يريد 192 و512 حتى يطلع «تثبيت التطبيق»
    icons: [{ src: "/app-logo.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/app-logo.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/app-logo.png", sizes: "1000x1000", type: "image/png", purpose: "any" }],
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } });
}
