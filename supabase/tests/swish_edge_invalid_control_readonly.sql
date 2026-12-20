-- Negative authorization/control probes. All calls must reject before any record write.
-- No fixture creation, result insertion, collection modification or activation is performed.
do $$ declare denied boolean; actor uuid; rev integer; begin
 denied:=false;
 begin perform public.swish_edge_start_batch(null,'quad-2.0.2-production','quad-2.0.2-production');
 exception when others then if sqlerrm='Trusted platform owner required' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'Null owner was not denied';end if;
 select user_id into actor from public.swish_platform_owners limit 1;
 if actor is not null then
  select revision into rev from public.swish_edge_control where id;
  denied:=false;
  begin perform public.swish_edge_set_control(actor,'promote','quad-2.0.2-production',gen_random_uuid(),'Missing benchmark negative acceptance probe',rev);
  exception when others then if sqlerrm='Complete benchmark required' then denied:=true;else raise;end if;end;
  if not denied then raise exception 'Missing benchmark was not denied';end if;
 end if;
end $$;
