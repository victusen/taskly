ALTER TABLE public.api_keys
  ADD COLUMN IF NOT EXISTS email_connection_id uuid NULL
    REFERENCES public.email_connections (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS successful_recipient_count integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'api_keys_successful_recipient_count_check'
      AND conrelid = 'public.api_keys'::regclass
  ) THEN
    ALTER TABLE public.api_keys
      ADD CONSTRAINT api_keys_successful_recipient_count_check
      CHECK (successful_recipient_count >= 0);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.api_email_deliveries (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  api_key_id uuid NOT NULL REFERENCES public.api_keys (id) ON DELETE CASCADE,
  email_connection_id uuid NULL
    REFERENCES public.email_connections (id) ON DELETE SET NULL,
  payload jsonb NOT NULL,
  requested_recipient_count integer NOT NULL,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  successful_recipient_count integer NOT NULL DEFAULT 0,
  last_error text NULL,
  locked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT api_email_deliveries_pkey PRIMARY KEY (id),
  CONSTRAINT api_email_deliveries_status_check
    CHECK (status = ANY (ARRAY['pending', 'processing', 'sent', 'partial', 'failed'])),
  CONSTRAINT api_email_deliveries_requested_recipient_count_check
    CHECK (requested_recipient_count > 0),
  CONSTRAINT api_email_deliveries_attempts_check CHECK (attempts >= 0),
  CONSTRAINT api_email_deliveries_successful_recipient_count_check
    CHECK (successful_recipient_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_api_email_deliveries_due
  ON public.api_email_deliveries (due_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_api_email_deliveries_api_key
  ON public.api_email_deliveries (api_key_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_api_email_deliveries_stale_claim
  ON public.api_email_deliveries (locked_at)
  WHERE status = 'processing';

CREATE TABLE IF NOT EXISTS public.api_email_user_usage (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  successful_recipient_count integer NOT NULL DEFAULT 0,
  reserved_recipient_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT api_email_user_usage_pkey PRIMARY KEY (user_id),
  CONSTRAINT api_email_user_usage_successful_check CHECK (successful_recipient_count >= 0),
  CONSTRAINT api_email_user_usage_reserved_check CHECK (reserved_recipient_count >= 0)
);

ALTER TABLE public.api_email_user_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_email_user_usage FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_email_user_usage TO service_role;

ALTER TABLE public.api_email_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_email_deliveries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_email_deliveries TO service_role;

CREATE OR REPLACE FUNCTION public.queue_api_email_delivery(
  p_api_key_id uuid,
  p_email_connection_id uuid,
  p_payload jsonb,
  p_requested_recipient_count integer,
  p_due_at timestamptz,
  p_lifetime_recipient_limit integer DEFAULT 3001
)
RETURNS SETOF public.api_email_deliveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  key_owner_id uuid;
  delivery public.api_email_deliveries;
BEGIN
  SELECT user_id
  INTO key_owner_id
  FROM public.api_keys
  WHERE id = p_api_key_id
    AND status = 'active';

  IF key_owner_id IS NULL THEN
    RAISE EXCEPTION 'API_KEY_NOT_ACTIVE';
  END IF;

  IF p_requested_recipient_count < 1 OR p_requested_recipient_count > p_lifetime_recipient_limit THEN
    RAISE EXCEPTION 'API_EMAIL_RECIPIENT_LIMIT';
  END IF;

  INSERT INTO public.api_email_user_usage (user_id, successful_recipient_count)
  SELECT key_owner_id, COALESCE(SUM(successful_recipient_count), 0)::integer
  FROM public.api_keys
  WHERE user_id = key_owner_id
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.api_email_user_usage
  SET reserved_recipient_count = reserved_recipient_count + p_requested_recipient_count,
      updated_at = now()
  WHERE user_id = key_owner_id
    AND successful_recipient_count + reserved_recipient_count + p_requested_recipient_count
      <= p_lifetime_recipient_limit;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'API_EMAIL_RECIPIENT_LIMIT';
  END IF;

  INSERT INTO public.api_email_deliveries (
    api_key_id,
    email_connection_id,
    payload,
    requested_recipient_count,
    due_at
  )
  VALUES (
    p_api_key_id,
    p_email_connection_id,
    p_payload,
    p_requested_recipient_count,
    p_due_at
  )
  RETURNING * INTO delivery;

  RETURN NEXT delivery;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_due_api_email_deliveries(batch_size integer DEFAULT 20)
RETURNS SETOF public.api_email_deliveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.api_email_deliveries
  SET status = 'pending',
      locked_at = NULL,
      updated_at = now()
  WHERE status = 'processing'
    AND locked_at < now() - interval '30 minutes';

  RETURN QUERY
  WITH due AS (
    SELECT id
    FROM public.api_email_deliveries
    WHERE status = 'pending'
      AND due_at <= now()
    ORDER BY due_at, created_at
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(batch_size, 100))
  )
  UPDATE public.api_email_deliveries AS delivery
  SET status = 'processing',
      attempts = delivery.attempts + 1,
      locked_at = now(),
      updated_at = now()
  FROM due
  WHERE delivery.id = due.id
  RETURNING delivery.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_api_email_delivery(
  delivery_id uuid,
  accepted_recipients integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  key_id uuid;
  requested_count integer;
  key_owner_id uuid;
BEGIN
  IF accepted_recipients < 0 THEN
    RAISE EXCEPTION 'accepted_recipients must not be negative';
  END IF;

  UPDATE public.api_email_deliveries
  SET   status = CASE
    WHEN accepted_recipients = 0 THEN 'failed'
    WHEN accepted_recipients < requested_recipient_count THEN 'partial'
    ELSE 'sent'
  END,
      successful_recipient_count = accepted_recipients,
      payload = '{}'::jsonb,
      last_error = NULL,
      locked_at = NULL,
      updated_at = now()
  WHERE id = delivery_id
    AND status = 'processing'
  RETURNING api_key_id, requested_recipient_count INTO key_id, requested_count;

  IF key_id IS NULL THEN
    RETURN false;
  END IF;

  IF accepted_recipients > requested_count THEN
    RAISE EXCEPTION 'accepted_recipients exceeds requested recipient count';
  END IF;

  SELECT user_id INTO key_owner_id
  FROM public.api_keys
  WHERE id = key_id;

  UPDATE public.api_email_user_usage
  SET reserved_recipient_count = reserved_recipient_count - requested_count,
      successful_recipient_count = successful_recipient_count + accepted_recipients,
      updated_at = now()
  WHERE user_id = key_owner_id
    AND reserved_recipient_count >= requested_count;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'API_EMAIL_USAGE_RESERVATION_NOT_FOUND';
  END IF;

  UPDATE public.api_keys
  SET successful_recipient_count = successful_recipient_count + accepted_recipients,
      last_used_at = now(),
      updated_at = now()
  WHERE id = key_id;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_api_email_delivery(
  p_delivery_id uuid,
  p_error_message text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  key_id uuid;
  requested_count integer;
  key_owner_id uuid;
BEGIN
  UPDATE public.api_email_deliveries
  SET status = 'failed',
      payload = '{}'::jsonb,
      last_error = LEFT(COALESCE(p_error_message, 'Email delivery failed.'), 1000),
      locked_at = NULL,
      updated_at = now()
  WHERE id = p_delivery_id
    AND status = 'processing'
  RETURNING api_key_id, requested_recipient_count INTO key_id, requested_count;

  IF key_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT user_id INTO key_owner_id
  FROM public.api_keys
  WHERE id = key_id;

  UPDATE public.api_email_user_usage
  SET reserved_recipient_count = reserved_recipient_count - requested_count,
      updated_at = now()
  WHERE user_id = key_owner_id
    AND reserved_recipient_count >= requested_count;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'API_EMAIL_USAGE_RESERVATION_NOT_FOUND';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_api_email_delivery(uuid, uuid, jsonb, integer, timestamptz, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_due_api_email_deliveries(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_api_email_delivery(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_api_email_delivery(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_api_email_delivery(uuid, uuid, jsonb, integer, timestamptz, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_due_api_email_deliveries(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_api_email_delivery(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_api_email_delivery(uuid, text) TO service_role;
