// ✋ اعتراضات أوراق المصحح تروح لـ (2026-12-03): هو نفسه، مساعد ثاني يختاره قصي العميري، لو قصي العميري بس
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-objroute-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, put, one } = await import("../lib/db.ts");
await initDb();
const O = await import("../lib/objections.ts");

test("✋ منو يرد على اعتراضات أوراق المصحح", async () => {
  await put("staff", { user_id: 201, name: "مصحح", perms: "grade,objections" });
  await put("staff", { user_id: 202, name: "مسؤول الاعتراضات", perms: "grade" });
  const paper = { id: 1, grader_id: 201 };
  // الأصل: هو نفسه (عنده الصلاحية)
  assert.equal(await O.objRoute(201), "self");
  assert.equal(await O.objHandler(paper), 201);
  assert.ok(await O.canHandle(201, paper));
  assert.ok(!(await O.canHandle(202, paper)));
  assert.ok(await O.canHandle(1, paper), "قصي العميري دائماً");
  // مساعد ثاني: تنضافله صلاحية الاعتراضات، والمصحح ما يرد بعد
  await O.setObjRoute(201, 202);
  assert.equal(await O.objHandler(paper), 202);
  assert.ok(await O.canHandle(202, paper));
  assert.ok(!(await O.canHandle(201, paper)));
  assert.ok(String((await one("staff", { user_id: 202 }))!.perms).split(",").includes("objections"));
  // قصي العميري بس
  await O.setObjRoute(201, "owner");
  assert.equal(await O.objHandler(paper), null);
  assert.ok(!(await O.canHandle(201, paper)) && !(await O.canHandle(202, paper)));
  assert.ok(await O.canHandle(1, paper));
  // يرجع هو نفسه
  await O.setObjRoute(201, "");
  assert.equal(await O.objHandler(paper), 201);
});
