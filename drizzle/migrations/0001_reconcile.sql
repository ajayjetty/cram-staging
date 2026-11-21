-- Reconcile any database to the current schema.
--
-- Written from the live development database rather than by hand, so nothing is missed
-- and nothing is guessed at. Every statement is idempotent: run it against a database
-- that is already current and it does nothing at all.
--
-- This is the migration that closes the gap between production and everything built in
-- this phase. It is safe to run more than once.

-- Extensions required by the search index (server/retrieval/*).
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Enum types. DO blocks because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN CREATE TYPE "activity_actor_type" AS ENUM('ai', 'human', 'system'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "ai_task_agent_type" AS ENUM('receptionist', 'reputation', 'marketer', 'geo_seo', 'web_assistant', 'sales', 'system'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "ai_task_priority" AS ENUM('high', 'medium', 'low'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "ai_task_status" AS ENUM('pending', 'awaiting_approval', 'approved', 'rejected', 'completed', 'escalated'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "business_industry" AS ENUM('dental', 'legal', 'medical', 'realestate', 'restaurant', 'retail', 'other'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "campaign_status" AS ENUM('draft', 'approved', 'rejected', 'sent', 'scheduled'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "campaign_type" AS ENUM('email', 'sms', 'social'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "chat_message_role" AS ENUM('user', 'assistant'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "feed_agent_type" AS ENUM('receptionist', 'reputation', 'marketer', 'social', 'geo_seo', 'microsites', 'paid_ads', 'co_marketing', 'web_assistant', 'customer_service', 'sales', 'analyst', 'system', 'user', 'account_manager'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "feed_type" AS ENUM('briefing', 'task_update', 'call_summary', 'review_draft', 'campaign_draft', 'geo_report', 'lead_captured', 'am_resolution', 'user_message', 'assistant_message', 'partner_message'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "lead_source" AS ENUM('web_assistant', 'audit_tool', 'landing_page'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "review_request_platform" AS ENUM('google', 'yelp', 'healthgrades', 'avvo', 'zillow', 'facebook', 'tripadvisor'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "review_request_status" AS ENUM('sent', 'opened', 'clicked', 'completed', 'failed'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "review_response_status" AS ENUM('draft', 'approved', 'rejected', 'posted'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "social_post_platform" AS ENUM('google', 'facebook', 'twitter', 'instagram', 'yelp'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "social_post_status" AS ENUM('draft', 'approved', 'queued', 'posted', 'failed', 'manual_required'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "subscription_status" AS ENUM('active', 'cancelled', 'trialing', 'past_due'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "support_message_role" AS ENUM('visitor', 'ai', 'agent'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "support_session_status" AS ENUM('active', 'escalated', 'closed'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "task_status" AS ENUM('pending', 'in_progress', 'done', 'escalated'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "user_role" AS ENUM('user', 'admin'); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Tables. CREATE IF NOT EXISTS builds what is missing; the ALTERs beneath each one
-- add any column a database created at an earlier point does not yet have.

CREATE TABLE IF NOT EXISTS "activityLogs" (
	"id" serial NOT NULL,
	"businessId" integer,
	"actorType" "activity_actor_type" NOT NULL,
	"actorId" integer,
	"actorName" varchar(255),
	"action" varchar(512) NOT NULL,
	"details" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "activityLogs_pkey" PRIMARY KEY("id")
);
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "actorType" "activity_actor_type";
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "actorId" integer;
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "actorName" varchar(255);
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "action" varchar(512);
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "details" text;
ALTER TABLE "activityLogs" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "adAccountConnections" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"platform" varchar(16) NOT NULL,
	"externalAccountId" varchar(128),
	"accountName" varchar(255),
	"accessToken" text,
	"refreshToken" text,
	"tokenExpiresAt" timestamptz,
	"scopes" text,
	"status" varchar(16) DEFAULT 'active'::character varying NOT NULL,
	"connectedAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "adAccountConnections_pkey" PRIMARY KEY("id")
);
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "platform" varchar(16);
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "externalAccountId" varchar(128);
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "accountName" varchar(255);
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "accessToken" text;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "refreshToken" text;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "tokenExpiresAt" timestamptz;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "scopes" text;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "connectedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "adAccountConnections" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "adStrategies" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"goal" varchar(48),
	"objective" text,
	"platforms" jsonb,
	"audience" jsonb,
	"creatives" jsonb,
	"budgetDaily" integer,
	"durationDays" integer,
	"micrositeId" integer,
	"eventId" integer,
	"status" varchar(16) DEFAULT 'draft'::character varying NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"launchStatus" varchar(20) DEFAULT 'draft'::character varying NOT NULL,
	"approvedAt" timestamptz,
	"launchedAt" timestamptz,
	"launchError" text,
	"externalCampaignId" varchar(128),
	"externalAdsetId" varchar(128),
	"spendToDate" integer DEFAULT 0,
	"impressions" integer DEFAULT 0,
	"clicks" integer DEFAULT 0,
	"budgetCurrency" varchar(3),
	CONSTRAINT "adStrategies_pkey" PRIMARY KEY("id")
);
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "goal" varchar(48);
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "objective" text;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "platforms" jsonb;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audience" jsonb;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "creatives" jsonb;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "budgetDaily" integer;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "durationDays" integer;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "micrositeId" integer;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "eventId" integer;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "launchStatus" varchar(20) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "approvedAt" timestamptz;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "launchedAt" timestamptz;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "launchError" text;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "externalCampaignId" varchar(128);
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "externalAdsetId" varchar(128);
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "spendToDate" integer DEFAULT 0;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "impressions" integer DEFAULT 0;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "clicks" integer DEFAULT 0;
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "budgetCurrency" varchar(3);

CREATE TABLE IF NOT EXISTS "aiTasks" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"agentType" "ai_task_agent_type" NOT NULL,
	"title" varchar(512) NOT NULL,
	"description" text,
	"status" "ai_task_status" DEFAULT 'pending'::ai_task_status NOT NULL,
	"priority" "ai_task_priority" DEFAULT 'medium'::ai_task_priority NOT NULL,
	"payload" jsonb,
	"resolvedBy" integer,
	"resolvedAt" timestamptz,
	"resolvedNote" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "aiTasks_pkey" PRIMARY KEY("id")
);
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "agentType" "ai_task_agent_type";
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "title" varchar(512);
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "status" "ai_task_status" DEFAULT 'pending'::ai_task_status NOT NULL;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "priority" "ai_task_priority" DEFAULT 'medium'::ai_task_priority NOT NULL;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "payload" jsonb;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "resolvedBy" integer;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "resolvedAt" timestamptz;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "resolvedNote" text;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "appointments" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer,
	"customerName" varchar(255) NOT NULL,
	"customerPhone" varchar(32),
	"customerEmail" varchar(320),
	"service" varchar(255),
	"startsAt" timestamptz NOT NULL,
	"durationMin" integer DEFAULT 30,
	"status" varchar(20) DEFAULT 'scheduled'::character varying NOT NULL,
	"notes" text,
	"confirmationSentAt" timestamptz,
	"reminderSentAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"reminderRungs" jsonb,
	CONSTRAINT "appointments_pkey" PRIMARY KEY("id")
);
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "customerName" varchar(255);
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "customerPhone" varchar(32);
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "customerEmail" varchar(320);
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "service" varchar(255);
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "startsAt" timestamptz;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "durationMin" integer DEFAULT 30;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "status" varchar(20) DEFAULT 'scheduled'::character varying NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "confirmationSentAt" timestamptz;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminderSentAt" timestamptz;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminderRungs" jsonb;

CREATE TABLE IF NOT EXISTS "businessBriefs" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"sources" jsonb,
	"builtAt" timestamptz DEFAULT now() NOT NULL,
	"expiresAt" timestamptz NOT NULL,
	CONSTRAINT "businessBriefs_pkey" PRIMARY KEY("id")
);
ALTER TABLE "businessBriefs" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "businessBriefs" ADD COLUMN IF NOT EXISTS "payload" jsonb;
ALTER TABLE "businessBriefs" ADD COLUMN IF NOT EXISTS "sources" jsonb;
ALTER TABLE "businessBriefs" ADD COLUMN IF NOT EXISTS "builtAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "businessBriefs" ADD COLUMN IF NOT EXISTS "expiresAt" timestamptz;

CREATE TABLE IF NOT EXISTS "businessDocuments" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"fileName" varchar(512) NOT NULL,
	"mimeType" varchar(128),
	"charCount" integer DEFAULT 0 NOT NULL,
	"extractedText" text NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"fileKey" varchar(512),
	"fileSize" integer,
	CONSTRAINT "businessDocuments_pkey" PRIMARY KEY("id")
);
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "fileName" varchar(512);
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "mimeType" varchar(128);
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "charCount" integer DEFAULT 0 NOT NULL;
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "extractedText" text;
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "fileKey" varchar(512);
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "fileSize" integer;

CREATE TABLE IF NOT EXISTS "businessEvents" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"eventDate" timestamptz,
	"description" text,
	"autoCampaignId" integer,
	"micrositeId" integer,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "businessEvents_pkey" PRIMARY KEY("id")
);
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "eventDate" timestamptz;
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "autoCampaignId" integer;
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "micrositeId" integer;
ALTER TABLE "businessEvents" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "businesses" (
	"id" serial NOT NULL,
	"userId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"industry" "business_industry" DEFAULT 'other'::business_industry NOT NULL,
	"website" varchar(512),
	"phone" varchar(32),
	"email" varchar(320),
	"address" text,
	"googlePlaceId" varchar(255),
	"knowledgeBase" text,
	"websiteSummary" text,
	"descriptionEnrichedAt" timestamptz,
	"geoScore" integer DEFAULT 0,
	"geoScoreUpdatedAt" timestamptz,
	"gmbAccessToken" text,
	"gmbRefreshToken" text,
	"gmbAccountId" varchar(255),
	"gmbLocationId" varchar(255),
	"gmbConnectedAt" timestamptz,
	"accountManagerId" integer,
	"logoUrl" text,
	"receptionistName" varchar(120),
	"receptionistGreeting" text,
	"receptionistVoice" varchar(64),
	"humanHandoffPhone" varchar(32),
	"twilioNumber" varchar(32),
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"vertical" varchar(120),
	"hours" jsonb,
	"googleRating" varchar(8),
	"googleReviewCount" integer,
	"googlePhotoUrl" text,
	"serviceRadiusMiles" integer DEFAULT 5,
	"brandTone" varchar(48),
	"goals" jsonb,
	"toolsUsed" jsonb,
	"toolsWanted" jsonb,
	"preferredChannels" jsonb,
	"languages" jsonb,
	"onboardingStep" integer DEFAULT 0,
	"onboardingCompletedAt" timestamptz,
	"imageStyleMemory" text,
	"brandColorPrimary" varchar(16),
	"brandColorSecondary" varchar(16),
	"brandStyleNotes" text,
	"brandPhotos" jsonb,
	"knowledgeBaseUpdatedAt" timestamptz,
	"knowledgeBaseSummarizedAt" timestamptz,
	"knowledgeBasePrev" text,
	"crewMemory" text,
	"identityNoticeAskedAt" timestamptz,
	"identityNoticeDismissedAt" timestamptz,
	"socialProfileId" varchar(64),
	"geoQueries" jsonb,
	"geoQueriesAt" timestamptz,
	"winbackLapseDays" integer DEFAULT 90 NOT NULL,
	"timezone" varchar(64),
	"lastBriefingAt" timestamptz,
	"livePageBlocks" jsonb,
	"keywordMap" jsonb,
	"serviceIntervals" jsonb,
	"referralProgram" jsonb,
	"voiceProfile" jsonb,
	"signalsSyncedAt" timestamptz,
	"learnings" jsonb,
	"gmbReviewsSyncedAt" timestamptz,
	CONSTRAINT "businesses_pkey" PRIMARY KEY("id")
);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "userId" integer;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "industry" "business_industry" DEFAULT 'other'::business_industry NOT NULL;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "website" varchar(512);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "phone" varchar(32);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "email" varchar(320);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "address" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "googlePlaceId" varchar(255);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "knowledgeBase" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "websiteSummary" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "descriptionEnrichedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "geoScore" integer DEFAULT 0;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "geoScoreUpdatedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "gmbAccessToken" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "gmbRefreshToken" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "gmbAccountId" varchar(255);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "gmbLocationId" varchar(255);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "gmbConnectedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "accountManagerId" integer;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "logoUrl" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "receptionistName" varchar(120);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "receptionistGreeting" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "receptionistVoice" varchar(64);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "humanHandoffPhone" varchar(32);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "twilioNumber" varchar(32);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "vertical" varchar(120);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "hours" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "googleRating" varchar(8);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "googleReviewCount" integer;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "googlePhotoUrl" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "serviceRadiusMiles" integer DEFAULT 5;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "brandTone" varchar(48);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "goals" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "toolsUsed" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "toolsWanted" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "preferredChannels" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "languages" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "onboardingStep" integer DEFAULT 0;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "onboardingCompletedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "imageStyleMemory" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "brandColorPrimary" varchar(16);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "brandColorSecondary" varchar(16);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "brandStyleNotes" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "brandPhotos" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "knowledgeBaseUpdatedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "knowledgeBaseSummarizedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "knowledgeBasePrev" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "crewMemory" text;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "identityNoticeAskedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "identityNoticeDismissedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "socialProfileId" varchar(64);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "geoQueries" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "geoQueriesAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "winbackLapseDays" integer DEFAULT 90 NOT NULL;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "timezone" varchar(64);
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "lastBriefingAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "livePageBlocks" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "keywordMap" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "serviceIntervals" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "referralProgram" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceProfile" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "signalsSyncedAt" timestamptz;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "learnings" jsonb;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "gmbReviewsSyncedAt" timestamptz;

CREATE TABLE IF NOT EXISTS "callLogs" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"callerPhone" varchar(32),
	"callerName" varchar(255),
	"duration" integer,
	"summary" text,
	"actionTaken" varchar(255),
	"twilioCallSid" varchar(64),
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "callLogs_pkey" PRIMARY KEY("id")
);
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "callerPhone" varchar(32);
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "callerName" varchar(255);
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "duration" integer;
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "summary" text;
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "actionTaken" varchar(255);
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "twilioCallSid" varchar(64);
ALTER TABLE "callLogs" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "callSessions" (
	"id" serial NOT NULL,
	"businessId" integer,
	"twilioCallSid" varchar(64) NOT NULL,
	"direction" varchar(16) DEFAULT 'inbound'::character varying NOT NULL,
	"callerPhone" varchar(32),
	"forwardedFrom" varchar(32),
	"toNumber" varchar(32),
	"status" varchar(16) DEFAULT 'active'::character varying NOT NULL,
	"transcript" jsonb,
	"summary" text,
	"outcome" varchar(64),
	"turnCount" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "callSessions_pkey" PRIMARY KEY("id")
);
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "twilioCallSid" varchar(64);
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "direction" varchar(16) DEFAULT 'inbound'::character varying NOT NULL;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "callerPhone" varchar(32);
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "forwardedFrom" varchar(32);
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "toNumber" varchar(32);
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "transcript" jsonb;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "summary" text;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "outcome" varchar(64);
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "turnCount" integer DEFAULT 0 NOT NULL;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "callSessions" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "campaignSends" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"campaignId" integer NOT NULL,
	"customerId" integer,
	"email" varchar(320) NOT NULL,
	"messageId" varchar(255),
	"status" varchar(16) DEFAULT 'sent'::character varying NOT NULL,
	"error" text,
	"openedAt" timestamptz,
	"clickedAt" timestamptz,
	"openCount" integer DEFAULT 0 NOT NULL,
	"clickCount" integer DEFAULT 0 NOT NULL,
	"bouncedAt" timestamptz,
	"complainedAt" timestamptz,
	"sentAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "campaignSends_pkey" PRIMARY KEY("id")
);
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "campaignId" integer;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "email" varchar(320);
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "messageId" varchar(255);
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'sent'::character varying NOT NULL;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "error" text;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "openedAt" timestamptz;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "clickedAt" timestamptz;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "openCount" integer DEFAULT 0 NOT NULL;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "clickCount" integer DEFAULT 0 NOT NULL;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "bouncedAt" timestamptz;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "complainedAt" timestamptz;
ALTER TABLE "campaignSends" ADD COLUMN IF NOT EXISTS "sentAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "campaigns" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"campaignType" "campaign_type" NOT NULL,
	"title" varchar(512) NOT NULL,
	"content" text NOT NULL,
	"status" "campaign_status" DEFAULT 'draft'::campaign_status NOT NULL,
	"approvedAt" timestamptz,
	"sentAt" timestamptz,
	"scheduledFor" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"segmentId" integer,
	"goal" text,
	CONSTRAINT "campaigns_pkey" PRIMARY KEY("id")
);
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "campaignType" "campaign_type";
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "title" varchar(512);
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "content" text;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "status" "campaign_status" DEFAULT 'draft'::campaign_status NOT NULL;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "approvedAt" timestamptz;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "sentAt" timestamptz;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "scheduledFor" timestamptz;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "segmentId" integer;
ALTER TABLE "campaigns" ADD COLUMN IF NOT EXISTS "goal" text;

CREATE TABLE IF NOT EXISTS "channelSignals" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"channel" varchar(24) NOT NULL,
	"metric" varchar(40) NOT NULL,
	"value" integer NOT NULL,
	"day" varchar(10) NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "channelSignals_pkey" PRIMARY KEY("id")
);
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "channel" varchar(24);
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "metric" varchar(40);
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "value" integer;
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "day" varchar(10);
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "chatMessages" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"role" "chat_message_role" NOT NULL,
	"content" text NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "chatMessages_pkey" PRIMARY KEY("id")
);
ALTER TABLE "chatMessages" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "chatMessages" ADD COLUMN IF NOT EXISTS "role" "chat_message_role";
ALTER TABLE "chatMessages" ADD COLUMN IF NOT EXISTS "content" text;
ALTER TABLE "chatMessages" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "coMarketingCampaigns" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"partnerBusinessId" integer,
	"title" varchar(255) NOT NULL,
	"offer" text,
	"sharedMessage" text,
	"micrositeId" integer,
	"status" varchar(16) DEFAULT 'draft'::character varying NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"partnerName" varchar(255),
	"type" varchar(24) DEFAULT 'event'::character varying NOT NULL,
	"posterImageUrl" text,
	"launchAt" timestamptz,
	"pairKey" varchar(40),
	"sentCampaignId" integer,
	"offerId" integer,
	CONSTRAINT "coMarketingCampaigns_pkey" PRIMARY KEY("id")
);
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "partnerBusinessId" integer;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "title" varchar(255);
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "offer" text;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "sharedMessage" text;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "micrositeId" integer;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "partnerName" varchar(255);
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "type" varchar(24) DEFAULT 'event'::character varying NOT NULL;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "posterImageUrl" text;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "launchAt" timestamptz;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "pairKey" varchar(40);
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "sentCampaignId" integer;
ALTER TABLE "coMarketingCampaigns" ADD COLUMN IF NOT EXISTS "offerId" integer;

CREATE TABLE IF NOT EXISTS "contactEvents" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer NOT NULL,
	"campaignId" integer,
	"sequenceStepId" integer,
	"eventType" varchar(24) NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "contactEvents_pkey" PRIMARY KEY("id")
);
ALTER TABLE "contactEvents" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "contactEvents" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "contactEvents" ADD COLUMN IF NOT EXISTS "campaignId" integer;
ALTER TABLE "contactEvents" ADD COLUMN IF NOT EXISTS "sequenceStepId" integer;
ALTER TABLE "contactEvents" ADD COLUMN IF NOT EXISTS "eventType" varchar(24);
ALTER TABLE "contactEvents" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "customerSegments" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"criteria" jsonb NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "customerSegments_pkey" PRIMARY KEY("id")
);
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "name" varchar(120);
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "criteria" jsonb;
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "customers" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"email" varchar(320),
	"phone" varchar(32),
	"source" varchar(64) DEFAULT 'manual'::character varying,
	"notes" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"tags" jsonb,
	"persona" varchar(24),
	"optInSms" boolean DEFAULT true NOT NULL,
	"optInEmail" boolean DEFAULT true NOT NULL,
	"lastVisitDate" timestamptz,
	"totalVisits" integer DEFAULT 0 NOT NULL,
	"referralCode" varchar(32),
	"membershipEndsAt" timestamptz,
	CONSTRAINT "customers_pkey" PRIMARY KEY("id")
);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "email" varchar(320);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "phone" varchar(32);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "source" varchar(64) DEFAULT 'manual'::character varying;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tags" jsonb;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "persona" varchar(24);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "optInSms" boolean DEFAULT true NOT NULL;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "optInEmail" boolean DEFAULT true NOT NULL;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "lastVisitDate" timestamptz;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "totalVisits" integer DEFAULT 0 NOT NULL;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "referralCode" varchar(32);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "membershipEndsAt" timestamptz;

CREATE TABLE IF NOT EXISTS "dashboardFeed" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"taskId" integer,
	"feedType" "feed_type" NOT NULL,
	"content" text NOT NULL,
	"agentType" "feed_agent_type" NOT NULL,
	"isRead" boolean DEFAULT false NOT NULL,
	"metadata" jsonb,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"missionId" integer,
	CONSTRAINT "dashboardFeed_pkey" PRIMARY KEY("id")
);
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "taskId" integer;
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "feedType" "feed_type";
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "content" text;
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "agentType" "feed_agent_type";
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "isRead" boolean DEFAULT false NOT NULL;
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "metadata" jsonb;
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "dashboardFeed" ADD COLUMN IF NOT EXISTS "missionId" integer;

CREATE TABLE IF NOT EXISTS "dealParties" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"dealId" integer NOT NULL,
	"contactId" integer NOT NULL,
	"role" varchar(20) NOT NULL,
	"isPrimary" boolean DEFAULT false NOT NULL,
	"note" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "dealParties_pkey" PRIMARY KEY("id")
);
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "dealId" integer;
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "contactId" integer;
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "role" varchar(20);
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "isPrimary" boolean DEFAULT false NOT NULL;
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "note" text;
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "dealTerms" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"dealId" integer NOT NULL,
	"version" integer NOT NULL,
	"status" varchar(16) DEFAULT 'draft'::character varying NOT NULL,
	"authoredBy" varchar(8) DEFAULT 'us'::character varying NOT NULL,
	"terms" jsonb NOT NULL,
	"changes" jsonb,
	"note" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "dealTerms_pkey" PRIMARY KEY("id")
);
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "dealId" integer;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "version" integer;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "authoredBy" varchar(8) DEFAULT 'us'::character varying NOT NULL;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "terms" jsonb;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "changes" jsonb;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "note" text;
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "deals" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(24) NOT NULL,
	"title" varchar(240) NOT NULL,
	"propertyId" integer,
	"side" varchar(16),
	"stage" varchar(20) DEFAULT 'prospect'::character varying NOT NULL,
	"sourceKind" varchar(24),
	"sourceContactId" integer,
	"openedAt" timestamp DEFAULT now() NOT NULL,
	"closedAt" timestamp,
	"outcome" varchar(24),
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "deals_pkey" PRIMARY KEY("id")
);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "kind" varchar(24);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "title" varchar(240);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "propertyId" integer;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "side" varchar(16);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "stage" varchar(20) DEFAULT 'prospect'::character varying NOT NULL;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "sourceKind" varchar(24);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "sourceContactId" integer;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "openedAt" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "closedAt" timestamp;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "outcome" varchar(24);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "updatedAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "deliverables" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(32) NOT NULL,
	"title" varchar(255) NOT NULL,
	"status" varchar(16) DEFAULT 'draft'::character varying NOT NULL,
	"inputs" jsonb,
	"enrichment" jsonb,
	"sections" jsonb,
	"slug" varchar(64) NOT NULL,
	"pdfUrl" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "deliverables_pkey" PRIMARY KEY("id")
);
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "kind" varchar(32);
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "title" varchar(255);
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "inputs" jsonb;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "enrichment" jsonb;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "sections" jsonb;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "slug" varchar(64);
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "pdfUrl" text;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "updatedAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "designAssets" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"assetType" varchar(24) DEFAULT 'flyer'::character varying NOT NULL,
	"title" varchar(255) NOT NULL,
	"headline" text,
	"subhead" text,
	"bodyJson" jsonb,
	"ctaText" varchar(160),
	"qrData" text,
	"accent" varchar(16),
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"imageUrl" text,
	CONSTRAINT "designAssets_pkey" PRIMARY KEY("id")
);
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "assetType" varchar(24) DEFAULT 'flyer'::character varying NOT NULL;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "title" varchar(255);
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "headline" text;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "subhead" text;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "bodyJson" jsonb;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "ctaText" varchar(160);
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "qrData" text;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "accent" varchar(16);
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "designAssets" ADD COLUMN IF NOT EXISTS "imageUrl" text;

CREATE TABLE IF NOT EXISTS "documentChunks" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"sourceType" varchar(16) NOT NULL,
	"sourceId" integer NOT NULL,
	"label" varchar(300) NOT NULL,
	"ord" integer DEFAULT 0 NOT NULL,
	"text" text NOT NULL,
	"tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, text)) STORED,
	"embedding" vector(1536),
	"contentHash" varchar(64) NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "documentChunks_pkey" PRIMARY KEY("id")
);
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "sourceType" varchar(16);
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "sourceId" integer;
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "label" varchar(300);
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "ord" integer DEFAULT 0 NOT NULL;
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "text" text;
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "embedding" vector(1536);
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "contentHash" varchar(64);
ALTER TABLE "documentChunks" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "feedback" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"rating" integer,
	"body" text NOT NULL,
	"authorName" varchar(120),
	"sentiment" varchar(12) DEFAULT 'positive'::character varying NOT NULL,
	"isPublic" boolean DEFAULT true NOT NULL,
	"source" varchar(12) DEFAULT 'web'::character varying NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"mediaType" varchar(8) DEFAULT 'text'::character varying NOT NULL,
	"mediaUrl" text,
	"helpfulCount" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "feedback_pkey" PRIMARY KEY("id")
);
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "rating" integer;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "body" text;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "authorName" varchar(120);
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "sentiment" varchar(12) DEFAULT 'positive'::character varying NOT NULL;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "isPublic" boolean DEFAULT true NOT NULL;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "source" varchar(12) DEFAULT 'web'::character varying NOT NULL;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "mediaType" varchar(8) DEFAULT 'text'::character varying NOT NULL;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "mediaUrl" text;
ALTER TABLE "feedback" ADD COLUMN IF NOT EXISTS "helpfulCount" integer DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS "geoAuditReports" (
	"id" serial NOT NULL,
	"businessId" integer,
	"businessName" varchar(255) NOT NULL,
	"websiteUrl" varchar(512),
	"industry" varchar(64),
	"geoScore" integer NOT NULL,
	"reportContent" text NOT NULL,
	"chatgptVisibility" varchar(64),
	"perplexityVisibility" varchar(64),
	"googleAiVisibility" varchar(64),
	"topIssues" jsonb,
	"quickWins" jsonb,
	"leadEmail" varchar(320),
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "geoAuditReports_pkey" PRIMARY KEY("id")
);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "businessName" varchar(255);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "websiteUrl" varchar(512);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "industry" varchar(64);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "geoScore" integer;
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "reportContent" text;
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "chatgptVisibility" varchar(64);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "perplexityVisibility" varchar(64);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "googleAiVisibility" varchar(64);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "topIssues" jsonb;
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "quickWins" jsonb;
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "leadEmail" varchar(320);
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "growthIntel" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"generatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "growthIntel_pkey" PRIMARY KEY("id")
);
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "payload" jsonb;
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "generatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "inspectionItems" (
	"id" serial NOT NULL,
	"inspectionId" integer NOT NULL,
	"area" varchar(120) NOT NULL,
	"condition" varchar(12) DEFAULT 'good'::character varying NOT NULL,
	"techNote" text,
	"explanation" text,
	"price" integer,
	"photoUrl" text,
	"decision" varchar(12),
	"sortOrder" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "inspectionItems_pkey" PRIMARY KEY("id")
);
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "inspectionId" integer;
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "area" varchar(120);
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "condition" varchar(12) DEFAULT 'good'::character varying NOT NULL;
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "techNote" text;
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "explanation" text;
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "price" integer;
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "photoUrl" text;
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "decision" varchar(12);
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "sortOrder" integer DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS "inspections" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"vehicleId" integer NOT NULL,
	"customerId" integer,
	"shareToken" varchar(48) NOT NULL,
	"status" varchar(16) DEFAULT 'draft'::character varying NOT NULL,
	"mileage" integer,
	"summary" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "inspections_pkey" PRIMARY KEY("id")
);
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "vehicleId" integer;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "shareToken" varchar(48);
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "mileage" integer;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "summary" text;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "leads" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"source" "lead_source" DEFAULT 'web_assistant'::lead_source NOT NULL,
	"name" varchar(255),
	"email" varchar(320),
	"phone" varchar(32),
	"message" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"micrositeId" integer,
	CONSTRAINT "leads_pkey" PRIMARY KEY("id")
);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "source" "lead_source" DEFAULT 'web_assistant'::lead_source NOT NULL;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "email" varchar(320);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "phone" varchar(32);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "message" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "micrositeId" integer;

CREATE TABLE IF NOT EXISTS "loyaltyMembers" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer NOT NULL,
	"punches" integer DEFAULT 0 NOT NULL,
	"rewardsEarned" integer DEFAULT 0 NOT NULL,
	"rewardsRedeemed" integer DEFAULT 0 NOT NULL,
	"lastEarnedAt" timestamptz,
	"lastVisitAt" timestamptz,
	"joinedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "loyaltyMembers_pkey" PRIMARY KEY("id")
);
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "punches" integer DEFAULT 0 NOT NULL;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "rewardsEarned" integer DEFAULT 0 NOT NULL;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "rewardsRedeemed" integer DEFAULT 0 NOT NULL;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "lastEarnedAt" timestamptz;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "lastVisitAt" timestamptz;
ALTER TABLE "loyaltyMembers" ADD COLUMN IF NOT EXISTS "joinedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "loyaltyPrograms" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) DEFAULT 'Loyalty Rewards'::character varying NOT NULL,
	"threshold" integer DEFAULT 10 NOT NULL,
	"reward" varchar(255) DEFAULT 'a free item'::character varying NOT NULL,
	"earnLabel" varchar(32) DEFAULT 'visit'::character varying NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "loyaltyPrograms_pkey" PRIMARY KEY("id")
);
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "name" varchar(255) DEFAULT 'Loyalty Rewards'::character varying NOT NULL;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "threshold" integer DEFAULT 10 NOT NULL;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "reward" varchar(255) DEFAULT 'a free item'::character varying NOT NULL;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "earnLabel" varchar(32) DEFAULT 'visit'::character varying NOT NULL;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "active" boolean DEFAULT true NOT NULL;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "loyaltyPrograms" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "marketPlacesSeen" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"placeId" varchar(255) NOT NULL,
	"name" varchar(255),
	"firstSeenAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "marketPlacesSeen_pkey" PRIMARY KEY("id")
);
ALTER TABLE "marketPlacesSeen" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "marketPlacesSeen" ADD COLUMN IF NOT EXISTS "placeId" varchar(255);
ALTER TABLE "marketPlacesSeen" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "marketPlacesSeen" ADD COLUMN IF NOT EXISTS "firstSeenAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "mediaAssets" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(8) NOT NULL,
	"url" text NOT NULL,
	"storageKey" text,
	"mime" varchar(64),
	"sizeBytes" integer,
	"uploadedVia" varchar(12) DEFAULT 'web'::character varying NOT NULL,
	"status" varchar(12) DEFAULT 'pending'::character varying NOT NULL,
	"caption" text,
	"tags" jsonb,
	"quality" integer,
	"extraction" jsonb,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "mediaAssets_pkey" PRIMARY KEY("id")
);
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "kind" varchar(8);
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "url" text;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "storageKey" text;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "mime" varchar(64);
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "sizeBytes" integer;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "uploadedVia" varchar(12) DEFAULT 'web'::character varying NOT NULL;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "status" varchar(12) DEFAULT 'pending'::character varying NOT NULL;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "caption" text;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "tags" jsonb;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "quality" integer;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "extraction" jsonb;
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "microsites" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"eventId" integer,
	"templateType" varchar(32) DEFAULT 'event'::character varying NOT NULL,
	"title" varchar(255) NOT NULL,
	"slug" varchar(255) NOT NULL,
	"targetKeyword" varchar(255),
	"metaDescription" text,
	"heroHeadline" text,
	"heroSubhead" text,
	"ctaText" varchar(120),
	"contentJson" jsonb,
	"status" varchar(16) DEFAULT 'draft'::character varying NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"publishedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"details" jsonb,
	"paletteKey" varchar(24),
	CONSTRAINT "microsites_pkey" PRIMARY KEY("id")
);
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "eventId" integer;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "templateType" varchar(32) DEFAULT 'event'::character varying NOT NULL;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "title" varchar(255);
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "slug" varchar(255);
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "targetKeyword" varchar(255);
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "metaDescription" text;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "heroHeadline" text;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "heroSubhead" text;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "ctaText" varchar(120);
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "contentJson" jsonb;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'draft'::character varying NOT NULL;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "views" integer DEFAULT 0 NOT NULL;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "publishedAt" timestamptz;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "details" jsonb;
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "paletteKey" varchar(24);

CREATE TABLE IF NOT EXISTS "missionMoves" (
	"id" serial NOT NULL,
	"missionId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"n" integer NOT NULL,
	"title" varchar(512) NOT NULL,
	"detail" text,
	"status" varchar(16) DEFAULT 'todo'::character varying NOT NULL,
	"result" text,
	"actions" jsonb,
	"blockedReason" text,
	"startedAt" timestamptz,
	"doneAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"agentType" varchar(24),
	"brief" jsonb,
	"tacticKey" varchar(160),
	"card" jsonb,
	CONSTRAINT "missionMoves_pkey" PRIMARY KEY("id")
);
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "missionId" integer;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "n" integer;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "title" varchar(512);
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "detail" text;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'todo'::character varying NOT NULL;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "result" text;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "actions" jsonb;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "blockedReason" text;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "startedAt" timestamptz;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "doneAt" timestamptz;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "agentType" varchar(24);
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "brief" jsonb;
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "tacticKey" varchar(160);
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "card" jsonb;

CREATE TABLE IF NOT EXISTS "missions" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(512) NOT NULL,
	"goal" text,
	"source" varchar(24) DEFAULT 'strategy'::character varying NOT NULL,
	"status" varchar(16) DEFAULT 'active'::character varying NOT NULL,
	"strategyItemId" integer,
	"context" jsonb,
	"startedAt" timestamptz DEFAULT now() NOT NULL,
	"finishedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "missions_pkey" PRIMARY KEY("id")
);
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "title" varchar(512);
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "goal" text;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "source" varchar(24) DEFAULT 'strategy'::character varying NOT NULL;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "strategyItemId" integer;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "context" jsonb;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "startedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "finishedAt" timestamptz;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "notes" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"body" text NOT NULL,
	"subjectType" varchar(24) DEFAULT 'business'::character varying NOT NULL,
	"subjectKey" varchar(200) DEFAULT ''::character varying NOT NULL,
	"subjectLabel" varchar(200),
	"source" varchar(16) DEFAULT 'said'::character varying NOT NULL,
	"status" varchar(16) DEFAULT 'active'::character varying NOT NULL,
	"lastUsedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "notes_pkey" PRIMARY KEY("id")
);
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "body" text;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "subjectType" varchar(24) DEFAULT 'business'::character varying NOT NULL;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "subjectKey" varchar(200) DEFAULT ''::character varying NOT NULL;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "subjectLabel" varchar(200);
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "source" varchar(16) DEFAULT 'said'::character varying NOT NULL;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "lastUsedAt" timestamp;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "updatedAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "offers" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text,
	"dealType" varchar(24) DEFAULT 'other'::character varying NOT NULL,
	"value" varchar(64),
	"audience" varchar(24) DEFAULT 'all'::character varying NOT NULL,
	"startsAt" timestamptz,
	"endsAt" timestamptz,
	"status" varchar(16) DEFAULT 'active'::character varying NOT NULL,
	"createdBy" varchar(16) DEFAULT 'owner'::character varying NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "offers_pkey" PRIMARY KEY("id")
);
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "title" varchar(255);
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "dealType" varchar(24) DEFAULT 'other'::character varying NOT NULL;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "value" varchar(64);
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "audience" varchar(24) DEFAULT 'all'::character varying NOT NULL;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "startsAt" timestamptz;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "endsAt" timestamptz;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "createdBy" varchar(16) DEFAULT 'owner'::character varying NOT NULL;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "opportunities" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"type" varchar(64) NOT NULL,
	"sourceKey" varchar(255) NOT NULL,
	"sourceRef" jsonb,
	"title" varchar(512) NOT NULL,
	"description" text,
	"tool" varchar(48),
	"value" varchar(160),
	"link" text,
	"state" varchar(24) DEFAULT 'available'::character varying NOT NULL,
	"goalKey" varchar(120),
	"strategyItemId" integer,
	"score" integer DEFAULT 0 NOT NULL,
	"reason" text,
	"scoredAt" timestamptz,
	"taskId" integer,
	"outcome" jsonb,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"lastSeenAt" timestamptz DEFAULT now() NOT NULL,
	"actedAt" timestamptz,
	"resolvedAt" timestamptz,
	CONSTRAINT "opportunities_pkey" PRIMARY KEY("id")
);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "type" varchar(64);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "sourceKey" varchar(255);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "sourceRef" jsonb;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "title" varchar(512);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "tool" varchar(48);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "value" varchar(160);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "link" text;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "state" varchar(24) DEFAULT 'available'::character varying NOT NULL;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "goalKey" varchar(120);
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "strategyItemId" integer;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "score" integer DEFAULT 0 NOT NULL;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "reason" text;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "scoredAt" timestamptz;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "taskId" integer;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcome" jsonb;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "lastSeenAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "actedAt" timestamptz;
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "resolvedAt" timestamptz;

CREATE TABLE IF NOT EXISTS "partnershipMessages" (
	"id" serial NOT NULL,
	"partnershipId" integer NOT NULL,
	"senderBusinessId" integer NOT NULL,
	"body" text NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "partnershipMessages_pkey" PRIMARY KEY("id")
);
ALTER TABLE "partnershipMessages" ADD COLUMN IF NOT EXISTS "partnershipId" integer;
ALTER TABLE "partnershipMessages" ADD COLUMN IF NOT EXISTS "senderBusinessId" integer;
ALTER TABLE "partnershipMessages" ADD COLUMN IF NOT EXISTS "body" text;
ALTER TABLE "partnershipMessages" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "partnerships" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"partnerBusinessId" integer,
	"status" varchar(16) DEFAULT 'proposed'::character varying NOT NULL,
	"initiatedBy" integer NOT NULL,
	"note" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"partnerName" varchar(255),
	"partnerContact" varchar(255),
	"partnerEmail" varchar(320),
	"partnerPhone" varchar(32),
	"inviteToken" varchar(48),
	"inviteSentAt" timestamptz,
	"proposalMessage" text,
	"proposalSentAt" timestamptz,
	"initiatorConfirmedAt" timestamptz,
	"partnerConfirmedAt" timestamptz,
	"initiatorLastReadAt" timestamptz,
	"partnerLastReadAt" timestamptz,
	"partnerAddress" text,
	"partnerWebsite" text,
	CONSTRAINT "partnerships_pkey" PRIMARY KEY("id")
);
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerBusinessId" integer;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'proposed'::character varying NOT NULL;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "initiatedBy" integer;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "note" text;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerName" varchar(255);
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerContact" varchar(255);
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerEmail" varchar(320);
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerPhone" varchar(32);
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "inviteToken" varchar(48);
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "inviteSentAt" timestamptz;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "proposalMessage" text;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "proposalSentAt" timestamptz;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "initiatorConfirmedAt" timestamptz;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerConfirmedAt" timestamptz;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "initiatorLastReadAt" timestamptz;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerLastReadAt" timestamptz;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerAddress" text;
ALTER TABLE "partnerships" ADD COLUMN IF NOT EXISTS "partnerWebsite" text;

CREATE TABLE IF NOT EXISTS "placesCache" (
	"id" serial NOT NULL,
	"cacheKey" varchar(512) NOT NULL,
	"payload" jsonb NOT NULL,
	"expiresAt" timestamptz NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "placesCache_pkey" PRIMARY KEY("id")
);
ALTER TABLE "placesCache" ADD COLUMN IF NOT EXISTS "cacheKey" varchar(512);
ALTER TABLE "placesCache" ADD COLUMN IF NOT EXISTS "payload" jsonb;
ALTER TABLE "placesCache" ADD COLUMN IF NOT EXISTS "expiresAt" timestamptz;
ALTER TABLE "placesCache" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "properties" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(200),
	"address" varchar(300) NOT NULL,
	"addressKey" varchar(300) NOT NULL,
	"city" varchar(120),
	"state" varchar(32),
	"postalCode" varchar(16),
	"apn" varchar(40),
	"propertyType" varchar(40),
	"buildingSf" integer,
	"lotSf" integer,
	"yearBuilt" integer,
	"unitCount" integer,
	"ownerContactId" integer,
	"externalRef" varchar(120),
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "properties_pkey" PRIMARY KEY("id")
);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "name" varchar(200);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "address" varchar(300);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "addressKey" varchar(300);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "city" varchar(120);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "state" varchar(32);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "postalCode" varchar(16);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "apn" varchar(40);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "propertyType" varchar(40);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "buildingSf" integer;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "lotSf" integer;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "yearBuilt" integer;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "unitCount" integer;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "ownerContactId" integer;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "externalRef" varchar(120);
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "updatedAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "pushTokens" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"userId" integer NOT NULL,
	"token" varchar(255) NOT NULL,
	"platform" varchar(16),
	"lastSeenAt" timestamp DEFAULT now() NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pushTokens_pkey" PRIMARY KEY("id")
);
ALTER TABLE "pushTokens" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "pushTokens" ADD COLUMN IF NOT EXISTS "userId" integer;
ALTER TABLE "pushTokens" ADD COLUMN IF NOT EXISTS "token" varchar(255);
ALTER TABLE "pushTokens" ADD COLUMN IF NOT EXISTS "platform" varchar(16);
ALTER TABLE "pushTokens" ADD COLUMN IF NOT EXISTS "lastSeenAt" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "pushTokens" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "referrals" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"referrerCustomerId" integer NOT NULL,
	"code" varchar(32) NOT NULL,
	"refereeCustomerId" integer,
	"refereeName" varchar(255),
	"status" varchar(16) DEFAULT 'landed'::character varying NOT NULL,
	"joinedAt" timestamptz,
	"rewardedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "referrals_pkey" PRIMARY KEY("id")
);
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "referrerCustomerId" integer;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "code" varchar(32);
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "refereeCustomerId" integer;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "refereeName" varchar(255);
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'landed'::character varying NOT NULL;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "joinedAt" timestamptz;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "rewardedAt" timestamptz;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "reviewRequests" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer,
	"customerName" varchar(255),
	"customerEmail" varchar(320) NOT NULL,
	"platform" "review_request_platform" NOT NULL,
	"reviewUrl" varchar(512),
	"status" "review_request_status" DEFAULT 'sent'::review_request_status NOT NULL,
	"sendgridMessageId" varchar(255),
	"sentAt" timestamptz DEFAULT now() NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "reviewRequests_pkey" PRIMARY KEY("id")
);
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "customerName" varchar(255);
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "customerEmail" varchar(320);
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "platform" "review_request_platform";
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "reviewUrl" varchar(512);
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "status" "review_request_status" DEFAULT 'sent'::review_request_status NOT NULL;
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "sendgridMessageId" varchar(255);
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "sentAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "reviewRequests" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "reviewResponses" (
	"id" serial NOT NULL,
	"reviewId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"draftContent" text NOT NULL,
	"status" "review_response_status" DEFAULT 'draft'::review_response_status NOT NULL,
	"approvedAt" timestamptz,
	"postedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "reviewResponses_pkey" PRIMARY KEY("id")
);
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "reviewId" integer;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "draftContent" text;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "status" "review_response_status" DEFAULT 'draft'::review_response_status NOT NULL;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "approvedAt" timestamptz;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "postedAt" timestamptz;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "reviewResponses" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "reviews" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"reviewerName" varchar(255),
	"rating" integer NOT NULL,
	"reviewText" text,
	"platform" varchar(64) DEFAULT 'google'::character varying,
	"externalId" varchar(255),
	"reviewedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"helpfulCount" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "reviews_pkey" PRIMARY KEY("id")
);
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "reviewerName" varchar(255);
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "rating" integer;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "reviewText" text;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "platform" varchar(64) DEFAULT 'google'::character varying;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "externalId" varchar(255);
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "reviewedAt" timestamptz;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "helpfulCount" integer DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS "savedBusinesses" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"placeId" varchar(255) NOT NULL,
	"relationship" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'saved'::character varying NOT NULL,
	"name" varchar(512) NOT NULL,
	"address" varchar(512),
	"category" varchar(160),
	"rating" varchar(8),
	"reviewCount" integer,
	"photoUrl" varchar(1024),
	"mapsUrl" varchar(1024),
	"distanceMiles" varchar(16),
	"whyFit" text,
	"suggestedOffer" text,
	"note" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "savedBusinesses_pkey" PRIMARY KEY("id")
);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "placeId" varchar(255);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "relationship" varchar(16);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'saved'::character varying NOT NULL;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "name" varchar(512);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "address" varchar(512);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "category" varchar(160);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "rating" varchar(8);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "reviewCount" integer;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "photoUrl" varchar(1024);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "mapsUrl" varchar(1024);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "distanceMiles" varchar(16);
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "whyFit" text;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "suggestedOffer" text;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "note" text;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "sendingDomains" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"domain" varchar(253) NOT NULL,
	"providerId" varchar(64),
	"status" varchar(24) DEFAULT 'pending'::character varying NOT NULL,
	"fromEmail" varchar(320),
	"fromName" varchar(120),
	"records" jsonb,
	"lastCheckedAt" timestamp,
	"verifiedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sendingDomains_pkey" PRIMARY KEY("id")
);
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "domain" varchar(253);
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "providerId" varchar(64);
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "status" varchar(24) DEFAULT 'pending'::character varying NOT NULL;
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "fromEmail" varchar(320);
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "fromName" varchar(120);
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "records" jsonb;
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "lastCheckedAt" timestamp;
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "verifiedAt" timestamp;
ALTER TABLE "sendingDomains" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "sequenceEnrolments" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"sequenceId" integer NOT NULL,
	"customerId" integer NOT NULL,
	"status" varchar(16) DEFAULT 'active'::character varying NOT NULL,
	"nextStepNumber" integer DEFAULT 1 NOT NULL,
	"nextRunAt" timestamptz,
	"lastSentAt" timestamptz,
	"exitReason" varchar(24),
	"enrolledAt" timestamptz DEFAULT now() NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "sequenceEnrolments_pkey" PRIMARY KEY("id")
);
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "sequenceId" integer;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "nextStepNumber" integer DEFAULT 1 NOT NULL;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "nextRunAt" timestamptz;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "lastSentAt" timestamptz;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "exitReason" varchar(24);
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "enrolledAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "sequenceEnrolments" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "sequenceSteps" (
	"id" serial NOT NULL,
	"sequenceId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"stepNumber" integer NOT NULL,
	"delayDays" integer DEFAULT 0 NOT NULL,
	"channel" varchar(16) DEFAULT 'email'::character varying NOT NULL,
	"subject" varchar(255),
	"bodySms" text,
	"bodyEmail" text,
	"condition" varchar(64),
	CONSTRAINT "sequenceSteps_pkey" PRIMARY KEY("id")
);
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "sequenceId" integer;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "stepNumber" integer;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "delayDays" integer DEFAULT 0 NOT NULL;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "channel" varchar(16) DEFAULT 'email'::character varying NOT NULL;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "subject" varchar(255);
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "bodySms" text;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "bodyEmail" text;
ALTER TABLE "sequenceSteps" ADD COLUMN IF NOT EXISTS "condition" varchar(64);

CREATE TABLE IF NOT EXISTS "sequences" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"vertical" varchar(120),
	"triggerType" varchar(48) DEFAULT 'manual'::character varying NOT NULL,
	"isActive" boolean DEFAULT false NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "sequences_pkey" PRIMARY KEY("id")
);
ALTER TABLE "sequences" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "sequences" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "sequences" ADD COLUMN IF NOT EXISTS "vertical" varchar(120);
ALTER TABLE "sequences" ADD COLUMN IF NOT EXISTS "triggerType" varchar(48) DEFAULT 'manual'::character varying NOT NULL;
ALTER TABLE "sequences" ADD COLUMN IF NOT EXISTS "isActive" boolean DEFAULT false NOT NULL;
ALTER TABLE "sequences" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "socialConnections" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"platform" varchar(32) NOT NULL,
	"status" varchar(24) DEFAULT 'disconnected'::character varying NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"tokenExpiresAt" timestamptz,
	"externalAccountId" varchar(255),
	"externalAccountName" varchar(255),
	"scopes" text,
	"autoPublish" boolean DEFAULT true NOT NULL,
	"connectedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"providerProfileKey" varchar(255),
	CONSTRAINT "socialConnections_pkey" PRIMARY KEY("id")
);
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "platform" varchar(32);
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "status" varchar(24) DEFAULT 'disconnected'::character varying NOT NULL;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "accessToken" text;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "refreshToken" text;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "tokenExpiresAt" timestamptz;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "externalAccountId" varchar(255);
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "externalAccountName" varchar(255);
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "scopes" text;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "autoPublish" boolean DEFAULT true NOT NULL;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "connectedAt" timestamptz;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "socialConnections" ADD COLUMN IF NOT EXISTS "providerProfileKey" varchar(255);

CREATE TABLE IF NOT EXISTS "socialPosts" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"platform" "social_post_platform" NOT NULL,
	"content" text NOT NULL,
	"imageUrl" text,
	"status" "social_post_status" DEFAULT 'draft'::social_post_status NOT NULL,
	"scheduledAt" timestamptz,
	"postedAt" timestamptz,
	"requestedBy" varchar(255),
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"imageRating" integer,
	"imageFeedback" text,
	"imageRatedAt" timestamptz,
	"imagePending" boolean DEFAULT false NOT NULL,
	"failureReason" text,
	CONSTRAINT "socialPosts_pkey" PRIMARY KEY("id")
);
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "platform" "social_post_platform";
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "content" text;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "imageUrl" text;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "status" "social_post_status" DEFAULT 'draft'::social_post_status NOT NULL;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "scheduledAt" timestamptz;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "postedAt" timestamptz;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "requestedBy" varchar(255);
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "imageRating" integer;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "imageFeedback" text;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "imageRatedAt" timestamptz;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "imagePending" boolean DEFAULT false NOT NULL;
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "failureReason" text;

CREATE TABLE IF NOT EXISTS "strategies" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"summary" text,
	"status" varchar(24) DEFAULT 'active'::character varying NOT NULL,
	"createdBy" varchar(16) DEFAULT 'ai'::character varying NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "strategies_pkey" PRIMARY KEY("id")
);
ALTER TABLE "strategies" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "strategies" ADD COLUMN IF NOT EXISTS "summary" text;
ALTER TABLE "strategies" ADD COLUMN IF NOT EXISTS "status" varchar(24) DEFAULT 'active'::character varying NOT NULL;
ALTER TABLE "strategies" ADD COLUMN IF NOT EXISTS "createdBy" varchar(16) DEFAULT 'ai'::character varying NOT NULL;
ALTER TABLE "strategies" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "strategies" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "strategyItems" (
	"id" serial NOT NULL,
	"strategyId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text,
	"tool" varchar(48),
	"priority" varchar(16) DEFAULT 'medium'::character varying NOT NULL,
	"status" varchar(24) DEFAULT 'suggested'::character varying NOT NULL,
	"addedBy" varchar(16) DEFAULT 'ai'::character varying NOT NULL,
	"sortOrder" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "strategyItems_pkey" PRIMARY KEY("id")
);
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "strategyId" integer;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "title" varchar(255);
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "tool" varchar(48);
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "priority" varchar(16) DEFAULT 'medium'::character varying NOT NULL;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "status" varchar(24) DEFAULT 'suggested'::character varying NOT NULL;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "addedBy" varchar(16) DEFAULT 'ai'::character varying NOT NULL;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "sortOrder" integer DEFAULT 0 NOT NULL;
ALTER TABLE "strategyItems" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "supportChatMessages" (
	"id" serial NOT NULL,
	"sessionId" integer NOT NULL,
	"role" "support_message_role" NOT NULL,
	"content" text NOT NULL,
	"agentId" integer,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "supportChatMessages_pkey" PRIMARY KEY("id")
);
ALTER TABLE "supportChatMessages" ADD COLUMN IF NOT EXISTS "sessionId" integer;
ALTER TABLE "supportChatMessages" ADD COLUMN IF NOT EXISTS "role" "support_message_role";
ALTER TABLE "supportChatMessages" ADD COLUMN IF NOT EXISTS "content" text;
ALTER TABLE "supportChatMessages" ADD COLUMN IF NOT EXISTS "agentId" integer;
ALTER TABLE "supportChatMessages" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "supportChatSessions" (
	"id" serial NOT NULL,
	"visitorName" varchar(255),
	"visitorEmail" varchar(320),
	"status" "support_session_status" DEFAULT 'active'::support_session_status NOT NULL,
	"assignedAgentId" integer,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "supportChatSessions_pkey" PRIMARY KEY("id")
);
ALTER TABLE "supportChatSessions" ADD COLUMN IF NOT EXISTS "visitorName" varchar(255);
ALTER TABLE "supportChatSessions" ADD COLUMN IF NOT EXISTS "visitorEmail" varchar(320);
ALTER TABLE "supportChatSessions" ADD COLUMN IF NOT EXISTS "status" "support_session_status" DEFAULT 'active'::support_session_status NOT NULL;
ALTER TABLE "supportChatSessions" ADD COLUMN IF NOT EXISTS "assignedAgentId" integer;
ALTER TABLE "supportChatSessions" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "supportChatSessions" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "tasks" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(512) NOT NULL,
	"description" text,
	"platform" varchar(64),
	"status" "task_status" DEFAULT 'pending'::task_status NOT NULL,
	"assignedTo" integer,
	"assetUrls" jsonb,
	"instructions" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"dueAt" timestamptz,
	"remindedAt" timestamptz,
	"priority" varchar(8),
	"scheduledAction" jsonb,
	"opportunityId" integer,
	"strategyItemId" integer,
	"goalKey" varchar(120),
	"outcome" jsonb,
	"missionId" integer,
	"tacticKey" varchar(160),
	"capturedFrom" varchar(24),
	CONSTRAINT "tasks_pkey" PRIMARY KEY("id")
);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "title" varchar(512);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "platform" varchar(64);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "status" "task_status" DEFAULT 'pending'::task_status NOT NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assignedTo" integer;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assetUrls" jsonb;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "instructions" text;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "dueAt" timestamptz;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "remindedAt" timestamptz;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "priority" varchar(8);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledAction" jsonb;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "opportunityId" integer;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "strategyItemId" integer;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "goalKey" varchar(120);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outcome" jsonb;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "missionId" integer;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "tacticKey" varchar(160);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "capturedFrom" varchar(24);

CREATE TABLE IF NOT EXISTS "users" (
	"id" serial NOT NULL,
	"email" varchar(320) NOT NULL,
	"passwordHash" varchar(255) NOT NULL,
	"name" varchar(255),
	"role" "user_role" DEFAULT 'user'::user_role NOT NULL,
	"isSuperAdmin" boolean DEFAULT false NOT NULL,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	"lastSignedIn" timestamptz DEFAULT now() NOT NULL,
	"stripeCustomerId" varchar(255),
	"stripeSubscriptionId" varchar(255),
	"subscriptionStatus" "subscription_status" DEFAULT 'trialing'::subscription_status,
	"trialEndsAt" timestamptz,
	CONSTRAINT "users_pkey" PRIMARY KEY("id", "id")
);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email" varchar(320);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "passwordHash" varchar(255);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "name" varchar(255);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role" "user_role" DEFAULT 'user'::user_role NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isSuperAdmin" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastSignedIn" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "stripeCustomerId" varchar(255);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "stripeSubscriptionId" varchar(255);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "subscriptionStatus" "subscription_status" DEFAULT 'trialing'::subscription_status;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "trialEndsAt" timestamptz;

CREATE TABLE IF NOT EXISTS "vehicleServices" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"vehicleId" integer NOT NULL,
	"service" varchar(160) NOT NULL,
	"status" varchar(16) DEFAULT 'completed'::character varying NOT NULL,
	"mileage" integer,
	"price" integer,
	"performedAt" timestamptz,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "vehicleServices_pkey" PRIMARY KEY("id")
);
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "vehicleId" integer;
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "service" varchar(160);
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'completed'::character varying NOT NULL;
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "mileage" integer;
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "price" integer;
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "performedAt" timestamptz;
ALTER TABLE "vehicleServices" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "vehicles" (
	"id" serial NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer,
	"year" integer,
	"make" varchar(64),
	"model" varchar(64),
	"trim" varchar(64),
	"vin" varchar(24),
	"plate" varchar(16),
	"color" varchar(32),
	"mileage" integer,
	"mileageUpdatedAt" timestamptz,
	"lastServiceAt" timestamptz,
	"lastServiceMileage" integer,
	"notes" text,
	"createdAt" timestamptz DEFAULT now() NOT NULL,
	"updatedAt" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_pkey" PRIMARY KEY("id")
);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "businessId" integer;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "customerId" integer;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "year" integer;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "make" varchar(64);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "model" varchar(64);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "trim" varchar(64);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "vin" varchar(24);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "plate" varchar(16);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "color" varchar(32);
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "mileage" integer;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "mileageUpdatedAt" timestamptz;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "lastServiceAt" timestamptz;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "lastServiceMileage" integer;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now() NOT NULL;
ALTER TABLE "vehicles" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now() NOT NULL;

-- Indexes.
CREATE UNIQUE INDEX IF NOT EXISTS adconn_business_platform_uq ON public."adAccountConnections" USING btree ("businessId", platform);
CREATE UNIQUE INDEX IF NOT EXISTS "businessBriefs_biz_uq" ON public."businessBriefs" USING btree ("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS "callSessions_twilioCallSid_unique" ON public."callSessions" USING btree ("twilioCallSid");
CREATE UNIQUE INDEX IF NOT EXISTS "channelSignals_biz_channel_metric_day_uq" ON public."channelSignals" USING btree ("businessId", channel, metric, day);
CREATE UNIQUE INDEX IF NOT EXISTS customers_business_email_uq ON public.customers USING btree ("businessId", email);
CREATE UNIQUE INDEX IF NOT EXISTS customers_business_phone_uq ON public.customers USING btree ("businessId", phone);
CREATE INDEX IF NOT EXISTS "dashboardFeed_business_mission_idx" ON public."dashboardFeed" USING btree ("businessId", "missionId");
CREATE INDEX IF NOT EXISTS "dealParties_contact_idx" ON public."dealParties" USING btree ("contactId");
CREATE UNIQUE INDEX IF NOT EXISTS "dealParties_deal_contact_role_uq" ON public."dealParties" USING btree ("dealId", "contactId", role);
CREATE INDEX IF NOT EXISTS "dealParties_deal_idx" ON public."dealParties" USING btree ("dealId");
CREATE INDEX IF NOT EXISTS "dealTerms_deal_idx" ON public."dealTerms" USING btree ("dealId");
CREATE UNIQUE INDEX IF NOT EXISTS "dealTerms_deal_version_uq" ON public."dealTerms" USING btree ("dealId", version);
CREATE INDEX IF NOT EXISTS deals_business_idx ON public.deals USING btree ("businessId");
CREATE INDEX IF NOT EXISTS deals_business_stage_idx ON public.deals USING btree ("businessId", stage);
CREATE INDEX IF NOT EXISTS deals_property_idx ON public.deals USING btree ("propertyId");
CREATE INDEX IF NOT EXISTS deliverables_business_idx ON public.deliverables USING btree ("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS deliverables_slug_uq ON public.deliverables USING btree (slug);
CREATE INDEX IF NOT EXISTS "documentChunks_biz_idx" ON public."documentChunks" USING btree ("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS "documentChunks_source_uq" ON public."documentChunks" USING btree ("businessId", "sourceType", "sourceId", ord);
CREATE INDEX IF NOT EXISTS "documentChunks_trgm_idx" ON public."documentChunks" USING gin (text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "documentChunks_tsv_idx" ON public."documentChunks" USING gin (tsv);
CREATE INDEX IF NOT EXISTS "documentChunks_vec_idx" ON public."documentChunks" USING hnsw (embedding vector_cosine_ops);
CREATE UNIQUE INDEX IF NOT EXISTS "growthIntel_businessId_unique" ON public."growthIntel" USING btree ("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS "marketPlacesSeen_business_place_uq" ON public."marketPlacesSeen" USING btree ("businessId", "placeId");
CREATE INDEX IF NOT EXISTS "mediaAssets_business_status_idx" ON public."mediaAssets" USING btree ("businessId", status);
CREATE INDEX IF NOT EXISTS "missionMoves_mission_n_idx" ON public."missionMoves" USING btree ("missionId", n);
CREATE INDEX IF NOT EXISTS notes_business_idx ON public.notes USING btree ("businessId");
CREATE INDEX IF NOT EXISTS notes_business_subject_idx ON public.notes USING btree ("businessId", "subjectKey");
CREATE UNIQUE INDEX IF NOT EXISTS opportunities_business_source_uq ON public.opportunities USING btree ("businessId", "sourceKey");
CREATE UNIQUE INDEX IF NOT EXISTS "placesCache_key_uq" ON public."placesCache" USING btree ("cacheKey");
CREATE UNIQUE INDEX IF NOT EXISTS properties_business_address_uq ON public.properties USING btree ("businessId", "addressKey");
CREATE INDEX IF NOT EXISTS properties_business_idx ON public.properties USING btree ("businessId");
CREATE INDEX IF NOT EXISTS "pushTokens_business_idx" ON public."pushTokens" USING btree ("businessId");
CREATE UNIQUE INDEX IF NOT EXISTS "pushTokens_token_uq" ON public."pushTokens" USING btree (token);
CREATE INDEX IF NOT EXISTS referrals_business_code_idx ON public.referrals USING btree ("businessId", code);
CREATE UNIQUE INDEX IF NOT EXISTS "savedBusinesses_business_place_uq" ON public."savedBusinesses" USING btree ("businessId", "placeId");
CREATE UNIQUE INDEX IF NOT EXISTS "sendingDomains_business_domain_uq" ON public."sendingDomains" USING btree ("businessId", domain);
CREATE INDEX IF NOT EXISTS "sendingDomains_business_idx" ON public."sendingDomains" USING btree ("businessId");
CREATE INDEX IF NOT EXISTS "sequenceEnrolments_due_idx" ON public."sequenceEnrolments" USING btree (status, "nextRunAt");
CREATE UNIQUE INDEX IF NOT EXISTS "sequenceEnrolments_sequence_customer_uq" ON public."sequenceEnrolments" USING btree ("sequenceId", "customerId");
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON public.users USING btree (email);
