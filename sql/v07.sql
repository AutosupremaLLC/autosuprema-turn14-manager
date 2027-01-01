BEGIN;
CREATE TABLE catalog_private.sandbox_markup_rules (
 scope text NOT NULL CHECK(scope IN ('global','brand','category','product')),
 target text NOT NULL CHECK(length(target) BETWEEN 1 AND 200),
 markup numeric(8,2) NOT NULL CHECK(markup BETWEEN 0 AND 1000),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(scope,target),
 CHECK(scope <> 'global' OR target='*')
);
CREATE TABLE catalog_private.sandbox_markup_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, scope text NOT NULL,target text NOT NULL, old_markup numeric,new_markup numeric, changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE catalog_private.sandbox_markup_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_private.sandbox_markup_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_private.sandbox_markup_rules,catalog_private.sandbox_markup_history FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
INSERT INTO catalog_private.sandbox_markup_rules(scope,target,markup) VALUES('global','*',25);
INSERT INTO catalog_private.sandbox_markup_history(scope,target,new_markup) VALUES('global','*',25);
CREATE FUNCTION catalog_private.sandbox_markup_set(s text,t text,m numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_m numeric;
BEGIN
 IF s IS NULL OR s NOT IN ('global','brand','category','product') OR t IS NULL OR length(t) NOT BETWEEN 1 AND 200 OR (s='global' AND (t<>'*' OR m IS NULL)) OR (m IS NOT NULL AND (m<0 OR m>1000 OR m<>round(m,2))) THEN RAISE EXCEPTION 'Invalid rule'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('sandbox_markup_rules'));
 SELECT markup INTO old_m FROM catalog_private.sandbox_markup_rules WHERE scope=s AND target=t;
 IF old_m IS DISTINCT FROM m THEN
 IF m IS NULL THEN DELETE FROM catalog_private.sandbox_markup_rules WHERE scope=s AND target=t;
 ELSE INSERT INTO catalog_private.sandbox_markup_rules(scope,target,markup) VALUES(s,t,m) ON CONFLICT(scope,target) DO UPDATE SET markup=excluded.markup,updated_at=now(); END IF;
 INSERT INTO catalog_private.sandbox_markup_history(scope,target,old_markup,new_markup) VALUES(s,t,old_m,m);
 END IF;
 RETURN jsonb_build_object('success',true,'environment','test','commercial_publication',false);
END; $$;
CREATE FUNCTION catalog_private.sandbox_markup_preview() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('rules',(SELECT jsonb_agg(to_jsonb(r) ORDER BY scope,target) FROM catalog_private.sandbox_markup_rules r),'history',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY id DESC) FROM (SELECT * FROM catalog_private.sandbox_markup_history ORDER BY id DESC LIMIT 30) h),'[]'::jsonb),'products',coalesce((SELECT jsonb_agg(x || jsonb_build_object('brand',b.external_brand_id,'category',p.category_name)) FROM jsonb_array_elements(catalog_private.sandbox_enrichment_status()) x JOIN catalog_private.supplier_product_staging p ON p.external_item_id=x->>'item' JOIN catalog_private.supplier_brands b ON b.id=p.supplier_brand_id JOIN catalog_private.suppliers u ON u.id=b.supplier_id WHERE u.code='turn14' AND b.api_environment='test' AND b.external_brand_id='212'),'[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION catalog_private.sandbox_markup_set(text,text,numeric),catalog_private.sandbox_markup_preview() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION catalog_private.sandbox_markup_set(text,text,numeric),catalog_private.sandbox_markup_preview() TO catalog_sync_writer;
COMMIT;
