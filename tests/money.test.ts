// 💸 المصروفات (2026-12-03): الدوام (بداية ونهاية، والناقص ما ينحسب)، أجر الساعة والراتب الشهري وتجهيز الطلبات،
// التسوية وأرشيفها، والمصروف من فلوس البيع ينقص من ذمة المساعد، والتقرير الداخل ناقص الطالع
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-money-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
const sent: { chat: number; text: string }[] = [];
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  try { const b = JSON.parse(String(init?.body ?? "{}")); if (b.chat_id) sent.push({ chat: Number(b.chat_id), text: String(b.text ?? "") }); } catch { /* */ }
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;
const { initDb, put, insert, find, update } = await import("../lib/db.ts");
await initDb();
const W = await import("../lib/wages.ts");
const { moneyAction } = await import("../lib/money.ts");
const { staffAccount } = await import("../lib/data.ts");

const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("🕘 الدوام وأجر الساعة: الناقص ما ينحسب، والتسوية تروح للأرشيف", async () => {
  await put("staff", { user_id: 700, name: "مراقب", perms: "attend" });
  assert.equal(await W.shiftState(700), null, "بلا أجر ما يحتاج دوام");
  await moneyAction({ initData: sign(1), action: "wageCfg", id: 700, kind: "hourly", rate: "5000", perOrder: "1000", perMakeup: "" });
  assert.deepEqual(await W.shiftState(700), { on: false, since: "", todayHours: 0 });
  await assert.rejects(() => W.shiftOut(700), /ما مسجل بداية/);
  sent.length = 0;
  await W.shiftIn(700);
  assert.ok(sent.some((m) => m.chat === 1 && m.text.includes("بدأ الدوام")), "صاحب البوت وصله خبر");
  await assert.rejects(() => W.shiftIn(700), /مسجل بداية/);
  // نرجّع البداية 7 ساعات حتى تنحسب
  const open = (await find("staff_shifts", { user_id: 700 }))[0];
  const back = new Date(Date.parse(String(open.start).replace(" ", "T")) - 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  const startAt = `${back.getFullYear()}-${p(back.getMonth() + 1)}-${p(back.getDate())} ${p(back.getHours())}:${p(back.getMinutes())}:${p(back.getSeconds())}`;
  if (startAt.slice(0, 10) === String(open.start).slice(0, 10)) {
    await update("staff_shifts", { id: open.id }, { start: startAt });
    await W.shiftOut(700);
    assert.ok(sent.some((m) => m.text.includes("خلص الدوام")));
    const d = await W.wageDue(700);
    assert.ok(Math.abs(d.hours - 7) < 0.05, `الساعات ${d.hours}`);
  } else await W.shiftOut(700);
  // بداية مفتوحة من يوم قبل: تنلغي
  await insert("staff_shifts", { user_id: 700, start: "2026-01-01 08:00:00", end: null, hours: null, counted: null, note: null });
  await W.shiftIn(700);
  const old = (await find("staff_shifts", { user_id: 700 })).find((s) => String(s.start).startsWith("2026-01-01"));
  assert.equal(Number(old?.counted), 0);
  await W.shiftOut(700);
  // طلبات جهزها
  await insert("orders", { name: "طالب", total: 10000, printed: 1, printed_by: 700, printed_at: "2099-01-01 10:00:00", created: "2099-01-01 09:00:00" });
  const due = await W.wageDue(700);
  assert.equal(due.orders, 1);
  assert.equal(due.total, Math.round(due.hours * 5000) + 1000);
  const r = await moneyAction({ initData: sign(1), action: "settleWage", id: 700, amount: "" }) as { notice: string; wages: { id: number; archive: unknown[]; due: { total: number } }[] };
  assert.match(r.notice, /انحاسب/);
  const me = r.wages.find((w) => w.id === 700)!;
  assert.equal(me.archive.length, 1);
  assert.ok(sent.some((m) => m.chat === 700 && m.text.includes("تسوية أجور")), "التقرير وصله");
});

test("📅 الراتب الشهري بالأشهر الكاملة", () => {
  assert.equal(W.fullMonths("2026-11-03 10:00", "2026-12-03 09:00"), 1);
  assert.equal(W.fullMonths("2026-11-03 10:00", "2026-12-02 09:00"), 0);
  assert.equal(W.fullMonths("2026-09-15", "2026-12-20"), 3);
});

test("🧾 المصروف من فلوس البيع ينقص من ذمته، والتقرير يجمع الطالع", async () => {
  // البيعة بتاريخ قديم: نخلي الحساب من أول شي (الأصل يبدي من 2026-12-04)
  await moneyAction({ initData: sign(1), action: "start", start: "", month: "all" });
  await put("staff", { user_id: 710, name: "بائع", perms: "sales,expense" });
  await insert("orders", { name: "زبون", items: JSON.stringify([{ name: "محاضرات الفصل الأول", price: 50000, qty: 1 }]), total: 50000, printed: 3, seller: 710, office_id: null, created: "2026-12-02 10:00:00" });
  const before = await staffAccount(710);
  const r = await moneyAction({ initData: sign(710), action: "addExpense", amount: "15,000", cat: "📄 ورق وطباعة", note: "رزم ورق", cash: "1" }) as { notice: string; full: boolean; mine: unknown[] };
  assert.match(r.notice, /نقص من اللي بذمتك/);
  assert.equal(r.full, false, "المساعد بصلاحية المصروف بس ما يشوف التقرير");
  assert.equal(r.mine.length, 1);
  const after = await staffAccount(710);
  assert.equal(before.owed - after.owed, 15000);
  const all = await moneyAction({ initData: sign(1), action: "list", month: "2026-12" }) as { report: { outgo: { key: string; amount: number }[]; income: { key: string; amount: number }[] }; payments: { kind: string }[] };
  assert.equal(all.report.outgo.find((x) => x.key === "expense")?.amount, 15000);
  assert.equal(all.report.income.find((x) => x.key === "direct")?.amount, 50000);
  const rep = (all as unknown as { report: { channels: { key: string; amount: number }[]; kinds: { key: string; amount: number }[]; booklets: { income: number }; net: number; totalIn: number; totalOut: number } }).report;
  assert.ok(!rep.channels.some((x) => x.key === "app"), "ما ناخذ شي من نظام صديقه");
  assert.equal(rep.kinds.find((x) => x.key === "lectures")?.amount, 50000);
  assert.equal(rep.net, rep.totalIn - rep.totalOut);
  // 🚀 بداية الحساب بعد البيعة والمصروف: ما ينحسبون
  const later = await moneyAction({ initData: sign(1), action: "start", start: "2099-01-01", month: "all" }) as unknown as { report: { totalIn: number; totalOut: number } };
  assert.equal(later.report.totalIn, 0);
  assert.equal(later.report.totalOut, 0);
  await moneyAction({ initData: sign(1), action: "start", start: "", month: "all" });
  assert.ok(all.payments.some((p) => p.kind === "expense"));
  await assert.rejects(() => moneyAction({ initData: sign(710), action: "settleWage", id: 700 }), /لصاحب البوت/);
});

test("📊 تقرير الشهر يوصل يوم 1 الساعة 9 مرة وحدة، والحساب يبدي من 2026-12-04 إذا ما تحدد", async () => {
  const { monthlyMoneyTick, monthlyText } = await import("../lib/money.ts");
  const { kvSet } = await import("../lib/db.ts");
  sent.length = 0;
  assert.equal(await monthlyMoneyTick("2027-01-01 08:59:00"), 0, "قبل الساعة 9 لا");
  assert.equal(await monthlyMoneyTick("2027-01-01 09:01:00"), 1);
  assert.equal(await monthlyMoneyTick("2027-01-01 09:30:00"), 0, "مرة وحدة");
  // الصافي ربح لو خسارة حسب داتا الفحص (اللي ينكتب بنفس يوم الفحص)
  assert.ok(sent.some((m) => m.chat === 1 && m.text.includes("تقرير شهر 2026-12") && /بقالك|خسارة/.test(m.text)));
  assert.equal(await monthlyMoneyTick("2027-01-02 09:01:00"), 0, "يوم 1 بس");
  // ما محدد: يبدي من 2026-12-04، فتشرين الثاني كله قبله ما يوصل
  await kvSet("money_start", null as unknown as string);
  assert.equal(await monthlyMoneyTick("2026-12-01 09:05:00"), 0);
  assert.match(await monthlyText("2026-12"), /تقرير شهر 2026-12/);
});
