CREATE TABLE competition_opponent_entries (
  competition_season_id uuid NOT NULL REFERENCES competition_seasons(id) ON DELETE CASCADE,
  owner_club_id uuid NOT NULL,
  opponent_team_id uuid NOT NULL,
  PRIMARY KEY (competition_season_id, owner_club_id, opponent_team_id),
  FOREIGN KEY (owner_club_id, opponent_team_id) REFERENCES opponent_teams(owner_club_id, id)
);
CREATE INDEX competition_opponent_entries_owner_idx
  ON competition_opponent_entries (owner_club_id, opponent_team_id);

CREATE FUNCTION guard_competition_opponent_sport() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM competition_seasons s JOIN competitions c ON c.id=s.competition_id
    JOIN clubs owner ON owner.id=NEW.owner_club_id AND owner.sport_type_id=c.sport_type_id
    WHERE s.id=NEW.competition_season_id
  ) THEN
    RAISE EXCEPTION 'competition and opponent owner sport mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER competition_opponent_sport BEFORE INSERT OR UPDATE ON competition_opponent_entries
  FOR EACH ROW EXECUTE FUNCTION guard_competition_opponent_sport();

-- Preserve existing game selections without inventing any additional league entrants.
INSERT INTO competition_opponent_entries (competition_season_id, owner_club_id, opponent_team_id)
SELECT DISTINCT competition_season_id, organizer_club_id, coalesce(home_opponent_team_id, away_opponent_team_id)
FROM games WHERE home_opponent_team_id IS NOT NULL OR away_opponent_team_id IS NOT NULL;

CREATE FUNCTION guard_game_opponent_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  selected_opponent uuid := coalesce(NEW.home_opponent_team_id, NEW.away_opponent_team_id);
BEGIN
  IF selected_opponent IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.competition_season_id=OLD.competition_season_id AND NEW.organizer_club_id=OLD.organizer_club_id
       AND selected_opponent=coalesce(OLD.home_opponent_team_id, OLD.away_opponent_team_id) THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM 1 FROM competition_opponent_entries
  WHERE competition_season_id=NEW.competition_season_id AND owner_club_id=NEW.organizer_club_id
    AND opponent_team_id=selected_opponent FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'opponent team must be registered in the competition season' USING ERRCODE='23503';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER game_opponent_entry BEFORE INSERT OR UPDATE OF
  competition_season_id, organizer_club_id, home_opponent_team_id, away_opponent_team_id ON games
  FOR EACH ROW EXECUTE FUNCTION guard_game_opponent_entry();
