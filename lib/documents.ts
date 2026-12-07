// الملفات اللي يرسلها البوت: PDF الطلبات والقوائم، الوصولات، وبطاقة معلومات الطالب.
// تترسم من HTML بمتصفح Edge/Chrome/Chromium بدون واجهة.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import QRCode from "qrcode";
import { kvSet, one, type Row } from "./db.ts";
import type { RenderJob } from "./browserRender.ts";
import { LOGO, PDF_DIR, WORD_CHECK } from "./config.ts";
import { itemLabel } from "./orderRules.ts";
import { DEFAULT_FONTS, FONT_STACK, fontsCss, pageFonts, type FontChoice } from "./imgFonts.ts";
import { btn, esc, fileStamp, money, num, stamp } from "./util.ts";
import { upload, send, type Kb } from "./telegram.ts";
import { centerName, examLabel, orderItems, ordersByIds, placeOf, profileText, sellerLabel } from "./data.ts";

const run = promisify(execFile);
const ensureDir = () => fs.mkdirSync(PDF_DIR, { recursive: true });
const b64 = (p: string) => fs.readFileSync(p).toString("base64");
const logoTag = () => (fs.existsSync(LOGO) ? `<img src="data:image/png;base64,${b64(LOGO)}">` : "");
/** الإنجليزي والأرقام بخط واضح، والعربي يبقى بخط قصي العميري */

export function findBrowser(): string | null {
  if (process.env.CHROME_PATH) return fs.existsSync(process.env.CHROME_PATH) ? process.env.CHROME_PATH : null;
  const cands: string[] = [];
  for (const k of ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]) {
    const base = process.env[k];
    if (base) cands.push(path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(base, "Google", "Chrome", "Application", "chrome.exe"));
  }
  cands.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/snap/bin/chromium");
  const pw = path.join(os.homedir(), ".cache", "ms-playwright");
  if (fs.existsSync(pw)) {
    for (const d of fs.readdirSync(pw).filter((x) => x.startsWith("chromium-")).sort().reverse()) {
      cands.push(path.join(pw, d, "chrome-linux", "chrome"), path.join(pw, d, "chrome-linux64", "chrome"));
    }
  }
  return cands.find((p) => fs.existsSync(p)) ?? null;
}

/** على السيرفر ماكو متصفح منصب، فنستخدم النسخة اللي وية التطبيق */
async function packagedBrowser() {
  if (process.platform !== "linux" || process.env.CHROME_PATH) return null;
  try {
    const browser = await (await import("@sparticuz/chromium")).default.executablePath();
    // خطوط الوصولات (Segoe وTahoma) ما موجودة على السيرفر، وبدون خط عربي يطلع الكلام فارغ
    fs.cpSync(path.join(process.cwd(), "assets", "fonts"), path.join(os.tmpdir(), "fonts", "arabic"), { recursive: true });
    return browser;
  } catch (e) { console.error("Browser problem:", e); return null; }
}
async function renderPackaged(b: string, out: string, htmlPath: string, job: RenderJob) {
  const flags = ["--no-sandbox", "--no-zygote", "--single-process", "--in-process-gpu", "--disable-gpu", "--disable-dev-shm-usage", "--font-render-hinting=none"];
  fs.rmSync(out, { force: true });
  try {
    await (await import("./browserRender.ts")).browserRender(b, flags, htmlPath, out, job);
  } catch (e) { console.error("Render problem:", e); }
  return fs.existsSync(out) && fs.statSync(out).size > 1000;
}
async function render(out: string, profile: string, args: string[], htmlPath: string, job: RenderJob) {
  const installed = findBrowser();
  const b = installed ?? await packagedBrowser();
  if (!b) return false;
  if (!installed) return renderPackaged(b, out, htmlPath, job);
  const url = "file:///" + path.resolve(htmlPath).replace(/\\/g, "/").replace(/^\/+/, "");
  // نجرب بحماية المتصفح أول. بدونها بس إذا السيرفر ما يدعمها، حتى تبقى الوصولات تطلع
  const sandbox: string[][] = process.platform === "win32" ? [[]] : [[], ["--no-sandbox"]];
  for (const extra of sandbox) {
    for (const flag of ["--headless=new", "--headless"]) {
      try {
        fs.rmSync(out, { force: true });
        await run(b, [flag, ...extra, "--disable-gpu", ...args, "--user-data-dir=" + path.join(os.tmpdir(), profile), url], { timeout: 90_000 });
      } catch (e) { console.error("Render problem:", e); }
      if (fs.existsSync(out) && fs.statSync(out).size > 1000) return true;
    }
  }
  return false;
}
const htmlToPdf = (htmlPath: string, pdfPath: string) =>
  render(pdfPath, "qstore_pdf", ["--no-pdf-header-footer", "--print-to-pdf-no-header", "--print-to-pdf=" + pdfPath], htmlPath, { pdf: true });
const htmlToPng = (htmlPath: string, pngPath: string, w = 760, h = 1000) =>
  render(pngPath, "qstore_png", ["--hide-scrollbars", "--force-device-scale-factor=2", `--window-size=${w},${h}`, "--screenshot=" + path.resolve(pngPath)], htmlPath, { png: { w, h } });

// ---------- طلبات التوصيل: كل طلب بورقة A5 مستقلة
/** كود QR بوصل الطلب: الطالب يقراه لمن يوصله الطلب. يرجع {svg, code} أو null */
async function orderQr(oid: number) {
  const code = (await one("order_codes", { order_id: oid }))?.code as string | undefined;
  if (!code) return null;
  return { code, svg: await QRCode.toString(code, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) };
}

// 🧾 وصل التوصيل بالشكل ٤ اللي اختاره قصي العميري (2026-12-06): عمود كحلي يمين بيه الشعار ورقم الطلب والكود،
// والمعلومات والمنتجات يسار. المنهج الإنجليزي يبقى أخضر بشريط مخطط حتى المجهز ما يغلط، حتى لو انطبع أبيض وأسود
async function ordersHtml(orders: Row[]) {
  const logo = logoTag();
  const pages = await Promise.all(orders.map(async (o) => {
    const rows = orderItems(o).map((it) => `<tr><td>${esc(itemLabel(it))}</td><td class=n>${it.qty}</td><td class=n>${num(it.qty * it.price)}</td></tr>`).join("");
    const en = o.curr === "إنجليزي";
    const qr = await orderQr(o.id);
    const f = (label: string, v: unknown, cls = "") => v ? `<div class=f><label>${label}</label><b class="${cls}">${esc(v)}</b></div>` : "";
    return `<section class="page ${en ? "en" : "ar"}"><aside>${logo}<h1>متجر<br>قصي العميري</h1>
<div class=no><span>رقم الطلب</span><b>${o.id}</b></div><div class=dt>${esc(o.created)}</div><div class=cur>${en ? "ENGLISH<br>منهج إنجليزي" : "منهج عربي"}</div>
${qr ? `<div class=q>${qr.svg}</div><p><b>🔓 افتح طلبك بالتطبيق</b><br>من يوصلك الطلب: «🧾 مشترياتي» ← «📷 افتح الكاميرا» ووجهها على هذا الكود.</p><p class=code>أو اكتب الرقم: <b dir=ltr>${qr.code}</b></p>` : ""}</aside>
<main><div class=hd>الرياضيات · السادس الإعدادي</div>
${f("الاسم الرباعي", o.name, "big")}${f("المنهج", o.curr)}${f("المحافظة", placeOf(o))}${f("العنوان التفصيلي", o.area)}${f("الهاتف 1", o.phone1, "ph")}${f("الهاتف 2", o.phone2, "ph")}
<table><tr><th>المنتج</th><th class=n>العدد</th><th class=n>السعر</th></tr>${rows}
<tr class=s><td colspan=2>مجموع المنتجات</td><td class=n>${num(o.subtotal)}</td></tr>
<tr class=s><td colspan=2>التوصيل</td><td class=n>${num(o.fee)}</td></tr>
<tr class=t><td colspan=2>المبلغ الكلي</td><td class=n>${num(o.total)} د.ع</td></tr></table>
<div class=foot>⚠️ جميع المشتريات غير قابلة للإرجاع إطلاقاً ولأي سبب كان</div></main>
</section>`;
  }));
  return `<!doctype html><html lang=ar dir=rtl><head><meta charset=utf-8><style>${await pageFonts()}
@page{size:A5;margin:0}
html,body{margin:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:${FONT_STACK};color:#101929}
.page{width:148mm;height:210mm;box-sizing:border-box;display:flex;overflow:hidden;page-break-after:always;break-after:page;background:#fff}
.page:last-child{page-break-after:auto;break-after:auto}
aside{width:46mm;flex:none;box-sizing:border-box;background:#141F33;color:#fff;padding:7mm 4mm;text-align:center;border-left:1.6mm solid #F9C445}
aside img{height:16mm}
aside h1{font-size:15px;color:#F9C445;margin:6px 0 10px;line-height:1.4}
.no{border:2px solid #F9C445;border-radius:12px;padding:4px}.no span{display:block;font-size:10px;color:#cfd7e6}.no b{font-size:30px;line-height:1.2}
.dt{font-size:10px;color:#cfd7e6;margin-top:6px;direction:ltr}
.cur{margin:9px auto;background:#F9C445;color:#141F33;font-weight:900;border-radius:8px;padding:3px;font-size:13px}
aside .q{background:#fff;border-radius:10px;padding:5px;width:32mm;height:32mm;margin:12px auto 4px;box-sizing:border-box}
aside .q svg{width:100%;height:100%;display:block}
aside p{font-size:9.5px;color:#cfd7e6;line-height:1.6;margin:4px 0}aside p b{color:#fff}
aside .code b{color:#F9C445;font-size:19px;letter-spacing:2px}
main{flex:1;padding:7mm 6mm;box-sizing:border-box}
.hd{font-weight:900;font-size:16px;color:#141F33;border-bottom:3px solid #F9C445;padding-bottom:4px;margin-bottom:2px}
.f{padding:4px 0;border-bottom:1px solid #eceef2}.f label{display:block;font-size:9.5px;color:#7a8296}.f b{font-size:13.5px}
.f .big{font-size:15.5px}.f .ph{direction:ltr;unicode-bidi:isolate;letter-spacing:.5px;font-weight:800}
table{width:100%;border-collapse:collapse;font-size:12px;margin-top:9px}
td,th{padding:5px 6px;text-align:right;border-bottom:1px solid #e6e8ee}
th{background:#f1f2f5;color:#141F33;border-bottom:2px solid #141F33}
.n{text-align:center;white-space:nowrap}
.s td{font-size:11.5px;color:#555}
.t td{background:#141F33;color:#F9C445;font-weight:900;font-size:14.5px;border-color:#141F33}
.foot{margin-top:9px;font-size:10px;text-align:center;color:#8a2a20;border:1px dashed #d98b80;border-radius:8px;padding:4px}
/* المنهج الإنجليزي: العمود أخضر بشريط مخطط والجدول أخضر */
.en aside{background:#0b5d3b;border-left-color:#7fd1a4}
.en aside h1,.en .no b{color:#fff}.en .no{border-color:#7fd1a4}
.en .cur{background:repeating-linear-gradient(45deg,#fff,#fff 6px,#c9ecd6 6px,#c9ecd6 12px);color:#0b5d3b;font-size:14px;letter-spacing:.5px}
.en main{background:#f3fbf6}.en .hd{border-bottom-color:#0b5d3b}
.en th{background:#c9ecd6;border-bottom-color:#0b5d3b}.en .t td{background:#0b5d3b;color:#fff;border-color:#0b5d3b}
</style></head><body>${pages.join("")}</body></html>`;
}

export async function sendOrdersPdf(chat: number, ids: number[], reprint = false) {
  const orders = await ordersByIds(ids);
  ensureDir();
  const name = "orders_" + fileStamp();
  const hp = path.join(PDF_DIR, name + ".html"), pp = path.join(PDF_DIR, name + ".pdf");
  fs.writeFileSync(hp, await ordersHtml(orders), "utf8");
  const bid = String(Math.floor(Date.now() / 1000));
  await kvSet("batch_" + bid, orders.map((o) => o.id).join(","));
  const kb: Kb = reprint ? [] : [[btn("✅ تم الطباعة (إخفاؤها)", "a:done:" + bid)], [btn("↩️ لا، خليها", "a:keep")]];
  const markup = JSON.stringify({ inline_keyboard: kb });
  const cap = `🖨 ${reprint ? "إعادة طباعة" : "ملف"} ${orders.length} طلب: ${orders.map((o) => "#" + o.id).join("، ")}` + (reprint ? "" : "\n\nاطبعه، وبعد الطباعة اضغط «تم الطباعة» حتى تختفي من الطلبات الجديدة.");
  const r = await htmlToPdf(hp, pp)
    ? await upload("sendDocument", { chat_id: String(chat), caption: cap, reply_markup: markup }, "document", pp, name + ".pdf", "application/pdf")
    : await upload("sendDocument", { chat_id: String(chat), caption: cap + "\n\n(افتح الملف بالمتصفح واضغط Ctrl + P حتى تطبعه أو تحفظه PDF)", reply_markup: markup },
      "document", hp, name + ".html", "text/html");
  if (!r) await send(chat, "⚠️ ما گدرت أرسل الملف. تلگاه بمجلد البوت داخل مجلد data/pdf.", { kb });
  return !!r;
}

/** 🖨 ملف طلبات التوصيل كصفحة HTML تنفتح بالتطبيق نفسه (طلبه 2026-12-02: «ليش على البوت؟») */
export async function ordersPageHtml(ids: number[]) {
  return await ordersHtml(await ordersByIds(ids));
}

/** 💾 ملف الطلبات PDF حتى ينحفظ بدل ما ينطبع (طلبه 2026-12-06: «احياناً أريد حفظ، بس طباعة اكو») */
export async function ordersPdfFile(ids: number[]) {
  ensureDir();
  const name = "orders_" + fileStamp();
  const hp = path.join(PDF_DIR, name + ".html"), pp = path.join(PDF_DIR, name + ".pdf");
  fs.writeFileSync(hp, await ordersHtml(await ordersByIds(ids)), "utf8");
  return await htmlToPdf(hp, pp) ? { path: pp, name: name + ".pdf" } : null;
}

// ---------- قائمة عامة PDF
export async function listPdf(chat: number, title: string, headers: string[], rows: unknown[][], fname: string) {
  const f = await listPdfFile(title, headers, rows, fname);
  return !!await upload("sendDocument", { chat_id: String(chat), caption: title }, "document", f.path, f.name, f.type);
}
/** نفس الكشف كملف على القرص (للي يفتحه بالصفحة نفسها، مثل جهاز البيع بلا تليگرام) */
export async function listPdfFile(title: string, headers: string[], rows: unknown[][], fname: string) {
  const th = headers.map((h) => `<th>${esc(h)}</th>`).join("");
  const tr = rows.map((r, i) => `<tr><td class=n>${i + 1}</td>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("");
  const htm = `<!doctype html><html lang=ar dir=rtl><head><meta charset=utf-8><style>${await pageFonts()}@page{size:A4;margin:12mm}
body{font-family:${FONT_STACK};color:#101929}
.h{display:flex;align-items:center;gap:12px;background:#101929;color:#F9C445;padding:8px 14px;border-radius:10px;border-bottom:4px solid #CEA239}
.h img{height:44px}.h b{font-size:18px}.h span{color:#cfd7e6;font-size:11px;display:block}
table{width:100%;border-collapse:collapse;margin-top:10px;font-size:12px}th{background:#101929;color:#fff;padding:6px}
td{border:1px solid #d9dde5;padding:5px 7px}tr:nth-child(even) td{background:#f6f7fa}.n{text-align:center;width:28px}
</style></head><body><div class=h>${logoTag()}<div><b>${esc(title)}</b><span>العدد: ${rows.length} — ${stamp()}</span></div></div>
<table><tr><th>#</th>${th}</tr>${tr}</table></body></html>`;
  ensureDir();
  const base = path.join(PDF_DIR, `${fname}_${fileStamp()}`);
  fs.writeFileSync(base + ".html", htm, "utf8");
  if (await htmlToPdf(base + ".html", base + ".pdf")) return { path: base + ".pdf", name: fname + ".pdf", type: "application/pdf" };
  return { path: base + ".html", name: fname + ".html", type: "text/html; charset=utf-8" };
}

// ---------- بطاقة معلومات الطالب (صورة)
async function profileCardHtml(s: Row, title: string) {
  const rows: [string, string, unknown][] = [["👤", "الاسم", s.name], ["📘", "المنهج", s.curr],
    ["🎓", "صفك بالمدرسة", s.grade], ["📍", "المحافظة", placeOf(s)], ["🏘", "العنوان", s.area],
    ["📞", "الهاتف الأول", s.phone1], ["📞", "الهاتف الثاني", s.phone2], ["📝", "نوع الامتحان", s.exam ?? ""]];
  if (s.exam === "حضوري") rows.push(["🏫", "المركز الامتحاني", await centerName(s.center_id) || "—"]);
  const tr = rows.map(([i, k, v]) => `<tr><td class="k"><span>${i}</span>${esc(k)}</td><td class="v${k.startsWith("الهاتف") ? " ltr" : ""}">${esc(v)}</td></tr>`).join("");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${await pageFonts()}
*{box-sizing:border-box}html{background:#101929}html,body{margin:0;width:760px;overflow:hidden}
body{font-family:${FONT_STACK};color:#F4F1E8;
background:radial-gradient(ellipse at 50% 0%,rgba(249,196,69,.20),transparent 55%),linear-gradient(180deg,#14203a,#101929 40%);
display:flex;flex-direction:column;align-items:center;padding:24px 30px 40px;min-height:1200px}
.top{text-align:center}.top img{height:92px;filter:drop-shadow(0 8px 18px rgba(0,0,0,.5))}
.top h1{margin:0;font-size:38px;font-weight:800;letter-spacing:2px;color:#F9C445}
.top p{margin:2px 0 0;font-family:${FONT_STACK};font-size:23px;color:#cfd7e6}
.card{width:100%;margin-top:16px;background:#162238;border:1px solid #2a3b5c;border-radius:24px;overflow:hidden;box-shadow:0 14px 30px rgba(0,0,0,.35)}
.card h2{margin:0;padding:12px 22px;font-size:24px;font-weight:800;color:#101929;background:linear-gradient(90deg,#F9C445,#CEA239)}
table{width:100%;border-collapse:collapse}td{padding:11px 22px;border-top:1px solid #2a3b5c;font-size:21px;vertical-align:middle}
td.k{width:38%;color:#9fb0c9;font-weight:600;white-space:nowrap}td.k span{display:inline-block;width:38px}
td.v{font-weight:700}td.ltr{direction:ltr;text-align:right;letter-spacing:1px}td em{font-style:normal;font-size:17px;opacity:.75}
tr:nth-child(even) td{background:rgba(255,255,255,.025)}
.foot{margin:12px 16px 16px;padding:10px 16px;border-radius:14px;border:1px dashed #CEA239;background:rgba(249,196,69,.08);font-size:17px;line-height:1.6;color:#e9e3d2}
</style></head><body>
<div class="top">${logoTag()}<h1>QMath</h1><p>قصي العميري</p></div>
<div class="card"><h2>${esc(title)}</h2><table>${tr}</table>
<div class="foot">🔒 معلوماتك مقفولة، ولتغيير أي معلومة تواصل ويا قصي العميري.</div></div>
</body></html>`;
}

/** يرسل معلومات الطالب كبطاقة ملونة (صورة)، وإذا ما صار يرسلها نص */
export async function sendProfileCard(chat: number, s: Row, title: string, caption: string, replyKb: unknown) {
  try {
    ensureDir();
    const hp = path.join(PDF_DIR, `card_${chat}.html`), pp = path.join(PDF_DIR, `card_${chat}.png`);
    const html = await profileCardHtml(s, title);
    // نفس البطاقة ما تنرسم مرتين: الرسم يفتح متصفح، والضغط المتكرر لازم ما يكلف شي
    const cached = fs.existsSync(pp) && fs.existsSync(hp) && fs.readFileSync(hp, "utf8") === html;
    if (!cached) fs.writeFileSync(hp, html, "utf8");
    if (cached || await htmlToPng(hp, pp, 760, s.exam === "حضوري" ? 960 : 905)) {
      const r = await upload("sendPhoto", { chat_id: String(chat), caption, parse_mode: "HTML", reply_markup: JSON.stringify(replyKb) }, "photo", pp, "card.png", "image/png");
      if (r) return r;
    }
  } catch (e) { console.error(e); }
  return send(chat, "<b>📋 معلوماتك</b>\n\n" + await profileText(s) + "\n\n" + caption, { replyKb });
}

// ---------- بطاقة الدرجة: توصل للطالب وولي أمره بعد التصحيح (الأوراق نفسها بصفحة امتحاناتي)
export type GradeCard = { name: string; exam: string; center: string; total: number; at: string; sticker?: string; quote?: string };
/** 🎟 بطاقة الدرجة بالشكل ٢ (اختاره قصي العميري 2026-12-06): مثل التطبيق، كحلية، الدرجة حلقة ذهبية تمتلي بقد الدرجة ويمها الملصق،
 *  والمعلومات مربعات مثل أزرار الكيبورد، وكلمة قصي العميري ببطاقة بخط ذهبي على الجنب. بلا أخضر */
export function gradeCardHtml(c: GradeCard, css = fontsCss()) {
  const t = Math.max(0, Math.min(100, Number(c.total) || 0));
  const C = 628, off = Math.round(C * (1 - t / 100));
  const tile = (k: string, v: string) => `<div class="tile"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
${css}
*{box-sizing:border-box}html,body{margin:0;width:760px;background:#101929;color:#F4F1E8;font-family:${FONT_STACK}}
body{background:linear-gradient(180deg,#162238,#101929);padding:30px 30px 34px}
.hd{display:flex;align-items:center;gap:16px}.hd img{height:86px;filter:drop-shadow(0 6px 14px rgba(0,0,0,.45))}
.hd b{display:block;font-size:42px;font-weight:800;color:#fff;line-height:1.3}.hd span{font-size:24px;color:#9fb0c9}
.box{margin-top:26px;background:#162238;border:1px solid #2a3b5c;border-top:6px solid #F9C445;border-radius:24px;padding:26px;display:flex;align-items:center;justify-content:${c.sticker ? "space-between" : "center"};gap:24px}
.ring{width:250px;height:250px;position:relative;flex:none}.ring svg{position:absolute;inset:0}
.ring .t{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.ring b{font-family:${FONT_STACK};font-size:96px;line-height:1;color:#F9C445;font-weight:800}.ring span{font-family:${FONT_STACK};font-size:26px;color:#9fb0c9;font-weight:700}
.stk{width:220px;height:220px;object-fit:contain;filter:drop-shadow(0 8px 16px rgba(0,0,0,.5));margin-inline-end:20px}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:22px}
.tile{border-radius:18px;background:linear-gradient(180deg,#26375c,#1d2c47);border:1px solid #33476e;box-shadow:0 6px 0 #CEA239;padding:14px 18px;margin-bottom:6px}
.tile .k{font-size:20px;color:#9fb0c9}.tile .v{font-size:25px;color:#fff;font-weight:700;line-height:1.4}
.q{margin-top:22px;background:#162238;border:1px solid #2a3b5c;border-right:7px solid #F9C445;border-radius:16px;padding:16px 22px;font-size:26px;line-height:1.6;color:#e6ecf7}
.q em{display:block;font-style:normal;font-size:19px;color:#F9C445;font-weight:700}
</style></head><body>
<div class="hd">${logoTag()}<div><b>قصي العميري</b><span>نتيجة الامتحان</span></div></div>
<div class="box"><div class="ring"><svg viewBox="0 0 250 250"><circle cx="125" cy="125" r="100" fill="none" stroke="#2a3b5c" stroke-width="18"/><circle cx="125" cy="125" r="100" fill="none" stroke="#F9C445" stroke-width="18" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}" transform="rotate(-90 125 125)"/></svg><div class="t"><b>${c.total}</b><span>من 100</span></div></div>${c.sticker ? `<img class="stk" src="${c.sticker}">` : ""}</div>
<div class="tiles">${tile("الطالب", c.name)}${tile("الامتحان", c.exam)}${tile("المركز", c.center)}${tile("وقت الامتحان", c.at)}</div>
${c.quote ? `<div class="q"><em>كلمة قصي العميري</em>${esc(c.quote)}</div>` : ""}
</body></html>`;
}
/** يرسم بطاقة الدرجة صورة. إذا ما صار الرسم يرجع null، والمرسل يدز نص بدالها */
export async function gradeCardPng(item: number, c: GradeCard, tag = ""): Promise<Buffer | null> {
  try {
    ensureDir();
    const hp = path.join(PDF_DIR, `grade_${item}${tag}.html`), pp = path.join(PDF_DIR, `grade_${item}${tag}.png`);
    fs.writeFileSync(hp, gradeCardHtml(c, await pageFonts()), "utf8");
    // المقولة جوة البطاقة: الصورة تطول بقدر سطورها
    const quoteH = cardQuoteH(c.quote);
    if (await htmlToPng(hp, pp, 760, cardH(c) + quoteH)) return fs.readFileSync(pp);
  } catch (e) { console.error(e); }
  return null;
}

/** طول المقولة جوة البطاقة: بعض الخطوط أعرض، فنحسب 36 حرف بالسطر حتى ما تنقص */
const cardQuoteH = (q?: string) => (q ? 90 + Math.ceil(q.length / 40) * 42 : 0);
/** طول البطاقة بلا المقولة: المعلومات الطويلة (اسم الامتحان) تنزل سطر ثاني */
const cardH = (c: GradeCard) => 700 + (Math.max(String(c.name).length, String(c.exam).length) > 24 ? 40 : 0) + (String(c.at).length > 24 ? 40 : 0);
/** بطاقة درجة تجريبية بخط معين، لصفحة اختيار الخط */
export async function gradeCardSample(f: Partial<FontChoice>): Promise<Buffer | null> {
  try {
    ensureDir();
    const hp = path.join(PDF_DIR, "grade_sample.html"), pp = path.join(PDF_DIR, "grade_sample.png");
    const c: GradeCard = { name: "زينب علي حسين جاسم", exam: "قبل x & y المحاضرة (1 & 2) · Mid-Year Exam", center: "الإلكتروني", total: 84, at: "السبت 3/1/2027 · 5:00 PM", quote: "گلي شنو صعب عليك؟ چان أحسن لو تدرس أكثر، بس إنت للأحلى." };
    fs.writeFileSync(hp, gradeCardHtml(c, fontsCss({ ar: f.ar || DEFAULT_FONTS.ar, en: f.en || DEFAULT_FONTS.en })), "utf8");
    if (await htmlToPng(hp, pp, 760, cardH(c) + cardQuoteH(c.quote))) return fs.readFileSync(pp);
  } catch (e) { console.error(e); }
  return null;
}

// ---------- صورة الشخصية ويا كتابة صاحب البوت بفقاعة كلام فوكها
/** عرض وارتفاع الصورة من بدايتها (PNG أو JPG). غيرها: نسبة 3:4 */
export function imageSize(b: Buffer): { w: number; h: number } {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return { w: 900, h: 1200 };
}
export function bubbleHtml(src: string, text: string, w: number, h: number, css = fontsCss()) {
  const n = text.length, size = Math.round((n <= 40 ? 0.052 : n <= 90 ? 0.042 : 0.033) * w);
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
${css}
*{box-sizing:border-box}html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#111}
img{display:block;width:${w}px;height:${h}px}
.b{position:absolute;top:${Math.round(w * 0.02)}px;right:${Math.round(w * 0.02)}px;width:${Math.round(w * 0.46)}px;padding:${Math.round(w * 0.04)}px ${Math.round(w * 0.035)}px;background:#fff;border:${Math.max(3, Math.round(w * 0.005))}px solid #000;border-radius:50%;color:#000;text-align:center;white-space:pre-wrap;font-family:${FONT_STACK};font-size:${size}px;line-height:1.35}
.b:after{content:"";position:absolute;left:12%;bottom:-${Math.round(w * 0.045)}px;border-top:${Math.round(w * 0.06)}px solid #000;border-right:${Math.round(w * 0.05)}px solid transparent}
</style></head><body><img src="${src}"><div class="b">${esc(text)}</div></body></html>`;
}
/** يرسم الكتابة بفقاعة على الصورة. إذا ما صار الرسم يرجع null، والمرسل يدز الصورة والكتابة كل وحدة لحالها */
export async function bubblePng(img: Buffer, type: string, text: string, tag: string): Promise<Buffer | null> {
  try {
    ensureDir();
    const s = imageSize(img);
    const w = 900, h = Math.min(1600, Math.round((s.h / s.w) * w));
    const hp = path.join(PDF_DIR, `bubble_${tag}.html`), pp = path.join(PDF_DIR, `bubble_${tag}.png`);
    fs.writeFileSync(hp, bubbleHtml(`data:${type};base64,${img.toString("base64")}`, text, w, h, await pageFonts()), "utf8");
    if (await htmlToPng(hp, pp, w, h)) return fs.readFileSync(pp);
  } catch (e) { console.error(e); }
  return null;
}

// ---------- الوصولات
/** وصل ورقي لطابعة الوصولات (عرض 58 ملم) */
async function receiptPaperHtml(o: Row, items: Row[]) {
  const rows = items.map((it) => `<tr><td>${esc(itemLabel(it))}</td><td class="n">${it.qty}</td><td class="n">${num(it.qty * it.price)}</td></tr>`).join("");
  const logo = fs.existsSync(LOGO) ? `<img class="logo" src="data:image/png;base64,${b64(LOGO)}">` : "";
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${await pageFonts()}
@page{size:58mm ${130 + 17 * items.length}mm;margin:0}
*{box-sizing:border-box}body{margin:0;width:58mm;padding:3mm 2.5mm;font-family:${FONT_STACK};color:#000;font-size:10.5pt}
.c{text-align:center}.logo{height:15mm;filter:grayscale(1) contrast(1.6)}
h1{margin:1mm 0 0;font-size:15pt;letter-spacing:.5px;font-family:${FONT_STACK}}
.sub{font-size:9.5pt}.hr{border-top:1.4px dashed #000;margin:2mm 0}
.kv{display:flex;justify-content:space-between;font-size:9.5pt;line-height:1.55}
table{width:100%;border-collapse:collapse;font-size:9.5pt}th{border-bottom:1.2px solid #000;padding:1mm 0;text-align:right}
td{padding:1.1mm 0;vertical-align:top;border-bottom:.6px dotted #000}.n{text-align:left;white-space:nowrap;padding-right:1.5mm;direction:ltr}
.tot{display:flex;justify-content:space-between;font-size:13pt;font-weight:bold;margin-top:2mm}
.note{font-size:8.5pt;text-align:center;margin-top:2mm;line-height:1.5}
</style></head><body>
<div class="c">${logo}<h1>QMath</h1><div class="sub">قصي العميري — رياضيات السادس العلمي</div></div>
<div class="hr"></div>
<div class="c" style="font-weight:bold">وصل بيع رقم #${o.id}</div>
<div class="kv"><span>التاريخ</span><span dir="ltr">${esc(o.created)}</span></div>
<div class="kv"><span>الطالب</span><span>${esc(o.name)}</span></div>
<div class="kv"><span>الهاتف</span><span dir="ltr">${esc(o.phone1)}</span></div>
<div class="kv"><span>الامتحان</span><span style="text-align:left">${esc(await examLabel(o.user_id))}</span></div>
<div class="kv"><span>البائع</span><span>${esc(await sellerLabel(o))}</span></div>
<div class="hr"></div>
<table><tr><th>المنتج</th><th class="n">العدد</th><th class="n">المبلغ</th></tr>${rows}</table>
<div class="tot"><span>المجموع</span><span dir="ltr">${num(o.total)} د.ع</span></div>
<div class="hr"></div>
<div class="note">جميع المشتريات غير قابلة للإرجاع<br>شكراً لك 🌷</div>
</body></html>`;
}

/** وصل إلكتروني ملون يوصل للطالب بالبوت */
async function receiptCardHtml(o: Row, items: Row[]) {
  const rows = items.map((it) => `<tr><td>${esc(itemLabel(it))}</td><td class="n">× ${it.qty}</td><td class="m">${money(it.qty * it.price)}</td></tr>`).join("");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${await pageFonts()}
*{box-sizing:border-box}html{background:#101929}html,body{margin:0;width:760px;overflow:hidden}
body{font-family:${FONT_STACK};color:#F4F1E8;min-height:1600px;padding:24px 30px 40px;
background:radial-gradient(ellipse at 50% 0%,rgba(249,196,69,.20),transparent 55%),linear-gradient(180deg,#14203a,#101929 40%)}
.top{text-align:center}.top img{height:86px;filter:drop-shadow(0 8px 18px rgba(0,0,0,.5))}
.top h1{margin:0;font-size:36px;font-weight:800;letter-spacing:2px;color:#F9C445}
.top p{margin:0;font-family:${FONT_STACK};font-size:22px;color:#cfd7e6}
.card{margin-top:16px;background:#162238;border:1px solid #2a3b5c;border-radius:24px;overflow:hidden;box-shadow:0 14px 30px rgba(0,0,0,.35)}
.card h2{margin:0;padding:12px 22px;font-size:24px;font-weight:800;color:#101929;background:linear-gradient(90deg,#F9C445,#CEA239);display:flex;justify-content:space-between}
.info{display:flex;flex-wrap:wrap;gap:6px 24px;padding:14px 22px;font-size:19px;color:#cfd7e6;border-bottom:1px solid #2a3b5c}.info b{color:#F4F1E8}
table{width:100%;border-collapse:collapse}td{padding:12px 22px;border-top:1px solid #2a3b5c;font-size:20px;font-weight:600}
td.n{color:#9fb0c9;white-space:nowrap;direction:ltr;text-align:center}td.m{color:#F9C445;white-space:nowrap;text-align:left;direction:ltr}
tr:nth-child(even) td{background:rgba(255,255,255,.025)}
.tot{display:flex;justify-content:space-between;align-items:center;padding:14px 22px;background:#1d2c47;font-size:26px;font-weight:800;color:#F9C445}
.ok{margin:14px 16px 16px;padding:10px 16px;border-radius:14px;border:1px dashed #CEA239;background:rgba(249,196,69,.08);font-size:17px;line-height:1.6;text-align:center}
</style></head><body>
<div class="top">${logoTag()}<h1>QMath</h1><p>قصي العميري</p></div>
<div class="card"><h2><span>🧾 وصل الشراء</span><span dir="ltr">#${o.id}</span></h2>
<div class="info"><span>👤 <b>${esc(o.name)}</b></span><span>📅 <b dir="ltr">${esc(o.created)}</b></span><span>🏪 البائع: <b>${esc(await sellerLabel(o))}</b></span><span>📝 الامتحان: <b>${esc(await examLabel(o.user_id))}</b></span></div>
<table>${rows}</table>
<div class="tot"><span>💰 المجموع</span><span dir="ltr">${money(o.total)}</span></div>
<div class="ok">✅ تم الدفع والاستلام · شكراً لك 🌷<br>جميع المشتريات غير قابلة للإرجاع</div></div>
</body></html>`;
}

/** يرسم الوصل الملون ويرسله كصورة. يرجع false إذا ما صار */
export async function receiptImageFile(o: Row, items: Row[]) {
  ensureDir();
  const ch = path.join(PDF_DIR, `rc_${o.id}.html`), cp = path.join(PDF_DIR, `rc_${o.id}.png`);
  fs.writeFileSync(ch, await receiptCardHtml(o, items), "utf8");
  return await htmlToPng(ch, cp, 760, 640 + 100 * items.length) ? cp : null;
}
export async function sendReceiptImage(chat: number, o: Row, items: Row[], caption: string) {
  const cp = await receiptImageFile(o, items);
  if (!cp) return false;
  return !!await upload("sendPhoto", { chat_id: String(chat), caption, parse_mode: "HTML" }, "photo", cp, "receipt.png", "image/png");
}

/** نفس الوصل الملون مال الطالب، يوصل للبائع حتى يدزه لأي أحد */
export async function sendColorReceipt(chat: number, oid: number) {
  const o = await one("orders", { id: oid, printed: 3 });
  if (!o) return false;
  if (await sendReceiptImage(chat, o, orderItems(o), `🖼 وصل بيع #${oid} — ${esc(o.name)}`)) return true;
  await send(chat, "⚠️ ما گدرت أسوي الصورة.");
  return false;
}

/** وصل A5 بإطار، للطابعة الكبيرة */
async function receiptFramedHtml(o: Row, items: Row[]) {
  const rows = items.map((it) => `<tr><td>${esc(itemLabel(it))}</td><td class=n>${it.qty}</td><td class=n>${num(it.qty * it.price)}</td></tr>`).join("");
  return `<!doctype html><html lang=ar dir=rtl><head><meta charset=utf-8><style>${await pageFonts()}
@page{size:A5;margin:8mm}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:${FONT_STACK};color:#101929}
.fr{box-sizing:border-box;min-height:190mm;padding:5mm;border:4px double #CEA239;border-radius:10px}
.head{display:flex;align-items:center;gap:10px;background:#101929;border-radius:10px;padding:8px 12px;border-bottom:4px solid #CEA239}
.head img{height:48px}.head h1{flex:1;margin:0;font-size:20px;color:#F9C445}.head b{color:#F9C445;font-size:20px}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}td,th{padding:7px 9px;border:1px solid #d9dde5;text-align:right}
.info th{background:#FFF3CF;width:80px}.items th{background:#101929;color:#fff;border-color:#101929}.n{text-align:center;white-space:nowrap}
.t td{background:#F9C445;font-weight:800;font-size:16px;border-color:#CEA239}
.foot{margin-top:12px;text-align:center;font-size:11px;color:#8a2a20;border:1px dashed #d98b80;border-radius:8px;padding:6px}
</style></head><body><div class=fr>
<div class=head>${logoTag()}<h1>وصل بيع QMath</h1><b>#${o.id}</b></div>
<table class=info><tr><th>الطالب</th><td>${esc(o.name)}</td></tr><tr><th>الهاتف</th><td dir=ltr style="text-align:right">${esc(o.phone1)}</td></tr>
<tr><th>التاريخ</th><td dir=ltr style="text-align:right">${esc(o.created)}</td></tr><tr><th>الامتحان</th><td>${esc(await examLabel(o.user_id))}</td></tr><tr><th>البائع</th><td><b>${esc(await sellerLabel(o))}</b></td></tr></table>
<table class=items><tr><th>المنتج</th><th class=n>العدد</th><th class=n>المبلغ</th></tr>${rows}<tr class=t><td colspan=2>المجموع</td><td class=n>${num(o.total)} د.ع</td></tr></table>
<div class=foot>جميع المشتريات غير قابلة للإرجاع — شكراً لك 🌷</div>
</div></body></html>`;
}

/** وصل للطباعة (بس إذا طلبه البائع): 58 ملم لطابعة الوصولات، أو A5 بإطار */
export async function sendPaperReceipt(chat: number, oid: number, framed = false) {
  const o = await one("orders", { id: oid, printed: 3 });
  if (!o) { await send(chat, "⚠️ البيعة غير موجودة."); return false; }
  ensureDir();
  const base = framed ? `receipt_framed_${oid}` : `receipt_${oid}`;
  const hp = path.join(PDF_DIR, base + ".html"), pp = path.join(PDF_DIR, base + ".pdf");
  fs.writeFileSync(hp, framed ? await receiptFramedHtml(o, orderItems(o)) : await receiptPaperHtml(o, orderItems(o)), "utf8");
  const caption = framed ? `📄 وصل بيع #${oid} بإطار` : `🧾 وصل بيع #${oid} (عرض 58)\n🖨 افتح الملف ← ⋮ ← Print ← طابعة SUNMI`;
  if (await htmlToPdf(hp, pp)) return !!await upload("sendDocument", { chat_id: String(chat), caption }, "document", pp, `receipt_${oid}.pdf`, "application/pdf");
  if (!WORD_CHECK) return false;   // فحوصات البوت القديم
  // إذا الرسم ما صار، يبقى الملف يوصل ويفتح بالمتصفح
  return !!await upload("sendDocument", { chat_id: String(chat), caption: caption + "\n\n(افتح الملف بالمتصفح واطبعه من هناك)" }, "document", hp, `receipt_${oid}.html`, "text/html");
}

// ---------- سؤال مكتوب من الوورد كصورة: لورقة «✏️ اكتب بالقلم»
/**
 * المعادلات ($…$) ترتسم بـ KaTeX، والكلام العربي يبقى RTL، وكل قطعة إنجليزية/رياضية بالنص العادي تنعزل LTR،
 * حتى «(2 + 3i)(1 − i)» ما تنگلب، و«9 سنتيمتر» يبقى الرقم قبل الكلمة. ^{…} المكتوبة بالنص تصير أس صغير
 */
export function questionHtml(text: string, lang: "ar" | "en", css: string, katexCss: string, katexHtml: (tex: string) => string) {
  // القطع الإنجليزية تنعزل، وكل قطعة تتنظف (esc) وحدها حتى «&amp;» ما ينقسم
  const ISO = /[A-Za-z0-9(\[|√−-][A-Za-z0-9 +\-−×÷=()\[\]^{}²³√.\/|<>≤≥πθ∫′',`]*[A-Za-z0-9)\]|²³′'`}]/g;
  const iso = (t: string) => { let out = "", at = 0; for (const m of t.matchAll(ISO)) { out += esc(t.slice(at, m.index)) + `<span class=lt>${esc(m[0])}</span>`; at = m.index! + m[0].length; } return out + esc(t.slice(at)); };
  const sup = (t: string) => t.replace(/\^\{([^{}]*)\}/g, "<sup>$1</sup>").replace(/_\{([^{}]*)\}/g, "<sub>$1</sub>");
  const line = (l: string) => l.split(/(\$[^$]+\$)/).map((p) => (p.startsWith("$") && p.endsWith("$") && p.length > 2 ? `<span class=k>${katexHtml(p.slice(1, -1))}</span>` : sup(lang === "ar" ? iso(p) : esc(p)))).join("");
  // بالعربي: السطر اللي يبدي بمعادلة أو بحرف إنجليزي («∫…dx = 16 a جد»، «y= …») ينقرا من اليسار لليمين مثل الوورد، ويبقى على اليمين
  const ltr = (l: string) => lang === "ar" && /^[$A-Za-z]/.test(l);
  const body = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => `<div class="ln${ltr(l.trim()) ? " lr" : ""}">${line(l.trim())}</div>`).join("");
  return `<!doctype html><html lang=${lang} dir=${lang === "ar" ? "rtl" : "ltr"}><head><meta charset=utf-8><style>${css}${katexCss}
html,body{margin:0;background:#fff}body{font-family:${FONT_STACK};font-size:34px;color:#14213d;line-height:1.9;padding:16px 24px 26px;width:952px;box-sizing:border-box}
.ln{margin:2px 0}.ln.lr{direction:ltr;text-align:right}.lt{direction:ltr;unicode-bidi:isolate;white-space:nowrap}.k{direction:ltr;unicode-bidi:isolate;display:inline-block;margin:0 4px}.k .katex{font-size:1.05em}
sup,sub{font-size:.62em;line-height:0}</style></head><body>${body}</body></html>`;
}
/** صورة السؤال المكتوب، والبياض اللي تحته ينقص. null إذا المتصفح ما اشتغل */
export async function questionPng(text: string, lang: "ar" | "en"): Promise<Buffer | null> {
  try {
    ensureDir();
    const katex = (await import("katex")).default;
    const kdir = path.join(process.cwd(), "node_modules", "katex", "dist");
    const fontsUrl = "file:///" + path.join(kdir, "fonts").replace(/\\/g, "/").replace(/^\/+/, "") + "/";
    const katexCss = fs.readFileSync(path.join(kdir, "katex.min.css"), "utf8").replace(/url\(fonts\//g, `url(${fontsUrl}`);
    const tag = `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const hp = path.join(PDF_DIR, `${tag}.html`), pp = path.join(PDF_DIR, `${tag}.png`);
    fs.writeFileSync(hp, questionHtml(text, lang, await pageFonts(), katexCss, (tex) => katex.renderToString(tex, { throwOnError: false, output: "html" })), "utf8");
    // طول كافي لأطول سؤال، وبعدين البياض ينقص
    const h = Math.min(2400, 200 + text.split(/\r?\n/).length * 110 + Math.ceil(text.length / 40) * 70);
    const ok = await htmlToPng(hp, pp, 1000, h);
    fs.rmSync(hp, { force: true });
    if (!ok) return null;
    const png = fs.readFileSync(pp);
    fs.rmSync(pp, { force: true });
    return await trimBottom(png);
  } catch (e) { console.error(e); return null; }
}
/** يقص البياض اللي تحت الصورة (يخلي شوية فراغ) */
async function trimBottom(png: Buffer): Promise<Buffer> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const im = await loadImage(png);
  const c = createCanvas(im.width, im.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(im, 0, 0);
  const d = ctx.getImageData(0, 0, im.width, im.height).data;
  let last = 0;
  for (let y = im.height - 1; y >= 0 && !last; y -= 2) for (let x = 0; x < im.width; x += 3) { const i = (y * im.width + x) * 4; if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { last = y; break; } }
  const h = Math.min(im.height, last + 40);
  const out = createCanvas(im.width, h);
  out.getContext("2d").drawImage(im, 0, 0, im.width, h, 0, 0, im.width, h);
  return Buffer.from(await out.encode("png"));
}

/** الوصل كصفحة تنطبع من المتصفح (جهاز البيع بطابعته، أو أي طابعة): نفس وصل عرض 58 أو الوصل بإطار، ويا زر طباعة يفتح طباعة الجهاز */
export async function receiptPage(oid: number, framed = false): Promise<string | null> {
  const o = await one("orders", { id: oid, printed: 3 });
  if (!o) return null;
  const html = framed ? await receiptFramedHtml(o, orderItems(o)) : await receiptPaperHtml(o, orderItems(o));
  return withPrintBar(html, "🖨 اطبع الوصل", true);
}
/** صفحة تنطبع: شريط فوگ بيه «اطبع» و«رجوع» (بتطبيق قصي العميري الطباعة تنطلب من التطبيق: تختار أي طابعة، أو «حفظ PDF») */
export function withPrintBar(html: string, label: string, auto = false, saveUrl = "") {
  // 💾 «احفظ PDF» زر منفصل: بجهاز البيع الطباعة تروح للطابعة مباشرة وما يطلع خيار الحفظ (طلبه 2026-12-06)
  const save = saveUrl ? ` <button onclick='qsave(${JSON.stringify(saveUrl)},this)' style="font:700 20px Cairo,sans-serif;padding:14px 22px;border:0;border-radius:12px;background:#fff;color:#141F33;border:2px solid #FFC947;margin:4px">💾 احفظ PDF</button>` : "";
  const bar = `<style>.noprint button{transition:transform .06s,filter .06s}.noprint button:active{transform:translateY(2px);filter:brightness(.8)}</style><div class="noprint" style="position:sticky;top:0;background:#141F33;padding:10px;text-align:center;z-index:9"><button onclick="window.print()" style="font:700 20px Cairo,sans-serif;padding:14px 28px;border:0;border-radius:12px;background:#FFC947;color:#141F33;margin:4px">${label}</button>${save} <button onclick="history.back()" style="font:700 18px Cairo,sans-serif;padding:14px 22px;border:0;border-radius:12px;background:#fff;color:#141F33;margin:4px">↩️ رجوع</button></div><style>@media print{.noprint{display:none!important}}</style>`;
  // زر الطباعة فوك الوصل، وتنفتح الطباعة وحدها أول ما تتحمل الصفحة.
  // داخل تطبيق جهاز البيع window.print ما يشتغل بالصفحة، فنطلب الطباعة من التطبيق نفسه
  const pr = "function qprint(){try{if(window.QApp&&QApp.systemPrint)QApp.systemPrint();else window.print()}catch(e){}}"
    // التليگرام ينزل الملف بنافذته، وغيره (المتصفح وجهاز البيع) يفتح الرابط فيتنزل
    // ⏳ الزر يبين انداس فوراً، لأن الملف ياخذ ثواني يتحضر (طلبه 2026-12-07)
    + "function qsave(u,b){if(b){if(b.disabled)return;b.disabled=true;var t=b.innerHTML;b.innerHTML='⏳ جاري تحضير الملف...';b.style.opacity='.75';setTimeout(function(){b.disabled=false;b.innerHTML=t;b.style.opacity=''},9000)}u=new URL(u,location.href).href;var T=window.Telegram&&Telegram.WebApp;try{if(T&&T.downloadFile){T.downloadFile({url:u,file_name:'الطلبات.pdf'});return}if(T&&T.openLink&&T.initData){T.openLink(u);return}}catch(e){}location.href=u}";
  return html.replace(/<body([^>]*)>/i, `<body$1>${bar.replace('onclick="window.print()"', 'onclick="qprint()"')}`)
    .replace(/<\/body>/i, `<script>${pr}${auto ? "setTimeout(qprint,600)" : ""}</script></body>`);
}

/** 🖨 وصل طابعة الجهاز صورة بعرض الطابعة (384 نقطة = 48 ملم)، حتى تطبيق جهاز البيع يطبعه فوراً بلا نافذة الطباعة.
 *  null إذا البيعة مو موجودة أو المتصفح ما اشتغل */
export async function receiptPng(oid: number): Promise<Buffer | null> {
  const o = await one("orders", { id: oid, printed: 3 });
  if (!o) return null;
  const items = orderItems(o);
  ensureDir();
  const tag = `rcp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const hp = path.join(PDF_DIR, `${tag}.html`), pp = path.join(PDF_DIR, `${tag}.png`);
  // الوصل عرضه 58 ملم (220 نقطة بالمتصفح)، يتكبر حتى يصير 384 نقطة
  const W = 220, S = 384 / W, H = Math.round((130 + 17 * items.length) * 3.78) + 40;
  // الصفحة عربية، فالوصل يلتصق باليمين إذا المتصفح فتح أعرض من 220: نثبته باليسار حتى يطلع بالصورة
  fs.writeFileSync(hp, (await receiptPaperHtml(o, items)).replace("</style>", "html,body{background:#fff}body{position:absolute;left:0;top:0}</style>"), "utf8");
  try {
    const ok = await render(pp, "qstore_rcpt", ["--hide-scrollbars", `--force-device-scale-factor=${S}`, `--window-size=${W},${H}`, "--screenshot=" + path.resolve(pp)], hp, { png: { w: W, h: H, scale: S } });
    if (!ok) { console.error("receipt png: the browser did not make the image"); return null; }
    return await trimReceipt(fs.readFileSync(pp));
  } finally { fs.rmSync(hp, { force: true }); fs.rmSync(pp, { force: true }); }
}
/** يگص الفراغ الأبيض اللي تحت الوصل، ويخلي العرض 384 بالضبط */
export async function trimReceipt(png: Buffer): Promise<Buffer> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const img = await loadImage(png);
  const w = 384, h0 = Math.round(img.height * (w / img.width));
  const c = createCanvas(w, h0), g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h0);
  g.drawImage(img, 0, 0, w, h0);
  const px = g.getImageData(0, 0, w, h0).data;
  let last = 0;
  for (let y = h0 - 1; y >= 0 && !last; y--) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (px[i] + px[i + 1] + px[i + 2] < 600) { last = y; break; } }
  const h = Math.min(h0, last + 24);
  const out = createCanvas(w, h), o = out.getContext("2d");
  o.fillStyle = "#fff"; o.fillRect(0, 0, w, h);
  o.drawImage(c, 0, 0);
  return out.toBuffer("image/png");
}

// ---------- 📄 حل السؤال العلمي كملف PDF بهيدر (طلب الأستاذ 2026-11-24): العربي كحلي وذهبي، والإنگليزي رصاصي وبرتقالي.
// اسمه «قصي العميري» بلا «أستاذ». سؤال الطالب، والسؤال المشابه من الملزمة (إذا اكو)، وحل سؤاله
export type AnswerDoc = { name: string; where: string; question: string; solution: string; similar?: { text: string; where: string }; lang: "ar" | "en"; date: string };
export function answerHtml(d: AnswerDoc, css: string, katexCss: string, katexHtml: (tex: string) => string, fix: (l: string) => string) {
  const ar = d.lang === "ar";
  const c = ar ? { main: "#1f2a44", accent: "#e0b23a", light: "#f6f1e2" } : { main: "#2b2b2b", accent: "#e67e22", light: "#fbeee2" };
  const T = ar
    ? { sub: "حل سؤالك", st: "الطالب", dt: "التاريخ", q: "❓ سؤالك", sim: "📗 سؤال مشابه من الملزمة", sol: d.similar ? "📘 حل سؤالك" : "📘 الحل", ft: "هذا الملف إلك بس، لا تنشره" }
    : { sub: "Your solution", st: "Student", dt: "Date", q: "❓ Your question", sim: "📗 A similar question from the booklet", sol: d.similar ? "📘 Your question's solution" : "📘 The solution", ft: "This file is for you only, do not share it" };
  const line = (raw: string) => {
    const l = fix(raw.trim());
    const html = l.split(/(\$[^$]+\$)/).map((p) => (p.startsWith("$") && p.endsWith("$") && p.length > 2 ? `<span class=k>${katexHtml(p.slice(1, -1))}</span>` : esc(p))).join("");
    return `<div class="ln${/^\s*(\$|[A-Za-z0-9\(])/.test(l) ? " lr" : ""}">${html}</div>`;
  };
  const lines = (t: string) => t.split(/\n+/).filter((x) => x.trim()).map(line).join("");
  const box = (title: string, body: string, sim = false) => `<div class="box${sim ? " sim" : ""}"><h3>${esc(title)}</h3><div class=bd>${body}</div></div>`;
  return `<!doctype html><html lang=${d.lang} dir=${ar ? "rtl" : "ltr"}><head><meta charset=utf-8><style>${css}${katexCss}
@page{size:A4;margin:0}html,body{margin:0;background:#fff}body{font-family:${FONT_STACK};color:#1c1c1c}
.hd{background:${c.main};color:#fff;padding:20px 30px 16px;display:flex;align-items:center;gap:16px;border-bottom:6px solid ${c.accent}}
.hd img{width:70px;height:70px;border-radius:50%;background:#fff;padding:4px}.t1{font-size:27px;font-weight:800;color:${c.accent}}.t2{font-size:15px;opacity:.9;margin-top:3px}
.side{margin-inline-start:auto;font-size:13px;opacity:.85;line-height:1.7;max-width:40%}
.meta{display:flex;gap:10px;padding:10px 30px;background:${c.light};font-size:13px}.meta span{background:#fff;border:1px solid ${c.accent};border-radius:20px;padding:3px 12px}.meta b{color:${c.main}}
.box{margin:16px 30px 0;border:1.5px solid ${c.main};border-radius:12px;overflow:hidden}.box h3{break-after:avoid-page}.box h3{margin:0;background:${c.main};color:#fff;font-size:16px;padding:7px 14px}
.box.sim h3{background:${c.accent};color:${c.main}}.bd{padding:8px 16px 12px;font-size:15px;line-height:2}
.ln{padding:2px 0;border-bottom:1px dashed #ddd;break-inside:avoid-page}.ln:last-child{border:0}.ln.lr{direction:ltr;text-align:left}
.k{direction:ltr;unicode-bidi:isolate;display:inline-block;margin:0 3px}.k .text{unicode-bidi:isolate;direction:rtl}bdi{unicode-bidi:isolate;direction:ltr}
.ft{margin:22px 30px 18px;padding-top:8px;font-size:11px;color:#777;display:flex;justify-content:space-between;border-top:2px solid ${c.accent}}
</style></head><body>
<div class=hd>${logoTag()}<div><div class=t1>قصي العميري</div><div class=t2>${esc(T.sub)}</div></div><div class=side>${esc(d.where)}</div></div>
<div class=meta><span>${T.st}: <b>${esc(d.name)}</b></span><span>${T.dt}: <b><bdi>${esc(d.date)}</bdi></b></span></div>
${box(T.q, d.question.trim() ? lines(d.question) : `<div class=ln>${ar ? "📷 سؤالك بالصورة اللي دزيتها" : "📷 Your question is in your photo"}</div>`)}
${d.similar ? box(T.sim, (d.similar.where ? `<div class=ln style="color:#777">${esc(d.similar.where)}</div>` : "") + lines(d.similar.text), true) : ""}
${box(T.sol, lines(d.solution))}
<div class=ft><span>QMath · قصي العميري</span><span>${esc(T.ft)}</span></div>
</body></html>`;
}
/** ملف الـ PDF نفسه. null إذا المتصفح ما اشتغل */
export async function answerPdf(d: AnswerDoc): Promise<Buffer | null> {
  try {
    ensureDir();
    const katex = (await import("katex")).default;
    const { fixWordLine } = await import("./wordLine.ts");
    const kdir = path.join(process.cwd(), "node_modules", "katex", "dist");
    const fontsUrl = "file:///" + path.join(kdir, "fonts").replace(/\\/g, "/").replace(/^\/+/, "") + "/";
    const katexCss = fs.readFileSync(path.join(kdir, "katex.min.css"), "utf8").replace(/url\(fonts\//g, `url(${fontsUrl}`);
    const tag = `ans_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const hp = path.join(PDF_DIR, `${tag}.html`), pp = path.join(PDF_DIR, `${tag}.pdf`);
    fs.writeFileSync(hp, answerHtml(d, await pageFonts(), katexCss, (tex) => katex.renderToString(tex, { throwOnError: false, output: "html" }), fixWordLine), "utf8");
    const ok = await htmlToPdf(hp, pp);
    fs.rmSync(hp, { force: true });
    if (!ok) { console.error("answer pdf: the browser did not make the file"); return null; }
    const pdf = fs.readFileSync(pp);
    fs.rmSync(pp, { force: true });
    return pdf;
  } catch (e) { console.error(e); return null; }
}
