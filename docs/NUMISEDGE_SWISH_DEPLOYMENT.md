# SWISH / NumisEdge Learning Lab migration

This change extends the existing SWISH backend only. It does not create another backend, expose storage, modify existing inventory policies outside the new namespace, change user roles, or grant cross-tenant inventory access.

Before deployment:
1. Verify the deployed project is the existing SWISH OnSpace database and `item-originals` is private. Inspect all existing storage policies and bucket size/MIME restrictions. Deploy the migration in staging first, under the existing authorized schema migration workflow.
2. Execute `supabase/tests/numisedge_learning_lab_readonly.sql`. Authenticate as a non-owner and test that reservation/finalization and guessed private objects are denied; authenticate as the real owner and test all four uploads/readback, missing-file rejection, successful finalization, immutable objects, identical-original partition conflict and no duplication. Verify existing coin storage reads/writes remain permitted as before.
3. Confirm pending records never appear in either finalized registry view. Do not ingest the entire object prefix; it may contain pending assets. Both views are service-only; a future training export must be restricted to training-view rows, not supplied unrestricted storage credentials. Exact identical file hashes are locked; similar images of the same physical coin need grouping at review. The trusted owner UI validates binary PNGs and compares all persisted bytes before finalization; the SQL verifies owner, reservation, partition and all four object names exist, not the PNG contents.
4. Verify the NumisPath feature branch on a real device with owner and subscriber accounts. Merge and publish only after complete verification. No live app deployment, migration or training performed during development.

Rollback: disable the new UI/config or revert the frontend commit. Leave the private data and new isolated registry intact; never drop dataset data as an automatic rollback. A DBA must review any future cleanup or schema change.
