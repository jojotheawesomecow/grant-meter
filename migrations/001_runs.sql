create table if not exists runs (
  id text primary key,
  owner_sub text not null,
  target text not null,
  status text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb not null default '{}'::jsonb,
  error text
);

create unique index if not exists runs_one_active
  on runs (owner_sub)
  where status = 'running';
