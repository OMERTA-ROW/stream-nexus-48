-- Neuro site kit: run once in this website's database.
-- Run once in the website's own database. Only its server can read this table.
CREATE TABLE IF NOT EXISTS public.neuro_site_key (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  key text NOT NULL,
  bag jsonb,
  bag_opened_at timestamptz,
  bag_tried_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.neuro_site_key ADD COLUMN IF NOT EXISTS bag jsonb;
ALTER TABLE public.neuro_site_key ADD COLUMN IF NOT EXISTS bag_opened_at timestamptz;
ALTER TABLE public.neuro_site_key ADD COLUMN IF NOT EXISTS bag_tried_at timestamptz;
ALTER TABLE public.neuro_site_key ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.neuro_site_key FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.neuro_site_key TO service_role;

-- API keys a website gives its own members. Run once in that website's database.
-- Only a fingerprint (SHA-256) is kept. Only the website's server can use any of this.
CREATE TABLE IF NOT EXISTS public.neuro_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  key_hash bytea NOT NULL UNIQUE CHECK (octet_length(key_hash) = 32),
  key_hint text NOT NULL CHECK (char_length(key_hint) = 4),
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  window_count integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS neuro_api_keys_user ON public.neuro_api_keys (user_id, created_at DESC);
ALTER TABLE public.neuro_api_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.neuro_api_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.neuro_api_keys TO service_role;

CREATE OR REPLACE FUNCTION public.neuro_api_create(p_user uuid, p_name text, p_scopes text[], p_days integer, p_hash text, p_hint text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  -- One at a time per member, so the limit can't be raced past.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('neuro_api_keys:' || p_user::text, 0));
  IF (SELECT count(*) FROM public.neuro_api_keys k WHERE k.user_id = p_user AND k.revoked_at IS NULL AND k.expires_at > now()) >= 10 THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.neuro_api_keys (user_id, name, key_hash, key_hint, scopes, expires_at)
  VALUES (p_user, p_name, decode(p_hash, 'hex'), p_hint, p_scopes, now() + make_interval(days => p_days)) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.neuro_api_list(p_user uuid)
RETURNS TABLE (id uuid, name text, key_hint text, scopes text[], created_at timestamptz, expires_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT k.id, k.name, k.key_hint, k.scopes, k.created_at, k.expires_at, k.last_used_at, k.revoked_at
  FROM public.neuro_api_keys k WHERE k.user_id = p_user
  -- Working keys come first, so one can always be found and turned off.
  ORDER BY (k.revoked_at IS NULL AND k.expires_at > now()) DESC, k.created_at DESC LIMIT 100
$$;

CREATE OR REPLACE FUNCTION public.neuro_api_revoke(p_user uuid, p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  UPDATE public.neuro_api_keys SET revoked_at = now() WHERE id = p_id AND user_id = p_user AND revoked_at IS NULL;
  RETURN FOUND;
END $$;

-- API credits. Each member has one allowance a month, shared by all their keys, so more keys never means more credits.
-- monthly_limit overrides the website's usual allowance for one member.
CREATE TABLE IF NOT EXISTS public.neuro_api_credits (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  month date NOT NULL,
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  monthly_limit integer CHECK (monthly_limit >= 0)
);
ALTER TABLE public.neuro_api_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.neuro_api_credits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.neuro_api_credits TO service_role;

CREATE OR REPLACE FUNCTION public.neuro_api_credit_status(p_user uuid, p_credits integer)
RETURNS TABLE (used integer, monthly_limit integer, renews_on date) LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE WHEN c.month = m.month THEN c.used ELSE 0 END, coalesce(c.monthly_limit, p_credits), (m.month + interval '1 month')::date
  FROM (SELECT date_trunc('month', now() AT TIME ZONE 'UTC')::date AS month) m LEFT JOIN public.neuro_api_credits c ON c.user_id = p_user
$$;

-- Checks a key, then charges the call. A refused call costs nothing. outcome: ok, scope, busy or credits.
CREATE OR REPLACE FUNCTION public.neuro_api_use(p_hash text, p_limit integer, p_scope text, p_cost integer, p_credits integer)
RETURNS TABLE (user_id uuid, outcome text, credits_left integer) LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  k public.neuro_api_keys;
  c public.neuro_api_credits;
  v_month date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
  v_left integer;
BEGIN
  IF p_cost < 0 THEN RAISE EXCEPTION 'A call cannot cost less than nothing'; END IF;
  SELECT * INTO k FROM public.neuro_api_keys m WHERE m.key_hash = decode(p_hash, 'hex') AND m.revoked_at IS NULL AND m.expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT p_scope = ANY (k.scopes) THEN RETURN QUERY SELECT k.user_id, 'scope', NULL::integer; RETURN; END IF;
  IF k.window_started_at <= now() - interval '1 minute' THEN k.window_started_at := now(); k.window_count := 0; END IF;
  IF k.window_count >= p_limit THEN RETURN QUERY SELECT k.user_id, 'busy', NULL::integer; RETURN; END IF;
  INSERT INTO public.neuro_api_credits AS n (user_id, month) VALUES (k.user_id, v_month) ON CONFLICT ON CONSTRAINT neuro_api_credits_pkey DO NOTHING;
  SELECT * INTO c FROM public.neuro_api_credits n WHERE n.user_id = k.user_id FOR UPDATE;
  IF c.month <> v_month THEN c.used := 0; END IF;
  v_left := coalesce(c.monthly_limit, p_credits) - c.used - p_cost;
  IF p_cost > 0 AND v_left < 0 THEN RETURN QUERY SELECT k.user_id, 'credits', greatest(v_left + p_cost, 0); RETURN; END IF;
  UPDATE public.neuro_api_credits n SET month = v_month, used = c.used + p_cost WHERE n.user_id = k.user_id;
  UPDATE public.neuro_api_keys m SET window_started_at = k.window_started_at, window_count = k.window_count + 1, last_used_at = now() WHERE m.id = k.id;
  RETURN QUERY SELECT k.user_id, 'ok', greatest(v_left, 0);
END $$;

REVOKE ALL ON FUNCTION public.neuro_api_create(uuid, text, text[], integer, text, text), public.neuro_api_list(uuid), public.neuro_api_revoke(uuid, uuid), public.neuro_api_use(text, integer, text, integer, integer), public.neuro_api_credit_status(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.neuro_api_create(uuid, text, text[], integer, text, text), public.neuro_api_list(uuid), public.neuro_api_revoke(uuid, uuid), public.neuro_api_use(text, integer, text, integer, integer), public.neuro_api_credit_status(uuid, integer) TO service_role;
