// 📰 المقالات و❔ الأسئلة الشائعة (طلبه 2026-12-04: «ليش ما نسوي بنظامنا بدالهن؟»، بدل صفحات صديقه):
// تطلع بالتطبيق للطالب الجديد قبل ما يشتري (تبويبات «الأسئلة الشائعة» و«المدونة»)، لطلابنا (مسار التجريب لو يجرب الجديد).
// قصي العميري يكتبها ويرتبها: المقالة بعنوانها وكتابتها وصورها وزر رابط (اختياري)، مسودة لو منشورة. والسؤال بجوابه، يطلع لو مخفي
import { randomUUID } from "node:crypto";
import { find, insert, one, update, type Row } from "./db.ts";
import { files } from "./files.ts";
import { stamp } from "./util.ts";
import { authed, need } from "./webApi.ts";

export const CONTENT_PERM = "content";
const IMG = /^articles\/[0-9a-f-]{36}\.jpg$/;
const imgUrl = (ref: string) => `/api/content?img=${encodeURIComponent(ref)}`;
const live = (t: string) => async () => (await find(t)).filter((r) => !Number(r.del)).sort((a, b) => Number(a.ord ?? 0) - Number(b.ord ?? 0) || Number(a.id) - Number(b.id));
const liveArticles = live("articles"), liveFaqs = live("faqs");
const imagesOf = (r: Row): string[] => { try { const j = JSON.parse(String(r.images ?? "[]")); return Array.isArray(j) ? j.map(String).filter((x) => IMG.test(x)) : []; } catch { return []; } };

/** للتطبيق (بلا تسجيل دخول): المنشور بس */
export async function publicContent() {
  return {
    faqs: (await liveFaqs()).filter((f) => Number(f.active) === 1).map((f, i) => ({ id: String(f.id), question: String(f.q), answer: String(f.a), orderPosition: i })),
    posts: (await liveArticles()).filter((a) => Number(a.published) === 1).map((a, i) => ({
      id: String(a.id), title: String(a.title), text: String(a.body ?? ""), images: imagesOf(a).map(imgUrl),
      linkUrl: a.link_url ? String(a.link_url) : null, linkLabel: a.link_label ? String(a.link_label) : null, orderPosition: i,
      createdAt: `${String(a.created ?? stamp()).replace(" ", "T")}Z`,
    })),
  };
}

export async function contentImage(url: URL): Promise<Response> {
  const ref = String(url.searchParams.get("img") ?? "");
  if (!IMG.test(ref)) return new Response("no", { status: 404 });
  const b = await files().read(ref);
  return b ? new Response(new Uint8Array(b), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=604800" } }) : new Response("gone", { status: 404 });
}

const text = (v: unknown, max: number, what: string, min = 1) => { const t = String(v ?? "").trim(); need(t.length >= min && t.length <= max, what); return t; };
const linkOf = (u: unknown, label: unknown) => {
  const url = String(u ?? "").trim();
  if (!url) return { link_url: null, link_label: null };
  need(/^https:\/\/\S+$/.test(url) && url.length <= 500, "الرابط لازم يبدي بـ https://");
  return { link_url: url, link_label: String(label ?? "").trim().slice(0, 40) || "افتح الرابط" };
};
async function moveIn(table: string, list: Row[], id: number, dir: unknown) {
  const i = list.findIndex((x) => Number(x.id) === id), j = i + (dir === "up" ? -1 : 1);
  need(i >= 0 && j >= 0 && j < list.length, "ما يتحرك أكثر");
  [list[i], list[j]] = [list[j], list[i]];
  for (const [k, x] of list.entries()) await update(table, { id: x.id }, { ord: k + 1 });
}

export async function contentAction(input: Row | FormData) {
  const get = (k: string) => (input instanceof FormData ? input.get(k) : (input as Row)[k]);
  await authed(get("initData"), CONTENT_PERM);
  const a = String(get("action") ?? "list");
  const id = Number(get("id"));
  let notice = "";
  if (a === "articleSave") {
    const title = text(get("title"), 120, "اكتب عنوان المقالة", 2);
    const body = text(get("body"), 20000, "اكتب المقالة", 2);
    const old = id ? await one("articles", { id }) : null;
    if (id) need(old && !Number(old.del), "المقالة غير موجودة");
    // الصور: الموجودة ناقص المشالة، وفوكها الجديدة (أكثر شي 6)
    const keep = new Set(String(get("keep") ?? "").split(",").filter(Boolean));
    const images = old ? imagesOf(old).filter((r) => keep.has(r)) : [];
    for (const f of input instanceof FormData ? input.getAll("image") : []) {
      if (!(f instanceof Blob) || !f.size) continue;
      need(f.size <= 8_000_000, "صورة كبيرة");
      const ref = `articles/${randomUUID()}.jpg`;
      await files().write(ref, Buffer.from(await f.arrayBuffer()), "image/jpeg");
      images.push(ref);
    }
    need(images.length <= 6, "أكثر شي 6 صور للمقالة");
    const row = { title, body, images: JSON.stringify(images), ...linkOf(get("linkUrl"), get("linkLabel")), published: get("published") === "1" || get("published") === true ? 1 : 0, updated: stamp() };
    if (old) await update("articles", { id }, row);
    else await insert("articles", { ...row, ord: (await liveArticles()).length + 1, created: stamp(), del: 0 });
    notice = row.published ? "✅ انحفظت المقالة وطلعت بالتطبيق" : "💾 انحفظت مسودة (ما تطلع بالتطبيق)";
  } else if (a === "articleDel" || a === "articlePub" || a === "articleMove") {
    const r = await one("articles", { id });
    need(r && !Number(r.del), "المقالة غير موجودة");
    if (a === "articleDel") { await update("articles", { id }, { del: 1 }); notice = "🗑 انمسحت المقالة"; }
    else if (a === "articlePub") { await update("articles", { id }, { published: Number(r!.published) === 1 ? 0 : 1 }); notice = Number(r!.published) === 1 ? "⏸ رجعت مسودة" : "✅ انشرت"; }
    else { await moveIn("articles", await liveArticles(), id, get("dir")); notice = "↕️ تبدل الترتيب"; }
  } else if (a === "faqSave") {
    const q = text(get("q"), 300, "اكتب السؤال", 2);
    const ans = text(get("a"), 4000, "اكتب الجواب", 1);
    if (id) {
      const r = await one("faqs", { id });
      need(r && !Number(r.del), "السؤال غير موجود");
      await update("faqs", { id }, { q, a: ans });
    } else await insert("faqs", { q, a: ans, active: 1, ord: (await liveFaqs()).length + 1, created: stamp(), del: 0 });
    notice = "✅ انحفظ السؤال";
  } else if (a === "faqDel" || a === "faqToggle" || a === "faqMove") {
    const r = await one("faqs", { id });
    need(r && !Number(r.del), "السؤال غير موجود");
    if (a === "faqDel") { await update("faqs", { id }, { del: 1 }); notice = "🗑 انمسح السؤال"; }
    else if (a === "faqToggle") { await update("faqs", { id }, { active: Number(r!.active) === 1 ? 0 : 1 }); notice = Number(r!.active) === 1 ? "🙈 انخفى" : "👁 يطلع"; }
    else { await moveIn("faqs", await liveFaqs(), id, get("dir")); notice = "↕️ تبدل الترتيب"; }
  } else need(a === "list", "أمر غير معروف");
  return {
    notice,
    articles: (await liveArticles()).map((r) => ({ id: Number(r.id), title: String(r.title), body: String(r.body ?? ""), images: imagesOf(r).map((ref) => ({ ref, url: imgUrl(ref) })), linkUrl: String(r.link_url ?? ""), linkLabel: String(r.link_label ?? ""), published: Number(r.published) === 1, created: String(r.created ?? "") })),
    faqs: (await liveFaqs()).map((r) => ({ id: Number(r.id), q: String(r.q), a: String(r.a), active: Number(r.active) === 1 })),
  };
}
