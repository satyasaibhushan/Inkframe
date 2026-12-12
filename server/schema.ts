export const schema = `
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
