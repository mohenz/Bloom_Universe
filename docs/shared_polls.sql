begin;

create table if not exists public.shared_polls (
  id uuid primary key,
  title text not null check (char_length(title) between 1 and 100),
  choices text[] not null check (cardinality(choices) between 2 and 10),
  requires_nickname boolean not null default false
);

create table if not exists public.shared_poll_votes (
  poll_id uuid not null references public.shared_polls(id),
  voter uuid not null,
  choice integer not null check (choice between 0 and 9),
  primary key (poll_id, voter)
);

alter table public.shared_polls enable row level security;
alter table public.shared_poll_votes enable row level security;
revoke all on public.shared_polls, public.shared_poll_votes from public, anon, authenticated, service_role;
grant select, insert on public.shared_polls to service_role;
grant select, insert, update on public.shared_poll_votes to service_role;

create or replace function public.shared_poll_results(poll_key uuid, voter_key uuid)
returns table (title text, choices text[], requires_nickname boolean, counts bigint[], selection integer)
language sql stable
set search_path = ''
as $$
  select p.title, p.choices, p.requires_nickname,
         array(select coalesce(t.total, 0) from generate_series(0, cardinality(p.choices) - 1) s(i)
               left join (
                 select v.choice, count(*) as total from public.shared_poll_votes v
                 where v.poll_id = poll_key group by v.choice
               ) t on t.choice = s.i order by s.i),
         (select v.choice from public.shared_poll_votes v
          where v.poll_id = poll_key and v.voter = voter_key)
  from public.shared_polls p where p.id = poll_key;
$$;

revoke all on function public.shared_poll_results(uuid, uuid) from public, anon, authenticated;
grant execute on function public.shared_poll_results(uuid, uuid) to service_role;

commit;
