BEGIN;
ALTER TABLE ushers
  ADD COLUMN IF NOT EXISTS weight real,
  ADD COLUMN IF NOT EXISTS blood_type varchar(20),
  ADD COLUMN IF NOT EXISTS sos_mobile_number varchar(50),
  ADD COLUMN IF NOT EXISTS full_time_job varchar(255),
  ADD COLUMN IF NOT EXISTS car_available boolean,
  ADD COLUMN IF NOT EXISTS school varchar(255);
COMMIT;
