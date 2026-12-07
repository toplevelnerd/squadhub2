-- Opponents are local reference data, never clubs/tenants.
CREATE TABLE opponent_clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (owner_club_id, id)
);
CREATE UNIQUE INDEX opponent_club_name_idx ON opponent_clubs (owner_club_id, lower(name)) WHERE is_active;

CREATE TABLE opponent_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_club_id uuid NOT NULL,
  opponent_club_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  is_active boolean NOT NULL DEFAULT true,
  FOREIGN KEY (owner_club_id, opponent_club_id) REFERENCES opponent_clubs(owner_club_id, id),
  UNIQUE (owner_club_id, id)
);
CREATE INDEX opponent_teams_by_club_idx ON opponent_teams (owner_club_id, opponent_club_id);
CREATE UNIQUE INDEX opponent_team_name_idx ON opponent_teams (opponent_club_id, lower(name)) WHERE is_active;

ALTER TABLE games
  ALTER COLUMN home_team_id DROP NOT NULL,
  ALTER COLUMN away_team_id DROP NOT NULL,
  ADD COLUMN home_opponent_team_id uuid,
  ADD COLUMN away_opponent_team_id uuid,
  ADD COLUMN home_opponent_label text,
  ADD COLUMN away_opponent_label text,
  ADD CONSTRAINT game_one_participant_per_side CHECK (
    num_nonnulls(home_team_id, home_opponent_team_id) = 1
    AND num_nonnulls(away_team_id, away_opponent_team_id) = 1
    AND num_nonnulls(home_opponent_team_id, away_opponent_team_id) <= 1
  ),
  ADD CONSTRAINT game_home_opponent_owner FOREIGN KEY (organizer_club_id, home_opponent_team_id)
    REFERENCES opponent_teams(owner_club_id, id),
  ADD CONSTRAINT game_away_opponent_owner FOREIGN KEY (organizer_club_id, away_opponent_team_id)
    REFERENCES opponent_teams(owner_club_id, id);
CREATE INDEX game_home_opponent_idx ON games (organizer_club_id, home_opponent_team_id) WHERE home_opponent_team_id IS NOT NULL;
CREATE INDEX game_away_opponent_idx ON games (organizer_club_id, away_opponent_team_id) WHERE away_opponent_team_id IS NOT NULL;

CREATE OR REPLACE FUNCTION guard_game_organizer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM teams t
    WHERE t.id = coalesce(NEW.home_team_id, NEW.away_team_id) AND t.club_id = NEW.organizer_club_id
  ) THEN
    RAISE EXCEPTION 'organizer must own the home team or be the real club in an opponent fixture' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER game_organizer ON games;
CREATE TRIGGER game_organizer BEFORE INSERT OR UPDATE OF home_team_id, away_team_id, organizer_club_id
  ON games FOR EACH ROW EXECUTE FUNCTION guard_game_organizer();

-- Keep historical fixture labels when a master-data entry is renamed or archived.
CREATE FUNCTION snapshot_game_opponent_labels() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.home_opponent_team_id IS NULL THEN
    NEW.home_opponent_label := NULL;
  ELSIF TG_OP = 'INSERT' OR NEW.home_opponent_team_id IS DISTINCT FROM OLD.home_opponent_team_id THEN
    SELECT concat_ws(' ', c.name, t.name) INTO NEW.home_opponent_label FROM opponent_teams t
      JOIN opponent_clubs c ON c.id=t.opponent_club_id AND c.owner_club_id=t.owner_club_id
      WHERE t.id=NEW.home_opponent_team_id AND t.owner_club_id=NEW.organizer_club_id;
  ELSE
    NEW.home_opponent_label := OLD.home_opponent_label;
  END IF;
  IF NEW.away_opponent_team_id IS NULL THEN
    NEW.away_opponent_label := NULL;
  ELSIF TG_OP = 'INSERT' OR NEW.away_opponent_team_id IS DISTINCT FROM OLD.away_opponent_team_id THEN
    SELECT concat_ws(' ', c.name, t.name) INTO NEW.away_opponent_label FROM opponent_teams t
      JOIN opponent_clubs c ON c.id=t.opponent_club_id AND c.owner_club_id=t.owner_club_id
      WHERE t.id=NEW.away_opponent_team_id AND t.owner_club_id=NEW.organizer_club_id;
  ELSE
    NEW.away_opponent_label := OLD.away_opponent_label;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER game_snapshot_opponents BEFORE INSERT OR UPDATE ON games
  FOR EACH ROW EXECUTE FUNCTION snapshot_game_opponent_labels();
