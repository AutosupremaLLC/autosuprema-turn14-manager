BEGIN;
-- Reconcile approved-only runs before claiming and committing. Preserve receipts.
CREATE OR REPLACE FUNCTION catalog_private.manager_reconcile_approved(p_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.bulk_sync_runs%ROWTYPE; n integer;
BEGIN
 SELECT * INTO STRICT r FROM catalog_private.bulk_sync_runs WHERE id=p_run FOR UPDATE;
 IF r.api_environment<>'test' OR NOT EXISTS(SELECT 1 FROM catalog_private.suppliers WHERE id=r.supplier_id AND code='turn14') THEN RAISE EXCEPTION 'Invalid run'; END IF;
 IF r.status NOT IN ('running','paused') OR r.configuration->>'approved_only' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('skipped',0); END IF;
 UPDATE catalog_private.bulk_sync_queue q SET status='skipped',lease_token=NULL,lease_expires_at=NULL,next_retry_at=NULL,last_error_code='APPROVAL_CHANGED',last_error_message='Brand no longer approved',completed_at=clock_timestamp(),updated_at=clock_timestamp(),last_activity_at=clock_timestamp()
 FROM catalog_private.supplier_brands b WHERE q.run_id=r.id AND q.supplier_brand_id=b.id AND q.status IN ('pending','processing','retry_wait') AND (NOT b.active OR b.authorization_status IS DISTINCT FROM 'approved');
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE catalog_private.bulk_sync_runs SET skipped_brands=skipped_brands+n,updated_at=clock_timestamp(),last_activity_at=clock_timestamp() WHERE id=r.id;
 RETURN jsonb_build_object('skipped',n);
END $$;
CREATE OR REPLACE FUNCTION catalog_private.manager_create_approved_run()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids text[]; r jsonb; rid uuid;
BEGIN
 SELECT array_agg(b.external_brand_id ORDER BY b.external_brand_id) INTO ids FROM catalog_private.supplier_brands b JOIN catalog_private.suppliers s ON s.id=b.supplier_id WHERE s.code='turn14' AND s.active AND b.api_environment='test' AND b.active AND b.authorization_status='approved';
 IF coalesce(cardinality(ids),0)=0 THEN RAISE EXCEPTION 'No approved brands'; END IF;
 r:=catalog_private.create_bulk_sync_run('selected_brands',ids); rid:=(r->>'run_id')::uuid;
 IF (r->>'eligible_brands')::integer<>cardinality(ids) OR EXISTS(SELECT 1 FROM catalog_private.bulk_sync_queue q JOIN catalog_private.supplier_brands b ON b.id=q.supplier_brand_id WHERE q.run_id=rid AND (NOT b.active OR b.authorization_status IS DISTINCT FROM 'approved')) THEN RAISE EXCEPTION 'Authorization changed; refresh brands'; END IF;
 UPDATE catalog_private.bulk_sync_runs SET configuration=configuration||jsonb_build_object('approved_only',true) WHERE id=rid;
 RETURN r||jsonb_build_object('approved_snapshot',true);
END $$;
-- Commit guard uses same lock order as original commit (run, task, advisory, brand).
CREATE OR REPLACE FUNCTION catalog_private.manager_commit_page(p_run uuid,p_task uuid,p_token uuid,p_page integer,p_total integer,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.bulk_sync_runs%ROWTYPE; q catalog_private.bulk_sync_queue%ROWTYPE; b catalog_private.supplier_brands%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM catalog_private.bulk_sync_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO STRICT q FROM catalog_private.bulk_sync_queue WHERE id=p_task AND run_id=p_run FOR UPDATE;
 IF r.configuration->>'approved_only'='true' AND NOT EXISTS(SELECT 1 FROM catalog_private.bulk_sync_page_commits WHERE task_id=p_task AND page_number=p_page) THEN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('catalog:turn14:test:products',0));
 SELECT * INTO STRICT b FROM catalog_private.supplier_brands WHERE id=q.supplier_brand_id FOR UPDATE;
 IF NOT b.active OR b.authorization_status IS DISTINCT FROM 'approved' THEN
 RETURN jsonb_build_object('authorization_changed',true,'reconciliation',catalog_private.manager_reconcile_approved(p_run)); END IF;
 END IF;
 RETURN catalog_private.commit_bulk_sync_page(p_run,p_task,p_token,p_page,p_total,p_items);
END $$;
-- Budget exhaustion is not a failed product fetch. Release lease without consuming failure allowance.
CREATE OR REPLACE FUNCTION catalog_private.manager_defer_budget(p_run uuid,p_task uuid,p_token uuid,p_delay integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.bulk_sync_runs%ROWTYPE; n integer;
BEGIN
 IF p_delay IS NULL OR p_delay NOT BETWEEN 1 AND 86400 THEN RAISE EXCEPTION 'Invalid delay'; END IF;
 SELECT * INTO STRICT r FROM catalog_private.bulk_sync_runs WHERE id=p_run FOR UPDATE;
 IF r.api_environment<>'test' OR r.status NOT IN ('running','paused') OR NOT EXISTS(SELECT 1 FROM catalog_private.suppliers WHERE id=r.supplier_id AND code='turn14') THEN RAISE EXCEPTION 'Invalid run'; END IF;
 UPDATE catalog_private.bulk_sync_queue SET status='retry_wait',lease_token=NULL,lease_expires_at=NULL,next_retry_at=clock_timestamp()+make_interval(secs=>p_delay),last_error_code='API_BUDGET',last_error_message='Waiting for API budget',updated_at=clock_timestamp(),last_activity_at=clock_timestamp() WHERE id=p_task AND run_id=p_run AND status='processing' AND lease_token=p_token AND lease_expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Invalid lease'; END IF;
 RETURN jsonb_build_object('success',true,'deferred',true,'retry_after',p_delay);
END $$;
REVOKE ALL ON FUNCTION catalog_private.manager_reconcile_approved(uuid),catalog_private.manager_commit_page(uuid,uuid,uuid,integer,integer,jsonb),catalog_private.manager_defer_budget(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role,catalog_sync_probe,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.manager_reconcile_approved(uuid),catalog_private.manager_commit_page(uuid,uuid,uuid,integer,integer,jsonb),catalog_private.manager_defer_budget(uuid,uuid,uuid,integer) TO catalog_sync_writer;
COMMIT;
