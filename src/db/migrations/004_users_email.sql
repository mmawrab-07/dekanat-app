-- Users email: optional, case-insensitive unique
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email VARCHAR(254);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email_lower
  ON users (lower(email))
  WHERE email IS NOT NULL;
