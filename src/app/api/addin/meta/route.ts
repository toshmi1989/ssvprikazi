import { addinAuthorized, unauthorized } from "@/lib/addinAuth";
import { DOC_TYPES } from "@/lib/drafts";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await addinAuthorized(req))) return unauthorized();
  const s = await getSettings();
  return Response.json({ docTypes: DOC_TYPES.map((t) => ({ id: t.id, label: t.label })), aiReady: !!s.apiKey, model: s.model });
}
