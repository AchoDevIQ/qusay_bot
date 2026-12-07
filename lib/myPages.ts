// صفحات الطالب بالتطبيق بدل صفحات التطبيق القديمة: «👤 معلوماتي» و«🧾 مشترياتي» (كل اللي اشتراه: المتجر والمكتبة، طلبه 2026-11-26)
import { find, one, type Row } from "./db.ts";
import { checkDevice } from "./deviceLock.ts";
import { profileGroups, profileText, student } from "./data.ts";
import { itemLabel } from "./orderRules.ts";
import { ensure, need } from "./webApi.ts";
import { verifyHomeToken } from "./webAuth.ts";

const STATUS = async (o: Row) => Number(o.printed) === 1 ? (await (await import("./orderStatus.ts")).deliveryState(o)).text
  : ({ 2: "❌ ملغي", 3: "🏪 اشتريته من المكتبة" } as Record<number, string>)[Number(o.printed)] ?? "⏳ يتجهز";

async function myOrders(uid: number) {
  const rows = (await find("orders", { user_id: uid })).sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 50);
  return await Promise.all(rows.map(async (o) => {
    let items: { name: string; qty: number }[] = [];
    try { items = (JSON.parse(String(o.items || "[]")) as Row[]).map((i) => ({ name: itemLabel(i), qty: Number(i.qty ?? 1) })); } catch { items = []; }
    return { id: Number(o.id), at: String(o.created ?? "").slice(0, 16), items, total: Number(o.subtotal ?? o.total ?? 0),   // 💰 بلا التوصيل: التوصيل شغلة الإدارة (طلب قصي العميري 2026-12-06)
      status: await STATUS(o), cancel: !Number(o.printed),
      // 🔑 طلب توصيل بي كود ما انستعمل: يطلع يمه «📷 افتح الكاميرا» و«اكتب الكود» حتى يفتح امتحاناته (التطبيق ما بي كاميرا التليگرام)
      code: Number(o.printed) <= 1 && !!await one("order_codes", { order_id: o.id, used_at: null }), receipt: Number(o.printed) === 3 || Number(o.printed) === 1, where: Number(o.printed) === 3 ? String(o.gov ?? "") : "" };
  }));
}
/** شنو عنده هسه (الفصول اللي انفتحتله، من المكتبة لو المتجر لو التطبيق) */
async function myOwned(uid: number) {
  const { ownedChapters } = await import("./notes.ts");
  return await ownedChapters(uid).catch(() => [] as string[]);
}
const listOut = async (uid: number, notice = "") => ({ list: await myOrders(uid), owned: await myOwned(uid), notice });

export async function myAction(body: Row) {
  await ensure();
  const uid = verifyHomeToken(body?.token);
  need(uid !== null, "هذا الرابط قديم. سد الصفحة وافتحها من جديد", 401);
  await checkDevice(uid!, body.device);
  const a = String(body.action ?? "");
  if (a === "me") {
    const s = await student(uid!);
    need(s, "ما لگينا معلوماتك", 404);
    // ✏️ المعلومات اللي فتحها قصي العميري بالإعدادات: الطالب يعدلها بنفسه (طلبه 2026-12-07)
    const edit = await (await import("./selfEdit.ts")).editForm(s!);
    return { name: String(s!.name ?? ""), html: await profileText(s!), groups: await profileGroups(s!), edit,
      note: edit ? "✏️ اللي يمه «عدّل» تگدر تغيره بنفسك. الباقي لتغييره تواصل ويا قصي العميري." : "🔒 لتغيير أي معلومة تواصل ويا قصي العميري." };
  }
  if (a === "selfSave") {
    const notice = await (await import("./selfEdit.ts")).saveSelf(uid!, body.form ?? {});
    const s = await student(uid!);
    const edit = await (await import("./selfEdit.ts")).editForm(s!);
    return { name: String(s!.name ?? ""), html: await profileText(s!), groups: await profileGroups(s!), edit, notice,
      note: edit ? "✏️ اللي يمه «عدّل» تگدر تغيره بنفسك. الباقي لتغييره تواصل ويا قصي العميري." : "🔒 لتغيير أي معلومة تواصل ويا قصي العميري." };
  }
  if (a === "cancel") {
    const o = await one("orders", { id: Number(body.id), user_id: uid! });
    need(o, "الطلب غير موجود", 404);
    need(!Number(o!.printed), Number(o!.printed) === 1 ? "الطلب انرسل لشركة التوصيل، فما يمكن إلغاؤه" : Number(o!.printed) === 2 ? "الطلب ملغي من قبل" : "هذا مشترى من المكتبة");
    const { cancelOrder } = await import("./student.ts");
    need(await cancelOrder(uid!, o!), "الطلب تجهز هسه، فما يمكن إلغاؤه");
    return await listOut(uid!, `❌ انلغى طلبك #${o!.id}`);
  }
  if (a === "receipt") {
    // 🖼 الوصل الملون مال مشترى من مشترياته (نفس اللي وصله وقت الشراء)
    const o = await one("orders", { id: Number(body.id), user_id: uid! });
    need(o && (Number(o.printed) === 3 || Number(o.printed) === 1), "الوصل غير موجود", 404);
    const { receiptImageFile } = await import("./documents.ts");
    const { orderItems } = await import("./data.ts");
    const p = await receiptImageFile(o!, orderItems(o!));
    need(p, "ما گدرنا نسوي الوصل، حاول مرة ثانية", 500);
    const fs = await import("node:fs");
    return { img: `data:image/png;base64,${fs.readFileSync(p!).toString("base64")}` };
  }
  if (a === "code") {
    // 🔑 كود وصل التوصيل من التطبيق: نفس تفعيل البوت، ورسالة النتيجة توصله بـ«📬 رسائلي» هم (طلبه 2026-12-06: «اشتريت بالتوصيل وما يطلع لي افتح الكاميرا»)
    const raw = String(body.code ?? "").trim().slice(0, 200);
    need(raw.length >= 4, "اكتب الكود المطبوع بوصل طلبك");
    const open = async () => (await Promise.all((await find("orders", { user_id: uid! })).map(async (o) => await one("order_codes", { order_id: o.id, used_at: null }) ? 1 : 0))).reduce((x: number, y: number) => x + y, 0);
    const before = await open();
    const { redeemCode } = await import("./exams.ts");
    await redeemCode(uid!, uid!, raw);
    const done = (await open()) < before;
    return await listOut(uid!, done ? "✅ تم استلام طلبك وانفتح اللي بيه. التفاصيل وصلتك بـ«📬 رسائلي»." : "⚠️ الكود ما فتح شي. السبب وصلك بـ«📬 رسائلي» (غلط، لو مو لطلبك، لو الطلب بعده ما وصل).");
  }
  need(a === "orders", "أمر غير معروف");
  return await listOut(uid!);
}
