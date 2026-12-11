"use client";

import { useActionState } from "react";
import { login } from "./actions";
import { Orb } from "@/components/Orb";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <div className="ornament fixed inset-0 z-40 bg-[#f8f6f1] flex items-center justify-center p-6">
      <form action={action} className="animate-fade-up w-full max-w-sm rounded-3xl border border-stone-200 bg-white/90 p-8 shadow-xl backdrop-blur">
        <div className="flex items-center gap-3 mb-6">
          <Orb size={44} busy={pending} className="animate-float" />
          <div>
            <div className="text-xl font-semibold tracking-tight">Буйруқ</div>
            <div className="text-sm text-stone-500">буйруқлар бўйича маслаҳатчи</div>
          </div>
        </div>
        <label className="block">
          <span className="text-sm font-medium">Парол</span>
          <input
            name="password"
            type="password"
            autoFocus
            required
            autoComplete="current-password"
            className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm transition-shadow"
          />
        </label>
        {state?.error && <p className="mt-3 text-sm text-red-700 animate-pop">{state.error}</p>}
        <button disabled={pending} className="btn-primary mt-5 w-full rounded-xl py-2.5 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Текширяпман…" : "Кириш"}
        </button>
      </form>
    </div>
  );
}
