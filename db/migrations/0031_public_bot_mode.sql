-- Persist whether a linked account is using the shared bot as a visitor or manager.
ALTER TABLE public.public_bot_sessions
  ADD COLUMN IF NOT EXISTS bot_mode text NOT NULL DEFAULT 'public';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.public_bot_sessions'::regclass
      AND conname='public_bot_sessions_bot_mode_check'
  ) THEN
    ALTER TABLE public.public_bot_sessions
      ADD CONSTRAINT public_bot_sessions_bot_mode_check
      CHECK (bot_mode IN ('public','management'));
  END IF;
END $$;
