ALTER TABLE games
  ADD COLUMN result_format jsonb,
  ADD COLUMN result_ruling jsonb,
  ADD COLUMN shootout_home_score integer,
  ADD COLUMN shootout_away_score integer,
  ADD CONSTRAINT games_result_format_shape CHECK (
    result_format IS NULL OR CASE
      WHEN jsonb_typeof(result_format) <> 'object' THEN false
      WHEN result_format->>'mode' = 'sum' THEN
        (result_format->>'unit' IN ('half','third','quarter','period')
          AND jsonb_typeof(result_format->'regularCount') = 'number'
          AND result_format->>'regularCount' ~ '^([1-9]|[1-4][0-9]|50)$') IS TRUE
      WHEN result_format->>'mode' = 'sets_won' THEN
        (jsonb_typeof(result_format->'setsToWin') = 'number'
          AND result_format->>'setsToWin' ~ '^([1-9]|1[0-2])$') IS TRUE
      ELSE false END
  ),
  ADD CONSTRAINT games_result_ruling_shape CHECK (
    result_ruling IS NULL OR (
      jsonb_typeof(result_ruling) = 'object'
      AND result_ruling->>'kind' IN ('forfeit','awarded','void','other')
      AND (NOT (result_ruling ? 'winner') OR result_ruling->>'winner' IN ('home','away','draw'))
      AND (NOT (result_ruling ? 'officialScore') OR (
        jsonb_typeof(result_ruling->'officialScore') = 'object'
        AND jsonb_typeof(result_ruling->'officialScore'->'homeScore') = 'number'
        AND jsonb_typeof(result_ruling->'officialScore'->'awayScore') = 'number'
        AND result_ruling->'officialScore'->>'homeScore' ~ '^(0|[1-9][0-9]{0,9})
    (shootout_home_score IS NULL AND shootout_away_score IS NULL)
    OR (shootout_home_score IS NOT NULL AND shootout_away_score IS NOT NULL
      AND shootout_home_score >= 0 AND shootout_away_score >= 0
      AND shootout_home_score <> shootout_away_score
      AND status = 'completed' AND home_score IS NOT NULL AND away_score IS NOT NULL
      AND home_score = away_score)
  );

        AND result_ruling->'officialScore'->>'awayScore' ~ '^(0|[1-9][0-9]{0,9})
    (shootout_home_score IS NULL AND shootout_away_score IS NULL)
    OR (shootout_home_score IS NOT NULL AND shootout_away_score IS NOT NULL
      AND shootout_home_score >= 0 AND shootout_away_score >= 0
      AND shootout_home_score <> shootout_away_score
      AND status = 'completed' AND home_score IS NOT NULL AND away_score IS NOT NULL
      AND home_score = away_score)
  );

      ))
    ) IS TRUE
  ),
  ADD CONSTRAINT games_separate_shootout CHECK (
    (shootout_home_score IS NULL AND shootout_away_score IS NULL)
    OR (shootout_home_score IS NOT NULL AND shootout_away_score IS NOT NULL
      AND shootout_home_score >= 0 AND shootout_away_score >= 0
      AND shootout_home_score <> shootout_away_score
      AND status = 'completed' AND home_score IS NOT NULL AND away_score IS NOT NULL
      AND home_score = away_score)
  );
