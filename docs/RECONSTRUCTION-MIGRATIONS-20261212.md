# TEST reconstruction migration archive — 2026-12-12

Base: stable/v37.04.04, commit b7fdd6b90197143152b0723035fe84aeb639ed76.

All 24 migration texts were compared with the recorded TEST migration statements. Fourteen existing files and nine separately archived SQL scripts matched exactly; the remaining existing file differed only by a final newline, which is removed in this archive to match the recorded statement. No SQL was executed as a migration. The nine scripts are copied as existing Git blobs, not rewritten. Existing historical SQL paths are retained for reference, not additional migrations.

This branch is for reconstruction only: do not deploy, merge into main, or replay on a populated database. Exact text archival does not establish successful replay. Use a disposable compatible Supabase environment, review prerequisite roles/extensions and initial state, and verify migration replay, data restoration and integration separately. Edge Function code, private secrets, data dumps, and environment credentials are not included by this change.
