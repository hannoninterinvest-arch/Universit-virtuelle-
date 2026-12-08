ALTER TABLE university.chapter_items ADD COLUMN IF NOT EXISTS drive_url text NOT NULL DEFAULT '';
ALTER TABLE university.chapter_items DROP CONSTRAINT IF EXISTS chapter_items_check;
ALTER TABLE university.chapter_items DROP CONSTRAINT IF EXISTS chapter_items_source_check;
ALTER TABLE university.chapter_items ADD CONSTRAINT chapter_items_source_check CHECK (length(drive_url)<=2048 AND ((drive_url<>'' AND document_id IS NULL AND video_id IS NULL) OR (drive_url='' AND ((kind='video' AND video_id IS NOT NULL AND document_id IS NULL) OR (kind<>'video' AND video_id IS NULL)))));
