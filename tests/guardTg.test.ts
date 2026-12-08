// ✈️ «الطالب يربط ولي أمره بالتليگرام» (طلب قصي العميري 2026-12-08): مفتاح بيده، والزر يطلع بس إذا شغّال وولي الأمر مو مربوط
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-gtg-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { headers: { "Content-Type": "application/json" } })) as typeof fetch;

const { put, kvSet } = await import("../lib/db.ts");
const { ensure } = await import("../lib/webApi.ts");
const { guardTgShare } = await import("../lib/guardianContact.ts");
await ensure();

const SID = 10_000_000_000_061;
await put("students", { user_id: SID, name: "علي حسن", curr: "عربي", exam: "إلكتروني", created: "2026-01-01 10:00:00" });

test("مطفي بالأصل: ماكو زر", async () => {
  assert.equal(await guardTgShare(SID), null);
});

test("شغّال: رابط تليگرام بيه رابط البوت par_ والرسالة باسم الطالب، ويختفي من ينربط ولي الأمر", async () => {
  await kvSet("guard_tg_on", "1");
  const s = await guardTgShare(SID);
  assert.ok(s);
  assert.match(s!.url, /^tg:\/\/msg_url\?url=/);
  const q = new URL(s!.web).searchParams;
  assert.match(q.get("url") ?? "", /\?start=par_/);
  assert.match(q.get("text") ?? "", /علي حسن/);
  assert.match(s!.copy, /start=par_/);
  await put("guardians", { guardian_id: 777, student_id: SID, created: "2026-12-08 12:00:00" });
  assert.equal(await guardTgShare(SID), null);
});

test("🔑 مفتاح الرمز: شغّال بالأصل، مطفي يخفيه، واللي فتح بالرمز قبل يبقى يشوفه", async () => {
  const { guardPinOn, guardPinUi } = await import("../lib/guardianContact.ts");
  const SID2 = 10_000_000_000_062;
  assert.equal(await guardPinOn(), true);
  assert.equal(await guardPinUi(SID2), true);
  await kvSet("guard_pin_off", "1");
  assert.equal(await guardPinOn(), false);
  assert.equal(await guardPinUi(SID2), false);
  const { markOpened } = await import("../lib/guardianPin.ts");
  await markOpened(SID2);
  assert.equal(await guardPinUi(SID2), true);
  await kvSet("guard_pin_off", "");
});
