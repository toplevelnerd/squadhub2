-- Catalog foundation. Physical schema is owned by SQL migrations, not by Velo/Wix CMS.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE sport_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL CHECK (btrim(label) <> '')
);

CREATE TABLE clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  short_name text CHECK (short_name IS NULL OR btrim(short_name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, sport_type_id)
);
CREATE INDEX clubs_sport_idx ON clubs (sport_type_id);

CREATE TABLE club_branding (
  club_id uuid PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  logo_url text,
  primary_color text CHECK (primary_color IS NULL OR primary_color ~ '^#[A-Fa-f0-9]{6}$'),
  secondary_color text CHECK (secondary_color IS NULL OR secondary_color ~ '^#[A-Fa-f0-9]{6}$')
);

CREATE TABLE age_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  code text NOT NULL CHECK (btrim(code) <> ''),
  label text NOT NULL CHECK (btrim(label) <> ''),
  min_age smallint CHECK (min_age IS NULL OR min_age >= 0),
  max_age smallint CHECK (max_age IS NULL OR max_age >= 0),
  gender_category text NOT NULL DEFAULT 'open'
    CHECK (gender_category IN ('open', 'mixed', 'female', 'male')),
  CHECK (min_age IS NULL OR max_age IS NULL OR min_age <= max_age),
  UNIQUE (sport_type_id, code),
  UNIQUE (id, sport_type_id)
);

CREATE TABLE teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  age_group_id uuid NOT NULL REFERENCES age_groups(id) ON DELETE RESTRICT,
  variant_code text NOT NULL DEFAULT '' CHECK (variant_code = upper(btrim(variant_code))),
  title_prefix text,
  title_suffix text,
  title_override text CHECK (title_override IS NULL OR btrim(title_override) <> ''),
  short_name_override text CHECK (short_name_override IS NULL OR btrim(short_name_override) <> ''),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (club_id, age_group_id, variant_code)
);
CREATE INDEX teams_age_group_idx ON teams (age_group_id);
CREATE INDEX teams_active_club_idx ON teams (club_id, is_active);

-- Absence of an override means inherit. The explicit 'clear' state differs from inherit.
CREATE TABLE team_branding_overrides (
  team_id uuid PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  logo_mode text NOT NULL DEFAULT 'inherit'
    CHECK (logo_mode IN ('inherit', 'override', 'clear')),
  logo_url text,
  primary_color_mode text NOT NULL DEFAULT 'inherit'
    CHECK (primary_color_mode IN ('inherit', 'override', 'clear')),
  primary_color text,
  secondary_color_mode text NOT NULL DEFAULT 'inherit'
    CHECK (secondary_color_mode IN ('inherit', 'override', 'clear')),
  secondary_color text,
  CHECK (
    (logo_mode = 'override' AND nullif(btrim(logo_url), '') IS NOT NULL)
    OR (logo_mode <> 'override' AND logo_url IS NULL)
  ),
  CHECK (
    (primary_color_mode = 'override' AND primary_color IS NOT NULL AND primary_color ~ '^#[A-Fa-f0-9]{6}$')
    OR (primary_color_mode <> 'override' AND primary_color IS NULL)
  ),
  CHECK (
    (secondary_color_mode = 'override' AND secondary_color IS NOT NULL AND secondary_color ~ '^#[A-Fa-f0-9]{6}$')
    OR (secondary_color_mode <> 'override' AND secondary_color IS NULL)
  )
);

CREATE TABLE federations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  code text NOT NULL CHECK (btrim(code) <> ''),
  UNIQUE (sport_type_id, code)
);

CREATE TABLE club_federation_memberships (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  PRIMARY KEY (club_id, federation_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (
    club_id WITH =,
    federation_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

CREATE TABLE federation_age_group_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  age_group_id uuid NOT NULL REFERENCES age_groups(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  label_override text,
  min_age_override smallint,
  max_age_override smallint,
  gender_category_override text
    CHECK (gender_category_override IN ('open', 'mixed', 'female', 'male')),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  CHECK (min_age_override IS NULL OR min_age_override >= 0),
  CHECK (max_age_override IS NULL OR max_age_override >= 0),
  CHECK (
    min_age_override IS NULL OR max_age_override IS NULL
    OR min_age_override <= max_age_override
  ),
  EXCLUDE USING gist (
    federation_id WITH =,
    age_group_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

-- A club is single-sport: its teams, federation memberships and rule catalog
-- must never connect different sport types, including when values are edited later.
CREATE FUNCTION enforce_team_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF club_sport IS NOT NULL AND age_sport IS NOT NULL
     AND club_sport <> age_sport THEN
    RAISE EXCEPTION 'team club and age group must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER teams_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, age_group_id ON teams
  FOR EACH ROW EXECUTE FUNCTION enforce_team_sport();

CREATE FUNCTION enforce_club_federation_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  federation_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  IF club_sport IS NOT NULL AND federation_sport IS NOT NULL
     AND club_sport <> federation_sport THEN
    RAISE EXCEPTION 'club and federation must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER club_federations_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, federation_id ON club_federation_memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_club_federation_sport();

CREATE FUNCTION enforce_federation_age_group_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  federation_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF federation_sport IS NOT NULL AND age_sport IS NOT NULL
     AND federation_sport <> age_sport THEN
    RAISE EXCEPTION 'federation age-group rule must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER federation_age_groups_sport_guard
  BEFORE INSERT OR UPDATE OF federation_id, age_group_id ON federation_age_group_rules
  FOR EACH ROW EXECUTE FUNCTION enforce_federation_age_group_sport();
)
    OR (primary_color_mode <> 'override' AND primary_color IS NULL)
  ),
  CHECK (
    (secondary_color_mode = 'override' AND secondary_color ~ '^#[A-Fa-f0-9]{6}$')
    OR (secondary_color_mode <> 'override' AND secondary_color IS NULL)
  )
);

CREATE TABLE federations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  code text NOT NULL CHECK (btrim(code) <> ''),
  UNIQUE (sport_type_id, code)
);

CREATE TABLE club_federation_memberships (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  PRIMARY KEY (club_id, federation_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (
    club_id WITH =,
    federation_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

CREATE TABLE federation_age_group_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  age_group_id uuid NOT NULL REFERENCES age_groups(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  label_override text,
  min_age_override smallint,
  max_age_override smallint,
  gender_category_override text
    CHECK (gender_category_override IN ('open', 'mixed', 'female', 'male')),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  CHECK (min_age_override IS NULL OR min_age_override >= 0),
  CHECK (max_age_override IS NULL OR max_age_override >= 0),
  CHECK (
    min_age_override IS NULL OR max_age_override IS NULL
    OR min_age_override <= max_age_override
  ),
  EXCLUDE USING gist (
    federation_id WITH =,
    age_group_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

-- A club is single-sport: its teams, federation memberships and rule catalog
-- must never connect different sport types, including when values are edited later.
CREATE FUNCTION enforce_team_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF club_sport IS NOT NULL AND age_sport IS NOT NULL
     AND club_sport <> age_sport THEN
    RAISE EXCEPTION 'team club and age group must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER teams_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, age_group_id ON teams
  FOR EACH ROW EXECUTE FUNCTION enforce_team_sport();

CREATE FUNCTION enforce_club_federation_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  federation_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  IF club_sport IS NOT NULL AND federation_sport IS NOT NULL
     AND club_sport <> federation_sport THEN
    RAISE EXCEPTION 'club and federation must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER club_federations_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, federation_id ON club_federation_memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_club_federation_sport();

CREATE FUNCTION enforce_federation_age_group_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  federation_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF federation_sport IS NOT NULL AND age_sport IS NOT NULL
     AND federation_sport <> age_sport THEN
    RAISE EXCEPTION 'federation age-group rule must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER federation_age_groups_sport_guard
  BEFORE INSERT OR UPDATE OF federation_id, age_group_id ON federation_age_group_rules
  FOR EACH ROW EXECUTE FUNCTION enforce_federation_age_group_sport();
)
    OR (secondary_color_mode <> 'override' AND secondary_color IS NULL)
  )
);

CREATE TABLE federations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  code text NOT NULL CHECK (btrim(code) <> ''),
  UNIQUE (sport_type_id, code)
);

CREATE TABLE club_federation_memberships (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  PRIMARY KEY (club_id, federation_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (
    club_id WITH =,
    federation_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

CREATE TABLE federation_age_group_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  age_group_id uuid NOT NULL REFERENCES age_groups(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  label_override text,
  min_age_override smallint,
  max_age_override smallint,
  gender_category_override text
    CHECK (gender_category_override IN ('open', 'mixed', 'female', 'male')),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  CHECK (min_age_override IS NULL OR min_age_override >= 0),
  CHECK (max_age_override IS NULL OR max_age_override >= 0),
  CHECK (
    min_age_override IS NULL OR max_age_override IS NULL
    OR min_age_override <= max_age_override
  ),
  EXCLUDE USING gist (
    federation_id WITH =,
    age_group_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

-- A club is single-sport: its teams, federation memberships and rule catalog
-- must never connect different sport types, including when values are edited later.
CREATE FUNCTION enforce_team_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF club_sport IS NOT NULL AND age_sport IS NOT NULL
     AND club_sport <> age_sport THEN
    RAISE EXCEPTION 'team club and age group must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER teams_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, age_group_id ON teams
  FOR EACH ROW EXECUTE FUNCTION enforce_team_sport();

CREATE FUNCTION enforce_club_federation_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  federation_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  IF club_sport IS NOT NULL AND federation_sport IS NOT NULL
     AND club_sport <> federation_sport THEN
    RAISE EXCEPTION 'club and federation must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER club_federations_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, federation_id ON club_federation_memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_club_federation_sport();

CREATE FUNCTION enforce_federation_age_group_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  federation_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF federation_sport IS NOT NULL AND age_sport IS NOT NULL
     AND federation_sport <> age_sport THEN
    RAISE EXCEPTION 'federation age-group rule must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER federation_age_groups_sport_guard
  BEFORE INSERT OR UPDATE OF federation_id, age_group_id ON federation_age_group_rules
  FOR EACH ROW EXECUTE FUNCTION enforce_federation_age_group_sport();
)
    OR (primary_color_mode <> 'override' AND primary_color IS NULL)
  ),
  CHECK (
    (secondary_color_mode = 'override' AND secondary_color ~ '^#[A-Fa-f0-9]{6}$')
    OR (secondary_color_mode <> 'override' AND secondary_color IS NULL)
  )
);

CREATE TABLE federations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport_type_id uuid NOT NULL REFERENCES sport_types(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  code text NOT NULL CHECK (btrim(code) <> ''),
  UNIQUE (sport_type_id, code)
);

CREATE TABLE club_federation_memberships (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  PRIMARY KEY (club_id, federation_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (
    club_id WITH =,
    federation_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

CREATE TABLE federation_age_group_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  federation_id uuid NOT NULL REFERENCES federations(id) ON DELETE RESTRICT,
  age_group_id uuid NOT NULL REFERENCES age_groups(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  label_override text,
  min_age_override smallint,
  max_age_override smallint,
  gender_category_override text
    CHECK (gender_category_override IN ('open', 'mixed', 'female', 'male')),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  CHECK (min_age_override IS NULL OR min_age_override >= 0),
  CHECK (max_age_override IS NULL OR max_age_override >= 0),
  CHECK (
    min_age_override IS NULL OR max_age_override IS NULL
    OR min_age_override <= max_age_override
  ),
  EXCLUDE USING gist (
    federation_id WITH =,
    age_group_id WITH =,
    daterange(valid_from, valid_to, '[)') WITH &&
  )
);

-- A club is single-sport: its teams, federation memberships and rule catalog
-- must never connect different sport types, including when values are edited later.
CREATE FUNCTION enforce_team_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF club_sport IS NOT NULL AND age_sport IS NOT NULL
     AND club_sport <> age_sport THEN
    RAISE EXCEPTION 'team club and age group must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER teams_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, age_group_id ON teams
  FOR EACH ROW EXECUTE FUNCTION enforce_team_sport();

CREATE FUNCTION enforce_club_federation_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  club_sport uuid;
  federation_sport uuid;
BEGIN
  SELECT sport_type_id INTO club_sport FROM clubs WHERE id = NEW.club_id;
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  IF club_sport IS NOT NULL AND federation_sport IS NOT NULL
     AND club_sport <> federation_sport THEN
    RAISE EXCEPTION 'club and federation must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER club_federations_sport_guard
  BEFORE INSERT OR UPDATE OF club_id, federation_id ON club_federation_memberships
  FOR EACH ROW EXECUTE FUNCTION enforce_club_federation_sport();

CREATE FUNCTION enforce_federation_age_group_sport() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  federation_sport uuid;
  age_sport uuid;
BEGIN
  SELECT sport_type_id INTO federation_sport FROM federations WHERE id = NEW.federation_id;
  SELECT sport_type_id INTO age_sport FROM age_groups WHERE id = NEW.age_group_id;
  IF federation_sport IS NOT NULL AND age_sport IS NOT NULL
     AND federation_sport <> age_sport THEN
    RAISE EXCEPTION 'federation age-group rule must belong to the same sport'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER federation_age_groups_sport_guard
  BEFORE INSERT OR UPDATE OF federation_id, age_group_id ON federation_age_group_rules
  FOR EACH ROW EXECUTE FUNCTION enforce_federation_age_group_sport();

-- Sport affiliation cannot be rewritten after dependent identities or memberships exist.
CREATE FUNCTION protect_catalog_sport_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.sport_type_id IS DISTINCT FROM NEW.sport_type_id THEN
    IF (TG_TABLE_NAME = 'clubs' AND (
      EXISTS (SELECT 1 FROM teams WHERE club_id = OLD.id)
      OR EXISTS (SELECT 1 FROM club_federation_memberships WHERE club_id = OLD.id)
    )) OR (TG_TABLE_NAME = 'age_groups' AND (
      EXISTS (SELECT 1 FROM teams WHERE age_group_id = OLD.id)
      OR EXISTS (SELECT 1 FROM federation_age_group_rules WHERE age_group_id = OLD.id)
    )) OR (TG_TABLE_NAME = 'federations' AND (
      EXISTS (SELECT 1 FROM club_federation_memberships WHERE federation_id = OLD.id)
      OR EXISTS (SELECT 1 FROM federation_age_group_rules WHERE federation_id = OLD.id)
    )) THEN
      RAISE EXCEPTION 'sport type cannot change while dependent objects exist'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER club_sport_immutable
  BEFORE UPDATE OF sport_type_id ON clubs
  FOR EACH ROW EXECUTE FUNCTION protect_catalog_sport_change();
CREATE TRIGGER age_group_sport_immutable
  BEFORE UPDATE OF sport_type_id ON age_groups
  FOR EACH ROW EXECUTE FUNCTION protect_catalog_sport_change();
CREATE TRIGGER federation_sport_immutable
  BEFORE UPDATE OF sport_type_id ON federations
  FOR EACH ROW EXECUTE FUNCTION protect_catalog_sport_change();
