BEGIN;
DROP POLICY IF EXISTS "Service role manages report photo cleanup queue"
ON private.report_photo_cleanup_queue;
CREATE POLICY "Service role manages report photo cleanup queue"
ON private.report_photo_cleanup_queue
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);
COMMIT;