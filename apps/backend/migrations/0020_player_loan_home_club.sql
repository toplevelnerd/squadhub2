ALTER TABLE player_home_club_periods
  ADD COLUMN loan_home_opponent_id uuid,
  ADD CONSTRAINT player_loan_home_opponent_owner
    FOREIGN KEY (club_id, loan_home_opponent_id) REFERENCES opponent_clubs(owner_club_id, id);

CREATE INDEX player_loan_home_opponent_idx
  ON player_home_club_periods (club_id, loan_home_opponent_id)
  WHERE loan_home_opponent_id IS NOT NULL;
