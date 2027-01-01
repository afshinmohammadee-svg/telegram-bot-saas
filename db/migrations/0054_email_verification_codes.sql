-- Email verification codes (6-digit OTP) for panel accounts.
--
-- Until now public."user".email_verified existed (Better Auth) but nothing
-- ever verified it: requireEmailVerification was off and no code was sent.
-- This migration adds the code store plus the only two ways to touch it.
--
-- Access model (same as 0049/0051/0053): RLS is enabled with NO policies and
-- the runtime role gets no table privileges at all, so app_preview_runtime
-- cannot read code hashes directly. All access goes through the SECURITY
-- DEFINER functions below, which enforce cooldown/expiry/attempt limits in
-- the database so no worker bug can bypass them.
--
-- Only SHA-256 hashes are stored (hashEmailCode in worker/email-otp.ts:
-- hex SHA-256 of `${pepper}:${code}`); the plaintext code exists only in the
-- email. consumed_at doubles as the invalidation marker: issuing a new code
-- stamps every previous unconsumed row, so at most one code is ever live.
--
-- Grandfathering: every account that exists when this migration runs is
-- marked verified, so current users are not locked out of their panels.
-- Only signups after this migration start unverified. Do NOT re-run the
-- grandfather UPDATE by hand after launch: it would also verify accounts
-- that signed up (unverified) in the meantime.

CREATE TABLE IF NOT EXISTS public.email_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (btrim(email) <> ''),
  code_hash text NOT NULL CHECK (btrim(code_hash) <> ''),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at timestamptz,
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Latest-code lookups and the live-code scan in both functions.
CREATE INDEX IF NOT EXISTS email_verification_codes_user_created_idx
  ON public.email_verification_codes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS email_verification_codes_user_live_idx
  ON public.email_verification_codes (user_id)
  WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS email_verification_codes_email_idx
  ON public.email_verification_codes (lower(email));

ALTER TABLE public.email_verification_codes ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: nobody reaches this table except the SECURITY
-- DEFINER functions below (their owner bypasses RLS; FORCE is not set).
REVOKE ALL ON TABLE public.email_verification_codes FROM PUBLIC, app_preview_runtime;

-- Existing accounts predate email verification; do not lock them out.
UPDATE public."user"
SET email_verified = true, updated_at = now()
WHERE email_verified IS NOT TRUE;

-- Issue a code for a user. Returns exactly one row:
--   ('issued', 0)            new code stored, previous live codes invalidated
--   ('cooldown', seconds)    last send < 60s ago; nothing was stored, the
--                            previously issued code (if any) stays valid and
--                            the caller must NOT email the new code
--   ('user_not_found', 0)    no such user
--   ('email_mismatch', 0)    p_email is not the account's email
--   ('invalid_input', 0)     empty user id / email / hash
-- The caller generates the code, hashes it, calls this, and only emails the
-- code when status = 'issued'.
CREATE OR REPLACE FUNCTION public.app_email_code_issue(
  p_user_id text,
  p_email text,
  p_code_hash text
)
RETURNS TABLE(status text, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  account_email text;
  last_sent timestamptz;
  wait_seconds integer;
BEGIN
  IF btrim(coalesce(p_user_id, '')) = ''
     OR btrim(coalesce(p_email, '')) = ''
     OR btrim(coalesce(p_code_hash, '')) = '' THEN
    status := 'invalid_input'; retry_after_seconds := 0; RETURN NEXT; RETURN;
  END IF;

  -- Serialize issue/verify per user so cooldown and attempt counting cannot
  -- race (same lock key in app_email_code_verify).
  PERFORM pg_advisory_xact_lock(hashtext('email_code:' || p_user_id));

  SELECT u.email INTO account_email FROM public."user" u WHERE u.id = p_user_id;
  IF NOT FOUND THEN
    status := 'user_not_found'; retry_after_seconds := 0; RETURN NEXT; RETURN;
  END IF;
  IF lower(account_email) <> lower(btrim(p_email)) THEN
    status := 'email_mismatch'; retry_after_seconds := 0; RETURN NEXT; RETURN;
  END IF;

  SELECT max(c.last_sent_at) INTO last_sent
  FROM public.email_verification_codes c
  WHERE c.user_id = p_user_id;
  IF last_sent IS NOT NULL AND last_sent > now() - interval '60 seconds' THEN
    wait_seconds := ceil(60 - extract(epoch FROM (now() - last_sent)))::integer;
    status := 'cooldown';
    retry_after_seconds := greatest(wait_seconds, 1);
    RETURN NEXT; RETURN;
  END IF;

  -- Invalidate every previous live code; only the new one can verify.
  UPDATE public.email_verification_codes c
  SET consumed_at = now()
  WHERE c.user_id = p_user_id AND c.consumed_at IS NULL;

  INSERT INTO public.email_verification_codes (user_id, email, code_hash, expires_at, last_sent_at)
  VALUES (p_user_id, lower(btrim(p_email)), p_code_hash, now() + interval '10 minutes', now());

  -- Opportunistic cleanup so the table stays small.
  DELETE FROM public.email_verification_codes c
  WHERE c.user_id = p_user_id AND c.created_at < now() - interval '7 days';

  status := 'issued'; retry_after_seconds := 0; RETURN NEXT; RETURN;
END;
$$;
REVOKE ALL ON FUNCTION public.app_email_code_issue(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_email_code_issue(text, text, text) TO app_preview_runtime;

-- Verify a submitted code hash for a user. Returns one of:
--   'ok'                code matched; it is consumed and
--                       public."user".email_verified is set true
--   'expired'           live code exists but its 10 minutes are over
--   'invalid'           wrong code (attempts incremented), empty input, or
--                       the account email changed since the code was issued
--   'too_many_attempts' 5 wrong guesses reached; even the correct code is
--                       now rejected until a new code is issued
--   'none'              no live code for this user (never issued, already
--                       consumed, or invalidated by a newer code)
-- The 5th wrong guess already returns 'too_many_attempts' so the UI can say
-- "request a new code" immediately instead of after one more try.
CREATE OR REPLACE FUNCTION public.app_email_code_verify(
  p_user_id text,
  p_code_hash text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  target public.email_verification_codes%ROWTYPE;
  account_email text;
BEGIN
  IF btrim(coalesce(p_user_id, '')) = '' OR btrim(coalesce(p_code_hash, '')) = '' THEN
    RETURN 'invalid';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('email_code:' || p_user_id));

  SELECT c.* INTO target
  FROM public.email_verification_codes c
  WHERE c.user_id = p_user_id AND c.consumed_at IS NULL
  ORDER BY c.created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'none';
  END IF;

  IF target.attempts >= 5 THEN
    RETURN 'too_many_attempts';
  END IF;
  IF target.expires_at <= now() THEN
    RETURN 'expired';
  END IF;

  SELECT u.email INTO account_email FROM public."user" u WHERE u.id = p_user_id;
  IF NOT FOUND OR lower(account_email) <> lower(target.email) THEN
    -- Account gone or its email changed after issue: this code must not
    -- verify a different address than the one it was sent to.
    UPDATE public.email_verification_codes c
    SET consumed_at = now()
    WHERE c.id = target.id;
    RETURN 'invalid';
  END IF;

  -- Plain equality on the stored hash is safe here: the hash is SHA-256 of
  -- pepper+code, so comparing hashes leaks nothing about the code itself.
  IF target.code_hash <> p_code_hash THEN
    UPDATE public.email_verification_codes c
    SET attempts = c.attempts + 1
    WHERE c.id = target.id
    RETURNING c.attempts INTO target.attempts;
    IF target.attempts >= 5 THEN
      RETURN 'too_many_attempts';
    END IF;
    RETURN 'invalid';
  END IF;

  UPDATE public.email_verification_codes c
  SET consumed_at = now()
  WHERE c.user_id = p_user_id AND c.consumed_at IS NULL;

  UPDATE public."user" u
  SET email_verified = true, updated_at = now()
  WHERE u.id = p_user_id;

  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.app_email_code_verify(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_email_code_verify(text, text) TO app_preview_runtime;

-- Pre-session lookup for verify/resend by email (user table is RLS-locked).
-- Returns a row only for an existing, still-unverified account; callers must
-- answer generically so this cannot be used to enumerate accounts.
CREATE OR REPLACE FUNCTION public.app_email_code_user(p_email text)
RETURNS TABLE(user_id text, email text, name text)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.email, u.name FROM public."user" u
  WHERE lower(u.email) = lower(btrim(p_email)) AND u.email_verified IS NOT TRUE
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.app_email_code_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_email_code_user(text) TO app_preview_runtime;
