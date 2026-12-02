import StaffClient from "../staff/StaffClient";

// ✍️ المصححين لحالهم (طلبه 2026-12-02)، ويا تقرير المصححين
export const metadata = { title: "المصححين - QMath" };
export default function Page() { return <StaffClient mode="graders" />; }
