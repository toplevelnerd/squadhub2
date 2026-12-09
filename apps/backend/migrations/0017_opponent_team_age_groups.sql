-- Existing opponent teams keep their names and have no inferred age classification.
ALTER TABLE opponent_teams ADD COLUMN sport_type_id uuid, ADD COLUMN age_group_id uuid;
UPDATE opponent_teams t SET sport_type_id = c.sport_type_id FROM clubs c WHERE c.id=t.owner_club_id;
ALTER TABLE opponent_teams
  ALTER COLUMN sport_type_id SET NOT NULL,
  ADD CONSTRAINT opponent_team_owner_sport FOREIGN KEY (owner_club_id, sport_type_id)
    REFERENCES clubs(id, sport_type_id),
  ADD CONSTRAINT opponent_team_age_sport FOREIGN KEY (age_group_id, sport_type_id)
    REFERENCES age_groups(id, sport_type_id);
CREATE INDEX opponent_team_age_group_idx ON opponent_teams(age_group_id);

-- Keep old insert clients compatible; sport belongs to the owning tenant.
CREATE FUNCTION derive_opponent_team_sport() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT sport_type_id INTO NEW.sport_type_id FROM clubs WHERE id=NEW.owner_club_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER opponent_team_sport BEFORE INSERT OR UPDATE OF owner_club_id, sport_type_id
  ON opponent_teams FOR EACH ROW EXECUTE FUNCTION derive_opponent_team_sport();
