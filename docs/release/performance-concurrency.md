# Read concurrency and scoped evidence verification

The PostgreSQL store previously took a global advisory transaction lock for
all API operations, including pure reads. That serialized independent
learners' programme browsing and dashboard reads with unrelated writes.

## Changes

- Deliberately reviewed pure GET/HEAD routes use a PostgreSQL
  `REPEATABLE READ READ ONLY` transaction. They retain a consistent snapshot
  and session/scope validation, without acquiring the global write lock.
- Mutations, result snapshots that may create an evidence version,
  administrative session cleanup and audited document downloads continue
  using the original serialized write transaction. A later decision still
  checks the latest evidence token while holding that write guard.
- Local SQLite remains the existing serialized development fallback.
- Session authorization retrieves only account identity/status (not password
  hashes) and the person fields required for their session (not ID numbers
  or phone numbers). A single bounded role query rejects zero or ambiguous
  assigned roles. A separate authorized own-profile workflow still reads
  private information necessary for that profile.
- Version histories no longer read every learner's audit payload to find one
  key. Queries select the exact current record key and the exact legacy
  mappings associated with it, distinguishing old-key collisions from
  unrelated current records. A representative's reusable scoring policy
  list also queries only their own university.

## Isolated verification

Full PostgreSQL integration uses a fresh loopback-only database named
`varsityvault_test`. Tests demonstrate:

1. A pure read transaction reports read-only/repeatable-read; an attempted
   insert is rejected by PostgreSQL itself (SQLSTATE 25006).
2. An independent writer commits while a reader holds its earlier
   snapshot; another reader sees the committed update while the original
   reader still sees its consistent older snapshot.
3. Current and migrated legacy evidence histories return only their
   intended keys/IDs, even when old IDs collide with new unrelated IDs.
4. The regular catalogue, learner/teacher/representative, administrator,
   application evidence and document authorization workflows pass.

Two observed local test runs on PostgreSQL 17.12, using the existing pool
of four connections:

| Workload | Serialized read path | Read-only snapshot path |
| --- | ---: | ---: |
| 16 independent transactions, each waiting 20 ms in SQL | 339–351 ms | 84–88 ms |
| 16 authenticated catalogue HTTP requests against the same synthetic fixture | 105–130 ms | 55–78 ms |

The first workload illustrates database lock scheduling, not a real student
transaction. The second is a small local HTTP workload, not an independent
production load test or latency guarantee. Hardware, network, connection
saturation, data size and concurrent writes affect real performance.
The global write lock remains intentional; large schools and institutions
need representative load/backup/recovery testing and an approved deployment
plan before adopting real-record workflows.

No migration, table/index, connection pool size, live database or deployed
hosting changes were introduced. The relational ERD stays current.
