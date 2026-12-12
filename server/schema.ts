export const schema = `
CREATE SCHEMA IF NOT EXISTS platform;
CREATE TABLE IF NOT EXISTS platform.accounts (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS platform.sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES platform.accounts ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON platform.sessions (expires_at);

CREATE SCHEMA IF NOT EXISTS markup;
CREATE TABLE IF NOT EXISTS markup.revisions (
  workspace uuid NOT NULL,
  id text NOT NULL,
  version integer NOT NULL,
  markdown text NOT NULL,
  edits jsonb NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, id, version)
);
CREATE TABLE IF NOT EXISTS markup.images (
  workspace uuid NOT NULL,
  id uuid NOT NULL,
  mime text NOT NULL,
  bytes bytea NOT NULL,
  PRIMARY KEY (workspace, id)
);
`;
