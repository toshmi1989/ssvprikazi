import { getSettings } from "@/lib/settings";
import { NewDraftForm } from "./NewDraftForm";

export const dynamic = "force-dynamic";

export default async function NewDraft() {
  const { apiKey } = await getSettings();
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-semibold tracking-tight">Новый проект</h1>
      <p className="mt-2 text-sm text-stone-600">
        Расскажите, что нужно оформить, и наставник подготовит каркас по вашей регуляторике.
        {!apiKey && " ИИ пока не подключён, поэтому будет базовая заготовка."}
      </p>
      <NewDraftForm aiReady={!!apiKey} />
    </div>
  );
}
