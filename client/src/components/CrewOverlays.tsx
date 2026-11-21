// The two app-wide overlays that used to live inside the Next-best-action island.
//
// The island is retired (the Goals section on the dashboard replaced it, spec Feature A),
// but two of its responsibilities were never island features, they only LIVED there because
// the top bar is always mounted: the Game Plan dialog (opened from feed links anywhere via
// the `oj:open-gameplan` event) and the approval modal for the Game Plan's "Execute all"
// (`oj:crew-approve`). This component carries exactly those, and is mounted once in
// DashboardLayout, remove it and StrategyPanel's approvals silently stop surfacing.

import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { GamePlanDialog } from "./GamePlanDialog";
import { ConfirmSendModal, type PendingConfirmation } from "./ConfirmSendModal";

export default function CrewOverlays() {
  const [planOpen, setPlanOpen] = useState(false);
  const [approvePending, setApprovePending] = useState<PendingConfirmation | null>(null);
  const approvePlayId = useRef<number | null>(null);
  const utils = trpc.useUtils();
  const setStatus = trpc.onboarding.setItemStatus.useMutation();

  // Anywhere in the app can request the Game Plan, e.g. a "Game Plan" feed item's Open
  // button dispatches this event (see lib/feedNav.ts's oj:gameplan sentinel).
  useEffect(() => {
    const openPlan = () => setPlanOpen(true);
    window.addEventListener("oj:open-gameplan", openPlan);
    return () => window.removeEventListener("oj:open-gameplan", openPlan);
  }, []);

  // "Execute all" fires this when a step needs the owner's approval. Rendered here, in
  // the always-mounted layout, so it surfaces even if the Game Plan dialog has closed.
  useEffect(() => {
    const onApprove = (e: Event) => {
      const d = (e as CustomEvent).detail as { pending: PendingConfirmation; playId?: number };
      // Close the Game Plan dialog first so the approval popup isn't stacked behind it.
      if (d?.pending) {
        approvePlayId.current = d.playId ?? null;
        setPlanOpen(false);
        setApprovePending(d.pending);
      }
    };
    window.addEventListener("oj:crew-approve", onApprove);
    return () => window.removeEventListener("oj:crew-approve", onApprove);
  }, []);

  return (
    <>
      <GamePlanDialog open={planOpen} onClose={() => setPlanOpen(false)} />
      <ConfirmSendModal
        pending={approvePending}
        onDone={() => {
          if (approvePlayId.current != null) setStatus.mutate({ id: approvePlayId.current, status: "done" });
          setApprovePending(null);
          approvePlayId.current = null;
          utils.onboarding.getStrategy.invalidate();
        }}
        onCancel={() => {
          setApprovePending(null);
          approvePlayId.current = null;
        }}
      />
    </>
  );
}
