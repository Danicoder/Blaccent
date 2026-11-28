create table if not exists public.estimate_config (
  id smallint primary key default 1 check (id = 1),
  fare_10_cents integer not null default 100 check (fare_10_cents between 0 and 100000),
  fare_20_cents integer not null default 200 check (fare_20_cents between 0 and 100000),
  fare_35_cents integer not null default 300 check (fare_35_cents between 0 and 100000),
  fare_50_cents integer not null default 400 check (fare_50_cents between 0 and 100000),
  fare_over_50_cents integer not null default 500 check (fare_over_50_cents between 0 and 100000),
  parking_leg_cents integer not null default 200 check (parking_leg_cents between 0 and 100000),
  updated_at timestamptz not null default now()
);

insert into public.estimate_config (id)
values (1)
on conflict (id) do nothing;

alter table public.estimate_config enable row level security;

revoke all on public.estimate_config from anon, authenticated;
grant select on public.estimate_config to authenticated;

create or replace function public.get_estimate_config()
returns table (
  fare_10_cents integer,
  fare_20_cents integer,
  fare_35_cents integer,
  fare_50_cents integer,
  fare_over_50_cents integer,
  parking_leg_cents integer,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select c.fare_10_cents, c.fare_20_cents, c.fare_35_cents,
    c.fare_50_cents, c.fare_over_50_cents, c.parking_leg_cents, c.updated_at
  from public.estimate_config c
  where c.id = 1;
$$;

revoke execute on function public.get_estimate_config() from public, anon;
grant execute on function public.get_estimate_config() to authenticated;

create or replace function public.admin_update_estimate_config(
  fare_10_cents integer,
  fare_20_cents integer,
  fare_35_cents integer,
  fare_50_cents integer,
  fare_over_50_cents integer,
  parking_leg_cents integer
)
returns table (
  fare_10_cents integer,
  fare_20_cents integer,
  fare_35_cents integer,
  fare_50_cents integer,
  fare_over_50_cents integer,
  parking_leg_cents integer,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_authorized_admin() then
    raise exception 'Solo administración autorizada';
  end if;
  if fare_10_cents is null
    or fare_20_cents is null
    or fare_35_cents is null
    or fare_50_cents is null
    or fare_over_50_cents is null
    or parking_leg_cents is null then
    raise exception 'Los importes son obligatorios';
  end if;
  if least(
    fare_10_cents, fare_20_cents, fare_35_cents,
    fare_50_cents, fare_over_50_cents, parking_leg_cents
  ) < 0 or greatest(
    fare_10_cents, fare_20_cents, fare_35_cents,
    fare_50_cents, fare_over_50_cents, parking_leg_cents
  ) > 100000 then
    raise exception 'Los importes deben estar entre 0 y 1000 euros';
  end if;

  update public.estimate_config
  set fare_10_cents = $1,
      fare_20_cents = $2,
      fare_35_cents = $3,
      fare_50_cents = $4,
      fare_over_50_cents = $5,
      parking_leg_cents = $6,
      updated_at = now()
  where id = 1;

  return query
  select c.fare_10_cents, c.fare_20_cents, c.fare_35_cents,
    c.fare_50_cents, c.fare_over_50_cents, c.parking_leg_cents, c.updated_at
  from public.estimate_config c
  where c.id = 1;
end;
$$;

revoke execute on function public.admin_update_estimate_config(integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.admin_update_estimate_config(integer, integer, integer, integer, integer, integer) to authenticated;
