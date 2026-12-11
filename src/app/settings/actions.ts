"use server";

import { requireAuth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { setSetting, MODEL_OPTIONS } from "@/lib/settings";

export async function saveSettings(formData: FormData) {
  await requireAuth();
  const key = String(formData.get("api_key") ?? "").trim();
  const model = String(formData.get("model") ?? "").trim();
  const custom = String(formData.get("custom_model") ?? "").trim();

  // пустое поле ключа = оставить прежний ключ
  if (key) await setSetting("api_key", key);
  const chosen = custom || model;
  if (chosen && (custom || MODEL_OPTIONS.some((m) => m.id === chosen))) await setSetting("model", chosen);
  revalidatePath("/settings");
  revalidatePath("/");
}

export async function clearKey() {
  await requireAuth();
  await setSetting("api_key", "");
  revalidatePath("/settings");
  revalidatePath("/");
}
