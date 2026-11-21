-- The old labelled-value table is no longer read or written, but it holds an account column, so it gets the same wall as
-- every other account table (found by tests/lifecycle/wall-accounts.test.ts: the one account table with no row rules).
ALTER TABLE "facts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "facts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "facts_tenant" ON "facts";
--> statement-breakpoint
CREATE POLICY "facts_tenant" ON "facts" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
