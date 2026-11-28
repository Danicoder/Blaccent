create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  origin text not null,
  destination text not null default 'Panoramis' check (destination = 'Panoramis'),
  travel_date date not null,
  departure_time time not null,
  arrival_time time,
  return_time time,
  mode text not null check (mode in ('outbound', 'inbound', 'both')),
  seats integer not null check (seats between 1 and 8),
  outbound_seats integer not null default 0 check (outbound_seats >= 0),
  return_seats integer not null default 0 check (return_seats >= 0),
  parking text not null check (parking in ('panoramis', 'free')),
  created_at timestamptz not null default now()
);

alter table public.trips
  add column if not exists distance_km numeric(8,2),
  add column if not exists outbound_distance_km numeric(8,2),
  add column if not exists return_distance_km numeric(8,2);

alter table public.trips enable row level security;

drop policy if exists "trips_authenticated_select" on public.trips;
create policy "trips_authenticated_select"
  on public.trips for select
  to authenticated
  using (true);

drop policy if exists "trips_driver_insert" on public.trips;
create policy "trips_driver_insert"
  on public.trips for insert
  to authenticated
  with check (driver_id = auth.uid());

drop policy if exists "trips_driver_update" on public.trips;
create policy "trips_driver_update"
  on public.trips for update
  to authenticated
  using (driver_id = auth.uid())
  with check (driver_id = auth.uid());

create or replace function public.enforce_accenture_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(split_part(new.email, '@', 2), '')) <> 'accenture.com' then
    raise exception 'Solo se permiten correos @accenture.com';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_accenture_email on auth.users;
create trigger enforce_accenture_email
  before insert or update of email on auth.users
  for each row execute function public.enforce_accenture_email();

create table if not exists public.origin_favorites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  label text not null check (char_length(trim(label)) between 1 and 60),
  address text not null check (char_length(trim(address)) between 1 and 300),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now()
);

alter table public.origin_favorites enable row level security;

drop policy if exists "origin_favorites_owner_select" on public.origin_favorites;
create policy "origin_favorites_owner_select"
  on public.origin_favorites for select
  to authenticated
  using (owner_id = auth.uid());

drop policy if exists "origin_favorites_owner_insert" on public.origin_favorites;
create policy "origin_favorites_owner_insert"
  on public.origin_favorites for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "origin_favorites_owner_update" on public.origin_favorites;
create policy "origin_favorites_owner_update"
  on public.origin_favorites for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "origin_favorites_owner_delete" on public.origin_favorites;
create policy "origin_favorites_owner_delete"
  on public.origin_favorites for delete
  to authenticated
  using (owner_id = auth.uid());

revoke all on public.origin_favorites from anon;
grant select, insert, update, delete on public.origin_favorites to authenticated;

create table if not exists public.estimate_acceptances (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  leg text not null check (leg in ('outbound', 'return', 'both')),
  status text not null check (status in ('accepted', 'withdrawn')),
  snapshot jsonb not null,
  accepted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  unique (passenger_id, trip_id, leg)
);

alter table public.estimate_acceptances enable row level security;

drop policy if exists "estimate_acceptances_owner_select" on public.estimate_acceptances;
create policy "estimate_acceptances_owner_select"
  on public.estimate_acceptances for select
  to authenticated
  using (passenger_id = auth.uid());

drop policy if exists "estimate_acceptances_owner_insert" on public.estimate_acceptances;
create policy "estimate_acceptances_owner_insert"
  on public.estimate_acceptances for insert
  to authenticated
  with check (passenger_id = auth.uid());

drop policy if exists "estimate_acceptances_owner_update" on public.estimate_acceptances;
create policy "estimate_acceptances_owner_update"
  on public.estimate_acceptances for update
  to authenticated
  using (passenger_id = auth.uid())
  with check (passenger_id = auth.uid());

revoke all on public.estimate_acceptances from anon;
grant select, insert, update on public.estimate_acceptances to authenticated;

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  passenger_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  leg text not null check (leg in ('outbound', 'return')),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected', 'withdrawn', 'cancelled_by_passenger', 'cancelled_by_driver')),
  estimate_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (trip_id, passenger_id, leg)
);

alter table public.bookings enable row level security;

drop policy if exists "bookings_passenger_insert" on public.bookings;
create policy "bookings_passenger_insert"
  on public.bookings for insert
  to authenticated
  with check (passenger_id = auth.uid());

drop policy if exists "bookings_owner_or_driver_select" on public.bookings;
create policy "bookings_owner_or_driver_select"
  on public.bookings for select
  to authenticated
  using (
    passenger_id = auth.uid()
    or exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

drop policy if exists "bookings_passenger_update" on public.bookings;
create policy "bookings_passenger_update"
  on public.bookings for update
  to authenticated
  using (passenger_id = auth.uid())
  with check (passenger_id = auth.uid());

drop policy if exists "bookings_driver_update" on public.bookings;
create policy "bookings_driver_update"
  on public.bookings for update
  to authenticated
  using (
    exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

create or replace function public.check_booking_capacity()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  confirmed_count integer;
  available_seats integer;
begin
  if new.status = 'confirmed' then
    select case
      when new.leg = 'outbound' then outbound_seats
      else return_seats
    end
    into available_seats
    from public.trips
    where id = new.trip_id;

    select count(*)
    into confirmed_count
    from public.bookings
    where trip_id = new.trip_id
      and leg = new.leg
      and status = 'confirmed'
      and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000');

    if confirmed_count >= available_seats then
      raise exception 'No quedan plazas disponibles para este tramo';
    end if;
  end;
  return new;
end;
$$;

drop trigger if exists bookings_check_capacity on public.bookings;
create trigger bookings_check_capacity
  before insert or update of status on public.bookings
  for each row execute function public.check_booking_capacity();

revoke all on public.bookings from anon;
grant select, insert, update on public.bookings to authenticated;

create table if not exists public.booking_cancellations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  passenger_id uuid not null references auth.users(id) on delete cascade,
  leg text not null check (leg in ('outbound', 'return')),
  cancelled_by text not null check (cancelled_by in ('passenger', 'driver')),
  classification text check (classification in ('ordinary', 'late') or classification is null),
  occurred_at timestamptz not null default now(),
  retained_until timestamptz not null default (now() + interval '6 months')
);

alter table public.booking_cancellations enable row level security;

drop policy if exists "booking_cancellations_owner_or_driver_select" on public.booking_cancellations;
create policy "booking_cancellations_owner_or_driver_select"
  on public.booking_cancellations for select
  to authenticated
  using (
    passenger_id = auth.uid()
    or exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

drop policy if exists "booking_cancellations_owner_insert" on public.booking_cancellations;
create policy "booking_cancellations_owner_insert"
  on public.booking_cancellations for insert
  to authenticated
  with check (
    passenger_id = auth.uid()
    or exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

revoke all on public.booking_cancellations from anon;
grant select, insert on public.booking_cancellations to authenticated;

create table if not exists public.booking_notifications (
  id uuid primary key default gen_random_uuid(),
  passenger_id uuid not null references auth.users(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  leg text not null check (leg in ('outbound', 'return')),
  kind text not null check (kind = 'cancelled_by_driver'),
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  retained_until timestamptz not null default (now() + interval '6 months')
);

alter table public.booking_notifications enable row level security;

drop policy if exists "booking_notifications_owner_select" on public.booking_notifications;
create policy "booking_notifications_owner_select"
  on public.booking_notifications for select
  to authenticated
  using (passenger_id = auth.uid());

drop policy if exists "booking_notifications_driver_insert" on public.booking_notifications;
create policy "booking_notifications_driver_insert"
  on public.booking_notifications for insert
  to authenticated
  with check (
    exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

drop policy if exists "booking_notifications_owner_update" on public.booking_notifications;
create policy "booking_notifications_owner_update"
  on public.booking_notifications for update
  to authenticated
  using (passenger_id = auth.uid())
  with check (passenger_id = auth.uid());

revoke all on public.booking_notifications from anon;
grant select, insert, update on public.booking_notifications to authenticated;

create table if not exists public.booking_results (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  passenger_id uuid not null references auth.users(id) on delete cascade,
  leg text not null check (leg in ('outbound', 'return')),
  result text not null check (result in ('completed', 'absence')),
  recorded_by uuid not null references auth.users(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  undo_deadline timestamptz,
  retained_until timestamptz not null default (now() + interval '6 months'),
  unique (booking_id)
);

alter table public.booking_results enable row level security;

drop policy if exists "booking_results_owner_or_driver_select" on public.booking_results;
create policy "booking_results_owner_or_driver_select"
  on public.booking_results for select
  to authenticated
  using (
    passenger_id = auth.uid()
    or recorded_by = auth.uid()
  );

drop policy if exists "booking_results_driver_insert" on public.booking_results;
create policy "booking_results_driver_insert"
  on public.booking_results for insert
  to authenticated
  with check (
    recorded_by = auth.uid()
    and exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

drop policy if exists "booking_results_driver_update" on public.booking_results;
create policy "booking_results_driver_update"
  on public.booking_results for update
  to authenticated
  using (
    recorded_by = auth.uid()
    and exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  )
  with check (
    recorded_by = auth.uid()
    and exists (
      select 1 from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

create table if not exists public.booking_result_corrections (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references public.booking_results(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  corrected_by uuid not null references auth.users(id) on delete cascade,
  previous_result text not null check (previous_result = 'absence'),
  corrected_result text not null check (corrected_result = 'completed'),
  corrected_at timestamptz not null default now(),
  retained_until timestamptz not null default (now() + interval '6 months')
);

alter table public.booking_result_corrections enable row level security;

drop policy if exists "booking_result_corrections_owner_or_driver_select" on public.booking_result_corrections;
create policy "booking_result_corrections_owner_or_driver_select"
  on public.booking_result_corrections for select
  to authenticated
  using (
    corrected_by = auth.uid()
    or exists (
      select 1 from public.bookings
      where public.bookings.id = booking_id
        and public.bookings.passenger_id = auth.uid()
    )
  );

drop policy if exists "booking_result_corrections_driver_insert" on public.booking_result_corrections;
create policy "booking_result_corrections_driver_insert"
  on public.booking_result_corrections for insert
  to authenticated
  with check (corrected_by = auth.uid());

revoke all on public.booking_results from anon;
revoke all on public.booking_result_corrections from anon;
grant select, insert, update on public.booking_results to authenticated;
grant select, insert on public.booking_result_corrections to authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_owner_select" on public.profiles;
create policy "profiles_owner_select"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

create or replace function public.is_authorized_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and is_admin = true
  );
$$;

revoke execute on function public.is_authorized_admin() from public, anon;
grant execute on function public.is_authorized_admin() to authenticated;

drop policy if exists "booking_cancellations_admin_select" on public.booking_cancellations;
create policy "booking_cancellations_admin_select"
  on public.booking_cancellations for select
  to authenticated
  using (public.is_authorized_admin());

drop policy if exists "booking_results_admin_select" on public.booking_results;
create policy "booking_results_admin_select"
  on public.booking_results for select
  to authenticated
  using (public.is_authorized_admin());

drop policy if exists "booking_result_corrections_admin_select" on public.booking_result_corrections;
create policy "booking_result_corrections_admin_select"
  on public.booking_result_corrections for select
  to authenticated
  using (public.is_authorized_admin());

create or replace function public.purge_expired_activity_history()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.booking_result_corrections
  where retained_until <= now();
  delete from public.booking_results
  where retained_until <= now();
  delete from public.booking_cancellations
  where retained_until <= now();
  delete from public.booking_notifications
  where retained_until <= now();
end;
$$;

revoke execute on function public.purge_expired_activity_history() from public, anon;

create or replace function public.enforce_booking_status_transition()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  is_driver boolean;
begin
  select exists (
    select 1 from public.trips
    where id = new.trip_id
      and driver_id = auth.uid()
  ) into is_driver;

  if auth.uid() = new.passenger_id then
    if new.status not in ('withdrawn', 'cancelled_by_passenger')
      and new.status is distinct from old.status then
      raise exception 'El pasajero solo puede retirar o cancelar su solicitud';
    end if;
  elsif is_driver then
    if new.status not in ('pending', 'confirmed', 'rejected', 'cancelled_by_driver') then
      raise exception 'Estado de reserva no permitido';
    end if;
  else
    raise exception 'No tienes permiso para cambiar esta reserva';
  end if;

  if new.status = 'cancelled_by_passenger'
    and old.status not in ('pending', 'confirmed') then
    raise exception 'Solo puede cancelarse una solicitud pendiente o confirmada';
  end if;

  return new;
end;
$$;

drop trigger if exists bookings_status_transition on public.bookings;
create trigger bookings_status_transition
  before update of status on public.bookings
  for each row execute function public.enforce_booking_status_transition();

create or replace function public.get_reliability_indicator(target_user_id uuid)
returns table (
  evaluable_count integer,
  reliability_percentage integer,
  enough_data boolean
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  has_context boolean;
begin
  select exists (
    select 1
    from public.bookings b
    join public.trips t on t.id = b.trip_id
    where (
      b.passenger_id = target_user_id
      and t.driver_id = auth.uid()
    ) or (
      t.driver_id = target_user_id
      and b.passenger_id = auth.uid()
    )
  ) into has_context;

  if not has_context then
    return query
    select 0::integer, null::integer, false;
    return;
  end;

  return query
  with cutoff as (
    select (now() - interval '6 months')::timestamptz as occurred_after
  ),
  passenger_cancellations as (
    select c.booking_id,
      case c.classification
        when 'ordinary' then 1::numeric
        when 'late' then 0.5::numeric
        else 0::numeric
      end as points
    from public.booking_cancellations c, cutoff
    where c.passenger_id = target_user_id
      and c.cancelled_by = 'passenger'
      and c.occurred_at >= cutoff.occurred_after
  ),
  corrected_absences as (
    select distinct cr.booking_id
    from public.booking_result_corrections cr, cutoff
    where cr.corrected_at >= cutoff.occurred_after
      and exists (
        select 1
        from public.booking_results r
        where r.id = cr.result_id
          and r.passenger_id = target_user_id
      )
  ),
  results as (
    select r.booking_id,
      case
        when ca.booking_id is not null then 1::numeric
        when r.result = 'completed' then 1::numeric
        else 0::numeric
      end as points
    from public.booking_results r
    left join corrected_absences ca on ca.booking_id = r.booking_id
    , cutoff
    where r.passenger_id = target_user_id
      and r.recorded_at >= cutoff.occurred_after
  ),
  evaluable as (
    select booking_id, points
    from passenger_cancellations
    union all
    select r.booking_id, r.points
    from results r
    where not exists (
      select 1
      from passenger_cancellations c
      where c.booking_id = r.booking_id
    )
  ),
  totals as (
    select count(*)::integer as evaluable_count,
      coalesce(sum(points), 0::numeric) as score
    from evaluable
  )
  select totals.evaluable_count,
    case
      when totals.evaluable_count >= 5
        then round(totals.score * 100 / totals.evaluable_count)::integer
      else null
    end,
    totals.evaluable_count >= 5
  from totals;
end;
$$;

revoke execute on function public.get_reliability_indicator(uuid) from public, anon;
grant execute on function public.get_reliability_indicator(uuid) to authenticated;

create table if not exists public.trip_live_sessions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  driver_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  leg text not null check (leg in ('outbound', 'return')),
  status text not null default 'active' check (status in ('active', 'ended')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  current_lat double precision check (current_lat is null or (current_lat between -90 and 90)),
  current_lng double precision check (current_lng is null or (current_lng between -180 and 180)),
  accuracy double precision,
  heading double precision,
  speed double precision,
  updated_at timestamptz not null default now()
);

create unique index if not exists trip_live_sessions_one_active_per_leg
  on public.trip_live_sessions (trip_id, leg)
  where status = 'active';

alter table public.trip_live_sessions enable row level security;

drop policy if exists "live_sessions_driver_select" on public.trip_live_sessions;
create policy "live_sessions_driver_select"
  on public.trip_live_sessions for select
  to authenticated
  using (
    driver_id = auth.uid()
    or exists (
      select 1
      from public.trips t
      join public.bookings b on b.trip_id = t.id
      where t.id = trip_id
        and b.passenger_id = auth.uid()
        and b.leg = trip_live_sessions.leg
        and b.status = 'confirmed'
    )
  );

drop policy if exists "live_sessions_driver_insert" on public.trip_live_sessions;
create policy "live_sessions_driver_insert"
  on public.trip_live_sessions for insert
  to authenticated
  with check (
    driver_id = auth.uid()
    and exists (
      select 1
      from public.trips
      where public.trips.id = trip_id
        and public.trips.driver_id = auth.uid()
    )
  );

drop policy if exists "live_sessions_driver_update" on public.trip_live_sessions;
create policy "live_sessions_driver_update"
  on public.trip_live_sessions for update
  to authenticated
  using (driver_id = auth.uid())
  with check (driver_id = auth.uid());

revoke all on public.trip_live_sessions from anon;
grant select, insert, update on public.trip_live_sessions to authenticated;

create table if not exists public.trip_live_location_samples (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.trip_live_sessions(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy double precision,
  heading double precision,
  speed double precision,
  recorded_at timestamptz not null default now()
);

alter table public.trip_live_location_samples enable row level security;

drop policy if exists "live_location_driver_insert" on public.trip_live_location_samples;
create policy "live_location_driver_insert"
  on public.trip_live_location_samples for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.trip_live_sessions
      where public.trip_live_sessions.id = session_id
        and public.trip_live_sessions.driver_id = auth.uid()
        and public.trip_live_sessions.status = 'active'
    )
  );

drop policy if exists "live_location_authorized_select" on public.trip_live_location_samples;
create policy "live_location_authorized_select"
  on public.trip_live_location_samples for select
  to authenticated
  using (
    exists (
      select 1
      from public.trip_live_sessions s
      join public.trips t on t.id = s.trip_id
      where s.id = session_id
        and s.status = 'active'
        and (
          t.driver_id = auth.uid()
          or exists (
            select 1
            from public.bookings b
            where b.trip_id = s.trip_id
              and b.passenger_id = auth.uid()
              and b.leg = s.leg
              and b.status = 'confirmed'
          )
        )
    )
  );

revoke all on public.trip_live_location_samples from anon;
grant select, insert on public.trip_live_location_samples to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'trip_live_sessions'
  ) then
    alter publication supabase_realtime add table public.trip_live_sessions;
  end if;
end
$$;