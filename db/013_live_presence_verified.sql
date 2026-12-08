ALTER TABLE university.live_presence ALTER COLUMN first_join_at DROP NOT NULL, ALTER COLUMN last_seen_at DROP NOT NULL;
ALTER TABLE university.live_presence DROP CONSTRAINT IF EXISTS live_presence_joins_check;
ALTER TABLE university.live_presence ADD CONSTRAINT live_presence_joins_check CHECK(joins>=0);
