-- Global player identity, time-bound home club and season rosters.
-- Privacy is opt-in; private fields never belong to public projection.
CREATE TABLE players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL CHECK (btrim(first_name) <> ''),
  last_name text NOT NULL CHECK (btrim(last_name) <> ''),
  birth_date date,
  nationality text,
  portrait_url text,
  email text,
  phone text,
  biography text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX players_name_idx ON players (lower(last_name), lower(first_name), id);

CREATE TABLE player_home_club_periods (
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (player_id WITH =, daterange(valid_from, valid_to, '[)') WITH &&)
);
CREATE UNIQUE INDEX player_one_open_home_club
  ON player_home_club_periods(player_id) WHERE valid_to IS NULL;
CREATE INDEX player_home_club_current_idx ON player_home_club_periods(club_id, player_id)
  WHERE valid_to IS NULL;

CREATE TABLE player_team_memberships (
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE RESTRICT,
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  is_primary boolean NOT NULL DEFAULT false,
  jersey_number smallint CHECK (jersey_number BETWEEN 0 AND 999),
  position text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, season_id, team_id)
);
CREATE UNIQUE INDEX player_one_primary_team_per_season
  ON player_team_memberships(player_id, season_id) WHERE is_primary;
CREATE INDEX player_team_roster_idx ON player_team_memberships(team_id, season_id);

-- At transaction commit, if the player has any memberships in a season,
-- precisely one of them MUST be primary. This covers removal and bulk edits.
CREATE FUNCTION assert_player_primary_team() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total bigint;
  primaries bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT count(*), count(*) FILTER (WHERE is_primary)
      INTO total, primaries
      FROM player_team_memberships
      WHERE player_id = OLD.player_id AND season_id = OLD.season_id;
    IF total > 0 AND primaries <> 1 THEN
      RAISE EXCEPTION 'exactly one primary team required for player and season'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT count(*), count(*) FILTER (WHERE is_primary)
      INTO total, primaries
      FROM player_team_memberships
      WHERE player_id = NEW.player_id AND season_id = NEW.season_id;
    IF total > 0 AND primaries <> 1 THEN
      RAISE EXCEPTION 'exactly one primary team required for player and season'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER player_primary_at_commit
  AFTER INSERT OR UPDATE OR DELETE ON player_team_memberships
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_player_primary_team();

CREATE FUNCTION assert_roster_team_season_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  team_sport uuid;
  season_sport uuid;
BEGIN
  SELECT c.sport_type_id INTO team_sport
    FROM teams t JOIN clubs c ON c.id = t.club_id WHERE t.id = NEW.team_id;
  SELECT s.sport_type_id INTO season_sport FROM seasons s WHERE s.id = NEW.season_id;
  IF team_sport <> season_sport THEN
    RAISE EXCEPTION 'team and season sport mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER roster_team_season_sport
  BEFORE INSERT OR UPDATE OF team_id, season_id ON player_team_memberships
  FOR EACH ROW EXECUTE FUNCTION assert_roster_team_season_sport();

CREATE TABLE roster_membership_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE RESTRICT,
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  requesting_club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES app_users(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'approved', 'rejected', 'cancelled')),
  jersey_number smallint CHECK (jersey_number BETWEEN 0 AND 999),
  position text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL))
);
CREATE UNIQUE INDEX roster_one_pending_request
  ON roster_membership_requests(player_id, season_id, team_id)
  WHERE state = 'pending';
CREATE TRIGGER roster_request_sport
  BEFORE INSERT OR UPDATE OF team_id, season_id ON roster_membership_requests
  FOR EACH ROW EXECUTE FUNCTION assert_roster_team_season_sport();

CREATE TABLE player_home_club_transfer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  previous_club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  next_club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  effective_from date NOT NULL,
  requested_by uuid NOT NULL REFERENCES app_users(id),
  previous_approved_by uuid REFERENCES app_users(id),
  next_approved_by uuid REFERENCES app_users(id),
  overridden_by uuid REFERENCES app_users(id),
  override_reason text,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (previous_club_id <> next_club_id),
  CHECK (override_reason IS NULL OR btrim(override_reason) <> ''),
  CHECK (
    state <> 'approved'
    OR (previous_approved_by IS NOT NULL AND next_approved_by IS NOT NULL)
    OR (overridden_by IS NOT NULL AND override_reason IS NOT NULL)
  )
);
CREATE UNIQUE INDEX player_one_pending_transfer
  ON player_home_club_transfer_requests(player_id) WHERE state = 'pending';
CREATE INDEX player_transfer_by_club_idx
  ON player_home_club_transfer_requests(previous_club_id, next_club_id, state);

CREATE TABLE coaches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  first_name text NOT NULL CHECK (btrim(first_name) <> ''),
  last_name text NOT NULL CHECK (btrim(last_name) <> ''),
  portrait_url text,
  email text,
  phone text,
  biography text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coaches_by_club_idx ON coaches(club_id, lower(last_name), lower(first_name));

CREATE TABLE coach_team_roles (
  coach_id uuid NOT NULL REFERENCES coaches(id) ON DELETE RESTRICT,
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (btrim(role) <> ''),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (coach_id, team_id, season_id, role)
);
CREATE TRIGGER coach_role_team_season_sport
  BEFORE INSERT OR UPDATE OF team_id, season_id ON coach_team_roles
  FOR EACH ROW EXECUTE FUNCTION assert_roster_team_season_sport();
