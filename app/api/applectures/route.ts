import { appLecturesAction } from "../../../lib/appLecturesApi.ts";
import { apiResponse } from "../../../lib/webApi.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 🎬 محاضرات التطبيق من لوحة قصي العميري
export const POST = (req: Request) => apiResponse(async () => await appLecturesAction(await req.json()));
