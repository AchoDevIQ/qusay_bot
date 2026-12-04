import type { Metadata } from "next";
import GuardianClient from "./GuardianClient";
import { kidTitle } from "../../../lib/guardianKid.ts";

// تلفون ولي الأمر يگدر يضيفها للشاشة الرئيسية (الآيفون يحتاجها حتى تشتغل الإشعارات).
// ملف التطبيق ينكتب من الخادم برابط ولي الأمر نفسه (d)، لأن الآيفون يقراه أول ما تنفتح الصفحة:
// بلاه الأيقونة تنفتح بلا رابطه وتطلع «افتح رابط ولي الأمر» (طلبه 2026-11-29)
export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const raw = (await searchParams).d;
  const d = typeof raw === "string" && /^d-?\d+\.[\w-]+\.[\w-]+$/.test(raw) ? raw : "";
  // 👦👧 «درجات ابني» لو «درجات بنتي» حسب الطالب (طلبه 2026-12-04). الآيفون ياخذ اسم الأيقونة من هنا
  const title = d ? await kidTitle(d) : "درجات ابني";
  return {
    title: `${title} - QMath`,
    manifest: d ? `/api/guardian/manifest?d=${encodeURIComponent(d)}` : "/guardian.webmanifest",
    // icons.apple: الآيفون ياخذ أيقونة الشاشة الرئيسية منها (بلاها يطلع حرف بدل اللوگو)
    icons: { apple: "/app-logo.png", icon: "/app-logo.png" },
    appleWebApp: { capable: true, title, statusBarStyle: "default" },
  };
}
export default function Page() { return <GuardianClient />; }
