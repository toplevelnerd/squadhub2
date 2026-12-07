-- Explicit season calendars, parallel competition entries and games.
-- All periods use half-open [start, end) local-date intervals.
CREATE TABLE seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (btrim(code) <> ''),
  label text NOT NULL CHECK (btrim(label) <> ''),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  timezone text NOT NULL DEFAULT 'UTC' CHECK (btrim(timezone) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_on < ends_on),
  UNIQUE (sport_type_id, code),
  UNIQUE (id, sport_type_id)
);
CREATE INDEX seasons_calendar_idx ON seasons (sport_type_id, starts_on, ends_on);

CREATE TABLE season_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code IN ('pre', 'regular', 'post')),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  CHECK (starts_on < ends_on),
  UNIQUE (season_id, code),
  EXCLUDE USING gist (
    season_id WITH =,
    daterange(starts_on, ends_on, '[)') WITH &&
  )
);

CREATE FUNCTION guard_season_phase_bounds() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM seasons s
    WHERE s.id = NEW.season_id
      AND NEW.starts_on >= s.starts_on
      AND NEW.ends_on <= s.ends_on
  ) THEN
    RAISE EXCEPTION 'phase must fit within its season' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER season_phase_bounds BEFORE INSERT OR UPDATE ON season_phases
  FOR EACH ROW EXECUTE FUNCTION guard_season_phase_bounds();

CREATE TABLE competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  federation_id uuid REFERENCES federations(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  kind text NOT NULL CHECK (kind IN ('league', 'cup', 'tournament', 'friendly')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, sport_type_id)
);

CREATE TABLE competition_seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES competitions(id),
  season_id uuid NOT NULL REFERENCES seasons(id),
  name text,
  UNIQUE (competition_id, season_id)
);
CREATE INDEX competition_seasons_by_season_idx ON competition_seasons(season_id);

CREATE TABLE team_entries (
  competition_season_id uuid NOT NULL REFERENCES competition_seasons(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  entered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (competition_season_id, team_id)
);
CREATE INDEX team_entries_by_team_idx ON team_entries(team_id, competition_season_id);

CREATE FUNCTION guard_competition_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  competition_sport uuid;
  referenced_sport uuid;
BEGIN
  IF TG_TABLE_NAME = 'competitions' THEN
    SELECT f.sport_type_id INTO referenced_sport FROM federations f WHERE f.id = NEW.federation_id;
    IF NEW.federation_id IS NOT NULL AND referenced_sport <> NEW.sport_type_id THEN
      RAISE EXCEPTION 'competition and federation sport mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'competition_seasons' THEN
    SELECT sport_type_id INTO competition_sport FROM competitions WHERE id = NEW.competition_id;
    SELECT sport_type_id INTO referenced_sport FROM seasons WHERE id = NEW.season_id;
    IF competition_sport <> referenced_sport THEN
      RAISE EXCEPTION 'competition and season sport mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'team_entries' THEN
    SELECT c.sport_type_id INTO competition_sport
      FROM competition_seasons cs JOIN competitions c ON c.id = cs.competition_id
      WHERE cs.id = NEW.competition_season_id;
    SELECT c.sport_type_id INTO referenced_sport
      FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = NEW.team_id;
    IF competition_sport <> referenced_sport THEN
      RAISE EXCEPTION 'competition and team sport mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER competition_sport BEFORE INSERT OR UPDATE OF federation_id, sport_type_id
  ON competitions FOR EACH ROW EXECUTE FUNCTION guard_competition_sport();
CREATE TRIGGER competition_season_sport BEFORE INSERT OR UPDATE
  ON competition_seasons FOR EACH ROW EXECUTE FUNCTION guard_competition_sport();
CREATE TRIGGER team_entry_sport BEFORE INSERT OR UPDATE
  ON team_entries FOR EACH ROW EXECUTE FUNCTION guard_competition_sport();

CREATE TABLE games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_season_id uuid NOT NULL REFERENCES competition_seasons(id),
  home_team_id uuid NOT NULL,
  away_team_id uuid NOT NULL,
  organizer_club_id uuid NOT NULL REFERENCES clubs(id),
  starts_at timestamptz NOT NULL,
  venue text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  home_score integer CHECK (home_score >= 0),
  away_score integer CHECK (away_score >= 0),
  went_overtime boolean NOT NULL DEFAULT false,
  notes text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (home_team_id <> away_team_id),
  CHECK (status <> 'completed' OR (home_score IS NOT NULL AND away_score IS NOT NULL)),
  CHECK ((home_score IS NULL) = (away_score IS NULL)),
  CHECK (status NOT IN ('scheduled', 'cancelled') OR home_score IS NULL),
  FOREIGN KEY (competition_season_id, home_team_id)
    REFERENCES team_entries(competition_season_id, team_id),
  FOREIGN KEY (competition_season_id, away_team_id)
    REFERENCES team_entries(competition_season_id, team_id)
);
CREATE INDEX games_by_time_idx ON games (starts_at DESC, id);
CREATE INDEX games_home_idx ON games(home_team_id, starts_at DESC);
CREATE INDEX games_away_idx ON games(away_team_id, starts_at DESC);
CREATE INDEX games_competition_idx ON games(competition_season_id, starts_at DESC);

CREATE FUNCTION guard_game_organizer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM teams t
    WHERE t.id = NEW.home_team_id AND t.club_id = NEW.organizer_club_id
  ) THEN
    RAISE EXCEPTION 'organizer must be the home team club' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER game_organizer BEFORE INSERT OR UPDATE OF home_team_id, organizer_club_id
  ON games FOR EACH ROW EXECUTE FUNCTION guard_game_organizer();

CREATE TABLE game_period_scores (
  game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  period_number smallint NOT NULL CHECK (period_number BETWEEN 1 AND 50),
  period_kind text NOT NULL CHECK (period_kind IN ('regular', 'overtime', 'set')),
  home_score integer NOT NULL CHECK (home_score >= 0),
  away_score integer NOT NULL CHECK (away_score >= 0),
  PRIMARY KEY (game_id, period_number)
);
