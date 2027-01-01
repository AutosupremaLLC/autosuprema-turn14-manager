BEGIN;
CREATE TABLE IF NOT EXISTS catalog_private.manager_api_budget (
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 last_request timestamptz, hour_start timestamptz NOT NULL DEFAULT clock_timestamp(),
 day_start timestamptz NOT NULL DEFAULT clock_timestamp(), hour_count integer NOT NULL DEFAULT 0,
 day_count integer NOT NULL DEFAULT 0, blocked_until timestamptz
);
ALTER TABLE catalog_private.manager_api_budget ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_private.manager_api_budget FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
INSERT INTO catalog_private.manager_api_budget(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION catalog_private.manager_api_reserve(p_hour integer,p_day integer,p_block integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.manager_api_budget%ROWTYPE; t timestamptz; wait_s integer;
BEGIN
 IF p_hour IS NULL OR p_day IS NULL OR p_block IS NULL OR p_hour NOT BETWEEN 1 AND 3600 OR p_day NOT BETWEEN 1 AND 86400 OR p_block NOT BETWEEN 0 AND 86400 THEN RAISE EXCEPTION 'Invalid budget'; END IF;
 SELECT * INTO STRICT r FROM catalog_private.manager_api_budget WHERE id FOR UPDATE;
 t:=clock_timestamp();
 IF p_block>0 THEN UPDATE catalog_private.manager_api_budget SET blocked_until=greatest(blocked_until,t+make_interval(secs=>p_block)) WHERE id; RETURN jsonb_build_object('allowed',false,'retry_after',p_block); END IF;
 IF t>=r.hour_start+interval '1 hour' THEN r.hour_start:=t; r.hour_count:=0; END IF;
 IF t>=r.day_start+interval '24 hours' THEN r.day_start:=t; r.day_count:=0; END IF;
 wait_s:=greatest(0,ceil(extract(epoch FROM r.blocked_until-t))::integer,ceil(extract(epoch FROM r.last_request+interval '1 second'-t))::integer,CASE WHEN r.hour_count>=p_hour THEN ceil(extract(epoch FROM r.hour_start+interval '1 hour'-t))::integer ELSE 0 END,CASE WHEN r.day_count>=p_day THEN ceil(extract(epoch FROM r.day_start+interval '24 hours'-t))::integer ELSE 0 END);
 IF wait_s>0 THEN RETURN jsonb_build_object('allowed',false,'retry_after',wait_s); END IF;
 UPDATE catalog_private.manager_api_budget SET last_request=t,hour_start=r.hour_start,day_start=r.day_start,hour_count=r.hour_count+1,day_count=r.day_count+1 WHERE id;
 RETURN jsonb_build_object('allowed',true,'retry_after',0,'hour_count',r.hour_count+1,'day_count',r.day_count+1);
END; $$;
REVOKE ALL ON FUNCTION catalog_private.manager_api_reserve(integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.manager_api_reserve(integer,integer,integer) TO catalog_sync_writer;
COMMIT;
