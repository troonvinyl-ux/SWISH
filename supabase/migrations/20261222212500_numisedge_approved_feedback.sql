begin;
-- Existing feedback remains the proposal queue. Approved snapshots are immutable
-- to regular users; updating the source feedback never silently changes learning.
create table if not exists public.numisedge_approved_feedback (
  source_feedback_id text primary key,
  tenant_id text not null,
  specialist_id text not null,
  ai_canonical_title text not null,
  original_canonical_title text not null,
  correction_notes text not null,
  error_category text,
  approved_by uuid not null,
  review_notes text not null,
  approved_at timestamptz not null default now()
);
alter table public.numisedge_approved_feedback enable row level security;
revoke all on public.numisedge_approved_feedback from public, anon, authenticated;
grant select on public.numisedge_approved_feedback to service_role;
create index if not exists numisedge_approved_feedback_scope_idx on public.numisedge_approved_feedback(tenant_id,specialist_id,approved_at desc);

create or replace function public.swish_numisedge_review_feedback(p_feedback_id text,p_approve boolean,p_review_notes text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare f record;
begin
  if auth.uid() is null or public.swish_is_platform_owner() is distinct from true then
    raise exception 'Platform owner required' using errcode='42501';
  end if;
  if p_feedback_id is null or length(p_feedback_id)>100 or p_approve is null
     or length(trim(coalesce(p_review_notes,''))) not between 10 and 2000 then
    raise exception 'Feedback ID and review evidence required';
  end if;
  if not p_approve then
    delete from public.numisedge_approved_feedback where source_feedback_id=p_feedback_id;
    return found;
  end if;
  select id,tenant_id,specialist_id,ai_canonical_title,original_canonical_title,correction_notes,error_category
    into f from public.ai_id_feedback
    where id::text=p_feedback_id and feedback in ('incorrect','partial')
      and public.swish_specialist_niche(specialist_id)='coins';
  if not found then raise exception 'No eligible coin correction found'; end if;
  insert into public.numisedge_approved_feedback(source_feedback_id,tenant_id,specialist_id,ai_canonical_title,original_canonical_title,correction_notes,error_category,approved_by,review_notes)
    values(f.id::text,f.tenant_id::text,f.specialist_id,left(coalesce(f.ai_canonical_title,''),300),left(coalesce(f.original_canonical_title,''),300),left(coalesce(f.correction_notes,''),500),f.error_category,auth.uid(),p_review_notes)
    on conflict(source_feedback_id) do update set tenant_id=excluded.tenant_id,specialist_id=excluded.specialist_id,
      ai_canonical_title=excluded.ai_canonical_title,original_canonical_title=excluded.original_canonical_title,
      correction_notes=excluded.correction_notes,error_category=excluded.error_category,
      approved_by=excluded.approved_by,review_notes=excluded.review_notes,approved_at=now();
  return true;
end;
$$;
revoke all on function public.swish_numisedge_review_feedback(text,boolean,text) from public, anon;
grant execute on function public.swish_numisedge_review_feedback(text,boolean,text) to authenticated;
commit;
