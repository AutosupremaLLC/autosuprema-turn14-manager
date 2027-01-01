BEGIN;
CREATE OR REPLACE FUNCTION catalog_private.explorer_prod_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.explorer_prod_run%ROWTYPE; t catalog_private.explorer_prod_tasks%ROWTYPE; BEGIN
 SELECT * INTO r FROM catalog_private.explorer_prod_run WHERE id FOR UPDATE;
 IF r.status<>'running' OR r.blocked_until>now() THEN RETURN jsonb_build_object('status',r.status,'blocked_until',r.blocked_until); END IF;
 UPDATE catalog_private.explorer_prod_tasks SET status=CASE WHEN failures+1>=5 THEN 'failed' ELSE 'retry' END,lease=NULL,lease_until=NULL,failures=failures+1,retry_at=now()+interval '1 minute',error='LEASE_EXPIRED' WHERE status='processing' AND lease_until<=now();
 IF EXISTS(SELECT 1 FROM catalog_private.explorer_prod_tasks WHERE status='processing') THEN RETURN jsonb_build_object('status','busy'); END IF;
 UPDATE catalog_private.explorer_prod_tasks SET status='done',stage=5,lease=NULL,lease_until=NULL,retry_at=NULL,error=NULL WHERE stage=4 AND status IN ('pending','retry','failed');
 SELECT * INTO t FROM catalog_private.explorer_prod_tasks WHERE status='pending' OR (status='retry' AND retry_at<=now()) ORDER BY pages DESC,brand LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN
 IF NOT EXISTS(SELECT 1 FROM catalog_private.explorer_prod_tasks WHERE status IN ('pending','processing','retry')) THEN UPDATE catalog_private.explorer_prod_run SET status=CASE WHEN EXISTS(SELECT 1 FROM catalog_private.explorer_prod_tasks WHERE status='failed') THEN 'completed_with_errors' ELSE 'completed' END,updated_at=now() WHERE id; END IF;
 RETURN catalog_private.explorer_prod_status(); END IF;
 UPDATE catalog_private.explorer_prod_tasks SET status='processing',lease=gen_random_uuid(),lease_until=now()+interval '2 minutes',stage_started=coalesce(stage_started,now()) WHERE brand=t.brand RETURNING * INTO t;
 RETURN jsonb_build_object('brand',t.brand,'stage',(ARRAY['items','pricing','inventory','media'])[t.stage],'page',t.page,'lease',t.lease); END; $$;

CREATE TABLE IF NOT EXISTS catalog_private.explorer_media_lease(product uuid PRIMARY KEY REFERENCES catalog_private.explorer_prod_items(id) ON DELETE CASCADE, token uuid NOT NULL, expires_at timestamptz NOT NULL);
ALTER TABLE catalog_private.explorer_media_lease ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_private.explorer_media_lease FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
CREATE OR REPLACE FUNCTION catalog_private.explorer_media_prepare(p_actor uuid,p_product uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i catalog_private.explorer_prod_items%ROWTYPE; k uuid:=gen_random_uuid(); got uuid;
BEGIN
 PERFORM catalog_private.explorer_stock_prepare(p_actor,p_product);
 SELECT * INTO i FROM catalog_private.explorer_prod_items WHERE id=p_product FOR UPDATE;
 IF jsonb_array_length(i.photos)>0 OR i.media_at>now()-interval '7 days' THEN RETURN jsonb_build_object('status','cached','photos',i.photos); END IF;
 INSERT INTO catalog_private.explorer_media_lease VALUES(p_product,k,now()+interval '90 seconds') ON CONFLICT(product) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at WHERE catalog_private.explorer_media_lease.expires_at<=now() RETURNING token INTO got;
 IF got IS NULL THEN RETURN jsonb_build_object('status','busy'); END IF;
 RETURN jsonb_build_object('status','fetch','item',i.item,'token',got);
END; $$;
CREATE OR REPLACE FUNCTION catalog_private.explorer_media_finish(p_product uuid,p_token uuid,p_photos jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM 1 FROM catalog_private.explorer_prod_items WHERE id=p_product FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM catalog_private.explorer_media_lease WHERE product=p_product AND token=p_token AND expires_at>now()) THEN RAISE EXCEPTION 'Invalid media lease'; END IF;
 IF jsonb_typeof(p_photos) IS DISTINCT FROM 'array' OR jsonb_array_length(p_photos)>1 OR octet_length(p_photos::text)>4096 THEN RAISE EXCEPTION 'Invalid media'; END IF;
 UPDATE catalog_private.explorer_prod_items SET photos=CASE WHEN jsonb_array_length(photos)>0 THEN photos ELSE p_photos END,media_at=now() WHERE id=p_product RETURNING photos INTO result;
 DELETE FROM catalog_private.explorer_media_lease WHERE product=p_product AND token=p_token;
 RETURN jsonb_build_object('status','cached','photos',result);
END; $$;
REVOKE ALL ON FUNCTION catalog_private.explorer_media_prepare(uuid,uuid),catalog_private.explorer_media_finish(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.explorer_media_prepare(uuid,uuid),catalog_private.explorer_media_finish(uuid,uuid,jsonb) TO catalog_sync_writer;
COMMIT;
