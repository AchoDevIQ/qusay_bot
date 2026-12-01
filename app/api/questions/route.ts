import { questionsAnswer, questionsPage } from "../../../lib/qTeacher.ts";
import { apiResponse } from "../../../lib/webApi.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ❓ الأسئلة: القائمة وفتح السؤال (JSON)، وجواب المدرس بالكتابة والصورة والفويس (فورم)
export const POST = (req: Request) => apiResponse(async () =>
  (req.headers.get("content-type") ?? "").includes("multipart") ? await questionsAnswer(await req.formData()) : await questionsPage(await req.json()));
