BEGIN;
ALTER TABLE ushers ADD COLUMN IF NOT EXISTS additional_photo_key text;
COMMIT;
