-- ============================================================
-- Family Agent — Supabase Schema
-- Run this in your Supabase SQL editor
-- ============================================================

-- Known places (home, supermarket, office, etc.)
create table if not exists known_places (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  lat double precision not null,
  lng double precision not null,
  radius_meters integer default 200,
  notify_family boolean default false, -- ping group when owner arrives here
  created_at timestamptz default now()
);

-- Insert your common places after setup
-- insert into known_places (name, lat, lng, radius_meters, notify_family)
-- values ('Rami Levy', 31.123, 34.456, 250, true);

-- Current location (single row, upserted on each update)
create table if not exists user_location (
  id integer primary key default 1,
  place_name text,
  lat double precision,
  lng double precision,
  updated_at timestamptz default now()
);
insert into user_location (id) values (1) on conflict do nothing;

-- Shopping list — active items
create table if not exists shopping_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  quantity text,
  added_by text default 'owner',
  added_at timestamptz default now(),
  bought_at timestamptz,
  is_bought boolean default false
);

-- Shopping history — every item ever bought (for ML suggestions)
create table if not exists shopping_history (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  quantity text,
  bought_at timestamptz default now(),
  session_id text -- groups items bought in same trip (YYYY-MM-DD)
);

-- Conversation history per contact (last N messages for context)
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id text not null, -- phone number or group id
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  sender_name text,
  created_at timestamptz default now()
);
create index if not exists messages_conv_idx on messages(conversation_id, created_at desc);

-- Tasks
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  created_by text default 'owner',
  created_at timestamptz default now(),
  completed_at timestamptz,
  is_completed boolean default false,
  due_at timestamptz
);

-- Notes / ideas
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  tag text default 'general',
  created_by text default 'owner',
  created_at timestamptz default now()
);

-- Google OAuth tokens (single row)
create table if not exists google_tokens (
  id integer primary key default 1,
  access_token text,
  refresh_token text,
  expiry_date bigint,
  updated_at timestamptz default now()
);
insert into google_tokens (id) values (1) on conflict do nothing;

-- Location-based reminders
create table if not exists reminders (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  trigger_type text check (trigger_type in ('time', 'location')),
  trigger_time timestamptz,       -- for time-based
  trigger_place text,             -- for location-based (matches known_places.name)
  sent boolean default false,
  created_at timestamptz default now()
);

-- Expense log
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  amount numeric not null,
  currency text default 'ILS',
  category text default 'general',
  description text,
  logged_at timestamptz default now()
);
