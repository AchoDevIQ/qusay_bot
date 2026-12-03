// 📍 وين أشتري؟ (2026-12-04): المكتبة اللي إلها عنوان لو تلفون وظاهرة تطلع بالمتجر، والمخفية لا
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-where-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://example.com/store", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, insert } = await import("../lib/db.ts");
await initDb();
const { libAction } = await import("../lib/libApi.ts");
const { storeLink } = await import("../lib/keyboards.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const decode = (link: string) => Buffer.from(new URL(link).searchParams.get("d") ?? "", "base64url").toString("utf8");

test("📍 المكتبة الظاهرة بعنوانها تطلع بالمتجر، والمخفية لا", async () => {
  const a = Number(await insert("offices", { name: "مكتبة النور", lim: 0, active: 1 }));
  const b = Number(await insert("offices", { name: "مكتبة السلام", lim: 0, active: 1 }));
  await libAction({ initData: sign(1), action: "place", id: a, gov: "بغداد", address: "الكرادة، قرب الجامع", phone: "07701234567", shown: true });
  await libAction({ initData: sign(1), action: "place", id: b, gov: "البصرة", address: "العشار", phone: "", shown: false });
  const link = decode(await storeLink());
  assert.ok(link.includes("الكرادة"), "الظاهرة تطلع");
  assert.ok(!link.includes("العشار"), "المخفية ما تطلع");
});
