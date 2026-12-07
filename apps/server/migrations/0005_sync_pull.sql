-- Sync module: downloads. Each winning change takes the next number in its person's and kind's order, so a phone asks
-- for what changed after the last one it saw. Changes that won before this migration keep 0 and are told apart by item id.
-- Below the owner pool's 2 s client timeout, so Postgres itself gives up a lock wait and the connection can roll back,
-- rather than leaving the ALTER queued after the server has exited.
set local lock_timeout = '1s';

alter table sync_versions add column seq bigint not null default 0;

create index sync_versions_pull_idx on sync_versions (user_id, kind, seq, item_id);
