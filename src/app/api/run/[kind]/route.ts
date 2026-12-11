import { requireAuth } from "@/lib/auth";
import { createDraftJob, errMsg, mentorJob, refsJob, reviewJob } from "@/lib/jobs";
import type { Ctx } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Долгие операции с ИИ отдаются потоком строк JSON: {type:"step"} по ходу работы, в конце {type:"done"} или {type:"error"}.
 * Так интерфейс показывает, что сейчас делает наставник, а не «зависает».
 */
export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  try {
    await requireAuth();
  } catch {
    return new Response("Тизимга кирилмаган", { status: 401 });
  }
  const { kind } = await ctx.params;
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return new Response("Нотўғри сўров", { status: 400 });
  }
  const str = (k: string) => String(b[k] ?? "");
  const num = (k: string) => Number(b[k]);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        } catch {
          // клиент ушёл
        }
      };
      const jobCtx: Ctx = { signal: req.signal, emit: (e) => send({ type: "step", ...e }) };
      try {
        let result: unknown;
        if (kind === "create") {
          result = await createDraftJob(
            { doc_type: str("doc_type"), brief: str("brief").trim(), title: str("title").trim(), lex: b.lex !== false, blank: b.blank === true },
            jobCtx,
          );
        } else if (kind === "review") {
          result = await reviewJob({ id: num("id"), title: str("title"), content: str("content"), force: b.force === true }, jobCtx);
        } else if (kind === "mentor") {
          result = await mentorJob(
            {
              id: num("id"),
              content: str("content"),
              question: str("question"),
              lex: b.lex === true,
              history: (Array.isArray(b.history) ? b.history : []).slice(-3).map((h: { q?: unknown; a?: unknown }) => ({ q: String(h.q ?? "").slice(0, 500), a: String(h.a ?? "").slice(0, 800) })),
            },
            jobCtx,
          );
        } else if (kind === "refs") {
          result = await refsJob({ id: num("id"), title: str("title"), content: str("content") }, jobCtx);
        } else {
          throw new Error("Номаълум амал");
        }
        send({ type: "done", result });
      } catch (e) {
        send({ type: "error", message: errMsg(e) });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
