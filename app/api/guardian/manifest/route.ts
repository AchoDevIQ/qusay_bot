// 📲 ملف «التطبيق» لتلفون ولي الأمر (طلبه 2026-11-29): الأيقونة على الشاشة الرئيسية تفتح برابطه هو (d)،
// لأن الآيفون يحفظ الأيقونة بذاكرة منفصلة عن سفاري، فبلا الرابط ما تعرف منو ولي الأمر («الرابط قديم»)
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const d = new URL(req.url).searchParams.get("d") ?? "";
  const ok = /^d-?\d+\.[\w-]+\.[\w-]+$/.test(d);
  const start = ok ? `/store/guardian?d=${encodeURIComponent(d)}` : "/store/guardian";
  return Response.json({
    name: "درجات ابني - قصي العميري", short_name: "درجات ابني", id: start, start_url: start, scope: "/store/guardian",
    display: "standalone", dir: "rtl", lang: "ar", background_color: "#F5F6FA", theme_color: "#141F33",
    // أندرويد يريد 192 و512 حتى يطلع «تثبيت التطبيق»
    icons: [{ src: "/app-logo.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/app-logo.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/app-logo.png", sizes: "1000x1000", type: "image/png", purpose: "any" }],
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } });
}
