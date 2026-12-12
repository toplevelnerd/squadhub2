-- Dated federation amendments retain the stable category and team identity.
ALTER TABLE age_groups ADD COLUMN available_from date;
ALTER TABLE federation_age_group_rules ADD COLUMN active_override boolean;
CREATE FUNCTION effective_age_group(group_id uuid, as_of date)
RETURNS TABLE(id uuid, sport_type_id uuid, federation_id uuid, code text, label text,
  min_age smallint, max_age smallint, gender_category text, is_active boolean)
LANGUAGE sql STABLE AS $$
  SELECT a.id,a.sport_type_id,a.federation_id,a.code,coalesce(r.label_override,a.label),
    CASE WHEN r.active_override IS NULL THEN coalesce(r.min_age_override,a.min_age) ELSE r.min_age_override END,
    CASE WHEN r.active_override IS NULL THEN coalesce(r.max_age_override,a.max_age) ELSE r.max_age_override END,
    coalesce(r.gender_category_override,a.gender_category),coalesce(r.active_override,a.is_active)
  FROM age_groups a LEFT JOIN federation_age_group_rules r
    ON r.age_group_id=a.id AND r.federation_id=a.federation_id
    AND daterange(r.valid_from,r.valid_to,'[)') @> as_of
  WHERE as_of IS NOT NULL AND a.id=group_id AND (a.available_from IS NULL OR a.available_from<=as_of)
$$;

CREATE OR REPLACE FUNCTION guard_active_age_group_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE active boolean;
BEGIN
  IF TG_OP='UPDATE' AND NEW.age_group_id IS NOT DISTINCT FROM OLD.age_group_id THEN RETURN NEW; END IF;
  IF NEW.age_group_id IS NULL THEN RETURN NEW; END IF;
  PERFORM id FROM age_groups WHERE id=NEW.age_group_id FOR SHARE;
  SELECT e.is_active INTO active FROM effective_age_group(NEW.age_group_id,CURRENT_DATE) e;
  IF active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Inactive age groups cannot receive new teams' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
