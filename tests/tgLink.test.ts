// ✈️ ربط التليگرام الإجباري: الطالب الجديد والمنقول يربط تليگرامه من رابط البوت، وبعدها رسائله توصله بالتليگرام والتطبيق،
// واللي يكتبه بالتليگرام البوت يستلمه كأنه من حسابه
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-tgl-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });

const calls: { method: string; body: any }[] = [];
let nextMid = 900;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const method = String(url).split("/").pop()!;
  let body: any = {};
  try { body = JSON.parse(String(init?.body ?? "{}")); } catch { body = {}; }
  calls.push({ method, body });
  const result = method === "getMe" ? { username: "qbot" } : method.startsWith("send") ? { message_id: ++nextMid, chat: { id: body.chat_id } } : true;
  return new Response(JSON.stringify({ ok: true, result }), { headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

const { put, kvSet } = await import("../lib/db.ts");
const { ensure } = await import("../lib/webApi.ts");
const { send } = await import("../lib/telegram.ts");
const { chatList } = await import("../lib/appChat.ts");
const tl = await import("../lib/tgLink.ts");
await ensure();

const APP = 10_000_000_000_031, TG = 7_000_222, OTHER = 7_000_333;
await put("students", { user_id: APP, name: "طالب جديد", curr: "عربي", exam: "إلكتروني", created: "2026-01-01 10:00:00" });
await put("students", { user_id: OTHER, name: "طالب بالبوت", curr: "عربي", exam: "إلكتروني", created: "2026-01-01 10:00:00" });
await kvSet("bot_username", "qbot");

test("الزر مطفي: ما أحد ينطلب منه يربط", async () => {
  assert.equal(await tl.needsTgLink(APP), false);
});

test("الزر شغّال: طالب التطبيق الجديد لازم يربط، وطالب البوت لا", async () => {
  await tl.setTgForce(true);
  assert.equal(await tl.needsTgLink(APP), true);
  assert.equal(await tl.needsTgLink(OTHER), false);
  const url = await tl.tgLinkUrl(APP);
  assert.match(url, /^https:\/\/t\.me\/qbot\?start=tgl_/);
  assert.equal(await tl.tgLinkUrl(APP), url, "نفس الرابط لحد ما يربط");
});

test("ما ينربط بتليگرام طالب ثاني مسجل بالبوت", async () => {
  const code = (await tl.tgLinkUrl(APP)).split("tgl_")[1];
  const r = await tl.linkTg(OTHER, code);
  assert.match(r.error ?? "", /طالب ثاني/);
  assert.equal(await tl.linkedTg(APP), null);
});

test("يدوس «ابدأ»: ينربط، ورسائله توصله بالتليگرام وبالتطبيق سوه", async () => {
  const code = (await tl.tgLinkUrl(APP)).split("tgl_")[1];
  const r = await tl.linkTg(TG, code);
  assert.match(r.ok ?? "", /كيوماث/);
  assert.equal(await tl.linkedTg(APP), TG);
  assert.equal(await tl.needsTgLink(APP), false);
  calls.length = 0;
  await send(APP, "درجتك وصلت");
  const tg = calls.filter((c) => c.method === "sendMessage");
  assert.equal(tg.length, 1);
  assert.equal(tg[0].body.chat_id, TG, "تروح لتليگرامه");
  const inApp = await chatList(APP);
  assert.ok(JSON.stringify(inApp).includes("درجتك وصلت"), "وتنحفظ بـ«رسائلي»");
});

test("اللي يكتبه بالتليگرام ينحسب من حسابه", async () => {
  const u: any = { message: { message_id: 5, from: { id: TG }, chat: { id: TG, type: "private" }, text: "هلو" } };
  await tl.asLinkedStudent(u);
  assert.equal(u.message.from.id, APP);
  assert.equal(u.message.chat.id, APP);
  const start: any = { message: { message_id: 6, from: { id: TG }, chat: { id: TG, type: "private" }, text: "/start tgl_x" } };
  await tl.asLinkedStudent(start);
  assert.equal(start.message.from.id, TG, "رابط الربط نفسه يبقى برقم تليگرامه");
});
