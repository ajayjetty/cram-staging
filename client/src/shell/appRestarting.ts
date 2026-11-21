/**
 * IS THE APP RESTARTING, OR CAN IT NOT BE REACHED AT ALL (the owner's screen, 10-10: with his connection down, a
 * sent message read "The app is restarting. I will answer this as soon as it is back.", which was not so).
 *
 * Asked by the screen only when it cannot read where his message stands (shared/turnDelivery.ts). The app's own
 * small "are you up" address is asked, never a kept copy:
 *   nothing answers at all      his connection: not a restart
 *   the app answers             it is up: not a restart
 *   something else answers      the host standing in for an app that is loading a new version: a restart
 * The fetch is handed in so this is tested without a network.
 */
export async function appRestarting(ask: (url: string, init: RequestInit) => Promise<{ ok: boolean }> = (u, i) => fetch(u, i)): Promise<boolean> {
  try {
    const res = await ask("/api/health/live", { cache: "no-store" });
    return !res.ok;
  } catch {
    return false;
  }
}
