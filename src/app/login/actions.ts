"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, checkPassword, cookieOptions, makeToken, authConfigured } from "@/lib/auth";

// Ограничение подбора пароля: 5 неудач за 15 минут с одного адреса (в памяти процесса)
const fails = new Map<string, { n: number; until: number }>();

export async function login(_prev: { error?: string } | undefined, formData: FormData) {
  if (!authConfigured()) return { error: "Сервер не настроен: задайте APP_PASSWORD и SESSION_SECRET." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const rec = fails.get(ip);
  if (rec && rec.n >= 5 && rec.until > Date.now()) return { error: "Слишком много попыток. Подождите 15 минут." };

  if (!checkPassword(String(formData.get("password") ?? ""))) {
    const n = (rec && rec.until > Date.now() ? rec.n : 0) + 1;
    fails.set(ip, { n, until: Date.now() + 15 * 60_000 });
    return { error: "Неверный пароль." };
  }
  fails.delete(ip);
  (await cookies()).set(SESSION_COOKIE, makeToken(), cookieOptions);
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
