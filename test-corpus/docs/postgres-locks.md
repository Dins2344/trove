# Postgres lock contention

Query pg_stat_activity joined to pg_locks to find the blocking session. Use pg_terminate_backend only on sessions that are idle in transaction.
