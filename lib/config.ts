// الإعدادات: من متغيرات البيئة (.env.local) أو من ملف settings.txt القديم
import fs from "node:fs";
import path from "node:path";

export const AR_DIGITS: Record<string, string> = {};
"٠١٢٣٤٥٦٧٨٩".split("").forEach((c, i) => (AR_DIGITS[c] = String(i)));
"۰۱۲۳۴۵۶۷۸۹".split("").forEach((c, i) => (AR_DIGITS[c] = String(i)));
export const toLatinDigits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (c) => AR_DIGITS[c] ?? c);

export function parseSettingsText(text: string) {
  let token = "", admins: number[] = [], url = "";
  for (const line of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i < 0) continue;
    const k = line.slice(0, i).trim().toUpperCase();
    const v = line.slice(i + 1).trim().replace(/^"|"$/g, "").trim();
    if (k === "TOKEN") token = v;
    else if (["ADMIN", "ADMIN_ID", "ADMIN_IDS"].includes(k))
      admins = (toLatinDigits(v).match(/\d+/g) ?? []).map(Number);
    else if (["STORE", "STORE_URL"].includes(k)) url = v.startsWith("https://") ? v : "";
  }
  return { token, admins, url };
}

function load() {
  let { token, admins, url } = { token: "", admins: [] as number[], url: "" };
  const legacy = process.env.SETTINGS_FILE ?? path.join(process.cwd(), "settings.txt");
  if (fs.existsSync(legacy)) ({ token, admins, url } = parseSettingsText(fs.readFileSync(legacy, "utf8")));
  if (process.env.TOKEN) token = process.env.TOKEN;
  if (process.env.ADMIN) admins = (toLatinDigits(process.env.ADMIN).match(/\d+/g) ?? []).map(Number);
  if (process.env.STORE_URL) url = process.env.STORE_URL.startsWith("https://") ? process.env.STORE_URL : "";
  return { token, admins, url };
}

const s = load();
export const TOKEN = s.token;
export const ADMIN_IDS = s.admins;
export const STORE_URL = s.url;
export const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? "";
export const DB_PATH = process.env.DB_PATH ?? path.join(process.cwd(), "data", "store.db");

const ASSETS_DIR = process.env.ASSETS_DIR ?? path.join(process.cwd(), "assets");
const PUBLIC_DIR = process.env.PUBLIC_DIR ?? path.join(process.cwd(), "public");
export const BANNER = path.join(ASSETS_DIR, "banner.jpg");
export const SUCCESS = path.join(ASSETS_DIR, "success.jpg");
export const LOGO = path.join(PUBLIC_DIR, "logo.png");
export const FONT = path.join(PUBLIC_DIR, "boahmed.ttf");
export const PDF_DIR = process.env.PDF_DIR ?? path.join(process.cwd(), "data", "pdf");
export const CONTENT_DIR = process.env.CONTENT_DIR ?? path.join(process.cwd(), "data", "content");

export const DEFAULT_FEE = 5000;
export const CURRENCY = "د.ع";
export const AGREE_TIMES = 3;
export const NO_REFUND = "⚠️ <b>تنبيه مهم</b>\n\nجميع المشتريات <b>غير قابلة للإرجاع إطلاقاً ولأي سبب كان</b>.";
// فحوصات البوت القديم تضغط «موافق» 3 مرات بالمحادثة، فتطفي تنبيهات صفحة المتجر. على السيرفر تبقى شغالة دائماً
export const WORD_CHECK = process.env.NO_WORD_CHECK !== "1";
export const successText = (id: number) => `✅ <b>تم استلام طلبك بنجاح</b>  (رقم الطلب <b>#${id}</b>)\n\n` +
  "🚚 سيصلك الطلب خلال مدة من <b>12 ساعة إلى 48 ساعة</b>.\n\n" +
  "⚠️ وللتذكير: جميع المشتريات <b>غير قابلة للإرجاع إطلاقاً ولأي سبب كان</b>.";
export const orderReady = (id: number) => `🚚 <b>تم إرسال طلبك #${id} إلى شركة التوصيل.</b>\n\n` +
  "📞 سيتم الاتصال بك بأقرب وقت.";
export const WELCOME = "أهلاً بك في <b>كيوماث</b> 🌷\n\n" +
  "🛒 <b>المتجر</b>: محاضرات، امتحانات، ملازم\n" +
  "❓ <b>سؤال علمي</b>: اسأل قصي العميري عن أي محاضرة\n" +
  "📂 <b>أسئلتي</b>: أسئلتك وأجوبتها\n" +
  "👤 <b>معلوماتي</b>: معلوماتك المسجلة";
export const BULK_HELP = "📥 <b>إضافة منتجات دفعة وحدة</b>\n\n" +
  "أرسل رسالة وحدة بهذا الشكل:\n" +
  "• السطر اللي يبدي بعلامة <code>#</code> هو اسم القسم.\n" +
  "• تحته كل منتج بسطر: الاسم بعدين علامة <code>=</code> بعدين السعر.\n\n" +
  "<code># المحاضرات والامتحانات\n" +
  "المحاضرة الأولى مع امتحانها = 5000\n" +
  "المحاضرة الثانية مع امتحانها = 5000\n" +
  "# الملازم\n" +
  "ملزمة الفصل الأول = 15000</code>";

export const GOVS = ["بغداد", "البصرة", "نينوى", "أربيل", "النجف", "كربلاء", "بابل", "الأنبار", "ديالى",
  "ذي قار", "ميسان", "المثنى", "القادسية", "واسط", "صلاح الدين", "كركوك", "دهوك", "السليمانية"];
export const SIDES = ["الرصافة", "الكرخ"];
export const CURRS = ["عربي", "إنجليزي"];
export const GRADES = ["السادس العلمي", "الخامس العلمي"];
export const EXAMS = ["حضوري", "إلكتروني"];
export const GENDERS = ["بنين", "بنات"];
export const MODE_ICON: Record<string, string> = { both: "🔄 كليهما", in: "🏫 حضوري", online: "💻 إلكتروني" };
export const MODE_NEXT: Record<string, string> = { both: "in", in: "online", online: "both" };
export const DAYS = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]; // 0 = الاثنين
export const DAY_ORDER = [5, 6, 0, 1, 2, 3, 4];                                                // نعرضها من السبت
export const ORD_AR = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];
export const PERMS: Record<string, string> = {
  q: "❓ الأسئلة العلمية", orders: "🖨 طلبات التوصيل والطباعة", sales: "💵 البيع المباشر (بلا مكتبة)", company: "💰 حساب شركة التوصيل",
  applectures: "🎬 محاضرات التطبيق (الفصول والمحاضرات والاستنساخ)", products: "🛒 المنتجات والأسعار", fees: "🚚 أسعار التوصيل", online: "💻 الفصول الإلكترونية فقط",
  students: "🎓 الطلاب", msg: "📩 رسائل للطالب ولولي أمره (كتابة أو فويس)", centers: "🏫 المراكز الامتحانية",
  exams: "📄 إدارة الامتحانات", schedule: "🗓 إعدادات جدول الامتحانات", exception: "🔓 فتح امتحان فايت باستثناء", retake: "🔁 إعادة الامتحان", camup: "📷 رفع أوراق الحضوري بالكاميرا", signups: "📊 تسجيلات الفصول والرسائل الجماعية", birthdays: "🎂 أعياد ميلاد الطلاب", competition: "🏆 المنافسة: مجاميع الطلاب وترتيب المراكز", move: "⏩ تقديم موعد الامتحان", grade: "✍️ التصحيح", aicalib: "🎓 يصحح أول أوراق المواضيع قبل نظام التصحيح AI", objections: "✋ الرد على اعتراضات أوراقه", gnow: "🗺 خريطة الامتحان الحالي: نسخة كل مركز وفترة وجوابها النموذجي", gprep: "🗺 خريطة الامتحان الحالي والجاي بعده: نسخها وأجوبتها النموذجية",
  attend: "🎫 الحضوري: الحضور والطباعة والسكانر", asstudent: "👁 شوف البوت كطالب (يجرب مثل الطالب)", station: "🖨 طباعة الليبل للطالب (بجهاز البيع أو بالبلوتوث)", editgrade: "✏️ تعديل التصحيح والدرجات بعد الحفظ", gcheck: "👀 فحص المصححين: يقلب أوراق كل مصحح عشوائي", aireview: "🤖 مراجعة تصحيح الذكاء: أوراق كل مجموعة بصفحة وحدة، يعدل الدرجات ويوافق", qusay: "🧠 تصحيح قصي: صفحته وتجاربه (تصرف من رصيد الذكاء)", board: "📝 السبورة: يكتب ويدز شرحه لطلاب محاضرات الفصل", spend: "💰 الصرفية: شگد صرف الذكاء (الأسئلة العلمية والامتحانات)", qareview: "🔎 حلول الذكاء للأسئلة العلمية: يشوفها ويصلّحها (الحل المصلّح يوصل للطالب)", guardians: "👨‍👧 تنبيهات أولياء الأمور (ما استلموا الدرجة أو سووا بلوك، ووياها واتساب)", leave: "🚪 طلعوا من الامتحان: صفحة الطلاب اللي طلعوا برا صفحة الامتحان وهم يمتحنون", aiphoto: "📷 تنبيه: صورة معتمة أو مهزوزة بورقة عند نظام التصحيح AI",
  polls: "🗳 التصويت: يسوي تصويت ويشوف النتيجة بالأسماء ويقرر ينشرها",
  qafail: "🤖 تنبيه: الذكاء ما جاوب طلاب على أسئلتهم العلمية (رصيد أو خدمة واقفة)",
  studentvis: "👁 شنو يشوف الطالب بالبوت: يفتح مربعات البوت للطلاب أو يخفيها (البوت احتياط للتطبيق)",
  notices: "🔔 إشعارات الطلاب: يدز إشعار مؤقت أو دائمي ويمسحه",
  appcrash: "📱 تنبيه: التطبيق وگع أو ما فتح عند طالب (اسمه ونوع تلفونه والخطأ)",
  refund: "↩️ استرجاع فصل للطالب (يسد الفصل وينحسب المبلغ للمساعد اللي رجّعه)",
  money: "💸 المصروفات كلها: كل الدفع والتقرير والمصاريف (بدون أجور المساعدين)",
  expense: "🧾 يسجل مصروف (نوعه وصورة الوصل)، وإذا من فلوس البيع اللي بيده ينقص من اللي بذمته",
  content: "📰 المقالات والأسئلة الشائعة: يكتبها ويرتبها وينشرها (تطلع بالتطبيق للطالب قبل ما يشتري)",
  guardchange: "🔁 تغيير ولي الأمر: رابط جديد برقم تلفونه، وما ينربط إلا إذا رقم تليگرامه نفسه",
  paperwait: "📷 أوراق تنتظر الرفع: يصوّر ويرفع أوراق الطالب اللي نسى آيباده أو تلفونه وحل على ورقة",
  pledges: "🚦 الموقوفين بالسيطرة: يطبع ورقة التعهد، ويمسحها لو يرجّع الطالب بعد توقيع ولي أمره، ويطبع الشهادات",
};

export const BTN_HOME = "🏠 فتح القائمة";
export const BTN_SHOP = "🛒 المتجر";
export const BTN_CANCEL = "❌ إلغاء";
export const BTN_ADMIN = "⚙️ لوحة التحكم";
export const BTN_OPEN = "🛍 افتح المتجر";
export const BTN_REG = "📝 افتح فورمة التسجيل";
export const BTN_ASK = "❓ سؤال علمي";
export const BTN_MYQ = "📂 أسئلتي";
export const BTN_ME = "👤 معلوماتي";
export const BTN_OFFICE = "🏪 مكتبتي";
export const BTN_EXAMS = "📝 امتحاناتي";
export const BTN_SCAN = "📷 افتح الكاميرا";
export const BTN_EXIT_VIEW = "↩️ إنهاء التجربة كطالب";
export const BTN_EXIT_GRADER = "↩️ ارجع لحسابي";
export const AR_WORD = /^[ء-ْٰ-ۓ]+$/;

export const SEED_CURRIC = `# الأعداد المركبة | Complex Numbers
ما قبل إيجاد x و y | Before Finding x and y = 8
الجذور التربيعية | Square Roots = 2
المعادلة التربيعية | Quadratic Equation = 4
إيجاد قيم x و y | Finding x and y = 2
الأوميگا ω | Omega (Cube Roots of Unity) = 3
الصيغة القطبية وديموافر | Polar Form and De Moivre's Theorem = 6
أشكال آرگاند | Argand Diagrams = 1
# القطوع المخروطية | Conic Sections
القطع المكافئ | Parabola = 5
القطع الناقص والزائد | Ellipse & Hyperbola = 10
الربط | Linking = 4
الانسحاب | Translation = 3
# تطبيقات التفاضل | Applications of Differentiation
الاشتقاقات | Derivatives = 2
الساين والكوساين | Sine and Cosine = 2
المعدلات الزمنية | Related Rates = 8
رول والقيمة المتوسطة | Rolle's Theorem and the Mean Value Theorem = 4
التقريب | Approximation = 5
رسم الدوال | Curve Sketching = 7
الثوابت | Constants = 4
تطبيقات النهايات العظمى والصغرى | Applications of Maxima and Minima = 8
# التكامل | Integration
ممنوع أو مسموح | Allowed or Not Allowed = 4
المتفرقات | Miscellaneous = 2
ln والأسية | ln and Exponential = 2
الحجوم | Volume of Revolution = 1
تطبيقات فيزيائية | Physical Applications = 2
المجاميع العليا والسفلى | The Lower and Upper Rectangles = 3
الدالة المقابلة | Antiderivative = 1
المساحات | Area = 3
الساين والكوساين | Sine and Cosine = 6
# المعادلات التفاضلية | Differential Equations
الهل والإثبات | Verifying Solutions = 2
فصل المتغيرات | Separation of Variables = 3`;

export const SEED_CENTERS: [string, string, string[]][] = [
  ["بغداد", "المنصور", ["قمة النجاح للبنات", "قمة المنصور للبنين"]],
  ["بغداد", "الصليخ", ["قمة صليخ 2"]],
  ["بغداد", "البنوك", ["معهد قصي العميري"]],
  ["بغداد", "زيونة", ["معهد أثر"]],
];
