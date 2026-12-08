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
