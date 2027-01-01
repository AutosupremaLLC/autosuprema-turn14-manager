BEGIN;
-- Approved-only snapshot; existing create engine retains its integrity gate.
CREATE OR REPLACE FUNCTION catalog_private.manager_create_approved_run()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids text[]; r jsonb;
BEGIN
 SELECT array_agg(b.external_brand_id ORDER BY b.external_brand_id) INTO ids
 FROM catalog_private.supplier_brands b JOIN catalog_private.suppliers s ON s.id=b.supplier_id
 WHERE s.code='turn14' AND s.active AND b.api_environment='test' AND b.active AND b.authorization_status='approved';
 IF coalesce(cardinality(ids),0)=0 THEN RAISE EXCEPTION 'No approved brands'; END IF;
 r:=catalog_private.create_bulk_sync_run('selected_brands',ids);
 IF (r->>'eligible_brands')::integer<>cardinality(ids) THEN RAISE EXCEPTION 'Authorization changed; refresh brands'; END IF;
 RETURN r || jsonb_build_object('approved_snapshot',true);
END $$;
CREATE OR REPLACE FUNCTION catalog_private.manager_approved_summary()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('approved',count(*) FILTER(WHERE b.authorization_status='approved'),'unknown',count(*) FILTER(WHERE b.authorization_status='unknown'),'not_approved',count(*) FILTER(WHERE b.authorization_status='not_approved')) FROM catalog_private.supplier_brands b JOIN catalog_private.suppliers s ON s.id=b.supplier_id WHERE s.code='turn14' AND s.active AND b.api_environment='test' AND b.active;
$$;
REVOKE ALL ON FUNCTION catalog_private.manager_create_approved_run(),catalog_private.manager_approved_summary() FROM PUBLIC,anon,authenticated,service_role,catalog_sync_probe,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.manager_create_approved_run(),catalog_private.manager_approved_summary() TO catalog_sync_writer;
COMMIT;
