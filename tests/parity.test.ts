// الفحص المقارن: كل سيناريو ينعاد على نسخة TypeScript، ولازم يطلع نفس اللي سواه بوت بايثون القديم
// (نفس رسائل تليجرام بالترتيب، نفس صفوف قاعدة البيانات، ونفس ملفات HTML للوصولات والقوائم).
// التسجيلات بـ tests/parity/golden/ من tests/parity/record.py
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DIR = path.join("tests", "parity");

// اللي يتغير من تشغيل لتشغيل (الوقت، الرموز العشوائية)
function scrub(s: string) {
  return s
    .replace(/\d{4}-\d\d-\d\d[ _]\d\d[:-]\d\d/g, "<TIME>")
    .replace(/\d{4}-\d\d-\d\d/g, "<DAY>")
    .replace(/🕐 \d\d:\d\d/g, "🕐 <HM>")
    .replace(/\(\d\d:\d\d · /g, "(<HM> · ")
    .replace(/<td>\d\d:\d\d<\/td>/g, "<td><HM></td>")
    // نفس الرابط: بايثون ما يرمز / وجافاسكربت يرمزها %2F، وتليجرام يفهم الاثنين
    .replace(/share\/url\?url=https%3A(?:\/\/|%2F%2F)t\.me(?:\/|%2F)/g, "share/url?url=https%3A//t.me/")
    // طلب من صاحب البوت: رسالة الموافقة المتكررة تشرح ليش تتكرر
    .replace("\n\n👇 لتأكيد موافقتك على هذا الشرط، اضغط مرة أخرى.", "")
    // وكذلك صياغة رسالة إلغاء الطلب
    .replace(/↩️ إذا غيرت رأيك،[\s\S]*ما يمكن إلغاؤه\.|↩️ <b>طلبك رقم #\d+<\/b>[\s\S]*(?:تم تجهيز الطلب|انرسل لشركة التوصيل)\./, "<CANCEL_NOTE>")
    // حالة التوصيل (2026-12-02): «تم إرسال طلبك إلى شركة التوصيل» بدل «تم تجهيز طلبك»، و«تم استلام طلبك» قبل فتح الكيو آر
    .replace(/🚚 <b>تم إرسال طلبك #(\d+) إلى شركة التوصيل\.<\/b>/g, "📦 <b>تم تجهيز طلبك #$1</b> وتسليمه إلى مندوب التوصيل.")
    .replace("لحد ما توصلك رسالة «تم إرسال طلبك إلى شركة التوصيل»", "لحد ما توصلك رسالة «تم تجهيز طلبك»")
    .replace(/🚚 الطلب #(\d+) انرسل لشركة التوصيل، فما يمكن إلغاؤه\./g, "📦 الطلب #$1 تجهز وانسلم لمندوب التوصيل، فما يمكن إلغاؤه.")
    .replace(/✅ <b>تم استلام طلبك #\d+<\/b>\n\n/g, "")
    .replace(/a:done:\d+/g, "a:done:<BATCH>")
    // رمز الدعوة صار 8 أرقام عمداً (كان 6 بالبوت القديم)، حتى ما ينخمن
    // تغييرات مقصودة عن البوت القديم: شكل ملف الطلبات، اسم البائع، وتفصيل الصلاحيات
    .replace(/html\{-webkit-print-color-adjust[\s\S]*?(<\/style>)/, "$1")
    .replace('<section class="page ar">\n<div class=currbar>منهج عربي</div>', "<section class=page>")
    .replace(/🏪 (البائع: )?<b>(استلام من )?[^<]*<\/b>/g, "🏪 <SELLER>")
    .replace(/وصل شرائك من [^<]*/, "وصل شرائك من مكتب QMath")
    .replace("🖨 طلبات التوصيل والطباعة", "🖨 الطلبات والطباعة").replace(/🛒 المنتجات والأسعار$/, "🛒 المنتجات والأسعار والتوصيل").replace(/🎓 الطلاب$/, "🎓 الطلاب والمراكز")
    .replace("✅ تم — خلصت هذا السؤال", "✅ خلصت — أخفِ السؤال")
    .replace(/lib_\d{6,8}/g, "lib_<CODE>")
    .replace(/<code>\d{6,8}<\/code>/g, "<code><CODE></code>");
}
// صفحات المتجر انتقلت عمداً: /index + /reg.html + /pos.html صارت /store و/store/reg و/store/pos
const PAGE: Record<string, string> = { "": "store", "/store": "store", "/reg.html": "reg", "/store/reg": "reg", "/pos.html": "pos", "/store/pos": "pos" };
// نصوص تغيرت عمداً عن البوت القديم: الرقم الثاني بتسجيل الطالب صار رقم ولي الأمر بالواتساب
const RENAMED: [string, string][] = [
  ["📞 اكتب رقم <b>ولي أمرك</b> بالإنجليزي، ولازم يكون بيه <b>واتساب</b> (ويختلف عن رقمك)", "📞 اكتب رقم الهاتف الثاني <b>بالإنجليزي</b> (لازم يختلف عن الأول)"],
];
function normal(v: any): any {
  if (typeof v === "string") {
    for (const [now, old] of RENAMED) if (v === now) return old;
    const u = /^https:\/\/x\.test([^?]*)\?v=\d+&d=(.*)$/.exec(v);
    // 📅 مواسم المنتجات (ss) ميزة جديدة (2026-12-01) ما موجودة بالبوت القديم
    if (u) { const d = JSON.parse(Buffer.from(u[2], "base64url").toString("utf8")); if (d && typeof d === "object") delete d.ss; return { page: PAGE[u[1]] ?? u[1], d: normal(d) }; }
    return scrub(v);
  }
  if (Array.isArray(v)) return v.map(normal);
  // 📅 موسم سطر الطلب ميزة جديدة (2026-12-01)
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !(k === "season" && "qty" in v)).map(([k, x]) => [k, normal(x)]));
  return v;
}
// ميزات جديدة ما موجودة بالبوت القديم: جداول الامتحانات وزر لوحة التحكم
const NEW_TABLES = ["note_books", "note_ink", "note_bookmarks", "note_marks", "note_videos", "schedules", "place_slots", "place_dates", "exam_answers", "question_marks", "paper_ink", "objections", "grader_pay", "grader_settlements", "student_devices", "student_stops", "checkpoint_done", "center_rent", "comp_groups", "comp_members", "grade_comments", "stickers", "comment_sent", "sched_items", "activity", "guardians", "polls", "poll_votes", "company_settlements", "student_pass", "pass_requests","bank_exams", "bank_versions", "bank_questions", "bank_edits", "exam_access", "order_codes", "app_links", "app_msgs", "guardian_pins", "guardian_push", "product_stock", "stock_wait", "door_links", "door_push", "notices", "notice_reads", "lecture_views", "app_crashes", "year_buys", "exam_leaves", "staff_shifts", "wage_settlements", "makeup_by", "expenses", "home_slides", "stock_batches", "stock_held", "distributors", "dist_sales", "dist_pays", "articles", "faqs", "old_marks"];
function dropNewButtons(e: any) {
  const kb = e.p?.reply_markup?.inline_keyboard;
  if (kb) e.p.reply_markup.inline_keyboard = kb.filter((row: any[]) => !row.some((b) => /^(a:ex|a:asstudent$|a:sfp:\d+:(applectures|refund|money|expense|content|pledges|paperwait|guardchange|editgrade|gcheck|qusay|spend|qareview|station|exams|schedule|exception|retake|move|camup|signups|birthdays|competition|grade|aicalib|objections|attend|sales|company|fees|online|centers|guardians|leave|aiphoto|msg|polls|qafail|studentvis|notices|appcrash|board|aireview|gprep|gnow|asstudent)$)/.test(b.callback_data ?? "") || /\/store\/(exams|products|fees)/.test(b.web_app?.url ?? "")));
  return e;
}
// اسم «البيع المباشر» (طلبه 2026-11-26) بدل «البيع بالمكتب»: نفس الأزرار باسم جديد
function oldSaleNames(e: any) {
  return JSON.parse(JSON.stringify(e).replaceAll("💵 بيع مباشر", "🏪 بيع بالمكتب").replaceAll("📊 مبيعات البيع المباشر", "📊 مبيعات المكتب").replaceAll("💵 البيع المباشر (بلا مكتبة)", "🏪 البيع بالمكتب ومبيعاته"));
}
// الحماية ميزة جديدة: كل اللي يوصل للطلاب ممنوع من الحفظ وإعادة التوجيه
function dropProtect(e: any) {
  if (e.p && typeof e.p === "object") delete e.p.protect_content;
  return e;
}
// كود الملازم بطلب المحاضرات ميزة جديدة: رسالة «تم تجهيز طلبك» كانت بدونه
// تقسيم الفلوس (ملازم وامتحانات ومحاضرات) إضافة جديدة، فأسطرها وحقلها ما ينقارنون بالبوت القديم
function dropMoneyParts(e: any) {
  if (typeof e.p?.text === "string") e.p.text = e.p.text.replace(/\n   (?:📚|📝|🎬|🎓|📦) [^\n]*: <b>[^\n]*<\/b>/gu, "");
  return e;
}
const noPartsColumn = (db: Record<string, any[]>) => {
  for (const t of ["settlements", "company_settlements"]) for (const r of db[t] ?? []) delete r.parts;
  // 🏫 المركز: مخفي، وعنوانه وتواصله (2026-12-03) ما چانت بالبوت القديم
  for (const r of db.centers ?? []) for (const k of ["hidden", "address", "phone", "whatsapp", "telegram"]) delete r[k];
  return db;
};
function dropNotesCode(e: any) {
  if (typeof e.p?.text === "string" && e.p.text.includes("وتنفتح محاضراتك")) { e.p.text = e.p.text.slice(0, e.p.text.indexOf("\n\n🎬")); delete e.p.reply_markup; }
  return e;
}
// قائمة لوحة التحكم صارت صفحة وحدة، فأزرارها ما تنقارن بالبوت القديم
function dropMenuButtons(e: any) {
  if (e.p?.text === "<b>⚙️ لوحة التحكم</b>") delete e.p.reply_markup;
  return e;
}
function normalDb(db: Record<string, any[]>) {
  const out: Record<string, any[]> = {};
  for (let [t, rows] of Object.entries(db)) {
    if (NEW_TABLES.includes(t)) continue;
    // صورة النجاح القديمة انشالت (2026-12-06)، فرقم ملفها المحفوظ ما يبقى
    if (t === "kv") rows = rows.filter((r) => r.k !== "success_id");
    out[t] = rows.map((r) => {
      const x = { ...r };
      if (t === "offices") { delete x.gov; delete x.address; delete x.phone; delete x.shown; }   // 📍 وين أشتري ميزة جديدة
      if (t === "products") { delete x.hidden; delete x.ask; delete x.season; delete x.wholesale; }   // سعر الجملة ميزة جديدة (2026-12-04)   // الإخفاء من المتجر وحق السؤال ميزات جديدة
      if (t === "students" || t === "centers") { delete x.gender; delete x.birth; }   // بنين وبنات والمواليد ميزات جديدة
      if (t === "orders") { delete x.printed_by; delete x.printed_at; delete x.due; }
      if (t === "orders") for (const k of ["co_no", "ret", "ret_at", "ret_got", "ret_got_at"]) delete x[k];   // وصل الشركة والراجع ميزة جديدة
      if (t === "orders" && x.items) x.items = JSON.parse(x.items);
      if (t === "sessions" && x.data) x.data = JSON.parse(x.data);
      return normal(x);
    });
  }
  // kv: المفاتيح اللي بيها وقت أو رمز، وقيم JSON
  // guardian_buys_wait_: وصولات الشراء اللي تنتظر ولي الأمر، ميزة جديدة
  // invfail_: عداد المحاولات الغلط، إضافة أمنية ما موجودة بالبوت القديم
  // former_staff_: اسم المساعد المحذوف يبقى على أوراقه (2026-12-02)
  // q_thread_: محادثة السؤال العلمي لصفحة «❓ الأسئلة»، ميزة جديدة (2026-12-01)
  out.kv = out.kv.filter((r) => !/_stamp$|^invfail_|^q_thread_|^former_staff_|^asstudent_|^seeded$|^last_two_done$|^grade_errors_|^comments_seeded$|^guardian_buys_wait_/.test(r.k)).map((r) => {
    let v = r.v;
    if (/^(q_hours|online_only)$/.test(r.k)) v = JSON.parse(v);
    if (/^libinv_/.test(r.k)) v = String(v).split(":")[0];
    return { k: String(r.k).replace(/^batch_\d+/, "batch_<ID>").replace(/^libinv_\d+/, "libinv_<CODE>"), v };
  }).sort((a, b) => (a.k < b.k ? -1 : 1));
  return out;
}
const scrubFiles = (f: Record<string, string>) =>
  // السطور الفارغة بالـ HTML ما تأثر على الرسم (الوصل القديم بيه سطر فارغ داخل التنسيق)
  // 🧾 وصل التوصيل انرسم من جديد بالشكل ٤ اللي اختاره قصي العميري (2026-12-06): الملف موجود، وشكله ما ينقارن بالقديم
  Object.fromEntries(Object.entries(f).map(([k, v]) => [scrub(k), /^orders_.*.html$/.test(scrub(k)) ? "<ORDERS_PAGE>" : scrub(v)
    // الخطوط اختيار صاحب البوت (✍️ الخط)، مو سلوك: تنشال من المقارنة
    .replace(/@font-face\{[^}]*\}/g, "").replace(/font-family:[^;}]*/g, "font-family:*").replace(/<div style="display:flex;align-items:center;gap:12px;margin-top:10px[\s\S]*?افتح طلبك بالبوت[\s\S]*?<\/div>\s*<\/div>/g, "").replace(/\n{2,}/g, "\n")]));

const sorted = (db: Record<string, any[]>) => Object.fromEntries(Object.entries(db).map(([t, rows]) => [t, rows.map((r) => JSON.stringify(Object.entries(r).sort())).sort()]));
for (const driver of ["sqlite", "firestore"]) for (const file of fs.readdirSync(DIR).filter((f) => /^phase.*\.json$/.test(f)).sort()) {
  const golden = JSON.parse(fs.readFileSync(path.join(DIR, "golden", file), "utf8"));
  for (const sc of JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"))) {
    test(`${driver} ${file}: ${sc.name}`, () => {
      const r = spawnSync(process.execPath, [path.join(DIR, "run.ts"), file, sc.name], { encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, PARITY_DRIVER: driver } });
      assert.equal(r.status, 0, r.stderr);
      const ts = JSON.parse(r.stdout), py = golden[sc.name];
      // طلب من صاحب البوت: صورة نجاح الطلب تطلع لوحدها، لأن نفس الكلام مكتوب داخلها
      // جملة «مرة وحدة بس» انشالت من التسجيل بطلب صاحب البوت
      const noOnceNote = (e: any) => { if (typeof e.p?.text === "string") e.p.text = e.p.text.replace(" (مرة وحدة بس، وبعدها معلوماتك تطلع تلقائياً بالمتجر والأسئلة)", ""); return e; };
      // 2026-12-06 صاحب البوت: صورة النجاح القديمة (شعار وأزرق) انشالت، والكلام نفسه ينرسل نص
      const photoOnly = (e: any) => {
        if (e.m === "sendPhoto" && /تم استلام طلبك/.test(e.p.caption ?? "")) {
          const { caption, photo: _p, ...rest } = e.p;
          return { m: "sendMessage", p: { ...rest, chat_id: Number(rest.chat_id), disable_web_page_preview: true, parse_mode: "HTML", text: caption } };
        }
        return e;
      };
      const dropPhotoMode = (e: any) => { if (e.m === "sendPhoto" && !e.p.caption) delete e.p.parse_mode; return e; };
      const a = normal(ts.trace.map(oldSaleNames).map(dropNewButtons).map(dropPhotoMode).map(dropMenuButtons).map(dropProtect).map(dropNotesCode).map(dropMoneyParts)), b = normal(py.trace.map(photoOnly).map(dropMenuButtons).map(noOnceNote));
      for (let i = 0; i < Math.max(a.length, b.length); i++) assert.deepEqual(a[i], b[i], `الرسالة رقم ${i}`);
      noPartsColumn(ts.db);
      if (driver === "firestore") assert.deepEqual(sorted(normalDb(ts.db)), sorted(normalDb(py.db)));
      else assert.deepEqual(normalDb(ts.db), normalDb(py.db));
      assert.deepEqual(scrubFiles(ts.files), scrubFiles(py.files));
    });
  }
}
