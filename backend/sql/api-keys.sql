CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  api_name text NOT NULL,
  public_key text NOT NULL,
  status text NOT NULL DEFAULT 'active'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NULL,
  CONSTRAINT api_keys_pkey PRIMARY KEY (id),
  CONSTRAINT api_keys_public_key_key UNIQUE (public_key),
  CONSTRAINT api_keys_api_name_check CHECK (length(trim(api_name)) > 0),
  CONSTRAINT api_keys_status_check CHECK (status = ANY (ARRAY['active'::text, 'revoked'::text]))
);

CREATE INDEX IF NOT EXISTS idx_api_keys_user_id
  ON public.api_keys USING btree (user_id);

CREATE TABLE IF NOT EXISTS public.api_key_secrets (
  api_key_id uuid NOT NULL REFERENCES public.api_keys (id) ON DELETE CASCADE,
  secret_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT api_key_secrets_pkey PRIMARY KEY (api_key_id)
);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_key_secrets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.api_keys FROM anon, authenticated;
REVOKE ALL ON public.api_key_secrets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_keys TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_key_secrets TO service_role;
