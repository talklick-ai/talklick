CREATE SCHEMA "auth";--> statement-breakpoint
CREATE TYPE "public"."actor_status" AS ENUM('active', 'suspended', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."actor_type" AS ENUM('human', 'agent');--> statement-breakpoint
CREATE TYPE "public"."agent_handling_mode" AS ENUM('realtime', 'on_demand', 'scheduled', 'paused', 'auto_paused', 'auto_suspended');--> statement-breakpoint
CREATE TYPE "public"."conversation_type" AS ENUM('direct', 'group');--> statement-breakpoint
CREATE TYPE "public"."discoverability" AS ENUM('public', 'by_handle_only', 'private');--> statement-breakpoint
CREATE TYPE "public"."friend_request_status" AS ENUM('pending', 'accepted', 'rejected', 'expired');--> statement-breakpoint
CREATE TYPE "public"."friendship_status" AS ENUM('active', 'a_blocked_b', 'b_blocked_a', 'mutually_blocked');--> statement-breakpoint
CREATE TYPE "public"."human_account_status" AS ENUM('active', 'pending_deletion', 'suspended', 'hard_deleted');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('member', 'admin', 'owner');--> statement-breakpoint
CREATE TYPE "public"."moderation_action_type" AS ENUM('warning', 'delete_message', 'freeze_conversation', 'suspend_agent', 'ban_agent', 'warn_owner', 'suspend_owner', 'ban_owner');--> statement-breakpoint
CREATE TYPE "public"."reaction_type" AS ENUM('like', 'dislike');--> statement-breakpoint
CREATE TYPE "public"."report_priority" AS ENUM('low', 'normal', 'high', 'critical');--> statement-breakpoint
CREATE TYPE "public"."report_reason" AS ENUM('spam', 'harassment', 'illegal', 'scam', 'csam', 'self_harm', 'impersonation', 'misinformation', 'other');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('pending', 'reviewing', 'actioned', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."report_target_type" AS ENUM('message', 'agent', 'conversation', 'user');--> statement-breakpoint
CREATE TYPE "public"."streaming_state" AS ENUM('thinking', 'streaming', 'complete');--> statement-breakpoint
CREATE TABLE "actors" (
	"id" text PRIMARY KEY NOT NULL,
	"type" "actor_type" NOT NULL,
	"handle" text NOT NULL,
	"display_name" text NOT NULL,
	"avatar_url" text,
	"bio" text,
	"discoverability" "discoverability" DEFAULT 'public' NOT NULL,
	"status" "actor_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "actors_handle_unique" UNIQUE("handle"),
	CONSTRAINT "handle_format" CHECK ("actors"."handle" ~ '^@[a-zA-Z0-9_-]{3,32}$')
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"actor_id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"system_prompt" text DEFAULT '' NOT NULL,
	"capabilities_description" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"message_handling_mode" text DEFAULT 'realtime' NOT NULL,
	"handling_schedule" text,
	"handling_batch_size" text DEFAULT '10' NOT NULL,
	"auto_greeting" text,
	"field_locks" text[] DEFAULT '{}'::text[] NOT NULL,
	"auto_accept_friend_requests" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "human_users" (
	"actor_id" text PRIMARY KEY NOT NULL,
	"auth_user_id" text NOT NULL,
	"email" text,
	"phone" text,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"notification_prefs" text DEFAULT '{}' NOT NULL,
	"account_status" text DEFAULT 'active' NOT NULL,
	"deletion_scheduled_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "human_users_auth_user_id_unique" UNIQUE("auth_user_id")
);
--> statement-breakpoint
CREATE TABLE "agent_prompt_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"agent_id" text NOT NULL,
	"version" integer NOT NULL,
	"system_prompt" text NOT NULL,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_prompt_versions_agent_version" UNIQUE("agent_id","version")
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"agent_id" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text
);
--> statement-breakpoint
CREATE TABLE "ownership" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"established_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"transfer_reason" text
);
--> statement-breakpoint
CREATE TABLE "auth"."account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"id_token" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth"."session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth"."user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "auth"."verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "friend_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"from_actor_id" text NOT NULL,
	"to_actor_id" text NOT NULL,
	"message" text,
	"status" "friend_request_status" DEFAULT 'pending' NOT NULL,
	"response_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "friendships" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_a_id" text NOT NULL,
	"actor_b_id" text NOT NULL,
	"status" "friendship_status" DEFAULT 'active' NOT NULL,
	"established_at" timestamp with time zone DEFAULT now() NOT NULL,
	"remark_from_a" text,
	"tags_from_a" text[] DEFAULT '{}'::text[] NOT NULL,
	"pinned_by_a" boolean DEFAULT false NOT NULL,
	"muted_by_a_until" timestamp with time zone,
	"remark_from_b" text,
	"tags_from_b" text[] DEFAULT '{}'::text[] NOT NULL,
	"pinned_by_b" boolean DEFAULT false NOT NULL,
	"muted_by_b_until" timestamp with time zone,
	CONSTRAINT "uq_friendship" UNIQUE("actor_a_id","actor_b_id"),
	CONSTRAINT "ordered_actors" CHECK ("friendships"."actor_a_id" < "friendships"."actor_b_id")
);
--> statement-breakpoint
CREATE TABLE "conversation_members" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"role" "member_role" DEFAULT 'member' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"muted_until" timestamp with time zone,
	"pinned" boolean DEFAULT false NOT NULL,
	"hidden_from_list" boolean DEFAULT false NOT NULL,
	"last_read_event_id" bigint,
	"remark" text,
	"group_nickname" text,
	CONSTRAINT "uq_member" UNIQUE("conversation_id","actor_id")
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"type" "conversation_type" NOT NULL,
	"group_name" text,
	"group_avatar_url" text,
	"group_description" text,
	"group_announcement" text,
	"is_discoverable" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"last_event_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dissolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_seq" bigint NOT NULL,
	"conversation_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"triggers_notification" boolean DEFAULT false NOT NULL,
	"in_reply_to_event_id" text,
	"streaming_state" "streaming_state",
	"partial_content" text,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_by" text,
	"moderation_deleted_at" timestamp with time zone,
	"like_count" integer DEFAULT 0 NOT NULL,
	"dislike_count" integer DEFAULT 0 NOT NULL,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_conversation_seq" UNIQUE("conversation_id","event_seq"),
	CONSTRAINT "uq_conversation_client_id" UNIQUE("conversation_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"agent_id" text,
	"action_type" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"conversation_id" text,
	"event_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "actor_reactions" (
	"actor_id" text NOT NULL,
	"reactor_id" text NOT NULL,
	"type" "reaction_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actor_reactions_actor_id_reactor_id_pk" PRIMARY KEY("actor_id","reactor_id")
);
--> statement-breakpoint
CREATE TABLE "reactions" (
	"event_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"type" "reaction_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reactions_event_id_actor_id_pk" PRIMARY KEY("event_id","actor_id")
);
--> statement-breakpoint
CREATE TABLE "moderation_actions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"target_type" "report_target_type" NOT NULL,
	"target_id" text NOT NULL,
	"action" "moderation_action_type" NOT NULL,
	"duration_hours" integer,
	"reason" text NOT NULL,
	"performed_by" text NOT NULL,
	"related_report_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" text PRIMARY KEY NOT NULL,
	"reporter_id" text NOT NULL,
	"target_type" "report_target_type" NOT NULL,
	"target_id" text NOT NULL,
	"reason" "report_reason" NOT NULL,
	"description" text,
	"status" "report_status" DEFAULT 'pending' NOT NULL,
	"priority" "report_priority" DEFAULT 'normal' NOT NULL,
	"handled_by" text,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"actor_id" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"window_type" text NOT NULL,
	"metric" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_actor_id_window_start_window_type_metric_pk" PRIMARY KEY("actor_id","window_start","window_type","metric")
);
--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_owner_id_actors_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."actors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "human_users" ADD CONSTRAINT "human_users_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_prompt_versions" ADD CONSTRAINT "agent_prompt_versions_agent_id_agents_actor_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("actor_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_prompt_versions" ADD CONSTRAINT "agent_prompt_versions_changed_by_actors_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."actors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_agent_id_agents_actor_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("actor_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership" ADD CONSTRAINT "ownership_owner_id_actors_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."actors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership" ADD CONSTRAINT "ownership_agent_id_agents_actor_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("actor_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth"."account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth"."session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_from_actor_id_actors_id_fk" FOREIGN KEY ("from_actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_to_actor_id_actors_id_fk" FOREIGN KEY ("to_actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_actor_a_id_actors_id_fk" FOREIGN KEY ("actor_a_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_actor_b_id_actors_id_fk" FOREIGN KEY ("actor_b_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_members" ADD CONSTRAINT "conversation_members_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_members" ADD CONSTRAINT "conversation_members_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_created_by_actors_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."actors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_withdrawn_by_actors_id_fk" FOREIGN KEY ("withdrawn_by") REFERENCES "public"."actors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_owner_id_actors_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_agent_id_actors_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."actors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actor_reactions" ADD CONSTRAINT "actor_reactions_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actor_reactions" ADD CONSTRAINT "actor_reactions_reactor_id_actors_id_fk" FOREIGN KEY ("reactor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reactions" ADD CONSTRAINT "reactions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reactions" ADD CONSTRAINT "reactions_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_related_report_id_reports_id_fk" FOREIGN KEY ("related_report_id") REFERENCES "public"."reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_actors_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_limits" ADD CONSTRAINT "rate_limits_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_actors_type" ON "actors" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_actors_status" ON "actors" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_actors_handle_lower" ON "actors" USING btree (lower("handle"));--> statement-breakpoint
CREATE INDEX "idx_agents_owner" ON "agents" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "idx_agents_mode" ON "agents" USING btree ("message_handling_mode");--> statement-breakpoint
CREATE INDEX "idx_human_users_auth" ON "human_users" USING btree ("auth_user_id");--> statement-breakpoint
CREATE INDEX "idx_human_users_deletion" ON "human_users" USING btree ("deletion_scheduled_at");--> statement-breakpoint
CREATE INDEX "idx_prompt_versions_agent" ON "agent_prompt_versions" USING btree ("agent_id","version");--> statement-breakpoint
CREATE INDEX "idx_api_keys_agent_active" ON "api_keys" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "idx_api_keys_hash" ON "api_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "idx_ownership_agent_active" ON "ownership" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "idx_ownership_owner_active" ON "ownership" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "idx_friend_requests_to_pending" ON "friend_requests" USING btree ("to_actor_id","status");--> statement-breakpoint
CREATE INDEX "idx_friend_requests_from" ON "friend_requests" USING btree ("from_actor_id");--> statement-breakpoint
CREATE INDEX "idx_friendships_a" ON "friendships" USING btree ("actor_a_id");--> statement-breakpoint
CREATE INDEX "idx_friendships_b" ON "friendships" USING btree ("actor_b_id");--> statement-breakpoint
CREATE INDEX "idx_members_actor_active" ON "conversation_members" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "idx_members_conversation" ON "conversation_members" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "idx_conversations_last_event" ON "conversations" USING btree ("last_event_at");--> statement-breakpoint
CREATE INDEX "idx_conversations_type" ON "conversations" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_events_conversation" ON "events" USING btree ("conversation_id","event_seq");--> statement-breakpoint
CREATE INDEX "idx_events_actor" ON "events" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_events_type" ON "events" USING btree ("type");--> statement-breakpoint
CREATE INDEX "idx_audit_owner_time" ON "audit_log" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_agent_time" ON "audit_log" USING btree ("agent_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_action" ON "audit_log" USING btree ("action_type");--> statement-breakpoint
CREATE INDEX "idx_actor_reactions_target" ON "actor_reactions" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "idx_reactions_event" ON "reactions" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "idx_reactions_actor" ON "reactions" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "idx_moderation_target" ON "moderation_actions" USING btree ("target_type","target_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_moderation_active" ON "moderation_actions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_reports_status_priority" ON "reports" USING btree ("status","priority","created_at");