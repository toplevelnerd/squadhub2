ALTER TABLE clubs
  ADD COLUMN slug text NOT NULL DEFAULT ('club-' || gen_random_uuid()::text),
  ADD COLUMN is_published boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT clubs_slug_key UNIQUE (slug),
  ADD CONSTRAINT clubs_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
