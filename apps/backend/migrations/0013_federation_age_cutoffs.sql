ALTER TABLE federations
 ADD COLUMN age_cutoff_month smallint,
 ADD COLUMN age_cutoff_day smallint,
 ADD COLUMN age_cutoff_year_basis text,
 ADD CONSTRAINT federation_age_cutoff_valid CHECK (
   num_nonnulls(age_cutoff_month, age_cutoff_day, age_cutoff_year_basis) = 0 OR
   (num_nonnulls(age_cutoff_month, age_cutoff_day, age_cutoff_year_basis) = 3
    AND age_cutoff_month BETWEEN 1 AND 12
    AND age_cutoff_day BETWEEN 1 AND CASE
      WHEN age_cutoff_month = 2 THEN 28
      WHEN age_cutoff_month IN (4,6,9,11) THEN 30
      ELSE 31 END
    AND age_cutoff_year_basis IN ('season_start', 'season_end'))
 );
