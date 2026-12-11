import { getSettings } from "@/lib/settings";
import { NewDraftForm } from "./NewDraftForm";

export const dynamic = "force-dynamic";

export default async function NewDraft() {
  const { apiKey } = await getSettings();
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-semibold tracking-tight">Янги лойиҳа</h1>
      <p className="mt-2 text-sm text-stone-600">
        Нимани расмийлаштириш кераклигини ёзинг: маслаҳатчи меъёрий базангиз асосида ҳужжат шаклини тайёрлайди.
        {!apiKey && " Сунъий ақл уланмаган, шунинг учун оддий шакл берилади."}
      </p>
      <NewDraftForm aiReady={!!apiKey} />
    </div>
  );
}
