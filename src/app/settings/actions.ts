"use server";

import { requireAuth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { getAddinToken, newAddinToken } from "@/lib/addinAuth";
import { setSetting, MODEL_OPTIONS, DEPTH_OPTIONS } from "@/lib/settings";

export async function saveSettings(formData: FormData) {
  await requireAuth();
  const key = String(formData.get("api_key") ?? "").trim();
  const model = String(formData.get("model") ?? "").trim();
  const custom = String(formData.get("custom_model") ?? "").trim();

  // пустое поле ключа = оставить прежний ключ
  if (key) await setSetting("api_key", key);
  const chosen = custom || model;
  if (chosen && (custom || MODEL_OPTIONS.some((m) => m.id === chosen))) await setSetting("model", chosen);
  const light = String(formData.get("light_model") ?? "").trim();
  if (light && MODEL_OPTIONS.some((m) => m.id === light)) await setSetting("light_model", light);
  const depth = String(formData.get("depth") ?? "");
  if (DEPTH_OPTIONS.some((d) => d.id === depth)) await setSetting("depth", depth);
  // цены моделей (USD за 1 млн токенов)
  const prices: Record<string, { in: number; out: number }> = {};
  for (const [k, v] of formData.entries()) {
    const m = /^price_in:(.+)$/.exec(k);
    if (!m) continue;
    const pin = Number(String(v).replace(",", "."));
    const pout = Number(String(formData.get(`price_out:${m[1]}`) ?? "").replace(",", "."));
    if (pin > 0 && pout > 0 && pin < 10000 && pout < 10000) prices[m[1]] = { in: pin, out: pout };
  }
  await setSetting("prices", JSON.stringify(prices));
  revalidatePath("/settings");
  revalidatePath("/");
}

export async function clearKey() {
  await requireAuth();
  await setSetting("api_key", "");
  revalidatePath("/settings");
  revalidatePath("/");
}

/** Word плагини токени: янгиси эскисини ўчиради (эски токенли плагин ишламай қолади). */
export async function regenAddinToken() {
  await requireAuth();
  await setSetting("addin_token", newAddinToken());
  revalidatePath("/settings");
}

export async function revokeAddinToken() {
  await requireAuth();
  if (await getAddinToken()) await setSetting("addin_token", "");
  revalidatePath("/settings");
}
