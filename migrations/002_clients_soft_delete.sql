ALTER TABLE clients
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS clients_active_updated_idx
    ON clients (updated_at DESC, created_at DESC)
    WHERE deleted_at IS NULL;
