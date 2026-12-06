-- Repair clubs created by the admin UI before it assigned a manager.
WITH creations AS (
  SELECT club_id, actor_user_id,
    count(*) OVER (PARTITION BY club_id) AS creation_count
  FROM domain_audit_events
  WHERE action = 'club.create' AND resource_type = 'club' AND resource_id = club_id
), assigned AS (
  INSERT INTO club_staff_memberships (club_id, user_id, role)
  SELECT c.club_id, c.actor_user_id, 'manager'
  FROM creations c
  JOIN system_administrators a ON a.user_id = c.actor_user_id
  WHERE c.creation_count = 1
    AND NOT EXISTS (
      SELECT 1 FROM club_staff_memberships m WHERE m.club_id = c.club_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM domain_audit_events e
      WHERE e.club_id = c.club_id AND e.action = 'club.membership.assign'
    )
  ON CONFLICT (club_id, user_id) DO NOTHING
  RETURNING club_id, user_id, role
)
INSERT INTO domain_audit_events
  (actor_user_id, club_id, resource_type, resource_id, action, after_value)
SELECT user_id, club_id, 'club', club_id, 'club.membership.assign',
  jsonb_build_object('userId', user_id, 'role', role, 'source', 'club_creation_backfill')
FROM assigned;
