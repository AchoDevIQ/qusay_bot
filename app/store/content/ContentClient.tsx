"use client";
// 📰 المقالات و❔ الأسئلة الشائعة (2026-12-04، بدل صفحات صديقه): تطلع بالتطبيق للطالب الجديد قبل ما يشتري
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Article = { id: number; title: string; body: string; images: { ref: string; url: string }[]; linkUrl: string; linkLabel: string; published: boolean; created: string };
type Faq = { id: number; q: string; a: string; active: boolean };
type Data = { notice: string; articles: Article[]; faqs: Faq[] };
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;

async function toJpg(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("jpg"))), "image/jpeg", 0.85));
}

export default function ContentClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/content", "📰 المقالات والأسئلة الشائعة");
  const [tab, setTab] = useState<"blog" | "faq">("blog");
  return (
    <>
      <AdminHeader title="📰 المقالات والأسئلة الشائعة" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="exhint tmhint">تطلع بالتطبيق للطالب الجديد قبل ما يشتري، بتبويبي «الأسئلة الشائعة» و«المدونة». لطلابنا (مسار التجريب لو اللي يجرب التطبيق الجديد)، بعد نشر نسخة التطبيق الجديدة.</div>
            <div className="seg">
              <button type="button" className={tab === "blog" ? "on" : ""} onClick={() => setTab("blog")}>📰 المقالات ({data.articles.length})</button>
              <button type="button" className={tab === "faq" ? "on" : ""} onClick={() => setTab("faq")}>❔ الأسئلة الشائعة ({data.faqs.length})</button>
            </div>
            {tab === "blog" ? <Articles list={data.articles} busy={busy} call={call} /> : <Faqs list={data.faqs} busy={busy} call={call} />}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Articles({ list, busy, call }: { list: Article[]; busy: boolean; call: Call }) {
  const [edit, setEdit] = useState<Article | null | "new">(null);
  if (edit) return <ArticleForm a={edit === "new" ? null : edit} busy={busy} call={call} close={() => setEdit(null)} />;
  return (
    <>
      <button type="button" className="btn" onClick={() => setEdit("new")}>➕ مقالة جديدة</button>
      {!list.length && <div className="card expad exhint">ماكو مقالات بعد.</div>}
      {list.map((a, i) => (
        <div key={a.id} className="card" style={{ opacity: a.published ? 1 : 0.6 }}>
          {a.images[0] && <img src={a.images[0].url} alt="" style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 8 }} />}
          <h2>{a.title}</h2>
          <div className="exhint" style={{ whiteSpace: "pre-wrap", maxHeight: "4.5em", overflow: "hidden" }}>{a.body}</div>
          <div className="exhint">{a.published ? "✅ منشورة" : "📝 مسودة"}{a.linkUrl ? ` · 🔗 ${a.linkLabel}` : ""}{a.images.length ? ` · 🖼 ${a.images.length}` : ""}</div>
          <div className="exline">
            <button type="button" className="exbtn" disabled={busy} onClick={() => setEdit(a)}>✏️ عدّلها</button>
            <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "articlePub", id: a.id })}>{a.published ? "⏸ رجّعها مسودة" : "✅ انشرها"}</button>
            <button type="button" className="exbtn" disabled={busy || i === 0} onClick={() => void call({ action: "articleMove", id: a.id, dir: "up" })}>⬆️</button>
            <button type="button" className="exbtn" disabled={busy || i === list.length - 1} onClick={() => void call({ action: "articleMove", id: a.id, dir: "down" })}>⬇️</button>
            <Confirm label="🗑" disabled={busy} onYes={() => void call({ action: "articleDel", id: a.id })} />
          </div>
        </div>
      ))}
    </>
  );
}

function ArticleForm({ a, busy, call, close }: { a: Article | null; busy: boolean; call: Call; close: () => void }) {
  const [title, setTitle] = useState(a?.title ?? "");
  const [body, setBody] = useState(a?.body ?? "");
  const [keep, setKeep] = useState<string[]>(a?.images.map((x) => x.ref) ?? []);
  const [photos, setPhotos] = useState<File[]>([]);
  const [linkUrl, setLinkUrl] = useState(a?.linkUrl ?? "");
  const [linkLabel, setLinkLabel] = useState(a?.linkLabel ?? "");
  const [published, setPublished] = useState(a?.published ?? true);
  async function save() {
    const fd = new FormData();
    fd.set("action", "articleSave"); if (a) fd.set("id", String(a.id));
    fd.set("title", title); fd.set("body", body); fd.set("keep", keep.join(",")); fd.set("linkUrl", linkUrl.trim()); fd.set("linkLabel", linkLabel.trim()); fd.set("published", published ? "1" : "0");
    for (const p of photos) fd.append("image", await toJpg(p), "image.jpg");
    if (await call(fd)) close();
  }
  return (
    <div className="card">
      <h2>{a ? "✏️ تعديل المقالة" : "➕ مقالة جديدة"}</h2>
      <div className="form">
        <input placeholder="العنوان" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea rows={10} placeholder="المقالة" value={body} onChange={(e) => setBody(e.target.value)} />
        <label>🖼 الصور (أول صورة تطلع فوك المقالة، أكثر شي 6)</label>
        {!!a?.images.length && <div className="exline">{a.images.filter((x) => keep.includes(x.ref)).map((x) => (
          <span key={x.ref} style={{ position: "relative" }}>
            <img src={x.url} alt="" style={{ width: 90, height: 60, objectFit: "cover", borderRadius: 6 }} />
            <button type="button" className="exbtn" onClick={() => setKeep(keep.filter((r) => r !== x.ref))}>✖</button>
          </span>
        ))}</div>}
        <label className="exbtn">➕ {photos.length ? `${photos.length} صورة جديدة` : "ضيف صور"}
          <input type="file" accept="image/*" multiple hidden onChange={(e) => setPhotos([...photos, ...Array.from(e.target.files ?? [])])} />
        </label>
        {!!photos.length && <button type="button" className="exbtn" onClick={() => setPhotos([])}>✖ شيل الصور الجديدة</button>}
        <label>🔗 زر رابط (اختياري)</label>
        <input className="ltr" placeholder="https://..." value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
        {!!linkUrl.trim() && <input placeholder="كتابة الزر، مثلاً: سجّل هسه" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />}
        <div className="seg">
          <button type="button" className={published ? "on" : ""} onClick={() => setPublished(true)}>✅ منشورة</button>
          <button type="button" className={!published ? "on" : ""} onClick={() => setPublished(false)}>📝 مسودة</button>
        </div>
        <div className="exline">
          <button type="button" className="btn" disabled={busy || title.trim().length < 2 || body.trim().length < 2} onClick={() => void save()}>💾 احفظ</button>
          <button type="button" className="exbtn" onClick={close}>✖ رجوع</button>
        </div>
      </div>
    </div>
  );
}

function Faqs({ list, busy, call }: { list: Faq[]; busy: boolean; call: Call }) {
  const [edit, setEdit] = useState<number | "new" | null>(null);
  return (
    <>
      {edit === "new" ? <FaqForm busy={busy} call={call} close={() => setEdit(null)} /> : <button type="button" className="btn" onClick={() => setEdit("new")}>➕ سؤال جديد</button>}
      {!list.length && <div className="card expad exhint">ماكو أسئلة بعد.</div>}
      {list.map((f, i) => edit === f.id ? <FaqForm key={f.id} f={f} busy={busy} call={call} close={() => setEdit(null)} /> : (
        <div key={f.id} className="card" style={{ opacity: f.active ? 1 : 0.6 }}>
          <b>❔ {f.q}</b>
          <div className="exhint" style={{ whiteSpace: "pre-wrap" }}>{f.a}</div>
          <div className="exline">
            <button type="button" className="exbtn" disabled={busy} onClick={() => setEdit(f.id)}>✏️ عدّله</button>
            <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "faqToggle", id: f.id })}>{f.active ? "🙈 خفيه" : "👁 طلّعه"}</button>
            <button type="button" className="exbtn" disabled={busy || i === 0} onClick={() => void call({ action: "faqMove", id: f.id, dir: "up" })}>⬆️</button>
            <button type="button" className="exbtn" disabled={busy || i === list.length - 1} onClick={() => void call({ action: "faqMove", id: f.id, dir: "down" })}>⬇️</button>
            <Confirm label="🗑" disabled={busy} onYes={() => void call({ action: "faqDel", id: f.id })} />
          </div>
        </div>
      ))}
    </>
  );
}

function FaqForm({ f, busy, call, close }: { f?: Faq; busy: boolean; call: Call; close: () => void }) {
  const [q, setQ] = useState(f?.q ?? "");
  const [a, setA] = useState(f?.a ?? "");
  return (
    <div className="card">
      <div className="form">
        <input placeholder="السؤال" value={q} onChange={(e) => setQ(e.target.value)} />
        <textarea rows={4} placeholder="الجواب" value={a} onChange={(e) => setA(e.target.value)} />
        <div className="exline">
          <button type="button" className="btn" disabled={busy || q.trim().length < 2 || !a.trim()} onClick={() => void call({ action: "faqSave", id: f?.id ?? 0, q, a }).then((r) => { if (r) close(); })}>💾 احفظ</button>
          <button type="button" className="exbtn" onClick={close}>✖ رجوع</button>
        </div>
      </div>
    </div>
  );
}
