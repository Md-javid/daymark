-- Reminder devices: one row per browser that allowed notifications.
CREATE TABLE IF NOT EXISTS push_devices (
  endpoint      text PRIMARY KEY,
  person_id     uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  p256dh        text NOT NULL,
  auth          text NOT NULL,
  tz            text NOT NULL DEFAULT 'UTC',
  evening_hour  smallint,
  morning_hour  smallint,
  last_evening  date,
  last_morning  date,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_devices_person_idx ON push_devices (person_id);
