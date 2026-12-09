-- Official age classes belong to one federation. NULL preserves unassigned
-- legacy/general categories: migration must never guess a team's federation.
ALTER TABLE federations ADD CONSTRAINT federations_id_sport_unique UNIQUE (id, sport_type_id);
ALTER TABLE age_groups ADD COLUMN federation_id uuid;
ALTER TABLE age_groups ADD CONSTRAINT age_groups_federation_sport_fk
  FOREIGN KEY (federation_id, sport_type_id) REFERENCES federations(id, sport_type_id) ON DELETE RESTRICT;
ALTER TABLE age_groups DROP CONSTRAINT age_groups_sport_type_id_code_key;
CREATE UNIQUE INDEX age_groups_federation_code_unique ON age_groups(federation_id, code)
  WHERE federation_id IS NOT NULL;
CREATE UNIQUE INDEX age_groups_general_code_unique ON age_groups(sport_type_id, code)
  WHERE federation_id IS NULL;

-- A team derives exactly one federation from its single age_group_id.
-- Existing entries may remain unassigned; classified teams cannot mix federations.
CREATE FUNCTION guard_team_entry_federation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE team_federation uuid; competition_federation uuid;
BEGIN
  IF TG_TABLE_NAME = 'team_entries' THEN
    SELECT a.federation_id INTO team_federation FROM teams t
      JOIN age_groups a ON a.id=t.age_group_id WHERE t.id=NEW.team_id FOR SHARE OF t,a;
  ELSE
    SELECT a.federation_id INTO team_federation FROM opponent_teams t
      JOIN age_groups a ON a.id=t.age_group_id WHERE t.id=NEW.opponent_team_id FOR SHARE OF t,a;
  END IF;
  SELECT c.federation_id INTO competition_federation FROM competitions c
    JOIN competition_seasons cs ON cs.competition_id=c.id
    WHERE cs.id=NEW.competition_season_id FOR SHARE OF c;
  IF competition_federation IS NOT NULL AND team_federation IS DISTINCT FROM competition_federation THEN
    RAISE EXCEPTION 'Team and competition federation mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER team_entry_federation BEFORE INSERT OR UPDATE ON team_entries
  FOR EACH ROW EXECUTE FUNCTION guard_team_entry_federation();
CREATE TRIGGER opponent_entry_federation BEFORE INSERT OR UPDATE ON competition_opponent_entries
  FOR EACH ROW EXECUTE FUNCTION guard_team_entry_federation();

CREATE FUNCTION guard_team_federation_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous_federation uuid; next_federation uuid; conflicting boolean;
BEGIN
  IF NEW.age_group_id IS NOT DISTINCT FROM OLD.age_group_id THEN RETURN NEW; END IF;
  SELECT federation_id INTO previous_federation FROM age_groups WHERE id=OLD.age_group_id;
  SELECT federation_id INTO next_federation FROM age_groups WHERE id=NEW.age_group_id FOR SHARE;
  IF previous_federation IS NOT NULL AND next_federation IS DISTINCT FROM previous_federation THEN
    RAISE EXCEPTION 'A registered team cannot change federation; create a separate team' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME = 'teams' THEN
    SELECT EXISTS(SELECT 1 FROM team_entries e
      JOIN competition_seasons cs ON cs.id=e.competition_season_id
      JOIN competitions c ON c.id=cs.competition_id
      WHERE e.team_id=NEW.id AND c.federation_id IS NOT NULL
        AND c.federation_id <> next_federation) INTO conflicting;
  ELSE
    SELECT EXISTS(SELECT 1 FROM competition_opponent_entries e
      JOIN competition_seasons cs ON cs.id=e.competition_season_id
      JOIN competitions c ON c.id=cs.competition_id
      WHERE e.opponent_team_id=NEW.id AND c.federation_id IS NOT NULL
        AND c.federation_id <> next_federation) INTO conflicting;
  END IF;
  IF conflicting THEN RAISE EXCEPTION 'Existing entries conflict with team federation' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER team_federation_change BEFORE UPDATE OF age_group_id ON teams
  FOR EACH ROW EXECUTE FUNCTION guard_team_federation_change();
CREATE TRIGGER opponent_federation_change BEFORE UPDATE OF age_group_id ON opponent_teams
  FOR EACH ROW EXECUTE FUNCTION guard_team_federation_change();

CREATE FUNCTION guard_age_group_federation_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.federation_id IS DISTINCT FROM OLD.federation_id THEN
    RAISE EXCEPTION 'Age group ownership is immutable; create an official class in the federation' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER age_group_federation_owner BEFORE UPDATE OF federation_id ON age_groups
  FOR EACH ROW EXECUTE FUNCTION guard_age_group_federation_owner();

CREATE FUNCTION guard_official_age_rule_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT federation_id INTO owner_id FROM age_groups WHERE id=NEW.age_group_id;
  IF owner_id IS NOT NULL AND owner_id <> NEW.federation_id THEN
    RAISE EXCEPTION 'Age rule must belong to age group federation' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER official_age_rule_owner BEFORE INSERT OR UPDATE ON federation_age_group_rules
  FOR EACH ROW EXECUTE FUNCTION guard_official_age_rule_owner();

CREATE FUNCTION guard_competition_federation_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.federation_id IS DISTINCT FROM OLD.federation_id AND (
    EXISTS(SELECT 1 FROM competition_seasons cs JOIN team_entries e ON e.competition_season_id=cs.id
      WHERE cs.competition_id=NEW.id) OR
    EXISTS(SELECT 1 FROM competition_seasons cs JOIN competition_opponent_entries e ON e.competition_season_id=cs.id
      WHERE cs.competition_id=NEW.id)
  ) THEN
    RAISE EXCEPTION 'Competition federation cannot change after teams have entered' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER competition_federation_change BEFORE UPDATE OF federation_id ON competitions
  FOR EACH ROW EXECUTE FUNCTION guard_competition_federation_change();
