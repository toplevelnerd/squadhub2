ALTER TABLE federations ADD CONSTRAINT federations_id_sport_key UNIQUE (id, sport_type_id);
ALTER TABLE teams ADD CONSTRAINT teams_id_club_key UNIQUE (id, club_id);

CREATE TABLE competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  federation_id uuid NOT NULL,
  sport_type_id uuid NOT NULL,
  code text NOT NULL CHECK (btrim(code) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  kind text NOT NULL CHECK (kind IN ('league', 'cup')),
  FOREIGN KEY (federation_id, sport_type_id) REFERENCES federations (id, sport_type_id),
  UNIQUE (federation_id, code),
  UNIQUE (id, sport_type_id)
);

CREATE TABLE competition_seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL,
  season_id uuid NOT NULL REFERENCES seasons (id),
  sport_type_id uuid NOT NULL,
  FOREIGN KEY (competition_id, sport_type_id) REFERENCES competitions (id, sport_type_id),
  UNIQUE (competition_id, season_id),
  UNIQUE (id, season_id, sport_type_id)
);

-- A team has one roster context in a given season, shared by all its entries.
CREATE TABLE team_seasons (
  team_id uuid NOT NULL,
  season_id uuid NOT NULL REFERENCES seasons (id),
  club_id uuid NOT NULL,
  sport_type_id uuid NOT NULL,
  PRIMARY KEY (team_id, season_id),
  FOREIGN KEY (team_id, club_id) REFERENCES teams (id, club_id),
  FOREIGN KEY (club_id, sport_type_id) REFERENCES clubs (id, sport_type_id),
  UNIQUE (team_id, season_id, sport_type_id)
);

CREATE TABLE competition_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_season_id uuid NOT NULL,
  team_id uuid NOT NULL,
  season_id uuid NOT NULL,
  sport_type_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (competition_season_id, season_id, sport_type_id)
    REFERENCES competition_seasons (id, season_id, sport_type_id),
  FOREIGN KEY (team_id, season_id, sport_type_id)
    REFERENCES team_seasons (team_id, season_id, sport_type_id),
  UNIQUE (competition_season_id, team_id)
);

CREATE INDEX competition_seasons_season_idx ON competition_seasons (season_id);
CREATE INDEX team_seasons_season_idx ON team_seasons (season_id);
CREATE INDEX competition_entries_team_season_idx ON competition_entries (team_id, season_id);
