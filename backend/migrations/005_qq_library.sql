CREATE TABLE IF NOT EXISTS qq_documents (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title varchar(140) NOT NULL,
  audience text NOT NULL DEFAULT 'ADMIN' CHECK (audience IN ('ADMIN','ALL')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 60000),
  search tsvector NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS qq_documents_search ON qq_documents USING gin(search);

CREATE TABLE IF NOT EXISTS qq_memories (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  content varchar(240) NOT NULL CHECK (length(content) > 0),
  UNIQUE (user_id, content)
);
