import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../../supabase/migrations/20270102100000_numispath_public_showcase.sql',import.meta.url),'utf8');
test('migration uses existing stock and only the explicit selection table',()=>{
 assert.match(sql,/item_id uuid not null unique references public\.items/);
 assert.match(sql,/source_listing_id uuid not null references public\.listings/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/revoke all on public\.swish_numispath_showcase from public,anon,authenticated/);
 assert.doesNotMatch(sql,/(?:update|insert into|delete from) public\.(?:items|listings|orders|sales)\b/i);
});
test('owner and public gates are explicit',()=>{
 assert.match(sql,/swish_is_platform_owner\(\)/);
 assert.match(sql,/tenant_memberships/);
 assert.match(sql,/swish_owner_for_user\(s\.owner_id\)/);
 assert.match(sql,/grant execute on function public\.swish_numispath_showcase_set\(uuid,uuid,uuid,text\) to authenticated/);
 assert.match(sql,/grant execute on function public\.swish_numispath_catalogue\(uuid,integer,integer\) to anon,authenticated/);
 assert.match(sql,/s\.mode='display' or public\.swish_numispath_can_buy/);
 assert.match(sql,/c\.inventory_tab<>'sold'/);
 assert.match(sql,/l\.ended_at is null/);
});
test('public fields exclude private payloads and display-only links',()=>{
 const read=sql.slice(sql.indexOf('create or replace function public.swish_numispath_catalogue'));
 assert.match(read,/'ebayItemNumber',case when s\.mode<>'display'/);
 assert.match(read,/'price',case when s\.mode<>'display'/);
 assert.doesNotMatch(read,/'(?:sku|cost|notes|attributes|owner_id|tenant_id|item_id)'/);
 assert.match(sql,/_rapid_photo_roles/);
 assert.match(sql,/and not exists\(select 1 from denied where denied\.uri=u\)/);
});
