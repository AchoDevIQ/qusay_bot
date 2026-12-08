// 📱 «جيبوا أجهزتكم» (طلب قصي العميري 2026-12-08): امتحان يختاره لكل المراكز أو مراكز معيّنة،
// طلاب الحضوري بيه ما ينطبعلهم ليبل وأسئلتهم تنفتح بتلفونهم بعد الحضور. بالأصل مطفي
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-dev-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { headers: { "Content-Type": "application/json" } })) as typeof fetch;

const { put, kvSet } = await import("../lib/db.ts");
const { ensure } = await import("../lib/webApi.ts");
const { deviceCfg, deviceItem, deviceOn, setDeviceExam } = await import("../lib/inPerson.ts");
await ensure();

const A = 10_000_000_000_071, B = 10_000_000_000_072, ON = 10_000_000_000_073;
await put("students", { user_id: A, name: "طالب أ", curr: "عربي", exam: "حضوري", center_id: 1, created: "2026-01-01 10:00:00" });
await put("students", { user_id: B, name: "طالب ب", curr: "عربي", exam: "حضوري", center_id: 2, created: "2026-01-01 10:00:00" });
await put("students", { user_id: ON, name: "طالب إلكتروني", curr: "عربي", exam: "إلكتروني", center_id: 1, created: "2026-01-01 10:00:00" });
const item = (uid: number, extra: Record<string, unknown> = {}) => ({ user_id: uid, exam_id: 5, kind: "", catch_place: null, ...extra });

test("بالأصل مطفي: الحضوري بالورقة", async () => {
  assert.deepEqual(await deviceCfg(), {});
  assert.equal(await deviceItem(item(A)), false);
});

test("مركز واحد: بس طلابه", async () => {
  await setDeviceExam(5, false, [1]);
  assert.equal(await deviceItem(item(A)), true);
  assert.equal(await deviceItem(item(B)), false);
  assert.equal(await deviceItem(item(A, { exam_id: 6 })), false);
  // الإلكتروني والتعويض والاختياري ما يدخلون
  assert.equal(await deviceItem(item(ON)), false);
  assert.equal(await deviceItem(item(A, { kind: "catchup" })), false);
  assert.equal(await deviceItem(item(A, { kind: "optional" })), false);
  assert.equal(await deviceItem(item(A, { catch_place: "online" })), false);
});

test("كل المراكز، وطالب الآيباد يبقى بالآيباد", async () => {
  await setDeviceExam(5, true, []);
  assert.equal(await deviceItem(item(B)), true);
  await kvSet(`ipad_exam_${B}`, "1");
  assert.equal(await deviceItem(item(B)), false);
});

test("يتسد: يرجع للورقة", async () => {
  await setDeviceExam(5, false, []);
  assert.deepEqual(await deviceCfg(), {});
  assert.equal(deviceOn({ "5": { all: false, centers: [2] } }, 5, 2), true);
  assert.equal(deviceOn({ "5": { all: false, centers: [2] } }, 5, 1), false);
});

test("امتحانك الجاي: ملاحظة «جيب جهازك وياك» بين قوسين", async () => {
  const { insert } = await import("../lib/db.ts");
  const { nowCards } = await import("../lib/appNow.ts");
  const { addDays } = await import("../lib/scheduleRules.ts");
  const { stamp } = await import("../lib/util.ts");
  await put("bank_exams", { id: 5, title: "امتحان الفصل الأول" });
  const day = addDays(stamp().slice(0, 10), 5);
  await insert("sched_items", { user_id: A, exam_id: 5, at: `${day} 16:00`, status: "waiting", kind: "" });
  await setDeviceExam(5, false, [1]);
  const card = (await nowCards(A)).find((c) => c.kind === "next");
  assert.equal(card?.exam, "امتحان الفصل الأول (📱 جيب جهازك وياك)");
  await setDeviceExam(5, false, []);
  assert.equal((await nowCards(A)).find((c) => c.kind === "next")?.exam, "امتحان الفصل الأول");
});
