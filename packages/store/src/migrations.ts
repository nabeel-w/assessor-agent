import type { Migration } from "#src/migrate.ts";

/**
 * The engagement database's schema history. Never edit a released migration: add the next one.
 * Encrypted columns are `BLOB NOT NULL`: even an absent value is sealed, padded to the same size
 * class as a short present value (cell.ts), so absence does not show in the stored length.
 * Plaintext columns are ids, our timestamps and our states (see `plaintextAtRest` in core); every
 * encrypted cell seals a binding of them, so they cannot be changed on disk unnoticed. The
 * table codecs (tables.ts) derive the same columns from the core schemas, and a test checks that
 * the two agree.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: [
      `CREATE TABLE engagement (
        id TEXT PRIMARY KEY,
        name BLOB NOT NULL,
        classification TEXT NOT NULL,
        ism_version TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE evidence_files (
        id TEXT PRIMARY KEY,
        blob_id TEXT NOT NULL UNIQUE,
        sha256 BLOB NOT NULL,
        original_path BLOB NOT NULL,
        media_type BLOB NOT NULL,
        size_bytes BLOB NOT NULL,
        ingested_at TEXT NOT NULL,
        parse_status TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE chunks (
        id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL REFERENCES evidence_files (id) ON DELETE CASCADE,
        text BLOB NOT NULL,
        page BLOB NOT NULL,
        line_start BLOB NOT NULL,
        line_end BLOB NOT NULL,
        cell_range BLOB NOT NULL,
        tokens BLOB NOT NULL
      ) STRICT`,
      "CREATE INDEX chunks_by_file ON chunks (file_id)",
    ],
    down: ["DROP TABLE chunks", "DROP TABLE evidence_files", "DROP TABLE engagement"],
  },
  {
    version: 2,
    // The audit log (P1-T5). Append-only: the triggers refuse every update and delete, so no
    // code path can rewrite history by mistake. Someone who edits the file can drop them; the
    // signed hash chain (`@aa/audit`) is what detects that. Only the id, the sequence number and
    // the chain link are in clear, so the chain can be checked with no key; when, who and what
    // are sealed with the payload (issue #101).
    up: [
      `CREATE TABLE audit_log (
        id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL UNIQUE CHECK (seq >= 0),
        prev_hash TEXT NOT NULL,
        at BLOB NOT NULL,
        actor BLOB NOT NULL,
        action BLOB NOT NULL,
        payload BLOB NOT NULL
      ) STRICT`,
      `CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'the audit log is append-only'); END`,
      `CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'the audit log is append-only'); END`,
    ],
    down: ["DROP TABLE audit_log"],
  },
];
