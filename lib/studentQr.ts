// 🪪 شكل كيو آر الطالب (يستعمله الخادم والصفحات): بطاقة الطالب مال التطبيق (رقمه بقاعدة التطبيق UUID)، لو كيو آرنا «QS:...»
export const APP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isStudentQr = (raw: unknown) => { const t = String(raw ?? "").trim(); return t.startsWith("QS:") || APP_ID.test(t); };
