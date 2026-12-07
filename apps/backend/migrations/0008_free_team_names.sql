-- The existing column remains readable by earlier releases during deployment.
ALTER TABLE teams
  DROP CONSTRAINT teams_variant_code_check,
  ADD CONSTRAINT teams_team_name_trimmed CHECK (variant_code = btrim(variant_code));

CREATE UNIQUE INDEX teams_club_age_group_team_name_key
  ON teams (club_id, age_group_id, lower(variant_code));
