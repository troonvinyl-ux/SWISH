-- Rollback-only negative production activation verification. No user data or production route change.
begin;
create function pg_temp.swish_edge_missing_benchmark_probe() returns text language plpgsql as $$
declare actor uuid;rev integer;
begin
 select user_id into actor from public.swish_platform_owners limit 1;
 if actor is null then return 'BLOCKED: no trusted owner row'; end if;
 select revision into rev from public.swish_edge_control where id;
 begin
  perform public.swish_edge_set_control(actor,'promote','quad-2.0.2-production',gen_random_uuid(),'Negative missing-benchmark activation probe',rev);
  raise exception 'UNEXPECTED_ACTIVATION';
 exception when others then
  if sqlerrm='Complete benchmark required' then return 'PASS: missing benchmark activation denied'; else raise; end if;
 end;
end $$;
select pg_temp.swish_edge_missing_benchmark_probe() as result;
rollback;
