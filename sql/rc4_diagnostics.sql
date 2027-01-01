-- Run only when no sync or other API client is active. No external requests.
BEGIN;
DO $$
DECLARE a jsonb; b jsonb; c jsonb; rid uuid; t jsonb; second_claim jsonb; f jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM catalog_private.bulk_sync_runs WHERE status IN ('pending','running','paused')) THEN RAISE EXCEPTION 'Finish active run first'; END IF;
 UPDATE catalog_private.manager_api_budget SET last_request=NULL,blocked_until=NULL,hour_start=clock_timestamp(),day_start=clock_timestamp(),hour_count=0,day_count=0 WHERE id;
 a:=catalog_private.manager_api_reserve(1,1,0);
 b:=catalog_private.manager_api_reserve(1,1,0);
 IF a->>'allowed' IS DISTINCT FROM 'true' OR b->>'allowed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Budget test failed'; END IF;
 PERFORM catalog_private.manager_api_reserve(300,3000,60);
 c:=catalog_private.manager_api_reserve(300,3000,0);
 IF c->>'allowed' IS DISTINCT FROM 'false' OR (c->>'retry_after')::int<1 THEN RAISE EXCEPTION 'Block test failed'; END IF;
 a:=catalog_private.create_bulk_sync_run('single_brand',ARRAY['212']); rid:=(a->>'run_id')::uuid;
 PERFORM catalog_private.control_bulk_sync_run(rid,'start');
 t:=catalog_private.claim_bulk_sync_task(rid,120);
 second_claim:=catalog_private.claim_bulk_sync_task(rid,120);
 IF t->>'task_available' IS DISTINCT FROM 'true' OR second_claim->>'task_available' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Exclusive claim test failed'; END IF;
 f:=catalog_private.bulk_manager_failure(rid,(t->>'task_id')::uuid,(t->>'lease_token')::uuid,'NETWORK',30);
 IF f->>'success' IS DISTINCT FROM 'true' OR f->>'failed' IS DISTINCT FROM 'false' OR (f->>'consecutive_failures')::int<>1 THEN RAISE EXCEPTION 'Retry test failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM catalog_private.bulk_sync_queue WHERE run_id=rid AND status='retry_wait' AND next_page=1 AND lease_token IS NULL AND next_retry_at>clock_timestamp()) THEN RAISE EXCEPTION 'Retry checkpoint failed'; END IF;
END $$;
SELECT 'PASS' AS result,'budget, block, exclusive claim, retry checkpoint (sequential simulation)' AS scope;
ROLLBACK;
