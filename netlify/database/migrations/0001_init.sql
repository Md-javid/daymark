-- Daymark: one line a day, kept in Netlify Database.

CREATE TABLE IF NOT EXISTS people (
  id          uuid PRIMARY KEY,
  token_hash  text NOT NULL UNIQUE,
  name        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS entries (
  person_id   uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  day         date NOT NULL,
  body        text NOT NULL,
  energy      smallint NOT NULL DEFAULT 3 CHECK (energy BETWEEN 1 AND 5),
  tags        jsonb NOT NULL DEFAULT '[]'::jsonb,
  reflection  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, day)
);

-- Cached AI writing (briefs, review chapters), keyed by what it was written from.
CREATE TABLE IF NOT EXISTS writings (
  scope       text NOT NULL,
  key         text NOT NULL,
  signature   text NOT NULL,
  body        jsonb NOT NULL,
  by_ai       boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key)
);

CREATE TABLE IF NOT EXISTS shares (
  slug        text PRIMARY KEY,
  person_id   uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (person_id, year)
);

CREATE TABLE IF NOT EXISTS teams (
  id          uuid PRIMARY KEY,
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id     uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  person_id   uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, person_id)
);

CREATE INDEX IF NOT EXISTS team_members_person_idx ON team_members (person_id);
