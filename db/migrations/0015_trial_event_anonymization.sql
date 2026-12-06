-- 0015: permit only FK-driven actor anonymization in the immutable trial event ledger.
CREATE OR REPLACE FUNCTION prevent_trial_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.actor_user_id IS NOT NULL
     AND NEW.actor_user_id IS NULL
     AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'trial_events is append-only; insert a corrective event instead';
END;
$$;
