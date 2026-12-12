ALTER TABLE competitions ADD COLUMN owner_club_id uuid;
ALTER TABLE competitions ADD CONSTRAINT competition_owner_sport
  FOREIGN KEY (owner_club_id, sport_type_id) REFERENCES clubs(id, sport_type_id);
CREATE TABLE club_competition_selections (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  PRIMARY KEY (club_id, competition_id)
);

-- One-off correction of the three known test records created in the shared catalog.
UPDATE competitions SET owner_club_id = '816c9687-7dae-4026-ab02-3060f2cafdb8'
WHERE id IN ('083530a8-5304-46dd-94f1-dc825f77f4ff','d9e2a795-abc0-4f37-a199-f659b9cb1b63','ad831edd-5103-4d5a-9b03-ac073afe3d30')
AND EXISTS (SELECT 1 FROM clubs WHERE id='816c9687-7dae-4026-ab02-3060f2cafdb8');

INSERT INTO club_competition_selections
  SELECT owner_club_id, id FROM competitions WHERE owner_club_id IS NOT NULL
  UNION SELECT t.club_id, cs.competition_id FROM team_entries e JOIN teams t ON t.id=e.team_id
    JOIN competition_seasons cs ON cs.id=e.competition_season_id
  UNION SELECT e.owner_club_id, cs.competition_id FROM competition_opponent_entries e
    JOIN competition_seasons cs ON cs.id=e.competition_season_id
  UNION SELECT g.organizer_club_id, cs.competition_id FROM games g JOIN competition_seasons cs ON cs.id=g.competition_season_id;

-- Keep private games out of all public game and player-statistics readers.
CREATE FUNCTION guard_private_competition_game() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner uuid;
BEGIN
  SELECT c.owner_club_id INTO owner FROM competition_seasons cs JOIN competitions c ON c.id=cs.competition_id
    WHERE cs.id=NEW.competition_season_id;
  IF owner IS NOT NULL THEN
    IF owner <> NEW.organizer_club_id THEN RAISE EXCEPTION 'Private competition owner mismatch' USING ERRCODE='23514'; END IF;
    NEW.is_published := false;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER private_competition_game BEFORE INSERT OR UPDATE ON games
  FOR EACH ROW EXECUTE FUNCTION guard_private_competition_game();

-- Basketball Austria reference catalog, https://www.basketballaustria.at (Ligen, Cup, Nachwuchs).
INSERT INTO federations (sport_type_id,code,name,age_cutoff_month,age_cutoff_day,age_cutoff_year_basis)
SELECT id,'OEBB','Basketball Österreich',12,31,'season_start' FROM sport_types WHERE code='basketball'
ON CONFLICT (sport_type_id,code) DO NOTHING;
-- Create official categories separately; existing general age classes retain their identity.
INSERT INTO age_groups (sport_type_id,federation_id,code,label,min_age,max_age,gender_category)
SELECT f.sport_type_id,f.id,a.code,a.label,a.min_age,a.max_age,'male'
FROM federations f JOIN sport_types s ON s.id=f.sport_type_id
CROSS JOIN (VALUES ('Men','Men',19,NULL::integer),('MU16','MU16',14,16),('MU19','MU19',17,19),('MU14','MU14',NULL,14)) a(code,label,min_age,max_age)
WHERE f.code='OEBB' AND s.code='basketball'
AND NOT EXISTS (SELECT 1 FROM age_groups x WHERE x.federation_id=f.id AND lower(x.code)=lower(a.code));

INSERT INTO competitions(sport_type_id,federation_id,name,kind)
SELECT f.sport_type_id,f.id,p.name,p.kind
FROM federations f JOIN sport_types s ON s.id=f.sport_type_id
CROSS JOIN (VALUES
  ('win2day Basketball Superliga','league'), ('Basketball Zweite Liga','league'),
  ('win2day Basketball Damen Superliga','league'), ('Basketball Damen Zweite Liga','league'),
  ('Damen National League','league'), ('win2day Rollstuhl Basketball Bundesliga','league'),
  ('Superliga MU19','league'), ('Superliga WU19','league'), ('Superliga MU16','league'),
  ('Superliga WU16','league'), ('Superliga MU14','league'), ('Superliga WU14','league'), ('Superliga U13','league'),
  ('Cup Herren','cup'), ('Cup Damen','cup'), ('Supercup','cup'),
  ('3x3 Tour Austria','tournament'), ('3x3 School Jam','tournament')
) p(name,kind)
WHERE f.code='OEBB' AND s.code='basketball' AND NOT EXISTS (
  SELECT 1 FROM competitions c WHERE c.federation_id=f.id AND c.owner_club_id IS NULL AND lower(c.name)=lower(p.name));
