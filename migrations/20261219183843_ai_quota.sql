-- Server-only, shared across replicas and rebuilds of this database branch.
-- No document content or user details are stored.
create table public.lipi_request_budget (
  singleton boolean primary key default true check (singleton),
  used integer not null default 0 check (used >= 0),
  ceiling integer not null check (ceiling between 1 and 1000000)
);
alter table public.lipi_request_budget enable row level security;
revoke all on public.lipi_request_budget from public, anon, authenticated;
create policy deny_browser_access on public.lipi_request_budget
  as restrictive for all to anon, authenticated using (false) with check (false);
