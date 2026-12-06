-- Scoped administration. OAuth providers own credentials; database owns roles and resources.
CREATE TABLE app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  issuer text NOT NULL CHECK (issuer LIKE 'https://%'),
  subject text NOT NULL CHECK (btrim(subject) <> ''),
  UNIQUE (issuer, subject)
);
CREATE INDEX user_identities_user_idx ON user_identities(user_id);

CREATE TABLE system_administrators (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE club_staff_memberships (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('manager', 'editor')),
  is_active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, user_id)
);
CREATE INDEX club_staff_by_user_idx ON club_staff_memberships(user_id, club_id);

CREATE TABLE domain_audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid NOT NULL REFERENCES app_users(id),
  club_id uuid REFERENCES clubs(id),
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  action text NOT NULL,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX domain_audit_resource_idx
  ON domain_audit_events(resource_type, resource_id, created_at DESC);

-- Seed only central sport names; age groups and federation deviations remain domain-managed.
INSERT INTO sport_types(code,label) VALUES
  ('basketball','Basketball'),
  ('soccer','Fußball'),
  ('hockey','Eishockey'),
  ('volleyball','Volleyball'),
  ('handball','Handball')
ON CONFLICT(code) DO NOTHING;

-- Basketball baseline from the prior SquadHub roster model.
-- Federation-specific deviations remain versioned separately.
INSERT INTO age_groups (sport_type_id, code, label, min_age, max_age, gender_category)
SELECT s.id, g.code, g.label, g.min_age, g.max_age, g.gender
FROM sport_types s
CROSS JOIN (VALUES
  ('mu16', 'MU16', 14, 16, 'male'),
  ('mu19', 'MU19', 17, 19, 'male'),
  ('men', 'Men', 19, NULL, 'male'),
  ('wu16', 'WU16', 14, 16, 'female'),
  ('wu19', 'WU19', 17, 19, 'female'),
  ('women', 'Women', 19, NULL, 'female')
) AS g(code, label, min_age, max_age, gender)
WHERE s.code = 'basketball'
ON CONFLICT (sport_type_id, code) DO NOTHING;
