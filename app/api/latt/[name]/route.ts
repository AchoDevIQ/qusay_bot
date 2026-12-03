// 📎 ملف مرفق محاضرة التطبيق (PDF، صورة، تسجيل صوتي): رابط عام برقم عشوائي، التطبيق يفتحه بلا دخول
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp", m4a: "audio/mp4", mp3: "audio/mpeg", aac: "audio/aac", ogg: "audio/ogg", webm: "audio/webm", wav: "audio/wav" };

export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const m = /^([a-f0-9]{24})\.([a-z0-9]{2,4})$/.exec(name);
  if (!m || !TYPE[m[2]]) return new Response("غير موجود", { status: 404 });
  const { files } = await import("../../../../lib/files.ts");
  const buf = await files().read(`latt/${name}`);
  if (!buf) return new Response("غير موجود", { status: 404 });
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": TYPE[m[2]], "Cache-Control": "public, max-age=31536000, immutable", "Content-Length": String(buf.length) } });
}
