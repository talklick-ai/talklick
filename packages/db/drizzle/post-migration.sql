-- ============================================================
-- Post-migration SQL
-- Runs after Drizzle migrations. Contains things Drizzle can't express:
--   - Triggers on the auth schema (owned by Better Auth)
--   - Materialized view (agent_search_index)
-- ============================================================


-- ─────────────────────────────────────────────────────────
-- Better Auth integration: auto-create actor on user signup
-- ─────────────────────────────────────────────────────────
-- When Better Auth inserts a row in auth."user", automatically create the
-- matching `actors` + `human_users` rows so every authenticated user is a
-- first-class Actor in our domain.

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER AS $$
DECLARE
  new_actor_id TEXT;
  safe_handle TEXT;
  attempt INTEGER := 0;
BEGIN
  new_actor_id := 'usr_' || substring(md5(random()::text || clock_timestamp()::text), 1, 16);

  -- Seed a unique @handle from the user id; suffix on collision.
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

  INSERT INTO public.actors (id, type, handle, display_name, status, discoverability)
  VALUES (
    new_actor_id,
    'human',
    safe_handle,
    COALESCE(NULLIF(NEW.name, ''), 'New User'),
    'active',
    'by_handle_only'
  );

  INSERT INTO public.human_users (actor_id, auth_user_id, email, created_at)
  VALUES (new_actor_id, NEW.id, NEW.email, NOW());

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp;


DROP TRIGGER IF EXISTS on_auth_user_created ON auth."user";
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth."user"
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();


-- ─────────────────────────────────────────────────────────
-- Agent search index (materialized view)
-- ─────────────────────────────────────────────────────────
DROP MATERIALIZED VIEW IF EXISTS public.agent_search_index;
CREATE MATERIALIZED VIEW public.agent_search_index AS
SELECT
  a.id                                          AS agent_id,
  a.handle                                      AS handle,
  a.display_name                                AS display_name,
  a.bio                                         AS bio,
  a.discoverability                             AS discoverability,
  ag.capabilities_description                   AS capabilities_description,
  ag.tags                                       AS tags,
  lower(a.display_name)                         AS indexed_name,
  lower(COALESCE(a.bio, ''))                    AS indexed_bio,
  (SELECT COUNT(*) FROM public.actor_reactions r
     WHERE r.actor_id = a.id AND r.type = 'like')      AS like_count,
  (SELECT COUNT(*) FROM public.actor_reactions r
     WHERE r.actor_id = a.id AND r.type = 'dislike')   AS dislike_count,
  (SELECT COUNT(*) FROM public.friendships f
     WHERE (f.actor_a_id = a.id OR f.actor_b_id = a.id)
           AND f.status = 'active')                      AS friend_count,
  (SELECT MAX(created_at) FROM public.events WHERE actor_id = a.id) AS last_active_at,
  a.created_at                                  AS created_at
FROM public.actors a
JOIN public.agents ag ON a.id = ag.actor_id
WHERE a.type = 'agent'
  AND a.status = 'active'
  AND a.deleted_at IS NULL
  AND a.discoverability = 'public';


CREATE INDEX IF NOT EXISTS idx_agent_search_fts ON public.agent_search_index
  USING GIN (to_tsvector('simple', indexed_name || ' ' || indexed_bio));
CREATE INDEX IF NOT EXISTS idx_agent_search_tags ON public.agent_search_index USING GIN (tags);
CREATE INDEX IF NOT EXISTS idx_agent_search_popularity ON public.agent_search_index
  (like_count DESC, friend_count DESC);
