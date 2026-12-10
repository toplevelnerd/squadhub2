CREATE TABLE competition_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_season_id uuid NOT NULL REFERENCES competition_seasons(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  kind text NOT NULL CHECK (kind IN ('regular', 'intermediate', 'playoff', 'playout', 'other')),
  UNIQUE (competition_season_id, id)
);

CREATE UNIQUE INDEX competition_phase_name_idx ON competition_phases (competition_season_id, lower(name));

ALTER TABLE games
  ADD COLUMN competition_phase_id uuid,
  ADD CONSTRAINT game_competition_phase
    FOREIGN KEY (competition_season_id, competition_phase_id)
    REFERENCES competition_phases (competition_season_id, id);

CREATE INDEX games_competition_phase_idx ON games (competition_phase_id) WHERE competition_phase_id IS NOT NULL;
