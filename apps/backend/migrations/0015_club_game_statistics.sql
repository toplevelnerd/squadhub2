CREATE TABLE club_stat_metrics (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  scope text NOT NULL CHECK (scope IN ('player', 'team')),
  unit text NOT NULL CHECK (unit IN ('count', 'minutes', 'percent', 'number')),
  enabled boolean NOT NULL,
  PRIMARY KEY (club_id, code)
);

CREATE TABLE game_stat_values (
  game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  club_id uuid NOT NULL,
  player_id uuid REFERENCES players(id) ON DELETE RESTRICT,
  metric_code text NOT NULL,
  value numeric(12, 3) NOT NULL CHECK (value >= 0),
  FOREIGN KEY (club_id, metric_code) REFERENCES club_stat_metrics(club_id, code) ON DELETE RESTRICT,
  UNIQUE NULLS NOT DISTINCT (game_id, team_id, player_id, metric_code)
);
CREATE INDEX game_stat_values_club_game_idx ON game_stat_values (club_id, game_id, team_id);

CREATE FUNCTION check_game_stat_subject() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  metric_scope text;
  metric_unit text;
  metric_enabled boolean;
BEGIN
  SELECT scope, unit, enabled INTO metric_scope, metric_unit, metric_enabled
    FROM club_stat_metrics WHERE club_id=NEW.club_id AND code=NEW.metric_code FOR SHARE;
  IF metric_scope IS NULL OR NOT metric_enabled
     OR ((NEW.player_id IS NOT NULL) <> (metric_scope = 'player'))
     OR (metric_unit = 'count' AND trunc(NEW.value) <> NEW.value)
     OR (metric_unit = 'percent' AND NEW.value > 100) THEN
    RAISE EXCEPTION 'game statistic does not match an enabled metric' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM games g JOIN teams t ON t.id=NEW.team_id AND t.club_id=NEW.club_id
    WHERE g.id=NEW.game_id AND t.id IN (g.home_team_id,g.away_team_id)
  ) THEN
    RAISE EXCEPTION 'statistic team must be a real participant of the owning club' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER game_stat_subject_guard
  BEFORE INSERT OR UPDATE ON game_stat_values
  FOR EACH ROW EXECUTE FUNCTION check_game_stat_subject();

CREATE FUNCTION keep_game_stat_participants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM game_stat_values WHERE game_id=OLD.id AND
      ((team_id IS DISTINCT FROM NEW.home_team_id AND team_id IS DISTINCT FROM NEW.away_team_id)
        OR (SELECT season_id FROM competition_seasons WHERE id=NEW.competition_season_id)
           IS DISTINCT FROM (SELECT season_id FROM competition_seasons WHERE id=OLD.competition_season_id))
  ) THEN
    RAISE EXCEPTION 'remove recorded statistics before changing their participant or season' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER keep_game_stat_participants_guard
  BEFORE UPDATE OF home_team_id, away_team_id, competition_season_id ON games
  FOR EACH ROW EXECUTE FUNCTION keep_game_stat_participants();
