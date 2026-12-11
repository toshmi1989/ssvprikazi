import { getSettings } from "@/lib/settings";
import { ReviewStart } from "./ReviewStart";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const { apiKey } = await getSettings();
  return (
    <div className="max-w-2xl">
      <h1 className="text-3xl font-semibold tracking-tight">Лойиҳани рецензия қилиш</h1>
      <p className="mt-2 text-stone-600">
        Тайёр матнни қўйинг ёки файлни юкланг. Маслаҳатчи уни меъёрий базангиз билан солиштиради, ҳужжатларга ҳаволаларни lex.uz да текширади ва
        ҳар бир изоҳни тузатиш таклифи билан кўрсатади. Қабул қилиш, ўзгартириш ёки рад этиш сизнинг ихтиёрингизда.
      </p>
      <ReviewStart aiReady={!!apiKey} />
    </div>
  );
}
