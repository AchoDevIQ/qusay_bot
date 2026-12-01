import { pollAction } from "../../../lib/polls.ts";
import { apiResponse } from "../../../lib/webApi.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ⚡ «سوّي إلهم» ويا فويس يجي فورم، والباقي JSON. بعد الشغل ترجع الصفحة كلها ويا رسالة الشغل
export const POST = (req: Request) => apiResponse(async () => {
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await req.formData();
    const { pollDoForm } = await import("../../../lib/pollDo.ts");
    const r = await pollDoForm(form);
    return { ...await pollAction({ initData: form.get("initData"), action: "list" }), notice: r.notice };
  }
  return await pollAction(await req.json());
});
