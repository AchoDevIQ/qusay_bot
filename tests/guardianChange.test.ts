// 🔁 تغيير ولي الأمر: الرابط الجديد مربوط برقم التلفون، الرقم الغلط ما ينربط، القديم يبقى لحد ما الجديد ينربط، والرابط العادي يبطل
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-gchg-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
const sent: { chat: number; text: string }[] = [];
globalThis.fetch = (async (_u: unknown, o: any) => {
  try { const b = JSON.parse(String(o?.body ?? "{}")); if (b.chat_id) sent.push({ chat: Number(b.chat_id), text: String(b.text ?? "") }); } catch { /* */ }
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

const { put, one } = await import("../lib/db.ts");
const { ensure } = await import("../lib/webApi.ts");
const G = await import("../lib/guardianChange.ts");
const { linkGuardian, guardianLink, guardianOf } = await import("../lib/access.ts");
await ensure();

const SID = 888, DAD = 7001, MOM = 7002, FRIEND = 7003;
await put("students", { user_id: SID, name: "طالب التغيير", curr: "عربي", exam: "إلكتروني", created: "2026-01-01 10:00" });

test("الرقم: ٠٧٧٠ و+964 نفس الشي", () => {
  assert.equal(G.phoneKey("07701234567"), "7701234567");
  assert.equal(G.phoneKey("+964 770 123 4567"), "7701234567");
  assert.equal(G.phoneKey("٠٧٧٠١٢٣٤٥٦٧"), "7701234567");
});

test("الأب انربط عادي، والتغيير للأم: صديقه ما ينربط، الأم تنربط والأب يوصله خبر، والرابط القديم يبطل", async () => {
  const par = (await guardianLink(SID)).split("par_")[1];
  assert.ok((await linkGuardian(DAD, par)).name);
  await assert.rejects(G.startChange(1, SID, "123"), /اكتب رقم/);
  const link = await G.startChange(1, SID, "07709998877");
  const code = link.split("pac_")[1];
  // الرابط العادي بطل حتى للغريب
  assert.match(String((await linkGuardian(FRIEND, par)).error), /بطل/);
  // الصديق يفتح الرابط الجديد ويشارك رقمه: ما ينربط، والأب يبقى
  assert.equal((await G.openChange(FRIEND, code)).sid, SID);
  assert.match(String((await G.onContact(FRIEND, SID, { user_id: FRIEND, phone_number: "9647711111111" })).error), /مو نفس الرقم/);
  assert.equal(Number((await guardianOf(SID))!.guardian_id), DAD);
  // رقم واحد ثاني (مو رقمه) ما ينقبل
  assert.match(String((await G.onContact(FRIEND, SID, { user_id: MOM, phone_number: "9647709998877" })).error), /رقمك إنت/);
  // الأم برقمها الصحيح
  sent.length = 0;
  assert.ok((await G.onContact(MOM, SID, { user_id: MOM, phone_number: "+9647709998877" })).ok);
  assert.equal(Number((await guardianOf(SID))!.guardian_id), MOM);
  assert.ok(sent.some((m) => m.chat === DAD && /انلغى ربطكم/.test(m.text)), "الأب يوصله خبر");
  // الرابط انستعمل: يبطل، والأب ما يرجع بالرابط العادي
  assert.match(String((await G.openChange(FRIEND, code)).error), /بطل/);
  assert.match(String((await linkGuardian(DAD, par)).error), /بطل/);
  assert.equal(await G.pendingChange(SID), null);
});

test("إلغاء التغيير يبطل الرابط", async () => {
  const code = (await G.startChange(1, SID, "07700000001")).split("pac_")[1];
  await G.cancelChange(1, SID);
  assert.match(String((await G.openChange(FRIEND, code)).error), /بطل/);
  assert.ok(await one("students", { user_id: SID }));
});
