CREATE TABLE seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (btrim(label) <> ''),
  time_zone text NOT NULL,
  starts_on date NOT NULL,
  regular_starts_on date NOT NULL,
  regular_ends_before date NOT NULL,
  ends_before date NOT NULL,
  CHECK (
    isfinite(starts_on) AND isfinite(ends_before)
    AND starts_on <= regular_starts_on
    AND regular_starts_on < regular_ends_before
    AND regular_ends_before <= ends_before
  )
);

CREATE FUNCTION enforce_season_time_zone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.time_zone) THEN
    RAISE EXCEPTION 'season time_zone must be a named time zone'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER seasons_time_zone_guard
  BEFORE INSERT OR UPDATE OF time_zone ON seasons
  FOR EACH ROW EXECUTE FUNCTION enforce_season_time_zone();

-- The ordered boundaries on one row keep phases contiguous on every write.
-- An empty pre- or postseason has no corresponding phase.
CREATE VIEW season_phases AS
SELECT s.id AS season_id, p.phase, daterange(p.starts_on, p.ends_before, '[)') AS period
FROM seasons s
CROSS JOIN LATERAL (VALUES
  ('pre', s.starts_on, s.regular_starts_on),
  ('regular', s.regular_starts_on, s.regular_ends_before),
  ('post', s.regular_ends_before, s.ends_before)
) AS p(phase, starts_on, ends_before)
WHERE p.starts_on < p.ends_before;
