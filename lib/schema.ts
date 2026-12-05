// الجداول: مفتاح كل جدول وأعمدته وقيمها الابتدائية. Firestore ما عنده جداول، فهذا الملف يقوم مقامها
import type { Row } from "./types.ts";

type Table = { key: string | string[]; auto?: boolean; cols: Row };
const nulls = (...names: string[]) => Object.fromEntries(names.map((n) => [n, null]));

export const SCHEMA: Record<string, Table> = {
  // wholesale: سعر الجملة للمكتبات والموزعين (2026-12-04). فارغ = المكتبة تسلّم السعر كامل
  products: { key: "id", auto: true, cols: { ...nulls("name", "price", "cat_id", "mode", "ask", "season", "wholesale"), active: 1, hidden: 0 } },
  cats: { key: "id", auto: true, cols: { name: null, active: 1 } },
  fees: { key: "gov", cols: { fee: null } },
  sessions: { key: "user_id", cols: nulls("state", "data") },
  kv: { key: "k", cols: { v: null } },
  orders: { key: "id", auto: true, cols: { ...nulls("user_id", "username", "name", "gov", "side", "area", "phone1", "phone2", "items", "subtotal", "fee", "total", "created", "curr", "seller", "office_id", "settle_id", "printed_by", "printed_at", "co_no", "ret_at", "ret_got_at", "due"), printed: 0, ret: 0, ret_got: 0 } },
  students: { key: "user_id", cols: nulls("username", "name", "curr", "grade", "gov", "side", "area", "phone1", "phone2", "exam", "center_id", "created", "updated", "gender", "birth") },
  student_pass: { key: "user_id", cols: nulls("hash", "created") },
  pass_requests: { key: "user_id", cols: { created: null } },
  areas: { key: "id", auto: true, cols: { gov: null, name: null, active: 1 } },
  centers: { key: "id", auto: true, cols: { area_id: null, name: null, gender: null, active: 1, hidden: 0, address: null, phone: null, whatsapp: null, telegram: null } },
  govmode: { key: "gov", cols: { mode: null } },
  chapters: { key: "id", auto: true, cols: { ...nulls("ord", "ar", "en"), active: 1 } },
  topics: { key: "id", auto: true, cols: { ...nulls("chapter_id", "ord", "ar", "en"), lectures: 0, active: 1 } },
  questions: { key: "id", auto: true, cols: nulls("user_id", "chapter_id", "topic_id", "lecture", "status", "thread_id", "created", "updated") },
  staff: { key: "user_id", cols: nulls("name", "perms") },
  // 📍 المحافظة والعنوان والتلفون تطلع للطالب بـ«وين أشتري؟» بالمتجر، shown 0 تخفيها (2026-12-04)
  offices: { key: "id", auto: true, cols: { name: null, lim: 0, active: 1, gov: null, address: null, phone: null, shown: 1 } },
  office_users: { key: "user_id", cols: nulls("office_id", "name") },
  settlements: { key: "id", auto: true, cols: nulls("office_id", "amount", "n", "created", "parts") },
  staff_pay: { key: "id", auto: true, cols: nulls("staff_id", "amount", "created") },
  qmsgs: { key: "id", auto: true, cols: nulls("qid", "kind", "chat_id", "msg_id") },
  bank_exams: { key: "id", auto: true, cols: { ...nulls("slug", "chapter", "ord", "title", "info", "minutes", "pos", "group_versions", "title_en", "answer_only"), manual: 0 } },
  bank_versions: { key: "id", auto: true, cols: { ...nulls("exam_id", "model", "issues", "pdf_ar", "pdf_en", "pages_ar", "pages_en", "answer_pdf", "video"), kind: "mandatory", ok: 1, has_en: 0, manual: 0 } },
  bank_questions: { key: "id", auto: true, cols: { ...nulls("version_id", "n", "max_mark", "q_file", "a_files", "q_text", "q_text_en"), edited: 0 } },
  bank_edits: { key: "id", auto: true, cols: nulls("user_id", "what", "created") },
  exam_access: { key: ["user_id", "chapter"], cols: nulls("order_id", "created") },
  order_codes: { key: "code", cols: nulls("order_id", "chapters", "used_at") },
  schedules: { key: "user_id", cols: nulls("mode", "center_id", "picks", "start_day", "end_day", "weekdays", "hour", "created", "hol", "pack") },
  place_slots: { key: "center_id", cols: { slots: null } },
  place_dates: { key: ["center_id", "exam_id"], cols: nulls("day", "versions") },
  sched_items: { key: "id", auto: true, cols: nulls("user_id", "exam_id", "at", "status", "version_id", "started_at", "submitted_at", "opened_at", "notified", "grader_id", "total", "graded_at", "kind", "paid_id", "attended_at", "attended_by", "exc_state", "exc_reason", "exc_at", "exc_by", "fixed", "retake_of", "absent_told", "catch_place", "reminded", "quote") },
  question_marks: { key: ["item_id", "q"], cols: { mark: null } },
  paper_ink: { key: ["item_id", "page"], cols: { ink: null } },
  comp_groups: { key: "id", auto: true, cols: nulls("name", "name_key", "code", "owner_id", "kind", "status", "created", "decided_at", "decided_by") },
  comp_members: { key: "user_id", cols: nulls("group_id", "joined") },
  center_rent: { key: "id", auto: true, cols: nulls("center_id", "month", "students", "price", "amount", "created", "by_id") },
  // 📰 المقالات و❔ الأسئلة الشائعة (2026-12-04، بدل صفحات صديقه): تطلع بالتطبيق قبل الشراء
  articles: { key: "id", auto: true, cols: nulls("title", "body", "images", "link_url", "link_label", "published", "ord", "created", "updated", "del") },
  faqs: { key: "id", auto: true, cols: nulls("q", "a", "active", "ord", "created", "del") },
  // 📦 المخزن (2026-12-04): دفعات المطبعة، النسخ اللي عند المكتبات والمساعدين (holder: office:رقم / staff:رقم، والسالب رجوع)، وموزعين الجملة
  stock_batches: { key: "id", auto: true, cols: nulls("product_id", "lang", "qty", "cost", "supplier", "day", "created", "by_id", "expense_id") },
  // 🔁 درجات الطالب المنقول من التطبيق القديم (لوحة 1): تنحفظ وقت النقل، وتنعرض بملفه وبمساري وبصفحة ولي أمره
  old_marks: { key: "id", auto: true, cols: nulls("user_id", "chapter", "exam_id", "title", "total", "at", "created") },
  stock_held: { key: "id", auto: true, cols: nulls("product_id", "lang", "holder", "qty", "created", "by_id", "note") },
  distributors: { key: "id", auto: true, cols: nulls("name", "phone", "gov", "note", "active", "created") },
  dist_sales: { key: "id", auto: true, cols: nulls("dist_id", "product_id", "lang", "qty", "price", "total", "created", "by_id", "del") },
  dist_pays: { key: "id", auto: true, cols: nulls("dist_id", "amount", "created", "by_id") },
  // 💸 المصروفات (2026-12-03): الدوام، وتسويات أجور المساعدين، وجداول التعويض اللي يسويها مساعد، والمصاريف
  staff_shifts: { key: "id", auto: true, cols: nulls("user_id", "start", "end", "hours", "counted", "note") },
  wage_settlements: { key: "id", auto: true, cols: nulls("user_id", "amount", "hours", "orders", "makeups", "months", "base", "report", "created", "by_id") },
  makeup_by: { key: "id", auto: true, cols: nulls("by_id", "student_id", "created") },
  expenses: { key: "id", auto: true, cols: nulls("amount", "cat", "note", "image", "by_id", "cash", "created", "del") },
  student_stops: { key: "id", auto: true, cols: nulls("user_id", "chapter", "block", "score", "max", "need", "absent", "reason", "lectures", "created", "lifted", "lifted_by") },
  checkpoint_done: { key: ["user_id", "chapter", "block"], cols: nulls("passed", "score", "absent", "created", "band", "seen", "image") },
  student_devices: { key: "user_id", cols: nulls("device", "at", "tried") },
  // 🚪 الطلاب اللي طلعوا برا صفحة الامتحان وهم يمتحنون: سطر لكل امتحان (طلبه 2026-11-28: صفحة بالتطبيق بدل التليگرام)
  exam_leaves: { key: "item_id", cols: { ...nulls("user_id", "name", "exam", "first_at", "last_at", "ipad", "center", "done_at", "done_by"), n: 0, away_secs: 0, msgs: 0, asked: 0 } },
  // طالب التطبيق: حسابه بالتطبيق (fu) ورقمه بالبوت. chapters: الفصول اللي شاريها بالتطبيق (نص JSON)، تتحدث كل دخول
  // app_id: رقم الطالب بقاعدة التطبيق، نفسه اللي بكيو آر «بطاقة الطالب» مال التطبيق (طلبه 2026-11-29)
  app_links: { key: "fu", cols: nulls("uid", "env", "chapters", "created", "updated", "app_id") },
  // رسائل محادثة البوت لطالب التطبيق (out من البوت، in منه). tg: رقم الرسالة بتليگرام، أو رقمها هنا لطالب التطبيق بس
  app_msgs: { key: "id", auto: true, cols: nulls("uid", "dir", "text", "html", "kb", "media", "tg", "created", "edited", "del") },
  // رمز ولي الأمر على تطبيق ابنه (بدل تليگرام): الرمز مشفر، والمحاولات الغلط تقفله نص ساعة
  guardian_pins: { key: "user_id", cols: nulls("hash", "method", "fails", "locked_until", "created", "face", "face_at") },
  // إشعارات المتصفح لتلفون ولي الأمر (اشتراك لكل تلفون)
  guardian_push: { key: ["user_id", "endpoint"], cols: nulls("keys", "created") },
  // المخزن: توفر كل منتج لكل منهج، والعدد (اختياري)، وحد التنبيه. و«بلّغني لما يتوفر»
  product_stock: { key: ["product_id", "lang"], cols: nulls("out", "count", "low", "alerted", "updated") },
  stock_wait: { key: ["product_id", "lang", "user_id"], cols: { created: null } },
  // باب الكادر بدون تليگرام: رابط ورمز لكل شخص، واشتراكات إشعاراته
  door_links: { key: "user_id", cols: nulls("ver", "hash", "fails", "locked_until", "label", "created") },
  door_push: { key: ["user_id", "endpoint"], cols: nulls("keys", "created") },
  // إشعارات الطلاب: مؤقت (يختفي بعد ما يقراه) أو دائمي (يبقى لحد ما ينمسح). aud: all / pilot / some (rule)
  // 🖼 الشريط الإعلاني برئيسية التطبيق لطلابنا (2026-12-04): aud all الكل، bought اللي شاري بس
  home_slides: { key: "id", auto: true, cols: nulls("image", "title", "link_url", "aud", "active", "ord", "created", "del") },
  notices: { key: "id", auto: true, cols: nulls("kind", "text", "image", "aud", "rule", "by_id", "created", "del", "voice", "link_url", "link_title", "send_to", "edited") },
  notice_reads: { key: ["notice_id", "user_id"], cols: { read_at: null } },
  // مشاهدات المحاضرات بالتطبيق: كل طالب وكل محاضرة، كم مرة شافها وكم دقيقة
  app_crashes: { key: "id", auto: true, cols: nulls("install", "uid", "kind", "model", "os", "ver", "screen", "error", "stack", "at", "home_at", "told") },
  lecture_views: { key: ["user_id", "lecture"], cols: nulls("title", "subject", "times", "percent", "first_at", "last_at") },
  grader_pay: { key: "user_id", cols: nulls("mandatory", "optional", "deduct", "chapters", "exams_off", "places", "fine", "fine_from", "weight") },
  grader_settlements: { key: "id", auto: true, cols: nulls("user_id", "n_mand", "n_opt", "n_obj", "amount", "forgiven", "created", "by_id", "fine_days", "fine_forgiven", "report") },
  objections: { key: "id", auto: true, cols: nulls("item_id", "user_id", "q", "text", "voice", "status", "old_mark", "new_mark", "reason", "created", "decided_at", "decided_by", "paid_id", "reopened") },
  grade_comments: { key: "id", auto: true, cols: nulls("lo", "hi", "text", "sticker_id", "created") },
  stickers: { key: "id", auto: true, cols: nulls("name", "file", "lo", "hi", "created") },
  comment_sent: { key: ["user_id", "comment_id"], cols: { at: null } },
  exam_answers: { key: "id", auto: true, cols: nulls("item_id", "q", "file", "created") },
  note_books: { key: "id", auto: true, cols: nulls("title", "chapter", "lang", "file", "pages", "ord", "created", "kind", "section", "sol") },
  note_ink: { key: ["user_id", "book_id", "page"], cols: { ink: null } },
  note_bookmarks: { key: ["user_id", "book_id"], cols: nulls("page", "at") },
  note_marks: { key: "id", auto: true, cols: nulls("book_id", "page", "y", "label", "video_id", "solution", "auto", "link") },
  note_videos: { key: "id", auto: true, cols: nulls("name", "lang", "file", "tg", "size", "created") },
  activity: { key: "id", auto: true, cols: nulls("user_id", "what", "created") },
  guardians: { key: ["guardian_id", "student_id"], cols: { created: null } },
  // مشتريات الطالب من التطبيق لكل سنة دراسية (لخصم طالب العام). kind: exams / lectures
  year_buys: { key: ["user_id", "year", "chapter", "kind"], cols: nulls("src", "created") },
  // التصويت: options وcenters نص JSON. shown: null ما تقرر، 1 النسب انرسلت للطلاب، 0 لا
  polls: { key: "id", auto: true, cols: nulls("question", "options", "centers", "gender", "status", "created", "by_id", "closed_at", "shown", "curr", "chapters", "acts", "applied", "reach", "buys") },
  poll_votes: { key: ["poll_id", "user_id"], cols: nulls("choice", "at") },
  company_settlements: { key: "id", auto: true, cols: nulls("from_id", "to_id", "n", "gross", "fees", "net", "created", "parts", "basis", "rets") },
};

export const keyCols = (table: string) => [SCHEMA[table].key].flat();
export const keyOf = (table: string, row: Row) => keyCols(table).map((k) => row[k]);
