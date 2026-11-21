-- 2.8b (IMPACT-2.8b, passed): the chat turn that saved a round, so a second save of the same terms in the same turn writes no new round.
-- Additive: a nullable column and an index. Every round written before it keeps null, which never equals a turn, so it reads and behaves as before.
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "askedInTurn" varchar(64);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dealTerms_deal_turn_idx" ON "dealTerms" USING btree ("dealId","askedInTurn");
