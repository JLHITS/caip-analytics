-- News on the home page, the people who get CAIP's emails, the emails themselves
-- and the record of sending them, and testimonials.
--
-- Ids are text because items made before this database keep the ids they had:
-- saved emails refer to news items, and sent emails to pictures, by id.

CREATE TABLE app.news (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  headline text NOT NULL,
  body text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  priority integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT news_says_something CHECK (headline <> '' OR body <> ''),
  CONSTRAINT news_priority_range CHECK (priority BETWEEN -1000 AND 1000)
);
COMMENT ON COLUMN app.news.active IS 'Whether visitors can see it.';
COMMENT ON COLUMN app.news.priority IS 'Higher is shown first.';

-- Emails to subscribers --------------------------------------------------------

CREATE TABLE app.email_subscribers (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  email text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  ods_code text,
  practice_name text,
  signup_source text,
  verification_token text UNIQUE,
  unsubscribe_tokens text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  unsubscribed_at timestamptz,
  legacy jsonb NOT NULL DEFAULT '{}',
  CONSTRAINT email_subscribers_email_valid CHECK (email = lower(email) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  CONSTRAINT email_subscribers_status_known CHECK (status IN ('pending', 'active', 'unsubscribed')),
  CONSTRAINT email_subscribers_can_leave CHECK (cardinality(unsubscribe_tokens) > 0)
);
COMMENT ON TABLE app.email_subscribers IS 'The "updates and news" list, confirmed by a link in an email. The monthly CAIP Analysis has its own.';
COMMENT ON COLUMN app.email_subscribers.status IS 'pending until the address is confirmed. Only active subscribers are emailed.';
COMMENT ON COLUMN app.email_subscribers.verification_token IS 'In the link that confirms the address. Cleared once it has been used.';
COMMENT ON COLUMN app.email_subscribers.unsubscribe_tokens IS 'The first goes in new emails. There are more only where two sign-ups for one address were joined, so that links in old emails still work.';
COMMENT ON COLUMN app.email_subscribers.unsubscribed_at IS 'The last time they unsubscribed, even if they have since come back.';
COMMENT ON COLUMN app.email_subscribers.legacy IS 'What was recorded before this database and has no column: topics chosen on the first sign-up form, extra practices and when each kind of email last went.';

CREATE TABLE app.email_dispatches (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  type text NOT NULL,
  mailing text,
  sent_by text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  targeted integer NOT NULL,
  sent integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  failures jsonb NOT NULL DEFAULT '[]',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
COMMENT ON TABLE app.email_dispatches IS 'One row each time an email is sent to subscribers.';
COMMENT ON COLUMN app.email_dispatches.mailing IS 'Which email it was: the id of a saved one, or a name such as "monthly-update:October 2026".';
COMMENT ON COLUMN app.email_dispatches.failures IS 'The first 50 addresses it could not be sent to, and why.';

CREATE TABLE app.email_deliveries (
  mailing text NOT NULL,
  subscriber_id text NOT NULL REFERENCES app.email_subscribers (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'waiting',
  dispatch_id text REFERENCES app.email_dispatches (id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (mailing, subscriber_id),
  CONSTRAINT email_deliveries_status_known CHECK (status IN ('waiting', 'sending', 'sent', 'failed'))
);
COMMENT ON TABLE app.email_deliveries IS 'Who an email is for and whether theirs has gone, so that nobody is ever sent the same one twice.';
COMMENT ON COLUMN app.email_deliveries.status IS 'Left at sending if the server stopped at that moment. It may have arrived, so it is not tried again.';

CREATE TABLE app.saved_emails (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft',
  email json NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  sent_at timestamptz,
  targeted integer,
  sent integer,
  CONSTRAINT saved_emails_id_valid CHECK (id ~ '^[A-Za-z0-9-]{8,64}$'),
  CONSTRAINT saved_emails_status_known CHECK (status IN ('draft', 'sending', 'sent'))
);
COMMENT ON TABLE app.saved_emails IS 'Emails written in the admin editor. Once sent, one is a record of what went out and never changes.';
COMMENT ON COLUMN app.saved_emails.email IS 'What the editor holds. It is json, not jsonb, because the editor tells whether anything has changed by comparing the text.';

CREATE TABLE app.email_images (
  id text PRIMARY KEY,
  type text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  name text NOT NULL,
  bytes bytea NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  CONSTRAINT email_images_id_valid CHECK (id ~ '^[0-9a-f]{32}$'),
  CONSTRAINT email_images_type_known CHECK (type IN ('image/png', 'image/jpeg', 'image/gif'))
);
COMMENT ON TABLE app.email_images IS 'Pictures used in emails. Never deleted, because emails in people''s inboxes still point at them.';
COMMENT ON COLUMN app.email_images.id IS 'The first half of the SHA-256 of the bytes, so an address always shows the same picture.';
COMMENT ON COLUMN app.email_images.hidden IS 'Taken out of the library, but still shown in emails.';
-- Pictures are already compressed.
ALTER TABLE app.email_images ALTER COLUMN bytes SET STORAGE EXTERNAL;

-- Testimonials -----------------------------------------------------------------

CREATE TABLE app.testimonials (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  stars smallint NOT NULL,
  text text NOT NULL,
  name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT '',
  display_consent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT testimonials_stars_range CHECK (stars BETWEEN 1 AND 5),
  CONSTRAINT testimonials_says_something CHECK (text <> '')
);
COMMENT ON COLUMN app.testimonials.display_consent IS 'Whether the person agreed to it being shown publicly on CAIP.';
