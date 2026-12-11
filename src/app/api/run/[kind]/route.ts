import { requireAuth } from "@/lib/auth";
import { addSectionJob, createDraftJob, errMsg, mentorJob, outlineJob, refsJob, regenJob, reviewJob } from "@/lib/jobs";
import type { Ctx, UsageEntry } from "@/lib/ai";
import { getSettings } from "@/lib/settings";
import { costUsd } from "@/lib/cost";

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
      const used: UsageEntry[] = [];
      const jobCtx: Ctx = { signal: req.signal, emit: (e) => send({ type: "step", ...e }), onUsage: (u) => used.push(u) };
      try {
        let result: unknown;
        if (kind === "create") {
          result = await createDraftJob(
            {
              doc_type: str("doc_type"),
              brief: str("brief").trim(),
              title: str("title").trim(),
              lex: b.lex !== false,
              blank: b.blank === true,
              outline: b.outline && typeof b.outline === "object" ? (b.outline as { title: string; items: { kind: "preamble" | "chapter" | "clause" | "annex"; title: string; brief: string }[] }) : undefined,
            },
            jobCtx,
          );
        } else if (kind === "outline") {
          result = await outlineJob({ doc_type: str("doc_type"), brief: str("brief").trim() }, jobCtx);
        } else if (kind === "regen") {
          result = await regenJob({ id: num("id"), title: str("title"), content: str("content"), section_id: str("section_id"), note: str("note").slice(0, 600) }, jobCtx);
        } else if (kind === "addsec") {
          result = await addSectionJob({ id: num("id"), after_id: b.after_id ? str("after_id") : null, content: str("content"), note: str("note").slice(0, 600) }, jobCtx);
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
        const { prices } = await getSettings();
        let usd: number | null = 0;
        for (const u of used) {
          const c = costUsd(u, prices[u.model]);
          usd = usd === null || c === null ? null : usd + c;
        }
        const tokens = used.reduce((a, u) => ({ input: a.input + u.input, output: a.output + u.output, cacheRead: a.cacheRead + u.cacheRead, cacheWrite: a.cacheWrite + u.cacheWrite }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
        send({ type: "done", result, cost: used.length ? { usd, tokens } : null });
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
