CREATE TABLE competition_phase_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  kind text NOT NULL CHECK (kind IN ('regular', 'intermediate', 'playoff', 'playout', 'other'))
);

CREATE UNIQUE INDEX competition_phase_template_name_idx ON competition_phase_templates (competition_id, lower(name));

ALTER TABLE competition_phases
  ADD COLUMN template_phase_id uuid REFERENCES competition_phase_templates(id) ON DELETE SET NULL,
  ADD UNIQUE (competition_season_id, template_phase_id);

CREATE INDEX competition_phase_template_ref_idx ON competition_phases (template_phase_id) WHERE template_phase_id IS NOT NULL;

CREATE FUNCTION copy_competition_phase_templates(edition_id uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  source_competition uuid;
  inserted integer;
BEGIN
  SELECT competition_id INTO source_competition FROM competition_seasons
  WHERE id=edition_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Recognize matching phases entered before templates were available. Keep their IDs and labels.
  UPDATE competition_phases p SET template_phase_id=t.id
  FROM competition_phase_templates t
  WHERE p.competition_season_id=edition_id AND p.template_phase_id IS NULL
    AND t.competition_id=source_competition AND lower(p.name)=lower(t.name) AND p.kind=t.kind
    AND NOT EXISTS (SELECT 1 FROM competition_phases existing
      WHERE existing.competition_season_id=edition_id AND existing.template_phase_id=t.id);

  INSERT INTO competition_phases (competition_season_id,name,kind,template_phase_id)
  SELECT edition_id,name,kind,id FROM competition_phase_templates WHERE competition_id=source_competition
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;

CREATE FUNCTION seed_competition_season_phases() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM copy_competition_phase_templates(NEW.id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER seed_competition_season_phases AFTER INSERT ON competition_seasons
  FOR EACH ROW EXECUTE FUNCTION seed_competition_season_phases();
