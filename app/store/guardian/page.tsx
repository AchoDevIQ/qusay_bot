import type { Metadata } from "next";
import GuardianClient from "./GuardianClient";

// تلفون ولي الأمر يگدر يضيفها للشاشة الرئيسية (الآيفون يحتاجها حتى تشتغل الإشعارات).
// ملف التطبيق ينكتب من الخادم برابط ولي الأمر نفسه (d)، لأن الآيفون يقراه أول ما تنفتح الصفحة:
// بلاه الأيقونة تنفتح بلا رابطه وتطلع «افتح رابط ولي الأمر» (طلبه 2026-11-29)
export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const raw = (await searchParams).d;
  const d = typeof raw === "string" && /^d-?\d+\.[\w-]+\.[\w-]+$/.test(raw) ? raw : "";
  return {
    title: "درجات ابني - QMath",
    manifest: d ? `/api/guardian/manifest?d=${encodeURIComponent(d)}` : "/guardian.webmanifest",
    // icons.apple: الآيفون ياخذ أيقونة الشاشة الرئيسية منها (بلاها يطلع حرف بدل اللوگو)
    icons: { apple: "/app-logo.png", icon: "/app-logo.png" },
    appleWebApp: { capable: true, title: "درجات ابني", statusBarStyle: "default" },
  };
}
export default function Page() { return <GuardianClient />; }
