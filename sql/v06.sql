BEGIN;
CREATE TABLE catalog_private.sandbox_enrichment (
 staging_id uuid NOT NULL REFERENCES catalog_private.supplier_product_staging(id),
 component text NOT NULL CHECK(component IN ('pricing','inventory','media')),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 fetched_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(staging_id,component)
);
ALTER TABLE catalog_private.sandbox_enrichment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_private.sandbox_enrichment FROM PUBLIC,anon,authenticated,catalog_sync_writer;
CREATE FUNCTION catalog_private.save_sandbox_enrichment(p_item text,p_component text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_at timestamptz;
BEGIN
 IF p_component IS NULL OR p_component NOT IN ('pricing','inventory','media') OR p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR p_payload->>'id' IS DISTINCT FROM p_item OR octet_length(p_payload::text)>2000000 THEN RAISE EXCEPTION 'Invalid enrichment'; END IF;
 SELECT p.id INTO STRICT v_id FROM catalog_private.supplier_product_staging p JOIN catalog_private.supplier_brands b ON b.id=p.supplier_brand_id JOIN catalog_private.suppliers s ON s.id=b.supplier_id WHERE s.code='turn14' AND b.api_environment='test' AND b.external_brand_id='212' AND p.external_item_id=p_item AND p.active AND b.active AND b.authorization_status='approved';
 INSERT INTO catalog_private.sandbox_enrichment(staging_id,component,payload) VALUES(v_id,p_component,p_payload) ON CONFLICT(staging_id,component) DO UPDATE SET payload=excluded.payload,fetched_at=clock_timestamp() RETURNING fetched_at INTO v_at;
 RETURN jsonb_build_object('success',true,'environment','test','item',p_item,'component',p_component,'fetched_at',v_at,'commercial_publication',false);
END; $$;
REVOKE ALL ON FUNCTION catalog_private.save_sandbox_enrichment(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION catalog_private.save_sandbox_enrichment(text,text,jsonb) TO catalog_sync_writer;
CREATE FUNCTION catalog_private.sandbox_enrichment_sample() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT p.external_item_id,p.external_part_number FROM catalog_private.supplier_product_staging p JOIN catalog_private.supplier_brands b ON b.id=p.supplier_brand_id JOIN catalog_private.suppliers s ON s.id=b.supplier_id WHERE s.code='turn14' AND b.api_environment='test' AND b.external_brand_id='212' AND b.authorization_status='approved' AND b.active AND p.active ORDER BY (p.external_item_id='154253') DESC,p.external_item_id LIMIT 10) q;
$$;
REVOKE ALL ON FUNCTION catalog_private.sandbox_enrichment_sample() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION catalog_private.sandbox_enrichment_sample() TO catalog_sync_writer;
COMMIT;
