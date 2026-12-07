import { test } from "node:test";
import assert from "node:assert/strict";
import { digestText } from "../lib/regDigest.ts";

test("قائمة الطلاب الجدد: العدد والأسطر برسالة وحدة", () => {
  const t = digestText(["1. علي · عربي", "2. زينب · إنجليزي"], 1);
  assert.match(t, /اليوم: 2/);
  assert.match(t, /1\. علي[\s\S]*2\. زينب/);
  assert.match(digestText(["1. س"], 2), /تكملة 2/);
});
