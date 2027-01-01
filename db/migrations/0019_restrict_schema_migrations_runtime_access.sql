-- Migration history is owned by deployment tooling and is never accessed by request handlers.
REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM app_preview_runtime;
