BEGIN;
CREATE OR REPLACE FUNCTION catalog_private.sandbox_enrichment_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('item',s->>'external_item_id','part',s->>'external_part_number','components',coalesce(c.data,'{}'::jsonb))),'[]'::jsonb)
 FROM jsonb_array_elements(catalog_private.sandbox_enrichment_sample()) s
 LEFT JOIN LATERAL (
 SELECT jsonb_object_agg(e.component,jsonb_build_object('payload',e.payload,'fetched_at',e.fetched_at)) AS data
 FROM catalog_private.sandbox_enrichment e
 JOIN catalog_private.supplier_product_staging p ON p.id=e.staging_id
 JOIN catalog_private.supplier_brands b ON b.id=p.supplier_brand_id
 JOIN catalog_private.suppliers u ON u.id=b.supplier_id
 WHERE u.code='turn14' AND b.api_environment='test' AND b.external_brand_id='212' AND p.external_item_id=s->>'external_item_id' AND p.active AND b.active AND b.authorization_status='approved'
 ) c ON true;
$$;
REVOKE ALL ON FUNCTION catalog_private.sandbox_enrichment_status() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION catalog_private.sandbox_enrichment_status() TO catalog_sync_writer;
COMMIT;
