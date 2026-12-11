"use client";

import { useActionState } from "react";
import { login } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <div className="fixed inset-0 bg-stone-50 flex items-center justify-center p-6">
      <form action={action} className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
        <div className="text-xl font-semibold tracking-tight">Буйруқ</div>
        <div className="text-sm text-stone-500 mb-6">наставник по приказам</div>
        <label className="block">
          <span className="text-sm font-medium">Пароль</span>
          <input
            name="password"
            type="password"
            autoFocus
            required
            autoComplete="current-password"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-400"
          />
        </label>
        {state?.error && <p className="mt-3 text-sm text-red-700">{state.error}</p>}
        <button disabled={pending} className="mt-5 w-full rounded-lg bg-stone-900 py-2 text-sm text-white hover:bg-stone-700 disabled:opacity-50">
          {pending ? "Проверяю…" : "Войти"}
        </button>
      </form>
    </div>
  );
}
