"use server";

import { requireAuth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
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
  revalidatePath("/settings");
  revalidatePath("/");
}

export async function clearKey() {
  await requireAuth();
  await setSetting("api_key", "");
  revalidatePath("/settings");
  revalidatePath("/");
}
