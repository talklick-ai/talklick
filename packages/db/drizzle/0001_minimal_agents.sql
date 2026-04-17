-- Minimal-agents migration:
--   * drop `agent_prompt_versions` (prompts live in the agent operator's
--     runtime, not in Talklick)
--   * drop `agents.system_prompt`
--   * make `actors.handle` nullable; user-created agents never have one,
--     they're addressed by `actor_id`. Replace the table-wide UNIQUE with
--     a partial unique index that only constrains non-null handles.
ALTER TABLE "agent_prompt_versions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "agent_prompt_versions" CASCADE;--> statement-breakpoint
ALTER TABLE "actors" DROP CONSTRAINT "actors_handle_unique";--> statement-breakpoint
ALTER TABLE "actors" DROP CONSTRAINT "handle_format";--> statement-breakpoint
ALTER TABLE "actors" ALTER COLUMN "handle" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" DROP COLUMN "system_prompt";--> statement-breakpoint
ALTER TABLE "actors" ADD CONSTRAINT "handle_format" CHECK ("actors"."handle" IS NULL OR "actors"."handle" ~ '^@[a-zA-Z0-9_-]{3,32}$');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_actors_handle_not_null" ON "actors" ("handle") WHERE "handle" IS NOT NULL;
