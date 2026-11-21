-- Reed (Contracts) and Wren (Research) join the roster.
--
-- The value has to exist on the database BEFORE anything writes it. Every receipt insert
-- is wrapped in a non-fatal catch, so a missing enum value does not error, it just makes
-- the card silently never appear. That has happened three times in this codebase already.
--
-- ADD VALUE is allowed inside a transaction on Postgres 12 and later, provided the new
-- value is not USED in the same transaction. Nothing here uses it.
ALTER TYPE "feed_agent_type" ADD VALUE IF NOT EXISTS 'contracts';
ALTER TYPE "feed_agent_type" ADD VALUE IF NOT EXISTS 'research';
