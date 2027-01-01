BEGIN;
CREATE OR REPLACE FUNCTION catalog_private.explorer_sale(p catalog_private.explorer_prod_items) RETURNS numeric LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN p.can_purchase AND p.cost>0 AND p.pricing_at>=now()-interval '48 hours' AND (p.has_map=false OR (p.has_map AND p.map>0)) THEN ceil(greatest(p.cost*(1+r.markup/100),CASE WHEN p.has_map THEN p.map ELSE 0 END)) END FROM catalog_private.explorer_prod_rules r WHERE (scope='global' AND target='*') OR (scope='brand' AND target=p.brand) OR (scope='category' AND target=p.category) OR (scope='product' AND target=p.id::text) ORDER BY CASE scope WHEN 'product' THEN 1 WHEN 'brand' THEN 2 WHEN 'category' THEN 3 ELSE 4 END LIMIT 1;
$$;
CREATE OR REPLACE FUNCTION catalog_private.explorer_stock(p catalog_private.explorer_prod_items) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$ SELECT CASE WHEN p.inventory_at IS NULL OR p.inventory_at<now()-interval '24 hours' THEN 'unknown' WHEN p.warehouse>0 THEN 'warehouse' WHEN p.warehouse=0 AND p.manufacturer>0 THEN 'manufacturer' WHEN p.warehouse=0 AND p.manufacturer=0 THEN 'out' ELSE 'unknown' END $$;
CREATE OR REPLACE FUNCTION catalog_private.explorer_quote_finish(p_id uuid,p_summary jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.explorer_prod_quotes%ROWTYPE; c numeric; extra numeric; v_result jsonb; BEGIN
 SELECT * INTO r FROM catalog_private.explorer_prod_quotes WHERE id=p_id FOR UPDATE; IF NOT FOUND OR r.result IS NOT NULL OR r.created_at<now()-interval '5 minutes' THEN RAISE EXCEPTION 'Invalid quote'; END IF;
 c:=(p_summary->>'shipping')::numeric+(p_summary->>'fees')::numeric; IF c IS NULL OR c<0 OR c>100000 THEN RAISE EXCEPTION 'Invalid shipping'; END IF;
 extra:=CASE r.mode WHEN 'percentage' THEN round(c*r.amount/100,2) WHEN 'fixed' THEN r.amount ELSE 0 END;
 v_result:=jsonb_build_object('environment',CASE WHEN p_summary->>'environment'='sandbox' THEN 'sandbox' ELSE 'production' END,'id',r.id,'total',ceil(c+extra),'sale',ceil(r.sale),'price_with_shipping',ceil(r.sale)+ceil(c+extra),'shipments',p_summary->'shipments');
 UPDATE catalog_private.explorer_prod_quotes SET result=v_result WHERE id=p_id; RETURN v_result; END; $$;
CREATE OR REPLACE FUNCTION public.ams_explorer_search_v17(p_query text DEFAULT '',p_mode text DEFAULT 'part',p_offset int DEFAULT 0,p_in_stock boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q text:=lower(btrim(coalesce(p_query,''))); result jsonb; BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active AND role IN ('admin','sales')) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF p_mode NOT IN ('part','keyword') OR length(q)>100 OR p_offset NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Invalid search'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(z)),'[]') INTO result FROM (
 SELECT i.id,i.part,i.name,i.description,i.category,i.subcategory,b.name AS brand,i.photos,i.detail,(i.hd_found OR coalesce(i.hd_checked_at>now()-interval '7 days',false)) AS hd_cached,i.pricing_at AS price_checked,i.inventory_at AS inventory_checked,catalog_private.explorer_sale(i) AS sale,catalog_private.explorer_stock(i) AS stock_status
 FROM catalog_private.explorer_prod_items i JOIN catalog_private.explorer_prod_brands b USING(brand) WHERE (NOT coalesce(p_in_stock,false) OR catalog_private.explorer_stock(i)='warehouse') AND i.active AND b.allowed AND i.can_purchase AND i.cost>0 AND (i.has_map=false OR (i.has_map AND i.map>0)) AND i.part<>'' AND (q='' OR lower(i.part)=q OR lower(i.sku)=q OR strpos(lower(i.part),q)>0 OR strpos(lower(i.sku),q)>0 OR (p_mode='keyword' AND (to_tsvector('simple'::regconfig,i.part||' '||i.sku||' '||i.name||' '||i.description||' '||i.category||' '||i.subcategory) @@ plainto_tsquery('simple'::regconfig,q) OR strpos(lower(b.name),q)>0))) ORDER BY CASE WHEN lower(i.part)=q OR lower(i.sku)=q THEN 0 ELSE 1 END,i.part,i.id LIMIT 31 OFFSET p_offset)z;
 RETURN result; END; $$;
REVOKE ALL ON FUNCTION public.ams_explorer_search_v17(text,text,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ams_explorer_search_v17(text,text,integer,boolean) TO authenticated;
COMMIT;
