BEGIN;
ALTER TABLE catalog_private.explorer_prod_items ADD COLUMN IF NOT EXISTS media_cache_reset_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE catalog_private.explorer_prod_items ADD COLUMN IF NOT EXISTS dimensions jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE OR REPLACE FUNCTION catalog_private.explorer_prod_commit(p_lease uuid,p_total int,p_rows jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t catalog_private.explorer_prod_tasks%ROWTYPE; n int; ts timestamptz:=clock_timestamp(); last_page boolean; BEGIN
 PERFORM 1 FROM catalog_private.explorer_prod_run WHERE id FOR UPDATE;
 SELECT * INTO t FROM catalog_private.explorer_prod_tasks WHERE lease=p_lease AND status='processing' FOR UPDATE;
 IF NOT FOUND OR t.lease_until<=now() THEN RAISE EXCEPTION 'Invalid lease'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR octet_length(p_rows::text)>15000000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
 n:=jsonb_array_length(p_rows);
 IF p_total IS NULL OR p_total<0 OR p_total>100000 OR t.page>greatest(p_total,1) OR (t.total IS NOT NULL AND t.total<>p_total) OR n>1000 OR (n=0 AND (t.page<>1 OR p_total>1)) OR (p_total=0 AND n>0) THEN RAISE EXCEPTION 'Invalid pagination'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) x WHERE x->>'item' IS NULL OR x->>'item' !~ '^[0-9]+G?$') OR (SELECT count(DISTINCT x->>'item') FROM jsonb_array_elements(p_rows)x)<>n THEN RAISE EXCEPTION 'Invalid item IDs'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows)x JOIN catalog_private.explorer_prod_items i ON i.item=x->>'item' WHERE i.brand<>t.brand) THEN RAISE EXCEPTION 'Brand conflict'; END IF;
 IF t.stage=1 THEN
 INSERT INTO catalog_private.explorer_prod_items(item,brand,active,part,sku,name,description,category,subcategory,items_at,photos,dimensions)
 SELECT x.item,t.brand,x.active,x.part,x.sku,x.name,x.description,x.category,x.subcategory,ts,CASE WHEN x.thumbnail IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(x.thumbnail) END,coalesce(x.dimensions,'[]'::jsonb) FROM jsonb_to_recordset(p_rows) x(item text,active boolean,part text,sku text,name text,description text,category text,subcategory text,thumbnail text,dimensions jsonb)
 ON CONFLICT(item) DO UPDATE SET active=excluded.active,part=excluded.part,sku=excluded.sku,name=excluded.name,description=excluded.description,category=excluded.category,subcategory=excluded.subcategory,items_at=ts,photos=CASE WHEN jsonb_array_length(explorer_prod_items.photos)>0 THEN explorer_prod_items.photos ELSE excluded.photos END,dimensions=CASE WHEN jsonb_array_length(excluded.dimensions)>0 THEN excluded.dimensions ELSE explorer_prod_items.dimensions END;
 ELSIF t.stage=2 THEN UPDATE catalog_private.explorer_prod_items i SET cost=x.cost,map=x.map,has_map=x.has_map,can_purchase=x.can_purchase,pricing_at=ts FROM jsonb_to_recordset(p_rows)x(item text,cost numeric,map numeric,has_map boolean,can_purchase boolean) WHERE i.item=x.item AND i.brand=t.brand;
 ELSIF t.stage=3 THEN UPDATE catalog_private.explorer_prod_items i SET warehouse=x.warehouse,manufacturer=x.manufacturer,inventory_at=ts FROM jsonb_to_recordset(p_rows)x(item text,warehouse int,manufacturer int) WHERE i.item=x.item AND i.brand=t.brand;
 ELSE UPDATE catalog_private.explorer_prod_items i SET photos=x.photos,detail=x.detail,media_at=ts FROM jsonb_to_recordset(p_rows)x(item text,photos jsonb,detail text) WHERE i.item=x.item AND i.brand=t.brand; END IF;
 last_page:=t.page>=greatest(p_total,1);
 IF last_page THEN
 IF t.stage=1 THEN UPDATE catalog_private.explorer_prod_items SET active=false WHERE brand=t.brand AND (items_at IS NULL OR items_at<t.stage_started);
 ELSIF t.stage=2 THEN UPDATE catalog_private.explorer_prod_items SET can_purchase=false WHERE brand=t.brand AND (pricing_at IS NULL OR pricing_at<t.stage_started);
 ELSIF t.stage=3 THEN UPDATE catalog_private.explorer_prod_items SET warehouse=NULL,manufacturer=NULL,inventory_at=NULL WHERE brand=t.brand AND (inventory_at IS NULL OR inventory_at<t.stage_started);
 ELSE UPDATE catalog_private.explorer_prod_items SET photos='[]',detail='',media_at=NULL WHERE brand=t.brand AND (media_at IS NULL OR media_at<t.stage_started); END IF;
 END IF;
 UPDATE catalog_private.explorer_prod_tasks SET stage=CASE WHEN last_page THEN stage+1 ELSE stage END,page=CASE WHEN last_page THEN 1 ELSE page+1 END,total=CASE WHEN last_page THEN NULL ELSE p_total END,pages=pages+1,records=records+n,status=CASE WHEN last_page AND stage=4 THEN 'done' ELSE 'pending' END,lease=NULL,lease_until=NULL,failures=0,retry_at=NULL,error=NULL,stage_started=CASE WHEN last_page THEN NULL ELSE stage_started END WHERE brand=t.brand;
 UPDATE catalog_private.explorer_prod_run SET updated_at=now() WHERE id;
 RETURN jsonb_build_object('status','committed','brand',t.brand,'stage',t.stage,'page',t.page,'records',n); END; $$;
CREATE OR REPLACE FUNCTION catalog_private.explorer_media_prepare(p_actor uuid,p_product uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i catalog_private.explorer_prod_items%ROWTYPE; k uuid:=gen_random_uuid(); got uuid;
BEGIN
 PERFORM catalog_private.explorer_stock_prepare(p_actor,p_product);
 SELECT * INTO i FROM catalog_private.explorer_prod_items WHERE id=p_product FOR UPDATE;
 IF jsonb_array_length(i.photos)>0 OR i.media_at>now()-interval '7 days' AND i.media_at>=i.media_cache_reset_at THEN RETURN jsonb_build_object('status','cached','photos',i.photos); END IF;
 INSERT INTO catalog_private.explorer_media_lease VALUES(p_product,k,now()+interval '90 seconds') ON CONFLICT(product) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at WHERE catalog_private.explorer_media_lease.expires_at<=now() RETURNING token INTO got;
 IF got IS NULL THEN RETURN jsonb_build_object('status','busy'); END IF;
 RETURN jsonb_build_object('status','fetch','item',i.item,'token',got);
END; $$;
COMMIT;
