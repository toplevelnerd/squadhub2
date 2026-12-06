CREATE TABLE browser_sessions (
  token_hash text PRIMARY KEY CHECK (length(token_hash) = 64),
  identity_id uuid NOT NULL REFERENCES user_identities(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX browser_sessions_expires_at_idx ON browser_sessions (expires_at);
CREATE INDEX browser_sessions_identity_idx ON browser_sessions (identity_id);
