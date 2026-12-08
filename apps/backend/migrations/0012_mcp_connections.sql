CREATE TABLE mcp_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES user_identities(id) ON DELETE CASCADE,
  resource text NOT NULL,
  code_hash text UNIQUE,
  code_challenge text,
  code_expires_at timestamptz NOT NULL,
  access_hash text UNIQUE,
  access_expires_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX mcp_connections_identity_idx ON mcp_connections(identity_id);
CREATE INDEX mcp_connections_expiration_idx ON mcp_connections(expires_at);

CREATE TABLE mcp_refresh_tokens (
  token_hash text PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES mcp_connections(id) ON DELETE CASCADE,
  consumed_at timestamptz
);
CREATE INDEX mcp_refresh_tokens_connection_idx ON mcp_refresh_tokens(connection_id);
