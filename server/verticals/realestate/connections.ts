/**
 * A BROKERAGE'S OWN CONNECTION (New feature 84): the rent roll, from AppFolio or any property
 * manager's export. It is read from the chat today ("import it"); this says how many tenants
 * are on file.
 */
import type { Connection } from "../../../shared/connections";
import { standingTenancies } from "./tenancyStore";

export async function realEstateConnections(businessId: number): Promise<Connection[]> {
  const { current, future } = await standingTenancies(businessId);
  const n = current.length + future.length;
  return [{
    key: "rent_roll", label: "Your rent roll (AppFolio or another manager)", brings: "The buildings you manage, each tenant, lease dates and rent.",
    state: n ? "some" : "none", detail: n ? `${n.toLocaleString("en-US")} tenant${n === 1 ? "" : "s"} on file.` : "No tenants on file yet.",
    action: { label: n ? "Open Property Management" : "Bring it in", ...(n ? { go: "/app/management" } : { say: "I want to import my rent roll" }) },
  }];
}
