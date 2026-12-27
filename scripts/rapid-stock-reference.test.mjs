// Local PostgreSQL-compatible integration fixture, never contacts OnSpace.
// npm install --prefix /tmp/rapid-db @electric-sql/pglite
// PGLITE_MODULE=/tmp/rapid-db/node_modules/@electric-sql/pglite/dist/index.js node --test scripts/rapid-stock-reference.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
test('shared reservation, leading zeros, legacy collision, tenant isolation, permanent stock SKU and private bucket',async()=>{
 const db=new PGlite();
 const tenant='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002',u='00000000-0000-0000-0000-000000000003';
 const a='00000000-0000-0000-0000-000000000011',b='00000000-0000-0000-0000-000000000012',c='00000000-0000-0000-0000-000000000013',d='00000000-0000-0000-0000-000000000014';
 try {
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create schema storage;
 create function auth.uid() returns uuid language sql stable as $$ select '${u}'::uuid $$;
 create table public.tenants(id uuid primary key);insert into tenants values('${tenant}'),('${other}');
 create function public.swish_can_access_niche(uuid,text) returns boolean language sql stable as $$ select $1='${tenant}'::uuid and $2='coins' $$;
 create table public.items(id uuid primary key,tenant_id uuid not null,sku text,specialist_id text,attributes jsonb);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
 create table storage.objects(name text,bucket_id text);alter table storage.objects enable row level security;
 insert into items values('${d}','${tenant}','0001','coins','{}');`);
 const preflight=readFileSync(new URL('./rapid-stock-reference-preflight.sql',import.meta.url),'utf8');
 const preflightResults=await db.exec(preflight);
 assert.ok(preflightResults.some(result=>result.rows.some(row=>row.required_schema_present===true)));
 assert.ok(preflightResults.some(result=>result.rows.some(row=>Number(row.minimum_remaining_before_reservations)===9999)));
 await db.exec(readFileSync(new URL('../supabase/migrations/20261227234000_rapid_coin_stock_references.sql',import.meta.url),'utf8'));
 const reserve=async(id,code=null,t=tenant)=>(await db.query('select swish_reserve_coin_stock_ref($1,$2,$3) as code',[t,id,code])).rows[0].code;
 assert.equal(await reserve(a),'0002');assert.equal(await reserve(a),'0002');
 assert.equal(await reserve(b),'0003');await assert.rejects(reserve(c,'0002'),/already used/);
 await assert.rejects(reserve(c,'12'),/exactly four/);await assert.rejects(reserve(c,'0004',other),/workspace required/);
 assert.equal(await reserve(a,'0041'),'0041');
 await db.query('select swish_reserve_coin_stock_ref($1,$2,null,true)',[tenant,a]);
 await assert.rejects(reserve(a,'0042'),/locked/);
 await db.query("insert into items values($1,$2,null,'coins',jsonb_build_object('_rapid_capture_id',$1::uuid::text))",[a,tenant]);
 const row=(await db.query('select sku,attributes from items where id=$1',[a])).rows[0];
 assert.equal(row.sku,'0041');assert.equal(row.attributes.pack_code,'0041');
 await assert.rejects(reserve(a,'0042'),/locked|cannot be changed/);
 await assert.rejects(db.query("update items set sku='0042' where id=$1",[a]),/permanent/);
 await assert.rejects(db.query("insert into items values($1,$2,'0003','coins','{}')",[c,tenant]),/already used/);
 assert.equal((await db.query("select public from storage.buckets where id='swish-coin-private-evidence'")).rows[0].public,false);
 assert.equal((await db.query('select swish_can_read_coin_evidence($1) ok',[tenant+'/'+a+'/envelope.jpg'])).rows[0].ok,true);
 assert.equal((await db.query('select swish_can_read_coin_evidence($1) ok',[other+'/'+a+'/envelope.jpg'])).rows[0].ok,false);
 }finally{await db.close();}
});
