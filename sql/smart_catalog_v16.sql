BEGIN;
ALTER TABLE catalog_private.explorer_prod_items ADD COLUMN IF NOT EXISTS hd_checked_at timestamptz;
ALTER TABLE catalog_private.explorer_prod_items ADD COLUMN IF NOT EXISTS hd_found boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION catalog_private.explorer_quote_prepare(p_actor uuid,p_product uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i catalog_private.explorer_prod_items%ROWTYPE; r catalog_private.explorer_prod_shipping_settings%ROWTYPE; req uuid; sale numeric; BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_actor AND active AND role IN ('admin','sales')) THEN RAISE EXCEPTION 'Access denied'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('explorer-quote:'||p_actor::text,0));
 IF EXISTS(SELECT 1 FROM catalog_private.explorer_prod_quotes WHERE actor=p_actor AND created_at>now()-interval '10 seconds') THEN RAISE EXCEPTION 'Wait before retry'; END IF;
 SELECT a.* INTO i FROM catalog_private.explorer_prod_items a JOIN catalog_private.explorer_prod_brands b USING(brand) WHERE a.id=p_product AND a.active AND b.allowed;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid product'; END IF;
 sale:=catalog_private.explorer_sale(i); IF sale IS NULL THEN RAISE EXCEPTION 'Price or availability not confirmed'; END IF;
 SELECT * INTO STRICT r FROM catalog_private.explorer_prod_shipping_settings WHERE id;
 INSERT INTO catalog_private.explorer_prod_quotes(actor,product,mode,amount,sale) VALUES(p_actor,p_product,r.mode,r.amount,sale) RETURNING id INTO req;
 RETURN jsonb_build_object('request_id',req,'items',jsonb_build_array(jsonb_build_object('item_identifier',i.item,'quantity',1)),'recipient','{"name":"Autosuprema","company":"Autosuprema","address":"CARR 103 KM 6.2 Int.","address_2":"","city":"Cabo Rojo","state":"","country":"PR","zip":"00623","phone_number":"7873941757","is_shop_address":false}'::jsonb); END; $$;
CREATE OR REPLACE FUNCTION catalog_private.explorer_quote_finish(p_id uuid,p_summary jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.explorer_prod_quotes%ROWTYPE; c numeric; extra numeric; v_result jsonb; BEGIN
 SELECT * INTO r FROM catalog_private.explorer_prod_quotes WHERE id=p_id FOR UPDATE; IF NOT FOUND OR r.result IS NOT NULL OR r.created_at<now()-interval '5 minutes' THEN RAISE EXCEPTION 'Invalid quote'; END IF;
 c:=(p_summary->>'shipping')::numeric+(p_summary->>'fees')::numeric; IF c IS NULL OR c<0 OR c>100000 THEN RAISE EXCEPTION 'Invalid shipping'; END IF;
 extra:=CASE r.mode WHEN 'percentage' THEN round(c*r.amount/100,2) WHEN 'fixed' THEN r.amount ELSE 0 END;
 v_result:=jsonb_build_object('environment',CASE WHEN p_summary->>'environment'='sandbox' THEN 'sandbox' ELSE 'production' END,'id',r.id,'total',c+extra,'sale',r.sale,'price_with_shipping',r.sale+c+extra,'shipments',p_summary->'shipments');
 UPDATE catalog_private.explorer_prod_quotes SET result=v_result WHERE id=p_id; RETURN v_result; END; $$;
CREATE OR REPLACE FUNCTION catalog_private.explorer_media_prepare(p_actor uuid,p_product uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i catalog_private.explorer_prod_items%ROWTYPE; k uuid:=gen_random_uuid(); got uuid;
BEGIN
 PERFORM catalog_private.explorer_stock_prepare(p_actor,p_product);
 SELECT * INTO i FROM catalog_private.explorer_prod_items WHERE id=p_product FOR UPDATE;
 IF i.hd_checked_at IS NOT NULL AND (i.hd_found OR i.hd_checked_at>now()-interval '7 days') THEN RETURN jsonb_build_object('status','cached','photos',i.photos); END IF;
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
 UPDATE catalog_private.explorer_prod_items SET photos=CASE WHEN jsonb_array_length(p_photos)>0 THEN p_photos ELSE photos END,hd_checked_at=now(),hd_found=jsonb_array_length(p_photos)>0,media_at=now() WHERE id=p_product RETURNING photos INTO result;
 DELETE FROM catalog_private.explorer_media_lease WHERE product=p_product AND token=p_token;
 RETURN jsonb_build_object('status','cached','photos',result);
END; $$;
CREATE OR REPLACE FUNCTION public.ams_explorer_search(p_query text DEFAULT '',p_mode text DEFAULT 'part',p_offset int DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q text:=lower(btrim(coalesce(p_query,''))); result jsonb; BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active AND role IN ('admin','sales')) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF p_mode NOT IN ('part','keyword') OR length(q)>100 OR p_offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid search'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]') INTO result FROM (
 SELECT i.id,i.part,i.name,i.description,i.category,i.subcategory,b.name AS brand,i.photos,i.detail,(i.hd_found OR coalesce(i.hd_checked_at>now()-interval '7 days',false)) AS hd_cached,i.pricing_at AS price_checked,i.inventory_at AS inventory_checked,catalog_private.explorer_sale(i) AS sale,catalog_private.explorer_stock(i) AS stock_status
 FROM catalog_private.explorer_prod_items i JOIN catalog_private.explorer_prod_brands b USING(brand) WHERE i.active AND b.allowed AND i.can_purchase AND i.cost>0 AND (i.has_map=false OR (i.has_map AND i.map>0)) AND i.part<>'' AND (q='' OR lower(i.part)=q OR lower(i.sku)=q OR strpos(lower(i.part),q)>0 OR strpos(lower(i.sku),q)>0 OR (p_mode='keyword' AND (to_tsvector('simple'::regconfig,i.part||' '||i.sku||' '||i.name||' '||i.description||' '||i.category||' '||i.subcategory) @@ plainto_tsquery('simple'::regconfig,q) OR strpos(lower(b.name),q)>0))) ORDER BY CASE WHEN lower(i.part)=q OR lower(i.sku)=q THEN 0 ELSE 1 END,i.part,i.id LIMIT 31 OFFSET p_offset)z;
 RETURN result; END; $$;
COMMIT;
