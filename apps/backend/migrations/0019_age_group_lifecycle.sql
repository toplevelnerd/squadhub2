ALTER TABLE age_groups ADD COLUMN is_active boolean NOT NULL DEFAULT true;

-- Deactivation preserves all existing references. Only NEW assignments are blocked.
CREATE FUNCTION guard_active_age_group_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE active boolean;
BEGIN
  IF TG_OP='UPDATE' AND NEW.age_group_id IS NOT DISTINCT FROM OLD.age_group_id THEN RETURN NEW; END IF;
  IF NEW.age_group_id IS NULL THEN RETURN NEW; END IF;
  SELECT is_active INTO active FROM age_groups WHERE id=NEW.age_group_id FOR SHARE;
  IF active = false THEN
    RAISE EXCEPTION 'Inactive age groups cannot receive new teams' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER team_active_age_group BEFORE INSERT OR UPDATE OF age_group_id ON teams
  FOR EACH ROW EXECUTE FUNCTION guard_active_age_group_assignment();
CREATE TRIGGER opponent_active_age_group BEFORE INSERT OR UPDATE OF age_group_id ON opponent_teams
  FOR EACH ROW EXECUTE FUNCTION guard_active_age_group_assignment();
