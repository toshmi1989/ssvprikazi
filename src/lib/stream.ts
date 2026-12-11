import type { Ctx, UsageEntry } from "./ai";
import { errMsg } from "./jobs";
import { getSettings } from "./settings";
import { costUsd } from "./cost";

/** Узоқ амални NDJSON оқими сифатида беради: {type:"step"} … {type:"done"|"error"}. Сарф ҳам ҳисобланади. */
export function ndjsonJob(req: Request, fn: (ctx: Ctx) => Promise<unknown>): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => {
        try { controller.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* клиент кетди */ }
      };
      const used: UsageEntry[] = [];
      const ctx: Ctx = { signal: req.signal, emit: (e) => send({ type: "step", ...e }), onUsage: (u) => used.push(u) };
      try {
        const result = await fn(ctx);
        const { prices } = await getSettings();
        let usd: number | null = 0;
        for (const u of used) {
          const c = costUsd(u, prices[u.model]);
          usd = usd === null || c === null ? null : usd + c;
        }
        send({ type: "done", result, cost: used.length ? { usd } : null });
      } catch (e) {
        send({ type: "error", message: errMsg(e) });
      } finally {
        try { controller.close(); } catch { /* ёпилган */ }
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
