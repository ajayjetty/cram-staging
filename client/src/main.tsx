import { trpc } from "@/lib/trpc";
import { UNAUTHED_ERR_MSG } from '@shared/const';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { screenLinks } from "@/lib/idempotencyKey";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { getLoginUrl } from "./const";
import "./index.css";

// ⚠️ staleTime 0 was making every navigation re-pay the round-trip.
//
// Measured against the remote database: microsites.list 2.1s, design.list 1.8s. With no
// default staleTime, react-query treats data as stale the instant it arrives, so leaving a
// tab and coming back, or following a deep-link to a list you were just on, refetched
// from scratch and the page sat empty for those seconds again. That is most of the pause an
// owner feels when a deep-link "goes to the tab but takes ages to show the item": the row
// cannot be scrolled to until its query resolves.
//
// Fifteen seconds is deliberately short. It is long enough to make back-and-forth
// navigation instant and far too short to show anything meaningfully out of date, and it
// does not weaken correctness anywhere: every mutation in this app calls invalidate(),
// which refetches regardless of staleTime, and live surfaces (the feed, approvals) set
// their own refetchInterval, which is unaffected.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000 } },
});

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;

  const isUnauthorized = error.message === UNAUTHED_ERR_MSG;

  if (!isUnauthorized) return;

  window.location.href = getLoginUrl();
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    console.error("[API Mutation Error]", error);
  }
});

// Each change sent once, with its own key, retried with the same key (lib/idempotencyKey.ts).
const trpcClient = trpc.createClient({
  links: screenLinks({
    url: "/api/trpc",
    transformer: superjson,
    fetch(input, init) {
      return globalThis.fetch(input, {
        ...(init ?? {}),
        credentials: "include",
      });
    },
  }),
});

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
