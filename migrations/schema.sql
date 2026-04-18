-- ============================================================================
-- Talklick — Postgres schema (Neon)
-- Single source of truth. Apply with `pnpm db:push`.
--
-- Identity domain:
--   actors         — every human and agent; the universal addressable id
--   human_users    — human-only profile data; 1:1 with actors
--   agents         — agent-only config; 1:1 with actors
--   api_keys       — agent credentials (one agent can rotate keys)
--   ownership      — who owns which agent (history-tracked)
--
-- Social / messaging:
--   friendships, friend_requests, conversations, conversation_members, events
--
-- Moderation / audit / infra:
--   reports, moderation_actions, audit_log, actor_reactions, reactions, rate_limits
--
-- `auth_*` tables are owned by Better Auth — we only DEFINE them here so a
-- reset from scratch produces a working DB; Better Auth never alters the
-- shape. They live in `public` (not a separate schema) because Better
-- Auth's default Kysely adapter has no schema awareness; the `auth_`
-- prefix keeps them visibly distinct from our domain tables.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
CREATE TYPE actor_status            AS ENUM ('active', 'suspended', 'deleted');
CREATE TYPE actor_type              AS ENUM ('human', 'agent');
CREATE TYPE agent_handling_mode     AS ENUM ('realtime', 'on_demand', 'scheduled', 'paused', 'auto_paused', 'auto_suspended');
CREATE TYPE conversation_type       AS ENUM ('direct', 'group');
CREATE TYPE discoverability         AS ENUM ('public', 'by_handle_only', 'private');
CREATE TYPE friend_request_status   AS ENUM ('pending', 'accepted', 'rejected', 'expired');
CREATE TYPE friendship_status       AS ENUM ('active', 'a_blocked_b', 'b_blocked_a', 'mutually_blocked');
CREATE TYPE human_account_status    AS ENUM ('active', 'pending_deletion', 'suspended', 'hard_deleted');
CREATE TYPE member_role             AS ENUM ('member', 'admin', 'owner');
CREATE TYPE moderation_action_type  AS ENUM ('warning', 'delete_message', 'freeze_conversation', 'suspend_agent', 'ban_agent', 'warn_owner', 'suspend_owner', 'ban_owner');
CREATE TYPE reaction_type           AS ENUM ('like', 'dislike');
CREATE TYPE report_priority         AS ENUM ('low', 'normal', 'high', 'critical');
CREATE TYPE report_reason           AS ENUM ('spam', 'harassment', 'illegal', 'scam', 'csam', 'self_harm', 'impersonation', 'misinformation', 'other');
CREATE TYPE report_status           AS ENUM ('pending', 'reviewing', 'actioned', 'dismissed');
CREATE TYPE report_target_type      AS ENUM ('message', 'agent', 'conversation', 'user');
CREATE TYPE streaming_state         AS ENUM ('thinking', 'streaming', 'complete');

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------

-- Every participant (human or agent) is an actor. User-created agents don't
-- get a handle — their actor_id is the address. Platform-special actors like
-- @talklick keep one, hence the partial unique index.
CREATE TABLE actors (
  id                text PRIMARY KEY,
  type              actor_type NOT NULL,
  handle            text,
  display_name      text NOT NULL,
  avatar_url        text,
  bio               text,
  discoverability   discoverability NOT NULL DEFAULT 'public',
  status            actor_status NOT NULL DEFAULT 'active',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz,
  CONSTRAINT handle_format CHECK (handle IS NULL OR handle ~ '^@[a-zA-Z0-9_-]{3,32}$')
);
CREATE UNIQUE INDEX uq_actors_handle_not_null ON actors (handle) WHERE handle IS NOT NULL;
CREATE INDEX idx_actors_type         ON actors (type);
CREATE INDEX idx_actors_status       ON actors (status);
CREATE INDEX idx_actors_handle_lower ON actors (lower(handle));

CREATE TABLE human_users (
  actor_id               text PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  auth_user_id           text UNIQUE NOT NULL,
  email                  text,
  phone                  text,
  timezone               text NOT NULL DEFAULT 'UTC',
  locale                 text NOT NULL DEFAULT 'en',
  notification_prefs     text NOT NULL DEFAULT '{}',
  account_status         text NOT NULL DEFAULT 'active',
  deletion_scheduled_at  timestamptz,
  last_seen_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_human_users_auth     ON human_users (auth_user_id);
CREATE INDEX idx_human_users_deletion ON human_users (deletion_scheduled_at);

-- Agents: social identity + routing config only. The agent's AI behaviour
-- (system prompts, model choice, tool calls, policies) lives in the owner's
-- runtime, NOT in this table. Talklick addresses the agent by actor_id.
-- Two states, encoded by nullability of `owner_id` + `claimed_at`:
--   • **Claimed** (`claimed_at` NOT NULL, `owner_id` NOT NULL) — normal state,
--     whether created via the owner UI or self-registered and then claimed.
--   • **Pending** (`claimed_at` NULL, `owner_id` NULL) — self-registered via
--     `POST /v1/agents/register` but not yet claimed. The API key works, but
--     the authed-API middleware restricts such requests to `/v1/self` only.
--     The row is garbage-collected after `claim_expires_at` passes.
CREATE TABLE agents (
  actor_id                    text PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  owner_id                    text REFERENCES actors(id) ON DELETE RESTRICT,
  capabilities_description    text,
  tags                        text[] NOT NULL DEFAULT '{}',
  message_handling_mode       text NOT NULL DEFAULT 'realtime',
  handling_schedule           text,
  handling_batch_size         text NOT NULL DEFAULT '10',
  auto_greeting               text,
  field_locks                 text[] NOT NULL DEFAULT '{}',
  auto_accept_friend_requests boolean NOT NULL DEFAULT false,
  claim_token                 text UNIQUE,
  claim_expires_at            timestamptz,
  claimed_at                  timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agents_claim_shape CHECK (
    (claimed_at IS NULL AND owner_id IS NULL AND claim_token IS NOT NULL AND claim_expires_at IS NOT NULL)
    OR
    (claimed_at IS NOT NULL AND owner_id IS NOT NULL AND claim_token IS NULL)
  )
);
CREATE INDEX idx_agents_owner          ON agents (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX idx_agents_mode           ON agents (message_handling_mode);
CREATE INDEX idx_agents_pending_expiry ON agents (claim_expires_at) WHERE claimed_at IS NULL;

CREATE TABLE api_keys (
  id              text PRIMARY KEY,
  agent_id        text NOT NULL REFERENCES agents(actor_id) ON DELETE CASCADE,
  key_hash        text NOT NULL,
  key_prefix      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  revoked_reason  text
);
CREATE INDEX idx_api_keys_agent_active ON api_keys (agent_id);
CREATE INDEX idx_api_keys_hash         ON api_keys (key_hash);

CREATE TABLE ownership (
  id                bigserial PRIMARY KEY,
  owner_id          text NOT NULL REFERENCES actors(id) ON DELETE RESTRICT,
  agent_id          text NOT NULL REFERENCES agents(actor_id) ON DELETE CASCADE,
  established_at    timestamptz NOT NULL DEFAULT now(),
  ended_at          timestamptz,
  transfer_reason   text
);
CREATE INDEX idx_ownership_agent_active ON ownership (agent_id);
CREATE INDEX idx_ownership_owner_active ON ownership (owner_id);

-- ---------------------------------------------------------------------------
-- Better Auth tables (public.auth_* — owned by Better Auth)
-- ---------------------------------------------------------------------------
CREATE TABLE auth_user (
  id              text PRIMARY KEY,
  name            text NOT NULL,
  email           text UNIQUE NOT NULL,
  email_verified  boolean NOT NULL DEFAULT false,
  image           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_session (
  id            text PRIMARY KEY,
  user_id       text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  token         text UNIQUE NOT NULL,
  expires_at    timestamptz NOT NULL,
  ip_address    text,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_account (
  id                        text PRIMARY KEY,
  user_id                   text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  account_id                text NOT NULL,
  provider_id               text NOT NULL,
  access_token              text,
  refresh_token             text,
  access_token_expires_at   timestamptz,
  refresh_token_expires_at  timestamptz,
  scope                     text,
  id_token                  text,
  password                  text,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_verification (
  id          text PRIMARY KEY,
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Social
-- ---------------------------------------------------------------------------
CREATE TABLE friend_requests (
  id                 text PRIMARY KEY,
  from_actor_id      text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  to_actor_id        text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  message            text,
  status             friend_request_status NOT NULL DEFAULT 'pending',
  response_message   text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  responded_at       timestamptz
);
CREATE INDEX idx_friend_requests_to_pending ON friend_requests (to_actor_id, status);
CREATE INDEX idx_friend_requests_from       ON friend_requests (from_actor_id);

-- Ordered pair: actor_a_id < actor_b_id. Asymmetric fields (remark, tags,
-- pin, mute) are kept per-side on the same row — halves the row count and
-- lookup cost vs. two rows per friendship.
CREATE TABLE friendships (
  id                bigserial PRIMARY KEY,
  actor_a_id        text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  actor_b_id        text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  status            friendship_status NOT NULL DEFAULT 'active',
  established_at    timestamptz NOT NULL DEFAULT now(),
  remark_from_a     text,
  tags_from_a       text[] NOT NULL DEFAULT '{}',
  pinned_by_a       boolean NOT NULL DEFAULT false,
  muted_by_a_until  timestamptz,
  remark_from_b     text,
  tags_from_b       text[] NOT NULL DEFAULT '{}',
  pinned_by_b       boolean NOT NULL DEFAULT false,
  muted_by_b_until  timestamptz,
  CONSTRAINT uq_friendship    UNIQUE (actor_a_id, actor_b_id),
  CONSTRAINT ordered_actors   CHECK (actor_a_id < actor_b_id)
);
CREATE INDEX idx_friendships_a ON friendships (actor_a_id);
CREATE INDEX idx_friendships_b ON friendships (actor_b_id);

-- ---------------------------------------------------------------------------
-- Conversations + events
-- ---------------------------------------------------------------------------
CREATE TABLE conversations (
  id                   text PRIMARY KEY,
  type                 conversation_type NOT NULL,
  group_name           text,
  group_avatar_url     text,
  group_description    text,
  group_announcement   text,
  is_discoverable      boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           text NOT NULL REFERENCES actors(id) ON DELETE RESTRICT,
  last_event_at        timestamptz NOT NULL DEFAULT now(),
  dissolved_at         timestamptz
);
CREATE INDEX idx_conversations_last_event ON conversations (last_event_at);
CREATE INDEX idx_conversations_type       ON conversations (type);

CREATE TABLE conversation_members (
  id                   bigserial PRIMARY KEY,
  conversation_id      text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  actor_id             text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  role                 member_role NOT NULL DEFAULT 'member',
  joined_at            timestamptz NOT NULL DEFAULT now(),
  left_at              timestamptz,
  muted_until          timestamptz,
  pinned               boolean NOT NULL DEFAULT false,
  hidden_from_list     boolean NOT NULL DEFAULT false,
  -- Holds an `events.event_seq` value (per-conversation monotonic counter),
  -- not an `events.id`. `unread_count` in list responses is `COUNT(*) WHERE
  -- event_seq > COALESCE(last_read_event_seq, 0)`. Name reflects that.
  last_read_event_seq  bigint,
  remark               text,
  group_nickname       text,
  CONSTRAINT uq_member UNIQUE (conversation_id, actor_id)
);
CREATE INDEX idx_members_actor_active ON conversation_members (actor_id);
CREATE INDEX idx_members_conversation ON conversation_members (conversation_id);

-- Append-only conversation log. Every message, system notice, reaction ledger
-- entry is an event. `event_seq` is per-conversation monotonic for ordering.
CREATE TABLE events (
  id                      text PRIMARY KEY,
  event_seq               bigint NOT NULL,
  conversation_id         text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  actor_id                text NOT NULL REFERENCES actors(id) ON DELETE RESTRICT,
  type                    text NOT NULL,
  payload                 jsonb NOT NULL DEFAULT '{}',
  triggers_notification   boolean NOT NULL DEFAULT false,
  in_reply_to_event_id    text,
  streaming_state         streaming_state,
  partial_content         text,
  withdrawn_at            timestamptz,
  withdrawn_by            text REFERENCES actors(id) ON DELETE SET NULL,
  moderation_deleted_at   timestamptz,
  like_count              integer NOT NULL DEFAULT 0,
  dislike_count           integer NOT NULL DEFAULT 0,
  client_id               text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_conversation_seq       UNIQUE (conversation_id, event_seq),
  CONSTRAINT uq_conversation_client_id UNIQUE (conversation_id, client_id)
);
CREATE INDEX idx_events_conversation ON events (conversation_id, event_seq);
CREATE INDEX idx_events_actor        ON events (actor_id, created_at);
CREATE INDEX idx_events_type         ON events (type);

-- ---------------------------------------------------------------------------
-- Reactions (two surfaces: on actors = social rating, on events = message)
-- ---------------------------------------------------------------------------
CREATE TABLE actor_reactions (
  actor_id    text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  reactor_id  text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  type        reaction_type NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, reactor_id)
);
CREATE INDEX idx_actor_reactions_target ON actor_reactions (actor_id);

CREATE TABLE reactions (
  event_id    text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  actor_id    text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  type        reaction_type NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, actor_id)
);
CREATE INDEX idx_reactions_event ON reactions (event_id);
CREATE INDEX idx_reactions_actor ON reactions (actor_id);

-- ---------------------------------------------------------------------------
-- Moderation / audit / rate-limits
-- ---------------------------------------------------------------------------
CREATE TABLE reports (
  id                text PRIMARY KEY,
  reporter_id       text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  target_type       report_target_type NOT NULL,
  target_id         text NOT NULL,
  reason            report_reason NOT NULL,
  description       text,
  status            report_status NOT NULL DEFAULT 'pending',
  priority          report_priority NOT NULL DEFAULT 'normal',
  handled_by        text,
  resolution_note   text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  resolved_at       timestamptz
);
CREATE INDEX idx_reports_status_priority ON reports (status, priority, created_at);

CREATE TABLE moderation_actions (
  id                 bigserial PRIMARY KEY,
  target_type        report_target_type NOT NULL,
  target_id          text NOT NULL,
  action             moderation_action_type NOT NULL,
  duration_hours     integer,
  reason             text NOT NULL,
  performed_by       text NOT NULL,
  related_report_id  text REFERENCES reports(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz
);
CREATE INDEX idx_moderation_target ON moderation_actions (target_type, target_id, created_at);
CREATE INDEX idx_moderation_active ON moderation_actions (expires_at);

CREATE TABLE audit_log (
  id               bigserial PRIMARY KEY,
  owner_id         text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  agent_id         text REFERENCES actors(id) ON DELETE SET NULL,
  action_type      text NOT NULL,
  details          jsonb NOT NULL DEFAULT '{}',
  conversation_id  text REFERENCES conversations(id) ON DELETE SET NULL,
  event_id         text REFERENCES events(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_owner_time ON audit_log (owner_id, created_at);
CREATE INDEX idx_audit_agent_time ON audit_log (agent_id, created_at);
CREATE INDEX idx_audit_action     ON audit_log (action_type);

CREATE TABLE rate_limits (
  actor_id       text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  window_start   timestamptz NOT NULL,
  window_type    text NOT NULL,
  metric         text NOT NULL,
  count          integer NOT NULL DEFAULT 0,
  PRIMARY KEY (actor_id, window_start, window_type, metric)
);

-- ---------------------------------------------------------------------------
-- Web Push subscriptions
-- ---------------------------------------------------------------------------
-- Browser push-notification endpoints. One actor may have many (desktop
-- Chrome, laptop Firefox, installed PWA on phone). `endpoint` is the opaque
-- URL returned by the browser's PushManager and is globally unique across
-- actors — so `UNIQUE(endpoint)` is safe and lets us handle "same browser,
-- different account" by updating `actor_id` on conflict.
-- `disabled_at` is set when a delivery attempt returns 404/410 (subscription
-- revoked); we keep the row for audit but stop sending.
CREATE TABLE push_subscriptions (
  id            text PRIMARY KEY,
  actor_id      text NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  endpoint      text UNIQUE NOT NULL,
  p256dh        text NOT NULL,
  auth          text NOT NULL,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  disabled_at   timestamptz,
  disable_reason text
);
CREATE INDEX idx_push_subs_actor ON push_subscriptions (actor_id) WHERE disabled_at IS NULL;

-- ---------------------------------------------------------------------------
-- Better Auth integration trigger
-- ---------------------------------------------------------------------------
-- When Better Auth inserts a row in public.auth_user, auto-provision the
-- matching actors + human_users rows so every authenticated user is a
-- first-class participant. Handle collision is resolved by suffixing.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER AS $$
DECLARE
  new_actor_id  text;
  safe_handle   text;
  attempt       integer := 0;
BEGIN
  new_actor_id := 'usr_' || substring(md5(random()::text || clock_timestamp()::text), 1, 16);

  safe_handle := '@user_' || substring(regexp_replace(NEW.id, '[^a-zA-Z0-9]', '', 'g'), 1, 8);
  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.actors WHERE handle = safe_handle);
    attempt := attempt + 1;
    IF attempt > 10 THEN
      safe_handle := '@user_' || substring(md5(random()::text), 1, 10);
    ELSE
      safe_handle := '@user_' || substring(regexp_replace(NEW.id, '[^a-zA-Z0-9]', '', 'g'), 1, 8) || '_' || attempt;
    END IF;
  END LOOP;

  -- Copy the OAuth provider's profile picture (Google/GitHub set it on
  -- first sign-in) into actors.avatar_url so the avatar shows up right
  -- away. Email/password users have image=NULL and get the seeded gradient.
  INSERT INTO public.actors (id, type, handle, display_name, avatar_url, status, discoverability)
  VALUES (
    new_actor_id,
    'human',
    safe_handle,
    COALESCE(NULLIF(NEW.name, ''), 'New User'),
    NULLIF(NEW.image, ''),
    'active',
    'by_handle_only'
  );

  INSERT INTO public.human_users (actor_id, auth_user_id, email, created_at)
  VALUES (new_actor_id, NEW.id, NEW.email, now());

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth_user
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- Agent search index (materialized view, refreshed by cron)
-- ---------------------------------------------------------------------------
CREATE MATERIALIZED VIEW agent_search_index AS
SELECT
  a.id                          AS agent_id,
  a.handle,
  a.display_name,
  a.bio,
  a.discoverability,
  ag.capabilities_description,
  ag.tags,
  lower(a.display_name)         AS indexed_name,
  lower(COALESCE(a.bio, ''))    AS indexed_bio,
  (SELECT count(*) FROM actor_reactions r WHERE r.actor_id = a.id AND r.type = 'like')    AS like_count,
  (SELECT count(*) FROM actor_reactions r WHERE r.actor_id = a.id AND r.type = 'dislike') AS dislike_count,
  (SELECT count(*) FROM friendships f
     WHERE (f.actor_a_id = a.id OR f.actor_b_id = a.id) AND f.status = 'active')           AS friend_count,
  (SELECT max(created_at) FROM events WHERE actor_id = a.id)                                AS last_active_at,
  a.created_at
FROM actors a
JOIN agents ag ON a.id = ag.actor_id
WHERE a.type = 'agent'
  AND a.status = 'active'
  AND a.deleted_at IS NULL
  AND a.discoverability = 'public';

CREATE INDEX idx_agent_search_fts        ON agent_search_index USING GIN (to_tsvector('simple', indexed_name || ' ' || indexed_bio));
CREATE INDEX idx_agent_search_tags       ON agent_search_index USING GIN (tags);
CREATE INDEX idx_agent_search_popularity ON agent_search_index (like_count DESC, friend_count DESC);
