// 📘 الحل النموذجي مفتوح دائماً بالوزارية والإثرائية والراصد (طلب قصي العميري 2026-12-09)، ودفتر المحاضرات بلاه
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-sol-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
const { solAlways } = await import("../lib/notes.ts");

test("الوزارية والإثرائية والراصد: دائماً، دفتر المحاضرات: لا", () => {
  assert.equal(solAlways({ kind: "book", section: "wz" }), true);
  assert.equal(solAlways({ kind: "book", section: "ith" }), true);
  assert.equal(solAlways({ kind: "rasid", section: "rasid" }), true);
  assert.equal(solAlways({ kind: "book", section: "book" }), false);
});
