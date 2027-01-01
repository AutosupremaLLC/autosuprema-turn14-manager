BEGIN;
-- Run once while production and sandbox workers are paused. No catalog changes.
CREATE TABLE IF NOT EXISTS catalog_private.manager_api_events_v13 (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 requested_at timestamptz NOT NULL,
 kind text NOT NULL CHECK(kind IN ('get','quote','token','other'))
);
CREATE INDEX IF NOT EXISTS manager_api_events_v13_time ON catalog_private.manager_api_events_v13(requested_at);
ALTER TABLE catalog_private.manager_api_events_v13 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_private.manager_api_events_v13 FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
CREATE TABLE IF NOT EXISTS catalog_private.manager_api_carry_v13 (
 id boolean PRIMARY KEY CHECK(id), installed_at timestamptz NOT NULL, prior_count integer NOT NULL
);
ALTER TABLE catalog_private.manager_api_carry_v13 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_private.manager_api_carry_v13 FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
-- Previous fixed-window history is unavailable. Carry its maximum configured daily allowance
-- for 24h, rather than assuming zero usage (including a possible preceding window).
INSERT INTO catalog_private.manager_api_carry_v13 VALUES(true,clock_timestamp(),6000) ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION catalog_private.manager_api_reserve_v13(p_hour integer,p_day integer,p_block integer,p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r catalog_private.manager_api_budget%ROWTYPE; t timestamptz; h int; d int; s int; q int; k int; carry int; carry_hour int; w int:=0; last_at timestamptz;
BEGIN
 IF p_hour IS NULL OR p_hour NOT BETWEEN 1 AND 4000 OR p_day IS NULL OR p_day NOT BETWEEN 1 AND 25000 OR p_block IS NULL OR p_block NOT BETWEEN 0 AND 86400 OR p_kind IS NULL OR p_kind NOT IN ('get','quote','token','other') THEN RAISE EXCEPTION 'Invalid budget'; END IF;
 SELECT * INTO STRICT r FROM catalog_private.manager_api_budget WHERE id FOR UPDATE;
 t:=clock_timestamp();
 IF p_block>0 THEN UPDATE catalog_private.manager_api_budget SET blocked_until=greatest(blocked_until,t+make_interval(secs=>p_block)) WHERE id; RETURN jsonb_build_object('allowed',false,'retry_after',p_block,'retry_ms',p_block*1000); END IF;
 DELETE FROM catalog_private.manager_api_events_v13 WHERE requested_at<=t-interval '24 hours';
 SELECT count(*) FILTER(WHERE requested_at>t-interval '1 hour'),count(*),count(*) FILTER(WHERE requested_at>t-interval '1 second'),count(*) FILTER(WHERE kind='quote' AND requested_at>t-interval '1 second'),count(*) FILTER(WHERE kind='token' AND requested_at>t-interval '1 minute'),max(requested_at) INTO h,d,s,q,k,last_at FROM catalog_private.manager_api_events_v13;
 SELECT CASE WHEN installed_at>t-interval '24 hours' THEN prior_count ELSE 0 END, CASE WHEN installed_at>t-interval '1 hour' THEN 600 ELSE 0 END INTO STRICT carry,carry_hour FROM catalog_private.manager_api_carry_v13 WHERE id;
 w:=greatest(0,coalesce(ceil(extract(epoch FROM r.blocked_until-t)*1000)::int,0),coalesce(ceil(extract(epoch FROM greatest(last_at,r.last_request)+interval '300 milliseconds'-t)*1000)::int,0));
 IF s>=4 OR (p_kind IN ('quote','other') AND s>=1) OR (p_kind='quote' AND q>=1) THEN w:=greatest(w,1000); END IF;
 IF p_kind='token' AND k>=8 THEN w:=greatest(w,60000); END IF;
 IF h+carry_hour>=p_hour OR d+carry>=p_day THEN w:=greatest(w,60000); END IF;
 IF w>0 THEN RETURN jsonb_build_object('allowed',false,'retry_after',ceil(w/1000.0),'retry_ms',w,'hour_count',h+carry_hour,'day_count',d+carry); END IF;
 INSERT INTO catalog_private.manager_api_events_v13(requested_at,kind) VALUES(t,p_kind);
 UPDATE catalog_private.manager_api_budget SET last_request=t WHERE id;
 RETURN jsonb_build_object('allowed',true,'retry_after',0,'retry_ms',0,'hour_count',h+carry_hour+1,'day_count',d+carry+1);
END; $$;
REVOKE ALL ON FUNCTION catalog_private.manager_api_reserve_v13(integer,integer,integer,text) FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.manager_api_reserve_v13(integer,integer,integer,text) TO catalog_sync_writer;
-- Older deployments share the same ledger; unknown calls use conservative spacing. 
-- Do not run older workers concurrently; wrapper preserves their lower configured caps.
CREATE OR REPLACE FUNCTION catalog_private.manager_api_reserve(p_hour integer,p_day integer,p_block integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT catalog_private.manager_api_reserve_v13(p_hour,p_day,p_block,'other') $$;
REVOKE ALL ON FUNCTION catalog_private.manager_api_reserve(integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role,catalog_sync_writer;
GRANT EXECUTE ON FUNCTION catalog_private.manager_api_reserve(integer,integer,integer) TO catalog_sync_writer;
COMMIT;
