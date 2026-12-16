CREATE TABLE IF NOT EXISTS scan_state (
  state_key TEXT PRIMARY KEY,
  state_value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS known_deals (
  asin TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS notified_deals (
  asin TEXT PRIMARY KEY,
  detected_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notified_detected_at ON notified_deals(detected_at);
CREATE TABLE IF NOT EXISTS official_announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  summary TEXT NOT NULL,
  category TEXT NOT NULL,
  published_at INTEGER,
  observed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_official_announcements_published ON official_announcements(published_at);
CREATE TABLE IF NOT EXISTS notified_announcements (
  id TEXT PRIMARY KEY,
  detected_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notified_announcements_detected ON notified_announcements(detected_at);
