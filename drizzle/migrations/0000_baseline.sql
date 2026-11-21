CREATE TYPE "public"."activity_actor_type" AS ENUM('ai', 'human', 'system');--> statement-breakpoint
CREATE TYPE "public"."ai_task_agent_type" AS ENUM('receptionist', 'reputation', 'marketer', 'geo_seo', 'web_assistant', 'sales', 'system');--> statement-breakpoint
CREATE TYPE "public"."ai_task_priority" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."ai_task_status" AS ENUM('pending', 'awaiting_approval', 'approved', 'rejected', 'completed', 'escalated');--> statement-breakpoint
CREATE TYPE "public"."business_industry" AS ENUM('dental', 'legal', 'medical', 'realestate', 'restaurant', 'retail', 'other');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('draft', 'approved', 'rejected', 'sent', 'scheduled');--> statement-breakpoint
CREATE TYPE "public"."campaign_type" AS ENUM('email', 'sms', 'social');--> statement-breakpoint
CREATE TYPE "public"."chat_message_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TYPE "public"."feed_agent_type" AS ENUM('receptionist', 'reputation', 'marketer', 'social', 'geo_seo', 'microsites', 'paid_ads', 'co_marketing', 'web_assistant', 'customer_service', 'sales', 'analyst', 'system', 'user', 'account_manager');--> statement-breakpoint
CREATE TYPE "public"."feed_type" AS ENUM('briefing', 'task_update', 'call_summary', 'review_draft', 'campaign_draft', 'geo_report', 'lead_captured', 'am_resolution', 'user_message', 'assistant_message', 'partner_message');--> statement-breakpoint
CREATE TYPE "public"."lead_source" AS ENUM('web_assistant', 'audit_tool', 'landing_page');--> statement-breakpoint
CREATE TYPE "public"."review_request_platform" AS ENUM('google', 'yelp', 'healthgrades', 'avvo', 'zillow', 'facebook', 'tripadvisor');--> statement-breakpoint
CREATE TYPE "public"."review_request_status" AS ENUM('sent', 'opened', 'clicked', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."review_response_status" AS ENUM('draft', 'approved', 'rejected', 'posted');--> statement-breakpoint
CREATE TYPE "public"."social_post_platform" AS ENUM('google', 'facebook', 'twitter', 'instagram', 'yelp');--> statement-breakpoint
CREATE TYPE "public"."social_post_status" AS ENUM('draft', 'approved', 'queued', 'posted', 'failed', 'manual_required');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('active', 'cancelled', 'trialing', 'past_due');--> statement-breakpoint
CREATE TYPE "public"."support_message_role" AS ENUM('visitor', 'ai', 'agent');--> statement-breakpoint
CREATE TYPE "public"."support_session_status" AS ENUM('active', 'escalated', 'closed');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('pending', 'in_progress', 'done', 'escalated');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TABLE "activityLogs" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer,
	"actorType" "activity_actor_type" NOT NULL,
	"actorId" integer,
	"actorName" varchar(255),
	"action" varchar(512) NOT NULL,
	"details" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "adAccountConnections" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"platform" varchar(16) NOT NULL,
	"externalAccountId" varchar(128),
	"accountName" varchar(255),
	"accessToken" text,
	"refreshToken" text,
	"tokenExpiresAt" timestamp with time zone,
	"scopes" text,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"connectedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "adStrategies" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"goal" varchar(48),
	"objective" text,
	"platforms" jsonb,
	"audience" jsonb,
	"creatives" jsonb,
	"budgetDaily" integer,
	"budgetCurrency" varchar(3),
	"durationDays" integer,
	"micrositeId" integer,
	"eventId" integer,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"launchStatus" varchar(20) DEFAULT 'draft' NOT NULL,
	"approvedAt" timestamp with time zone,
	"launchedAt" timestamp with time zone,
	"launchError" text,
	"externalCampaignId" varchar(128),
	"externalAdsetId" varchar(128),
	"spendToDate" integer DEFAULT 0,
	"impressions" integer DEFAULT 0,
	"clicks" integer DEFAULT 0,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aiTasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"agentType" "ai_task_agent_type" NOT NULL,
	"title" varchar(512) NOT NULL,
	"description" text,
	"status" "ai_task_status" DEFAULT 'pending' NOT NULL,
	"priority" "ai_task_priority" DEFAULT 'medium' NOT NULL,
	"payload" jsonb,
	"resolvedBy" integer,
	"resolvedAt" timestamp with time zone,
	"resolvedNote" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "appointments" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer,
	"customerName" varchar(255) NOT NULL,
	"customerPhone" varchar(32),
	"customerEmail" varchar(320),
	"service" varchar(255),
	"startsAt" timestamp with time zone NOT NULL,
	"durationMin" integer DEFAULT 30,
	"status" varchar(20) DEFAULT 'scheduled' NOT NULL,
	"notes" text,
	"confirmationSentAt" timestamp with time zone,
	"reminderSentAt" timestamp with time zone,
	"reminderRungs" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "businessBriefs" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"sources" jsonb,
	"builtAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "businessDocuments" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"fileName" varchar(512) NOT NULL,
	"mimeType" varchar(128),
	"charCount" integer DEFAULT 0 NOT NULL,
	"extractedText" text NOT NULL,
	"fileKey" varchar(512),
	"fileSize" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "businessEvents" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"eventDate" timestamp with time zone,
	"description" text,
	"autoCampaignId" integer,
	"micrositeId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "businesses" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"industry" "business_industry" DEFAULT 'other' NOT NULL,
	"website" varchar(512),
	"phone" varchar(32),
	"email" varchar(320),
	"address" text,
	"googlePlaceId" varchar(255),
	"knowledgeBase" text,
	"knowledgeBaseUpdatedAt" timestamp with time zone,
	"knowledgeBaseSummarizedAt" timestamp with time zone,
	"knowledgeBasePrev" text,
	"crewMemory" text,
	"socialProfileId" varchar(64),
	"identityNoticeAskedAt" timestamp with time zone,
	"identityNoticeDismissedAt" timestamp with time zone,
	"websiteSummary" text,
	"descriptionEnrichedAt" timestamp with time zone,
	"geoScore" integer DEFAULT 0,
	"geoScoreUpdatedAt" timestamp with time zone,
	"gmbAccessToken" text,
	"gmbRefreshToken" text,
	"gmbAccountId" varchar(255),
	"gmbLocationId" varchar(255),
	"gmbConnectedAt" timestamp with time zone,
	"accountManagerId" integer,
	"logoUrl" text,
	"receptionistName" varchar(120),
	"receptionistGreeting" text,
	"receptionistVoice" varchar(64),
	"humanHandoffPhone" varchar(32),
	"twilioNumber" varchar(32),
	"vertical" varchar(120),
	"hours" jsonb,
	"googleRating" varchar(8),
	"googleReviewCount" integer,
	"winbackLapseDays" integer DEFAULT 90 NOT NULL,
	"geoQueries" jsonb,
	"geoQueriesAt" timestamp with time zone,
	"googlePhotoUrl" text,
	"serviceRadiusMiles" integer DEFAULT 5,
	"brandTone" varchar(48),
	"imageStyleMemory" text,
	"brandColorPrimary" varchar(16),
	"brandColorSecondary" varchar(16),
	"brandStyleNotes" text,
	"voiceProfile" jsonb,
	"signalsSyncedAt" timestamp with time zone,
	"gmbReviewsSyncedAt" timestamp with time zone,
	"learnings" jsonb,
	"brandPhotos" jsonb,
	"goals" jsonb,
	"toolsUsed" jsonb,
	"toolsWanted" jsonb,
	"preferredChannels" jsonb,
	"languages" jsonb,
	"onboardingStep" integer DEFAULT 0,
	"onboardingCompletedAt" timestamp with time zone,
	"timezone" varchar(64),
	"lastBriefingAt" timestamp with time zone,
	"livePageBlocks" jsonb,
	"keywordMap" jsonb,
	"serviceIntervals" jsonb,
	"referralProgram" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "callLogs" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"callerPhone" varchar(32),
	"callerName" varchar(255),
	"duration" integer,
	"summary" text,
	"actionTaken" varchar(255),
	"twilioCallSid" varchar(64),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "callSessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer,
	"twilioCallSid" varchar(64) NOT NULL,
	"direction" varchar(16) DEFAULT 'inbound' NOT NULL,
	"callerPhone" varchar(32),
	"forwardedFrom" varchar(32),
	"toNumber" varchar(32),
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"transcript" jsonb,
	"summary" text,
	"outcome" varchar(64),
	"turnCount" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "callSessions_twilioCallSid_unique" UNIQUE("twilioCallSid")
);
--> statement-breakpoint
CREATE TABLE "campaignSends" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"campaignId" integer NOT NULL,
	"customerId" integer,
	"email" varchar(320) NOT NULL,
	"messageId" varchar(255),
	"status" varchar(16) DEFAULT 'sent' NOT NULL,
	"error" text,
	"openedAt" timestamp with time zone,
	"clickedAt" timestamp with time zone,
	"openCount" integer DEFAULT 0 NOT NULL,
	"clickCount" integer DEFAULT 0 NOT NULL,
	"bouncedAt" timestamp with time zone,
	"complainedAt" timestamp with time zone,
	"sentAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"campaignType" "campaign_type" NOT NULL,
	"title" varchar(512) NOT NULL,
	"content" text NOT NULL,
	"status" "campaign_status" DEFAULT 'draft' NOT NULL,
	"approvedAt" timestamp with time zone,
	"sentAt" timestamp with time zone,
	"scheduledFor" timestamp with time zone,
	"segmentId" integer,
	"goal" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "channelSignals" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"channel" varchar(24) NOT NULL,
	"metric" varchar(40) NOT NULL,
	"value" integer NOT NULL,
	"day" varchar(10) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chatMessages" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"role" "chat_message_role" NOT NULL,
	"content" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coMarketingCampaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"partnerBusinessId" integer,
	"partnerName" varchar(255),
	"type" varchar(24) DEFAULT 'event' NOT NULL,
	"posterImageUrl" text,
	"title" varchar(255) NOT NULL,
	"offer" text,
	"sharedMessage" text,
	"launchAt" timestamp with time zone,
	"pairKey" varchar(40),
	"sentCampaignId" integer,
	"offerId" integer,
	"micrositeId" integer,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contactEvents" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer NOT NULL,
	"campaignId" integer,
	"sequenceStepId" integer,
	"eventType" varchar(24) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customerSegments" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"criteria" jsonb NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"email" varchar(320),
	"phone" varchar(32),
	"source" varchar(64) DEFAULT 'manual',
	"notes" text,
	"tags" jsonb,
	"persona" varchar(24),
	"referralCode" varchar(32),
	"membershipEndsAt" timestamp with time zone,
	"optInSms" boolean DEFAULT true NOT NULL,
	"optInEmail" boolean DEFAULT true NOT NULL,
	"lastVisitDate" timestamp with time zone,
	"totalVisits" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dashboardFeed" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"taskId" integer,
	"feedType" "feed_type" NOT NULL,
	"content" text NOT NULL,
	"agentType" "feed_agent_type" NOT NULL,
	"isRead" boolean DEFAULT false NOT NULL,
	"metadata" jsonb,
	"missionId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dealParties" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"dealId" integer NOT NULL,
	"contactId" integer NOT NULL,
	"role" varchar(20) NOT NULL,
	"isPrimary" boolean DEFAULT false NOT NULL,
	"note" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dealTerms" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"dealId" integer NOT NULL,
	"version" integer NOT NULL,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"authoredBy" varchar(8) DEFAULT 'us' NOT NULL,
	"terms" jsonb NOT NULL,
	"changes" jsonb,
	"note" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(24) NOT NULL,
	"title" varchar(240) NOT NULL,
	"propertyId" integer,
	"side" varchar(16),
	"stage" varchar(20) DEFAULT 'prospect' NOT NULL,
	"sourceKind" varchar(24),
	"sourceContactId" integer,
	"openedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"closedAt" timestamp with time zone,
	"outcome" varchar(24),
	"notes" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deliverables" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(32) NOT NULL,
	"title" varchar(255) NOT NULL,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"inputs" jsonb,
	"enrichment" jsonb,
	"sections" jsonb,
	"slug" varchar(64) NOT NULL,
	"pdfUrl" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "designAssets" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"assetType" varchar(24) DEFAULT 'flyer' NOT NULL,
	"title" varchar(255) NOT NULL,
	"headline" text,
	"subhead" text,
	"bodyJson" jsonb,
	"ctaText" varchar(160),
	"qrData" text,
	"accent" varchar(16),
	"imageUrl" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documentChunks" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"sourceType" varchar(16) NOT NULL,
	"sourceId" integer NOT NULL,
	"label" varchar(300) NOT NULL,
	"ord" integer DEFAULT 0 NOT NULL,
	"text" text NOT NULL,
	"contentHash" varchar(64) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"rating" integer,
	"body" text NOT NULL,
	"authorName" varchar(120),
	"sentiment" varchar(12) DEFAULT 'positive' NOT NULL,
	"isPublic" boolean DEFAULT true NOT NULL,
	"source" varchar(12) DEFAULT 'web' NOT NULL,
	"mediaType" varchar(8) DEFAULT 'text' NOT NULL,
	"mediaUrl" text,
	"helpfulCount" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geoAuditReports" (
	"id" serial PRIMARY KEY NOT NULL,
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
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "growthIntel" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"generatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "growthIntel_businessId_unique" UNIQUE("businessId")
);
--> statement-breakpoint
CREATE TABLE "inspectionItems" (
	"id" serial PRIMARY KEY NOT NULL,
	"inspectionId" integer NOT NULL,
	"area" varchar(120) NOT NULL,
	"condition" varchar(12) DEFAULT 'good' NOT NULL,
	"techNote" text,
	"explanation" text,
	"price" integer,
	"photoUrl" text,
	"decision" varchar(12),
	"sortOrder" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inspections" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"vehicleId" integer NOT NULL,
	"customerId" integer,
	"shareToken" varchar(48) NOT NULL,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"mileage" integer,
	"summary" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"source" "lead_source" DEFAULT 'web_assistant' NOT NULL,
	"micrositeId" integer,
	"name" varchar(255),
	"email" varchar(320),
	"phone" varchar(32),
	"message" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyaltyMembers" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer NOT NULL,
	"punches" integer DEFAULT 0 NOT NULL,
	"rewardsEarned" integer DEFAULT 0 NOT NULL,
	"rewardsRedeemed" integer DEFAULT 0 NOT NULL,
	"lastEarnedAt" timestamp with time zone,
	"lastVisitAt" timestamp with time zone,
	"joinedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyaltyPrograms" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) DEFAULT 'Loyalty Rewards' NOT NULL,
	"threshold" integer DEFAULT 10 NOT NULL,
	"reward" varchar(255) DEFAULT 'a free item' NOT NULL,
	"earnLabel" varchar(32) DEFAULT 'visit' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketPlacesSeen" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"placeId" varchar(255) NOT NULL,
	"name" varchar(255),
	"firstSeenAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mediaAssets" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(8) NOT NULL,
	"url" text NOT NULL,
	"storageKey" text,
	"mime" varchar(64),
	"sizeBytes" integer,
	"uploadedVia" varchar(12) DEFAULT 'web' NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"caption" text,
	"tags" jsonb,
	"quality" integer,
	"extraction" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "microsites" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"eventId" integer,
	"templateType" varchar(32) DEFAULT 'event' NOT NULL,
	"title" varchar(255) NOT NULL,
	"slug" varchar(255) NOT NULL,
	"targetKeyword" varchar(255),
	"metaDescription" text,
	"heroHeadline" text,
	"heroSubhead" text,
	"ctaText" varchar(120),
	"contentJson" jsonb,
	"details" jsonb,
	"paletteKey" varchar(24),
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"publishedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "missionMoves" (
	"id" serial PRIMARY KEY NOT NULL,
	"missionId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"n" integer NOT NULL,
	"title" varchar(512) NOT NULL,
	"detail" text,
	"status" varchar(16) DEFAULT 'todo' NOT NULL,
	"result" text,
	"actions" jsonb,
	"brief" jsonb,
	"card" jsonb,
	"tacticKey" varchar(160),
	"agentType" varchar(24),
	"blockedReason" text,
	"startedAt" timestamp with time zone,
	"doneAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "missions" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(512) NOT NULL,
	"goal" text,
	"source" varchar(24) DEFAULT 'strategy' NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"strategyItemId" integer,
	"context" jsonb,
	"startedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"finishedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"body" text NOT NULL,
	"subjectType" varchar(24) DEFAULT 'business' NOT NULL,
	"subjectKey" varchar(200) DEFAULT '' NOT NULL,
	"subjectLabel" varchar(200),
	"source" varchar(16) DEFAULT 'said' NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"lastUsedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offers" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text,
	"dealType" varchar(24) DEFAULT 'other' NOT NULL,
	"value" varchar(64),
	"audience" varchar(24) DEFAULT 'all' NOT NULL,
	"startsAt" timestamp with time zone,
	"endsAt" timestamp with time zone,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"createdBy" varchar(16) DEFAULT 'owner' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunities" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"type" varchar(64) NOT NULL,
	"sourceKey" varchar(255) NOT NULL,
	"sourceRef" jsonb,
	"title" varchar(512) NOT NULL,
	"description" text,
	"tool" varchar(48),
	"value" varchar(160),
	"link" text,
	"state" varchar(24) DEFAULT 'available' NOT NULL,
	"goalKey" varchar(120),
	"strategyItemId" integer,
	"score" integer DEFAULT 0 NOT NULL,
	"reason" text,
	"scoredAt" timestamp with time zone,
	"taskId" integer,
	"outcome" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL,
	"actedAt" timestamp with time zone,
	"resolvedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "partnershipMessages" (
	"id" serial PRIMARY KEY NOT NULL,
	"partnershipId" integer NOT NULL,
	"senderBusinessId" integer NOT NULL,
	"body" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partnerships" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"partnerBusinessId" integer,
	"partnerName" varchar(255),
	"partnerContact" varchar(255),
	"partnerEmail" varchar(320),
	"partnerPhone" varchar(32),
	"partnerAddress" text,
	"partnerWebsite" text,
	"inviteToken" varchar(48),
	"inviteSentAt" timestamp with time zone,
	"status" varchar(16) DEFAULT 'proposed' NOT NULL,
	"initiatedBy" integer NOT NULL,
	"note" text,
	"proposalMessage" text,
	"proposalSentAt" timestamp with time zone,
	"initiatorConfirmedAt" timestamp with time zone,
	"partnerConfirmedAt" timestamp with time zone,
	"initiatorLastReadAt" timestamp with time zone,
	"partnerLastReadAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "placesCache" (
	"id" serial PRIMARY KEY NOT NULL,
	"cacheKey" varchar(512) NOT NULL,
	"payload" jsonb NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "properties" (
	"id" serial PRIMARY KEY NOT NULL,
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
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pushTokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"userId" integer NOT NULL,
	"token" varchar(255) NOT NULL,
	"platform" varchar(16),
	"lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"referrerCustomerId" integer NOT NULL,
	"code" varchar(32) NOT NULL,
	"refereeCustomerId" integer,
	"refereeName" varchar(255),
	"status" varchar(16) DEFAULT 'landed' NOT NULL,
	"joinedAt" timestamp with time zone,
	"rewardedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviewRequests" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"customerId" integer,
	"customerName" varchar(255),
	"customerEmail" varchar(320) NOT NULL,
	"platform" "review_request_platform" NOT NULL,
	"reviewUrl" varchar(512),
	"status" "review_request_status" DEFAULT 'sent' NOT NULL,
	"sendgridMessageId" varchar(255),
	"sentAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviewResponses" (
	"id" serial PRIMARY KEY NOT NULL,
	"reviewId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"draftContent" text NOT NULL,
	"status" "review_response_status" DEFAULT 'draft' NOT NULL,
	"approvedAt" timestamp with time zone,
	"postedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"reviewerName" varchar(255),
	"rating" integer NOT NULL,
	"reviewText" text,
	"platform" varchar(64) DEFAULT 'google',
	"externalId" varchar(255),
	"reviewedAt" timestamp with time zone,
	"helpfulCount" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "savedBusinesses" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"placeId" varchar(255) NOT NULL,
	"relationship" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'saved' NOT NULL,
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
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sendingDomains" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"domain" varchar(253) NOT NULL,
	"providerId" varchar(64),
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"fromEmail" varchar(320),
	"fromName" varchar(120),
	"records" jsonb,
	"lastCheckedAt" timestamp with time zone,
	"verifiedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sequenceEnrolments" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"sequenceId" integer NOT NULL,
	"customerId" integer NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"nextStepNumber" integer DEFAULT 1 NOT NULL,
	"nextRunAt" timestamp with time zone,
	"lastSentAt" timestamp with time zone,
	"exitReason" varchar(24),
	"enrolledAt" timestamp with time zone DEFAULT now() NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sequenceSteps" (
	"id" serial PRIMARY KEY NOT NULL,
	"sequenceId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"stepNumber" integer NOT NULL,
	"delayDays" integer DEFAULT 0 NOT NULL,
	"channel" varchar(16) DEFAULT 'email' NOT NULL,
	"subject" varchar(255),
	"bodySms" text,
	"bodyEmail" text,
	"condition" varchar(64)
);
--> statement-breakpoint
CREATE TABLE "sequences" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"vertical" varchar(120),
	"triggerType" varchar(48) DEFAULT 'manual' NOT NULL,
	"isActive" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "socialConnections" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"platform" varchar(32) NOT NULL,
	"status" varchar(24) DEFAULT 'disconnected' NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"tokenExpiresAt" timestamp with time zone,
	"providerProfileKey" varchar(255),
	"externalAccountId" varchar(255),
	"externalAccountName" varchar(255),
	"scopes" text,
	"autoPublish" boolean DEFAULT true NOT NULL,
	"connectedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "socialPosts" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"platform" "social_post_platform" NOT NULL,
	"content" text NOT NULL,
	"imageUrl" text,
	"imagePending" boolean DEFAULT false NOT NULL,
	"imageRating" integer,
	"imageFeedback" text,
	"imageRatedAt" timestamp with time zone,
	"status" "social_post_status" DEFAULT 'draft' NOT NULL,
	"failureReason" text,
	"scheduledAt" timestamp with time zone,
	"postedAt" timestamp with time zone,
	"requestedBy" varchar(255),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "strategies" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"summary" text,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"createdBy" varchar(16) DEFAULT 'ai' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "strategyItems" (
	"id" serial PRIMARY KEY NOT NULL,
	"strategyId" integer NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text,
	"tool" varchar(48),
	"priority" varchar(16) DEFAULT 'medium' NOT NULL,
	"status" varchar(24) DEFAULT 'suggested' NOT NULL,
	"addedBy" varchar(16) DEFAULT 'ai' NOT NULL,
	"sortOrder" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supportChatMessages" (
	"id" serial PRIMARY KEY NOT NULL,
	"sessionId" integer NOT NULL,
	"role" "support_message_role" NOT NULL,
	"content" text NOT NULL,
	"agentId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supportChatSessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"visitorName" varchar(255),
	"visitorEmail" varchar(320),
	"status" "support_session_status" DEFAULT 'active' NOT NULL,
	"assignedAgentId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"title" varchar(512) NOT NULL,
	"description" text,
	"platform" varchar(64),
	"status" "task_status" DEFAULT 'pending' NOT NULL,
	"assignedTo" integer,
	"assetUrls" jsonb,
	"instructions" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"dueAt" timestamp with time zone,
	"remindedAt" timestamp with time zone,
	"priority" varchar(8),
	"scheduledAction" jsonb,
	"opportunityId" integer,
	"strategyItemId" integer,
	"goalKey" varchar(120),
	"outcome" jsonb,
	"missionId" integer,
	"tacticKey" varchar(160),
	"capturedFrom" varchar(24)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" varchar(320) NOT NULL,
	"passwordHash" varchar(255) NOT NULL,
	"name" varchar(255),
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"isSuperAdmin" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"lastSignedIn" timestamp with time zone DEFAULT now() NOT NULL,
	"stripeCustomerId" varchar(255),
	"stripeSubscriptionId" varchar(255),
	"subscriptionStatus" "subscription_status" DEFAULT 'trialing',
	"trialEndsAt" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "vehicleServices" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"vehicleId" integer NOT NULL,
	"service" varchar(160) NOT NULL,
	"status" varchar(16) DEFAULT 'completed' NOT NULL,
	"mileage" integer,
	"price" integer,
	"performedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" serial PRIMARY KEY NOT NULL,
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
	"mileageUpdatedAt" timestamp with time zone,
	"lastServiceAt" timestamp with time zone,
	"lastServiceMileage" integer,
	"notes" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "adconn_business_platform_uq" ON "adAccountConnections" USING btree ("businessId","platform");--> statement-breakpoint
CREATE UNIQUE INDEX "businessBriefs_biz_uq" ON "businessBriefs" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "channelSignals_biz_channel_metric_day_uq" ON "channelSignals" USING btree ("businessId","channel","metric","day");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_business_email_uq" ON "customers" USING btree ("businessId","email");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_business_phone_uq" ON "customers" USING btree ("businessId","phone");--> statement-breakpoint
CREATE INDEX "dashboardFeed_business_mission_idx" ON "dashboardFeed" USING btree ("businessId","missionId");--> statement-breakpoint
CREATE INDEX "dealParties_deal_idx" ON "dealParties" USING btree ("dealId");--> statement-breakpoint
CREATE INDEX "dealParties_contact_idx" ON "dealParties" USING btree ("contactId");--> statement-breakpoint
CREATE UNIQUE INDEX "dealParties_deal_contact_role_uq" ON "dealParties" USING btree ("dealId","contactId","role");--> statement-breakpoint
CREATE INDEX "dealTerms_deal_idx" ON "dealTerms" USING btree ("dealId");--> statement-breakpoint
CREATE UNIQUE INDEX "dealTerms_deal_version_uq" ON "dealTerms" USING btree ("dealId","version");--> statement-breakpoint
CREATE INDEX "deals_business_idx" ON "deals" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX "deals_business_stage_idx" ON "deals" USING btree ("businessId","stage");--> statement-breakpoint
CREATE INDEX "deals_property_idx" ON "deals" USING btree ("propertyId");--> statement-breakpoint
CREATE INDEX "deliverables_business_idx" ON "deliverables" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "deliverables_slug_uq" ON "deliverables" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "documentChunks_biz_idx" ON "documentChunks" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "documentChunks_source_uq" ON "documentChunks" USING btree ("businessId","sourceType","sourceId","ord");--> statement-breakpoint
CREATE UNIQUE INDEX "marketPlacesSeen_business_place_uq" ON "marketPlacesSeen" USING btree ("businessId","placeId");--> statement-breakpoint
CREATE INDEX "mediaAssets_business_status_idx" ON "mediaAssets" USING btree ("businessId","status");--> statement-breakpoint
CREATE INDEX "missionMoves_mission_n_idx" ON "missionMoves" USING btree ("missionId","n");--> statement-breakpoint
CREATE INDEX "notes_business_idx" ON "notes" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX "notes_business_subject_idx" ON "notes" USING btree ("businessId","subjectKey");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_business_source_uq" ON "opportunities" USING btree ("businessId","sourceKey");--> statement-breakpoint
CREATE UNIQUE INDEX "placesCache_key_uq" ON "placesCache" USING btree ("cacheKey");--> statement-breakpoint
CREATE INDEX "properties_business_idx" ON "properties" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "properties_business_address_uq" ON "properties" USING btree ("businessId","addressKey");--> statement-breakpoint
CREATE INDEX "pushTokens_business_idx" ON "pushTokens" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "pushTokens_token_uq" ON "pushTokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "referrals_business_code_idx" ON "referrals" USING btree ("businessId","code");--> statement-breakpoint
CREATE UNIQUE INDEX "savedBusinesses_business_place_uq" ON "savedBusinesses" USING btree ("businessId","placeId");--> statement-breakpoint
CREATE INDEX "sendingDomains_business_idx" ON "sendingDomains" USING btree ("businessId");--> statement-breakpoint
CREATE UNIQUE INDEX "sendingDomains_business_domain_uq" ON "sendingDomains" USING btree ("businessId","domain");--> statement-breakpoint
CREATE UNIQUE INDEX "sequenceEnrolments_sequence_customer_uq" ON "sequenceEnrolments" USING btree ("sequenceId","customerId");--> statement-breakpoint
CREATE INDEX "sequenceEnrolments_due_idx" ON "sequenceEnrolments" USING btree ("status","nextRunAt");