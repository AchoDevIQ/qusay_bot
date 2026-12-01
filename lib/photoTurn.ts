// 🔄 صورة الجواب المدورة (بالعرض لو مقلوبة) تتعدل وحدها قبل «🧠 تصحيح قصي» (طلبه 2026-12-01: «الورقة بالمقلوب ليش ما يعدلها؟»).
// ورقة الفاينل: صورة السؤال 3 چانت بالعرض، فالذكاء ما قرا «b²=9» الغلط وانطاه كامل.
// طلب صغير واحد للورقة كلها (صور مصغرة، أقل من دينار): يگول كل صورة شگد تنلف حتى الكتابة تصير عدلة.
// الصورة المعدلة تنحفظ ملف جديد وتصير هي صورة الجواب: التصحيح والعلامات الحمرة وورقة الطالب كلها عليها
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { find, kvGet, kvSet, update } from "./db.ts";
import { files } from "./files.ts";

const doneKey = (id: number) => `photo_turn_${id}`;
const isImg = (f: string) => /\.(jpe?g|png|webp)$/i.test(f);
const THUMB = 512;
export type TurnMsg = { content: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TurnCreate = (req: any) => Promise<TurnMsg>;

/** الصورة تنلف هلگد درجة مع عقرب الساعة */
export async function rotateJpeg(body: Buffer, deg: 90 | 180 | 270): Promise<Buffer> {
  const im = await loadImage(body);
  const side = deg !== 180;
  const w = side ? im.height : im.width, h = side ? im.width : im.height;
  const cv = createCanvas(w, h);
  const ctx = cv.getContext("2d");
  if (deg === 90) { ctx.translate(w, 0); ctx.rotate(Math.PI / 2); }
  else if (deg === 180) { ctx.translate(w, h); ctx.rotate(Math.PI); }
  else { ctx.translate(0, h); ctx.rotate(-Math.PI / 2); }
  ctx.drawImage(im, 0, 0);
  return await cv.encode("jpeg", 88);
}

async function thumb(body: Buffer): Promise<string> {
  const im = await loadImage(body);
  const k = Math.min(1, THUMB / Math.max(im.width, im.height));
  const cv = createCanvas(Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k)));
  cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
  return (await cv.encode("jpeg", 70)).toString("base64");
}

/** يعدل صور ورقة وحدة مرة وحدة. يرجع عدد الصور اللي تعدلت والتوكنات (للكلفة) */
export async function turnPhotos(itemId: number, create: TurnCreate, model: string): Promise<{ turned: number; tokens: { in: number; out: number } }> {
  const none = { turned: 0, tokens: { in: 0, out: 0 } };
  if (await kvGet(doneKey(itemId))) return none;
  const answers = (await find("exam_answers", { item_id: itemId }, { order: ["id"] })).filter((a) => isImg(String(a.file)));
  const imgs: { id: number; file: string; body: Buffer; t: string }[] = [];
  for (const a of answers) {
    const body = await files().read(String(a.file)).catch(() => null);
    if (!body) continue;
    try { imgs.push({ id: Number(a.id), file: String(a.file), body, t: await thumb(body) }); } catch { /* مو صورة تنقرا */ }
  }
  if (!imgs.length) { await kvSet(doneKey(itemId), "0"); return none; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const content: any[] = [];
  imgs.forEach((x, i) => { content.push({ type: "text", text: `[Image ${i + 1}]` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: x.t } }); });
  content.push({ type: "text", text: `These are ${imgs.length} photos of a student's handwritten math answers. For each image, in order, give how many degrees it must be rotated CLOCKWISE so that the handwriting reads upright (normal reading direction): 0, 90, 180 or 270. Most photos are already upright (0). Answer only the JSON.` });
  const msg = await create({
    model, max_tokens: 200, output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object", properties: { rot: { type: "array", items: { type: "integer" } } }, required: ["rot"], additionalProperties: false } } },
    messages: [{ role: "user", content }],
  });
  const tokens = { in: msg.usage?.input_tokens ?? 0, out: msg.usage?.output_tokens ?? 0 };
  let rot: number[] = [];
  try { rot = (JSON.parse(msg.content.find((c) => c.type === "text")?.text ?? "{}").rot ?? []).map(Number); } catch { rot = []; }
  let turned = 0;
  for (const [i, x] of imgs.entries()) {
    const d = rot[i];
    if (d !== 90 && d !== 180 && d !== 270) continue;
    try {
      const ref = `${x.file.replace(/\.[a-z]+$/i, "")}_r${d}.jpg`;
      await files().write(ref, await rotateJpeg(x.body, d), "image/jpeg");
      await update("exam_answers", { id: x.id }, { file: ref });
      turned++;
    } catch (e) { console.error("photo turn", itemId, x.file, e); }
  }
  await kvSet(doneKey(itemId), JSON.stringify(rot));
  return { turned, tokens };
}
