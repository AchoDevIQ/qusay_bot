import { contentAction, contentImage, publicContent } from "../../../lib/content.ts";
import { apiResponse } from "../../../lib/webApi.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: للتطبيق بلا دخول (المنشور بس)، لو ?img= صورة المقالة. POST: صفحة الإدارة (المقالة بصورها FormData، والباقي JSON)
export const GET = (req: Request) => {
  const url = new URL(req.url);
  if (url.searchParams.get("img")) return contentImage(url);
  return apiResponse(async () => await publicContent());
};
export const POST = (req: Request) => apiResponse(async () => (req.headers.get("content-type") ?? "").includes("multipart") ? await contentAction(await req.formData()) : await contentAction(await req.json()));
