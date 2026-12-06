// 🖨 ملف طلبات التوصيل ينفتح بالتطبيق نفسه بدل محادثة البوت (طلبه 2026-12-02)، ويا «🖨 اطبع» و«💾 احفظ PDF»،
// وتحته السؤال نفسه اللي كان بالبوت: «✅ تم الطباعة (إخفاؤها)» لو «↩️ لا، خليها»
import fs from "node:fs";
import { ordersPdfFile, withPrintBar } from "../../../../lib/documents.ts";
import { ordersFile } from "../../../../lib/orderApi.ts";
import { ensure } from "../../../../lib/webApi.ts";
import { verifyInitData } from "../../../../lib/webAuth.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BTN = "font:700 18px Cairo,sans-serif;padding:14px 22px;border:0;border-radius:12px;margin:6px;cursor:pointer";

export async function GET(req: Request) {
  await ensure();
  const u = new URL(req.url);
  const t = u.searchParams.get("t") ?? "";
  const back = `/store/orders?t=${encodeURIComponent(t)}`;
  const no = (m: string, s = 403) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body dir="rtl" style="font-family:sans-serif;padding:24px">${m}<p><a href="${back}">↩️ رجوع للطلبات</a></p></body>`, { status: s, headers: { "Content-Type": "text/html; charset=utf-8" } });
  const uid = verifyInitData(`tk:${t}`);
  if (uid === null) return no("هذا الرابط انتهى. افتح الصفحة من جديد", 401);
  try {
    // 💾 «احفظ PDF»: نفس الطلبات كملف ينحفظ، بلا ما يتغير شي بحالة الطلبات
    if (u.searchParams.get("pdf") === "1") {
      const p = await ordersPdfFile(await ordersFile(uid, u.searchParams, true).then((x) => x.ids));
      if (!p) return no("⚠️ ما گدرت أسوي الملف هسه. جرب «🖨 اطبع» واختار «حفظ PDF» من الطابعات", 500);
      return new Response(new Uint8Array(fs.readFileSync(p.path)), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${p.name}"`, "Cache-Control": "no-store" } });
    }
    const f = await ordersFile(uid, u.searchParams);
    const ask = f.reprint
      ? `<div class="noprint" style="background:#141F33;padding:14px;text-align:center"><a href="${back}" style="${BTN};display:inline-block;background:#2A3A55;color:#fff;text-decoration:none">↩️ رجوع للطلبات</a></div>`
      : `<div class="noprint" id="qask" style="background:#141F33;padding:14px;text-align:center;color:#fff;font:700 17px Cairo,sans-serif">
  <div style="margin-bottom:6px">طبعتها؟ «تم الطباعة» يخفيها من الطلبات الجديدة وتنتقل للمطبوعة.</div>
  <button id="qdone" style="${BTN};background:#1F9D55;color:#fff">✅ تم الطباعة (إخفاؤها)</button>
  <a href="${back}" style="${BTN};display:inline-block;background:#2A3A55;color:#fff;text-decoration:none">↩️ لا، خليها</a>
  <div id="qmsg" style="margin-top:8px"></div>
</div>
<script>
document.getElementById("qdone").onclick = async function () {
  this.disabled = true; var m = document.getElementById("qmsg"); m.textContent = "⏳ ...";
  try {
    var r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: ${JSON.stringify(`tk:${t}`)}, action: "done", ids: ${JSON.stringify(f.ids)} }) });
    var j = await r.json();
    if (!r.ok) { m.textContent = "⚠️ " + (j.error || "صار خطأ"); this.disabled = false; return; }
    m.textContent = j.notice || "✅ تم";
    setTimeout(function () { location.href = ${JSON.stringify(back)}; }, /لا ترسل/.test(j.notice || "") ? 6000 : 1200);
  } catch (e) { m.textContent = "⚠️ ماكو اتصال، حاول مرة ثانية"; this.disabled = false; }
};
</script>`;
    const html = withPrintBar(f.html.replace("<head>", '<head><meta name="viewport" content="width=device-width,initial-scale=1">'), "🖨 اطبع", false, `/api/orders/file?${new URLSearchParams([...u.searchParams, ["pdf", "1"]])}`).replace(/<\/body>/i, `${ask}</body>`);
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (e) { return no(`⚠️ ${(e as Error).message || "صار خطأ"}`, Number((e as { status?: number }).status) || 400); }
}
