import { trpc } from "@/lib/trpc";
import { DOCUMENTS_SHELF, documentLink } from "@shared/newDocument";
import { useLocation } from "wouter";
import { Check, FileText, Eye, ShieldAlert, X } from "lucide-react";

const ICONS: Record<string, React.ElementType> = {
  fill_contract: FileText,
  draft_document: FileText,
  compose_survey: FileText,
  flag_confidential: ShieldAlert,
  flag_compliance: ShieldAlert,
  review_counter: Eye,
  read_application: Eye,
};

/**
 * Things to read, not decisions to make.
 *
 * This is the card the whole approval rework exists for. The firm's own words were that
 * they would rather review a document than populate one, and the corollary is that they
 * should not have to authorise one either. Nothing in this list is blocking anything:
 * the document is written, the work behind it carried on, and this is what to look at
 * when there is a minute.
 *
 * It is deliberately a different card from the approval queue, sitting below it. An
 * approval stops the line and a review does not, and putting them in one list is how
 * somebody learns to clear a queue without reading it, which is the failure the whole
 * band system is built to avoid.
 *
 * Dismiss is as prominent as done. An item the owner judges irrelevant should leave in
 * one click, because the fastest way to make a queue unread is to make it impossible to
 * empty.
 */
export default function ReviewQueueCard() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const queue = trpc.dashboard.getReviewQueue.useQuery(undefined, { refetchInterval: 30000 });
  const resolve = trpc.dashboard.resolveReview.useMutation({
    onSuccess: () => utils.dashboard.getReviewQueue.invalidate(),
  });

  const items = queue.data?.items ?? [];
  if (!items.length) return null;

  // ⚠️ "To read" has to open the thing to read. A document used to go to /deliverables, a
  // page that was never built, so a 404, and a filled contract went to its deal page, so
  // no item here could actually be read. The server now says where each one opens.
  const open = (item: {
    subjectType: string | null; subjectId: number | null; id: number;
    documentUrl?: string | null; fileUrl?: string | null;
  }) => {
    const url = item.documentUrl ?? item.fileUrl;
    if (url) {
      window.open(url, "_blank", "noopener");
      return;
    }
    if (item.subjectType === "deal" && item.subjectId) navigate(`/deals/${item.subjectId}`);
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-sm font-medium text-muted-foreground">To read</h3>
        <span className="text-xs text-muted-foreground">Nothing here is waiting on a yes</span>
      </div>
      <ul className="space-y-3">
        {items.map(item => {
          const Icon = ICONS[item.kind] ?? FileText;
          return (
            <li key={item.id} className="flex items-start gap-2.5">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                {/* A client's answer opens the document's own row in the app, where the answer
                    sits next to it and Back works; the document itself is one click away in a
                    new tab. Everything else with a file opens that file in a new tab, a real
                    link, because window.open fell back to the same tab and stranded the owner. */}
                {item.kind === "client_feedback" && item.subjectType === "deliverable" && item.subjectId ? (
                  <button
                    onClick={() => navigate(item.subjectId != null ? documentLink(item.subjectId) : DOCUMENTS_SHELF)}
                    className="block w-full truncate text-left text-sm font-medium text-foreground hover:underline"
                  >
                    {item.title}
                  </button>
                ) : (item.documentUrl ?? item.fileUrl) ? (
                  <a
                    href={(item.documentUrl ?? item.fileUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full truncate text-left text-sm font-medium text-foreground hover:underline"
                  >
                    {item.title}
                  </a>
                ) : (
                  <button
                    onClick={() => open(item)}
                    className="block w-full truncate text-left text-sm font-medium text-foreground hover:underline"
                  >
                    {item.title}
                  </button>
                )}
                <p className="text-xs text-muted-foreground">
                  {item.summary}
                  {item.kind === "client_feedback" && item.documentUrl && (
                    <> <a href={item.documentUrl} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-primary hover:underline">Open ↗</a></>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  title="Done"
                  onClick={() => resolve.mutate({ id: item.id, outcome: "done" })}
                  className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  title="Not relevant"
                  onClick={() => resolve.mutate({ id: item.id, outcome: "dismissed" })}
                  className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
