"use client";
// 📷 أوراق تنتظر الرفع (طلبه 2026-12-05): طالب الآيباد أو التلفون نسى جهازه وحل على ورقة، وخلص وقته.
// صلاحية لحالها للمساعد. القائمة وحدة للكل: من أي واحد يرفع ورقة تختفي من عند الكل
import { useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";

type W = { sid: number; item: number; name: string; title: string; when: string };
type Data = { list: W[]; notice: string };
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;

export default function PapersClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/papers", "📷 أوراق تنتظر الرفع");
  return (
    <>
      <AdminHeader title="📷 أوراق تنتظر الرفع" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && <>
          <div className="exhint tmhint">هنا يطلع الطالب اللي نسى آيباده أو تلفونه وحل على ورقة، بعد ما يخلص وقت امتحانه. دوس «📷 ارفع أوراقه»، وصوّر كل صفحة بالترتيب، ودوس «📤 ارفعهن». تروح للتصحيح كأنه هو دزها. إذا الورقة راحت للسكانر، يختفي من هنا وحده.</div>
          <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void call({ action: "list" })}>🔄 حدّث</button>
          {!data.list.length && <div className="empty">ماكو أحد ينتظر ✅</div>}
          {data.list.map((w) => <Row key={w.item} w={w} busy={busy} call={call} />)}
        </>}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Row({ w, busy, call }: { w: W; busy: boolean; call: Call }) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<File[]>([]);
  async function send() {
    const f = new FormData();
    f.set("action", "upload"); f.set("item", String(w.item));
    for (const p of pages) f.append("page", p, p.name || "page.jpg");
    if (await call(f)) { setOpen(false); setPages([]); }
  }
  return (
    <div className="card expad">
      <b>{w.name}</b> <small className="pdmode">{w.title} · {w.when}</small>
      {!open ? <div className="exline adtop"><button type="button" className="exbtn" disabled={busy} onClick={() => setOpen(true)}>📷 ارفع أوراقه</button></div> : <>
        <div className="exline adtop">
          <label className="exbtn" style={{ display: "inline-block", cursor: "pointer" }}>
            📸 صوّر صفحة
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setPages((l) => [...l, f]); e.target.value = ""; }} />
          </label>
          <label className="exbtn" style={{ display: "inline-block", cursor: "pointer" }}>
            🖼 من الصور
            <input type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) setPages((l) => [...l, ...fs]); e.target.value = ""; }} />
          </label>
        </div>
        {!!pages.length && <div className="exhint">📄 {pages.length} صفحة جاهزة. <button type="button" className="exbtn adsmall" onClick={() => setPages((l) => l.slice(0, -1))}>↩️ شيل آخر صفحة</button></div>}
        <div className="exline adtop">
          <button type="button" className="btn" disabled={busy || !pages.length} onClick={() => void send()}>📤 ارفعهن ({pages.length})</button>
          <button type="button" className="exbtn" onClick={() => { setOpen(false); setPages([]); }}>إلغاء</button>
        </div>
        <div className="exhint">صوّر كل صفحة لحالها وبالترتيب.</div>
      </>}
    </div>
  );
}
