ALTER TABLE public.api_keys
  ADD COLUMN IF NOT EXISTS send_delay_seconds integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'api_keys_send_delay_seconds_check'
      AND conrelid = 'public.api_keys'::regclass
  ) THEN
    ALTER TABLE public.api_keys
      ADD CONSTRAINT api_keys_send_delay_seconds_check
      CHECK (send_delay_seconds BETWEEN 0 AND 15984000) NOT VALID;
  END IF;
END;
$$;

ALTER TABLE public.api_keys
  VALIDATE CONSTRAINT api_keys_send_delay_seconds_check;
