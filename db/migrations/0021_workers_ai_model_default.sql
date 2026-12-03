-- 0021: select a currently available Workers AI text model for new and existing Preview settings.
BEGIN;
ALTER TABLE workspace_ai_settings ALTER COLUMN model SET DEFAULT '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
UPDATE workspace_ai_settings
SET model='@cf/meta/llama-3.3-70b-instruct-fp8-fast',updated_at=now()
WHERE provider='workers_ai' AND model='@cf/meta/llama-3.1-8b-instruct';
COMMIT;
