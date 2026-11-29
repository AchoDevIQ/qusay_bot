import GuardianClient from "./GuardianClient";

// تلفون ولي الأمر يگدر يضيفها للشاشة الرئيسية (الآيفون يحتاجها حتى تشتغل الإشعارات)
// icons.apple: الآيفون ياخذ أيقونة الشاشة الرئيسية منها (بلاها يطلع حرف بدل اللوگو)
export const metadata = { title: "درجات ابني - QMath", manifest: "/guardian.webmanifest", icons: { apple: "/app-logo.png", icon: "/app-logo.png" }, appleWebApp: { capable: true, title: "درجات ابني", statusBarStyle: "default" as const } };
export default function Page() { return <GuardianClient />; }
