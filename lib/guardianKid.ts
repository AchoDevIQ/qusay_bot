// 👦👧 اسم أيقونة ولي الأمر من رابطه (d): «درجات ابني» لو «درجات بنتي» حسب الطالب (طلبه 2026-12-04).
// للرابط الصحيح بس، وأي خطأ يرجع «درجات ابني» حتى الصفحة ما توگف
export async function kidTitle(d: string): Promise<string> {
  try {
    const { ensure } = await import("./webApi.ts");
    await ensure();
    const sid = await (await import("./guardianPush.ts")).verifyDeviceKey(d);
    if (sid === null) return "درجات ابني";
    const st = await (await import("./data.ts")).student(sid);
    return (await import("./guardianContact.ts")).kid(st?.gender).title;
  } catch (e) { console.error("kid title", e); return "درجات ابني"; }
}
