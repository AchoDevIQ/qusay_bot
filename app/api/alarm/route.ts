// ⏰ منبه الامتحانات: الطالب يختار نغمته ويشوف منبهاته، والأستاذ يحدد شوكت يرن
import { addTone, alarmCfg, alarmsFor, delTone, noAlarm, notifToneOf, setAlarmCfg, setNotifTone, setTone, setToneShow, toneOf, tonePicked, tonesFor } from "../../../lib/examAlarm.ts";
import { ApiError, ensure, need } from "../../../lib/webApi.ts";
import { verifyHomeToken } from "../../../lib/webAuth.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    await ensure();
    const b = await req.json().catch(() => ({}));
    const uid = verifyHomeToken(b.t);
    need(uid !== null, "الرابط انتهى. افتح الصفحة من جديد", 401);
    const { isAdmin } = await import("../../../lib/data.ts");
    const admin = await isAdmin(uid!);
    let cleared = false;
    if (b.action === "tone") cleared = await setTone(uid!, b.tone);
    if (b.action === "notifTone") await setNotifTone(uid!, b.tone);
    if (b.action === "cfg" || b.action === "addTone" || b.action === "delTone" || b.action === "toneShow") need(admin, "بس صاحب البوت", 403);
    if (b.action === "toneShow") await setToneShow(b.id, b.show, b.centers);
    if (b.action === "cfg") await setAlarmCfg(b.cfg ?? {});
    if (b.action === "addTone") await addTone(b.name, b.data, b.show);
    if (b.action === "delTone") await delTone(b.id);
    const NOTE: Record<string, string> = { tone: cleared ? "✅ انحفظت نغمة الامتحان. هاي چانت نغمة إشعاراتك، فالإشعارات رجعت لصوت التلفون، اختارلها وحدة ثانية" : "✅ انحفظت نغمة الامتحان", notifTone: "✅ انحفظت نغمة الإشعارات. تشتغل من يتحدث التطبيق", cfg: "✅ انحفظت أوقات المنبه", addTone: b.show === "all" ? "✅ انضافت النغمة للكل. توصل للطلاب أول ما يفتحون التطبيق" : "✅ انضافت النغمة مخفية. اختار منو يشوفها من يمها (مركز، لو طلاب معينين من ملفهم «🎵 النغمات الخاصة»)", delTone: "🗑 انحذفت النغمة", toneShow: "✅ انحفظ منو يشوف النغمة" };
    return Response.json({ def: (await alarmCfg()).tone, picked: await tonePicked(uid!), inPerson: !admin && await noAlarm(uid!), tones: await tonesFor(uid!), tone: await toneOf(uid!), notifTone: await notifToneOf(uid!), alarms: await alarmsFor(uid!), admin, cfg: admin ? await alarmCfg() : null, centers: admin ? (await (await import("../../../lib/db.ts")).find("centers", { active: 1 })).map((c) => ({ id: Number(c.id), name: String(c.name) })) : [], notice: NOTE[String(b.action)] ?? "" }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (!(e instanceof ApiError)) console.error("alarm", e);
    return Response.json({ error: e instanceof ApiError ? e.message : "صار خطأ" }, { status: e instanceof ApiError ? e.status : 500 });
  }
}
