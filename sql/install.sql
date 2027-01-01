BEGIN;
CREATE OR REPLACE FUNCTION catalog_private.bulk_manager_status()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT to_jsonb(r) - 'supplier_id' - 'configuration' || jsonb_build_object('tasks', (SELECT coalesce(jsonb_agg(jsonb_build_object('brand_id',b.external_brand_id,'brand_name',b.external_brand_name,'status',q.status,'next_page',q.next_page,'total_pages',q.total_pages,'products_processed',q.products_processed,'next_retry_at',q.next_retry_at,'error',q.last_error_code) ORDER BY q.priority,q.id),'[]'::jsonb) FROM catalog_private.bulk_sync_queue q JOIN catalog_private.supplier_brands b ON b.id=q.supplier_brand_id WHERE q.run_id=r.id)) FROM catalog_private.bulk_sync_runs r JOIN catalog_private.suppliers s ON s.id=r.supplier_id WHERE s.code='turn14' AND r.api_environment='test' ORDER BY (r.status IN ('pending','running','paused')) DESC,r.created_at DESC LIMIT 1),'null'::jsonb);
$$;
CREATE OR REPLACE FUNCTION catalog_private.bulk_manager_failure(p_run uuid,p_task uuid,p_token uuid,p_code text,p_delay integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.bulk_sync_runs%ROWTYPE; q catalog_private.bulk_sync_queue%ROWTYPE; n integer; t timestamptz; terminal boolean;
BEGIN
 IF p_code IS NULL OR p_code NOT IN ('RATE_LIMIT','UPSTREAM','INVALID_PAGE','NETWORK') OR p_delay IS NULL OR p_delay NOT BETWEEN 30 AND 86400 THEN RAISE EXCEPTION 'Invalid retry parameters'; END IF;
 SELECT x.* INTO r FROM catalog_private.bulk_sync_runs x JOIN catalog_private.suppliers s ON s.id=x.supplier_id WHERE x.id=p_run AND x.api_environment='test' AND s.code='turn14' FOR UPDATE OF x;
 IF NOT FOUND OR r.status NOT IN ('running','paused') THEN RAISE EXCEPTION 'Invalid run'; END IF;
 SELECT * INTO q FROM catalog_private.bulk_sync_queue WHERE id=p_task AND run_id=p_run FOR UPDATE;
 t:=clock_timestamp();
 IF NOT FOUND OR q.status<>'processing' OR p_token IS NULL OR q.lease_token IS DISTINCT FROM p_token OR q.lease_expires_at<=t THEN RAISE EXCEPTION 'Invalid lease'; END IF;
 n:=q.consecutive_failures+1; terminal:=n>=5;
 UPDATE catalog_private.bulk_sync_queue SET status=CASE WHEN terminal THEN 'failed' ELSE 'retry_wait' END, consecutive_failures=n,lease_token=NULL,lease_expires_at=NULL,next_retry_at=CASE WHEN terminal THEN NULL ELSE t+make_interval(secs=>greatest(p_delay,30*(2^least(n-1,3))::integer)) END,last_error_code=p_code,last_error_message='Sandbox page fetch failed',completed_at=CASE WHEN terminal THEN t ELSE NULL END,last_activity_at=t,updated_at=t WHERE id=q.id;
 UPDATE catalog_private.bulk_sync_runs SET failed_brands=failed_brands+CASE WHEN terminal THEN 1 ELSE 0 END,last_activity_at=t,updated_at=t WHERE id=r.id;
 RETURN jsonb_build_object('success',true,'failed',terminal,'consecutive_failures',n);
END; $$;
REVOKE ALL ON FUNCTION catalog_private.bulk_manager_status(),catalog_private.bulk_manager_failure(uuid,uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role,catalog_sync_probe,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.bulk_manager_status(),catalog_private.bulk_manager_failure(uuid,uuid,uuid,text,integer) TO catalog_sync_writer;
COMMIT;
