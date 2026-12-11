import { notFound } from "next/navigation";
import { query } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { lexUrl } from "@/lib/ai";
import { stripClauseIds } from "@/lib/drafts";
import { Workspace, type FindingView, type VersionView, type RefView } from "./Workspace";

export const dynamic = "force-dynamic";

export default async function DraftPage({ params, searchParams }: PageProps<"/drafts/[id]">) {
  const { id: raw } = await params;
  const sp = await searchParams;
  const id = Number(raw);
  if (!Number.isInteger(id)) notFound();

  const [draft] = await query<{ id: number; title: string; doc_type: string; content: string; has_source: boolean }>(
    "select id, title, doc_type, content, (source_docx is not null) as has_source from drafts where id = $1",
    [id],
  );
  if (!draft) notFound();

  const [review] = await query<{ id: number; summary: string | null; model: string | null; created_at: Date; coverage: string | null }>(
    "select id, summary, model, created_at, coverage from reviews where draft_id=$1 order by id desc limit 1",
    [id],
  );

  const rows = review
    ? await query<
        Omit<FindingView, "norm"> & {
          short_name: string | null; heading_path: string | null; anchor_id: string | null; lex_doc_id: string | null; source_label: string | null; source_url: string | null;
        }
      >(
        `select f.id, f.severity, f.quote, f.problem, f.suggestion, f.explanation, f.basis, f.norm_quote, f.status, f.final_text, f.section_label,
                d.short_name, c.heading_path, c.anchor_id, d.lex_doc_id, f.source_label, f.source_url
         from findings f
         left join clauses c on c.id = f.norm_clause_id
         left join documents d on d.id = c.document_id
         where f.review_id = $1
         order by array_position(array['critical','major','minor','advice'], f.severity), f.id`,
        [review.id],
      )
    : [];

  const findings: FindingView[] = rows.map((r) => ({
    id: r.id, severity: r.severity, quote: r.quote, problem: r.problem, suggestion: r.suggestion,
    explanation: stripClauseIds(r.explanation), basis: r.basis, norm_quote: r.norm_quote, status: r.status, final_text: r.final_text, section_label: r.section_label,
    norm: r.short_name
      ? { label: `${r.short_name}${r.heading_path ? " › " + r.heading_path : ""}`, url: lexUrl({ lex_doc_id: r.lex_doc_id, anchor_id: r.anchor_id }) }
      : r.source_label
        ? { label: r.source_label, url: r.source_url }
        : null,
  }));

  const versions = (
    await query<{ id: number; label: string | null; created_at: Date }>(
      "select id, label, created_at from draft_versions where draft_id=$1 order by id desc limit 50",
      [id],
    )
  ).map<VersionView>((v) => ({ id: v.id, label: v.label ?? "Версия", at: new Date(v.created_at).toLocaleString("uz-Cyrl-UZ") }));

  const refs = await query<RefView & { checked_at: Date }>(
    "select id, raw, verdict, title, url, detail, checked_at from ref_checks where draft_id=$1 order by id",
    [id],
  );

  const { apiKey } = await getSettings();

  return (
    <Workspace
      draft={draft}
      findings={findings}
      reviewSummary={review?.summary ?? null}
      reviewMeta={review ? `${review.model ?? ""} · ${new Date(review.created_at).toLocaleString("uz-Cyrl-UZ")}` : null}
      versions={versions}
      refs={refs}
      aiReady={!!apiKey}
      coverage={review?.coverage ? JSON.parse(review.coverage) : []}
      autoCheck={sp.check === "1"}
    />
  );
}
