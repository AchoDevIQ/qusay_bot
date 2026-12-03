// واجهة صفحة المنتجات والأقسام. المنتج المحذوف يبقى مخفي، لأن الطلبات القديمة تحفظ اسمه وسعره لوحدها
import { catIdFor, find, insert, modeFromName, one, tx, update, type Row } from "./db.ts";
import { SEASON_NOW, seasonOf } from "./data.ts";
import { toLatinDigits } from "./config.ts";
import { askDefault } from "./access.ts";
import { allCats } from "./data.ts";
import { setStock, stockView } from "./stock.ts";
import { authed, need } from "./webApi.ts";

export const PRODUCTS_PERM = "products";
const MODES = ["both", "in", "online"];
const MAX_NAME = 120, MAX_PRICE = 100_000_000;

export function parsePrice(raw: unknown) {
  const t = toLatinDigits(String(raw ?? "")).replace(/[,،٬. ]/g, "").replace(/(دينار|د\.ع|IQD)$/, "");
  return /^\d+$/.test(t) ? Number(t) : null;
}
const priceOf = (raw: unknown) => {
  const p = parsePrice(raw);
  need(p !== null && p <= MAX_PRICE, "اكتب السعر أرقام فقط، مثل 15000");
  return p!;
};
const textOf = (raw: unknown, label: string) => {
  const t = String(raw ?? "").trim();
  need(t, label);
  need(t.length <= MAX_NAME, "الاسم طويل، خليه أقصر");
  return t;
};
/** 📅 موسم المنتج: سنة من رقمين (27، 28…) */
const seasonIn = (raw: unknown) => { const n = Number(raw); need(Number.isInteger(n) && n >= 26 && n <= 40, "اختار الموسم (مثل 27 لو 28)"); return n; };
const modeOf = (raw: unknown) => { need(MODES.includes(String(raw)), "اختار نوع المنتج"); return String(raw); };
const liveCat = async (raw: unknown) => {
  const id = Number(raw);
  need(await one("cats", { id, active: 1 }), "القسم غير موجود");
  return id;
};

/** يضيف منتجات من نص: سطر # اسم قسم، وكل منتج بسطر «الاسم = السعر» */
export async function bulkAdd(text: string) {
  const added: string[] = [], bad: string[] = [];
  let cur: number | null = null;
  await tx(async () => {
    // Firestore ممكن يعيد العملية، فتبدي من الصفر كل مرة
    added.length = 0;
    bad.length = 0;
    cur = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("#")) {
        const name = line.replace(/^#+/, "").trim();
        cur = name ? await catIdFor(name) : null;
        continue;
      }
      const m = line.match(/^(.+?)\s*[=:]\s*([\d٠-٩۰-۹,،٬.\s]+)\s*(دينار|د\.ع)?\s*$/);
      const pr = m ? parsePrice(m[2]) : null;
      if (!m || pr === null) { bad.push(line); continue; }
      cur ??= await catIdFor("منتجات أخرى");
      await insert("products", { name: m[1].trim(), price: pr, cat_id: cur, mode: modeFromName(m[1]) });
      added.push(m[1].trim());
    }
  });
  return { added, bad };
}

async function productList() {
  const products = await find("products", { active: 1 }, { order: ["id"] });
  return await Promise.all((await allCats()).map(async (c) => ({
    id: c.id, name: c.name,
    products: await Promise.all(products.filter((p) => p.cat_id === c.id).map(async (p) => ({ id: p.id, name: p.name, price: p.price, mode: p.mode || "both", season: seasonOf(p), hidden: !!p.hidden, ask: askDefault(p), wholesale: p.wholesale === null || p.wholesale === undefined ? null : Number(p.wholesale), stock: await stockView(Number(p.id)), inv: await (await import("./inventory.ts")).inventoryOf(Number(p.id)) }))),
  })));
}

export async function productAction(body: Row) {
  const uid = await authed(body?.initData, PRODUCTS_PERM);
  const a = String(body.action ?? "");
  const id = Number(body.id);
  let extra: Row = {};
  if (a === "list") {
    // بس يرجع القائمة
  } else if (a === "addCat") {
    const name = textOf(body.name, "اكتب اسم القسم");
    extra = { catId: await tx(async () => await catIdFor(name)) };
  } else if (a === "renameCat") {
    const name = textOf(body.name, "اكتب اسم القسم");
    await liveCat(id);
    const same = await one("cats", { name });
    need(!same || same.id === id, "اكو قسم ثاني بهذا الاسم");
    await update("cats", { id }, { name });
  } else if (a === "delCat") {
    await liveCat(id);
    await tx(async () => {
      await update("cats", { id }, { active: 0 });
      await update("products", { cat_id: id }, { active: 0 });
    });
  } else if (a === "add") {
    const name = textOf(body.name, "اكتب اسم المنتج");
    const price = priceOf(body.price);
    const cat_id = await liveCat(body.catId);
    // بدون اختيار، النوع ينعرف من الاسم مثل ما كان
    await insert("products", { name, price, cat_id, mode: body.mode ? modeOf(body.mode) : modeFromName(name), season: body.season !== undefined && body.season !== "" ? seasonIn(body.season) : SEASON_NOW });
  } else if (a === "save") {
    need(await one("products", { id, active: 1 }), "المنتج غير موجود");
    await update("products", { id }, { name: textOf(body.name, "اكتب اسم المنتج"), price: priceOf(body.price), mode: modeOf(body.mode), cat_id: await liveCat(body.catId), ...(body.season !== undefined ? { season: seasonIn(body.season) } : {}),
      // 🏬 سعر الجملة: فارغ = ماكو (المكتبة تسلّم السعر كامل)
      ...(body.wholesale !== undefined ? { wholesale: String(body.wholesale).trim() === "" ? null : (() => { const w = priceOf(body.wholesale); need(w <= priceOf(body.price), "سعر الجملة لازم يكون أقل من سعر المفرد أو يساويه"); return w; })() } : {}) });
  } else if (a === "del") {
    need(await one("products", { id, active: 1 }), "المنتج غير موجود");
    await update("products", { id }, { active: 0 });
  } else if (a === "hide") {
    // الإخفاء من المتجر فقط: اللي اشترى قبل تبقى مشترياته وطلباته مثل ما هي
    need(await one("products", { id, active: 1 }), "المنتج غير موجود");
    await update("products", { id }, { hidden: body.hidden ? 1 : 0 });
  } else if (a === "ask") {
    // هل اللي يشتري هذا المنتج من حقه يسأل أسئلة علمية
    need(await one("products", { id, active: 1 }), "المنتج غير موجود");
    await update("products", { id }, { ask: body.ask ? 1 : 0 });
  } else if (a === "stock") {
    // المخزن لكل منهج: متوفر/خلص، والعدد (فارغ = ما نعدّ)، وحد التنبيه
    need(await one("products", { id, active: 1 }), "المنتج غير موجود");
    await setStock(id, body.lang, { out: body.out, count: body.count, low: body.low });
  } else if (a === "batch" || a === "hand") {
    // 📥 دفعة من المطبعة، و📦 تسليم نسخ لمكتبة لو مساعد (لو رجوعها)
    const I = await import("./inventory.ts");
    extra = { notice: a === "batch" ? await I.receiveBatch(uid, { ...body, id }) : await I.handOver(uid, { ...body, id }) };
  } else if (a === "hideCat") {
    await liveCat(id);
    await update("products", { cat_id: id }, { hidden: body.hidden ? 1 : 0 });
  } else if (a === "retDisc") {
    // خصم طالب العام: تشغيل وإطفاء، النسبة، وبداية السنة الدراسية (شهر-يوم)
    const { saveRetSettings } = await import("./returnDisc.ts");
    const lat = (v: unknown) => (v === undefined ? undefined : toLatinDigits(String(v)).trim());
    const err = await saveRetSettings({ on: body.on, pct: body.pct === undefined ? undefined : Number(lat(body.pct)), start: lat(body.start) });
    need(!err, err ?? "");
  } else if (a === "bulk") {
    need(String(body.text ?? "").trim(), "اكتب المنتجات");
    extra = await bulkAdd(String(body.text));
  } else need(false, "أمر غير معروف");
  return { cats: await productList(), ret: await (await import("./returnDisc.ts")).retSettings(), holders: await (await import("./inventory.ts")).holderList(), ...extra };
}
