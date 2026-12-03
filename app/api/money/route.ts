import { expenseImage, moneyAction } from "../../../lib/money.ts";
import { apiResponse } from "../../../lib/webApi.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// مصروف بصورة الوصل يجي FormData، والباقي JSON
export const POST = (req: Request) => apiResponse(async () => (req.headers.get("content-type") ?? "").includes("multipart") ? await moneyAction(await req.formData()) : await moneyAction(await req.json()));
export const GET = (req: Request) => expenseImage(new URL(req.url));
