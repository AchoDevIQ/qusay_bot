// 🟢 الواتساب الرسمي (WhatsApp Cloud API من ميتا)، طلبه 2026-12-01: تقارير المعاهد توصل للواتساب وحدها بدون ما يدوس.
// الواتساب ما يخلي البوت يبدي محادثة إلا بقالب (template) موافق عليه من ميتا، فكل تقرير ينرسل بقالب واحد:
//   الهيدر ملف PDF، والنص بيه 4 متغيرات: {{1}} نوع التقرير، {{2}} المعهد، {{3}} التاريخ، {{4}} عدد الطلاب.
// الإعدادات (رقم الهاتف من ميتا والرمز واسم القالب) يكتبها قصي العميري بنفسه بصفحة المراكز، وتنحفظ بالسيرفر بس.
import fs from "node:fs";
import { kvGet, kvSet, type Row } from "./db.ts";

export type WaCfg = { token: string; phoneId: string; template: string; lang: string; ver: string };
const KEY = "wa_cfg";
const DEF: WaCfg = { token: "", phoneId: "", template: "center_report", lang: "ar", ver: "v23.0" };

export async function waCfg(): Promise<WaCfg> {
  try { return { ...DEF, ...JSON.parse((await kvGet(KEY)) || "{}") }; } catch { return { ...DEF }; }
}
export const waReady = (c: WaCfg) => !!(c.token && c.phoneId && c.template);
/** اللي يطلع بالصفحة: بدون الرمز نفسه */
export async function waPublic() {
  const c = await waCfg();
  return { ready: waReady(c), phoneId: c.phoneId, template: c.template, lang: c.lang, hasToken: !!c.token };
}
/** يحفظ الإعدادات. الرمز يتبدل بس إذا كتب واحد جديد. يرجع سبب الرفض لو null */
export async function saveWaCfg(p: Row): Promise<string | null> {
  const c = await waCfg();
  const phoneId = String(p.phoneId ?? c.phoneId).trim();
  if (phoneId && !/^\d{6,20}$/.test(phoneId)) return "Phone number ID أرقام بس (تلگاه بصفحة WhatsApp ← API Setup)";
  const template = String(p.template ?? c.template).trim() || DEF.template;
  if (!/^[a-z0-9_]{1,60}$/.test(template)) return "اسم القالب حروف إنگليزية صغيرة وأرقام و _ بس";
  const lang = String(p.lang ?? c.lang).trim() || DEF.lang;
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(lang)) return "لغة القالب مثل ar";
  const token = String(p.token ?? "").trim();
  if (token && !/^[A-Za-z0-9_-]{20,600}$/.test(token)) return "الرمز (Access token) شكله غلط";
  await kvSet(KEY, JSON.stringify({ ...c, phoneId, template, lang, ...(token ? { token } : {}), ...(p.clearToken ? { token: "" } : {}) }));
  return null;
}

/** رقم عراقي للواتساب: 07xxxxxxxxx أو 9647xxxxxxxxx ← 9647xxxxxxxxx. غلط ← null */
export function waNumber(raw: unknown): string | null {
  const d = String(raw ?? "").replace(/[٠-٩]/g, (x) => String("٠١٢٣٤٥٦٧٨٩".indexOf(x))).replace(/\D/g, "").replace(/^00/, "");
  if (/^07\d{9}$/.test(d)) return "964" + d.slice(1);
  if (/^9647\d{9}$/.test(d)) return d;
  return null;
}
/** متغيرات القالب ما تقبل سطر جديد ولا مسافات هواية */
const param = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 300) || "-";

type File = { path: string; name: string; type: string };
/** يدز ملف التقرير لرقم واتساب بالقالب. يرجع "" إذا وصل، أو سبب الفشل */
export async function sendWaReport(to: string, file: File, params: [string, string, string, string]): Promise<string> {
  const c = await waCfg();
  if (!waReady(c)) return "الواتساب مو مربوط";
  const base = `https://graph.facebook.com/${c.ver}/${c.phoneId}`;
  const auth = { Authorization: `Bearer ${c.token}` };
  const why = async (r: Response) => { try { const j = await r.json() as Row; return String((j.error as Row)?.message ?? r.status); } catch { return String(r.status); } };
  try {
    // 1) يرفع الملف عند ميتا وياخذ رقمه
    const fd = new FormData();
    fd.append("messaging_product", "whatsapp");
    fd.append("type", file.type.split(";")[0]);
    fd.append("file", new Blob([fs.readFileSync(file.path)], { type: file.type.split(";")[0] }), file.name);
    const up = await fetch(`${base}/media`, { method: "POST", headers: auth, body: fd });
    if (!up.ok) return await why(up);
    const id = String(((await up.json()) as Row).id ?? "");
    if (!id) return "ما انرفع الملف";
    // 2) يدز القالب والملف بهيدره
    const r = await fetch(`${base}/messages`, {
      method: "POST", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to, type: "template",
        template: { name: c.template, language: { code: c.lang }, components: [
          { type: "header", parameters: [{ type: "document", document: { id, filename: file.name } }] },
          { type: "body", parameters: params.map((t) => ({ type: "text", text: param(t) })) },
        ] },
      }),
    });
    return r.ok ? "" : await why(r);
  } catch (e) {
    return String((e as Error)?.message ?? e).slice(0, 200);
  }
}
