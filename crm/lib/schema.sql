create extension if not exists btree_gist;

create table if not exists businesses (
  id int generated always as identity primary key,
  slug text not null unique,
  name text not null,
  industry text not null default 'med_spa',
  timezone text not null default 'America/New_York',
  phone text, email text, address text,
  about text not null default '',
  -- {"mon":["09:00","18:00"], "sun":null, ...}
  hours jsonb not null default '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["10:00","15:00"],"sun":null}',
  booking_notice_min int not null default 60,
  ai_name text not null default 'Maya',
  ai_mode text not null default 'auto' check (ai_mode in ('auto','draft','off')),
  ai_tone text not null default 'Warm, brief, confident',
  ai_offer text not null default '',
  ai_rules text not null default '',
  sms_number text unique,
  mail_from text unique,
  alert_phone text, alert_email text,
  stripe_account text,
  review_url text,
  api_key_hash text not null unique,
  modules text[] not null default '{campaigns,automations,supplies,pages}',
  created_at timestamptz not null default now()
);

create table if not exists users (
  id int generated always as identity primary key,
  business_id int references businesses on delete cascade,
  role text not null check (role in ('agency','owner','staff')),
  name text not null, email text not null unique, password_hash text not null,
  check ((role = 'agency') = (business_id is null))
);
create table if not exists sessions (
  token_hash text primary key,
  user_id int not null references users on delete cascade,
  active_business_id int references businesses on delete set null,
  expires_at timestamptz not null
);
create table if not exists throttle (key text not null, at timestamptz not null default now());
create index if not exists throttle_key on throttle (key, at);

create table if not exists services (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null, description text not null default '',
  duration_min int not null check (duration_min > 0),
  price_cents int not null check (price_cents >= 0),
  rebook_days int,
  active boolean not null default true
);
create table if not exists staff (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null, title text not null default '',
  service_ids int[],
  active boolean not null default true
);

create table if not exists contacts (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null default '', phone text, email text,
  source text not null default 'manual', campaign text,
  tags text[] not null default '{}',
  notes text not null default '', preferences text not null default '',
  sms_consent boolean not null default false,
  email_consent boolean not null default false,
  consent_note text,
  opted_out_at timestamptz,
  ai_paused boolean not null default false,
  needs_human text,
  unread boolean not null default false,
  web_token_hash text unique,
  last_visit_at timestamptz,
  ai_busy_until timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, phone), unique (business_id, email)
);

create table if not exists messages (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  contact_id int not null references contacts on delete cascade,
  channel text not null check (channel in ('sms','email','web','voice','social')),
  direction text not null check (direction in ('in','out')),
  author text not null check (author in ('contact','ai','staff','automation','campaign')),
  subject text, body text not null,
  marketing boolean not null default false,
  status text not null default 'received' check (status in ('received','draft','sending','sent','not_connected','blocked','failed')),
  error text, external_id text, dedupe_key text unique,
  scripted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists messages_contact on messages (contact_id, id);
create index if not exists messages_biz on messages (business_id, created_at);
create unique index if not exists messages_external on messages (external_id) where external_id is not null;

create table if not exists appointments (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  contact_id int not null references contacts on delete cascade,
  service_id int not null references services,
  staff_id int not null references staff,
  starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null default 'booked' check (status in ('booked','completed','no_show','cancelled')),
  price_cents int not null,
  booked_by text not null default 'staff',
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- The database itself refuses to double-book a provider, whoever is booking.
  constraint no_double_booking exclude using gist (staff_id with =, tstzrange(starts_at, ends_at) with &&) where (status in ('booked','completed'))
);
create index if not exists appts_biz on appointments (business_id, starts_at);

create table if not exists deals (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  contact_id int not null references contacts on delete cascade,
  title text not null, value_cents int not null default 0,
  stage text not null default 'new' check (stage in ('new','talking','booked','won','lost')),
  source text not null default 'manual', campaign text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists deals_biz on deals (business_id, stage);

create table if not exists invoices (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  contact_id int not null references contacts on delete cascade,
  appointment_id int unique references appointments,
  number int not null, token text not null unique,
  status text not null default 'sent' check (status in ('draft','sent','paid','void')),
  lines jsonb not null, total_cents int not null check (total_cents >= 0),
  issued_on date not null, due_on date not null,
  paid_at timestamptz, paid_via text,
  created_at timestamptz not null default now(),
  unique (business_id, number)
);

create table if not exists alerts (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  kind text not null, title text not null, body text not null default '', href text,
  dedupe_key text unique, read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists alerts_biz on alerts (business_id, read_at);

create table if not exists campaigns (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null, channel text not null check (channel in ('sms','email')),
  segment jsonb not null, message text not null,
  status text not null default 'draft' check (status in ('draft','sent')),
  created_by text not null default 'staff',
  sent_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists campaign_recipients (
  campaign_id int not null references campaigns on delete cascade,
  contact_id int not null references contacts on delete cascade,
  status text not null default 'queued',
  sent_at timestamptz, replied_at timestamptz, booked_appointment_id int references appointments,
  primary key (campaign_id, contact_id)
);
create index if not exists recipients_contact on campaign_recipients (contact_id, sent_at);

create table if not exists automations (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null,
  trigger text not null, delay_min int not null default 0,
  action text not null, channel text not null default 'sms',
  message text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists jobs (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  kind text not null, payload jsonb not null,
  run_at timestamptz not null, status text not null default 'queued' check (status in ('queued','running','done','failed','skipped')),
  attempts int not null default 0, note text, dedupe_key text unique,
  claimed_at timestamptz
);
create index if not exists jobs_due on jobs (status, run_at);

create table if not exists suppliers (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null, email text, lead_days int not null default 3, shipping_cents int not null default 0
);
create table if not exists items (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  name text not null, unit text not null default 'unit',
  on_hand int not null default 0 check (on_hand >= 0), reorder_at int not null default 0, reorder_qty int not null default 1 check (reorder_qty > 0)
);
create table if not exists supplier_prices (
  item_id int not null references items on delete cascade,
  supplier_id int not null references suppliers on delete cascade,
  price_cents int not null, primary key (item_id, supplier_id)
);
create table if not exists purchase_orders (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  supplier_id int not null references suppliers,
  number int not null, lines jsonb not null, shipping_cents int not null default 0, total_cents int not null,
  status text not null default 'ordered' check (status in ('ordered','received','cancelled')),
  delivery text not null default 'not_connected',
  created_at timestamptz not null default now(), received_at timestamptz,
  unique (business_id, number)
);

create table if not exists pages (
  id int generated always as identity primary key,
  business_id int not null references businesses on delete cascade,
  slug text not null, headline text not null, body text not null default '', offer text not null default '',
  service_id int references services, published boolean not null default true,
  views int not null default 0, leads int not null default 0,
  created_at timestamptz not null default now(),
  unique (business_id, slug)
);
create table if not exists ad_spend (
  business_id int not null references businesses on delete cascade,
  day date not null, source text not null, campaign text not null default '',
  spend_cents int not null check (spend_cents >= 0), clicks int not null default 0,
  primary key (business_id, day, source, campaign)
);
