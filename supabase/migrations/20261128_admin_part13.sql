alter table public.trips
  add column if not exists status text not null default 'active'
    check (status in ('active', 'cancelled'));

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.get_admin_profile()
returns table (is_admin boolean)
language sql
security definer
set search_path = public
stable
as $$
  select p.is_admin
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke execute on function public.get_admin_profile() from public, anon;
grant execute on function public.get_admin_profile() to authenticated;

create or replace function public.admin_get_users()
returns table (id uuid, email text, display_name text, is_admin boolean, created_at timestamptz)
language plpgsql security definer set search_path = public stable
as $$
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  return query
  select u.id, u.email, p.display_name, p.is_admin, u.created_at
  from auth.users u left join public.profiles p on p.id = u.id
  order by u.created_at desc;
end;
$$;

revoke execute on function public.admin_get_users() from public, anon;
grant execute on function public.admin_get_users() to authenticated;

create or replace function public.admin_get_trips()
returns table (
  id uuid, driver_id uuid, driver_email text, origin text, destination text,
  travel_date date, departure_time time, return_time time, mode text, seats integer,
  outbound_seats integer, return_seats integer, parking text, status text, created_at timestamptz
)
language plpgsql security definer set search_path = public stable
as $$
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  return query
  select t.id, t.driver_id, u.email, t.origin, t.destination, t.travel_date,
    t.departure_time, t.return_time, t.mode, t.seats, t.outbound_seats,
    t.return_seats, t.parking, t.status, t.created_at
  from public.trips t left join auth.users u on u.id = t.driver_id
  order by t.created_at desc;
end;
$$;

revoke execute on function public.admin_get_trips() from public, anon;
grant execute on function public.admin_get_trips() to authenticated;

create or replace function public.admin_get_bookings()
returns table (
  id uuid, trip_id uuid, passenger_id uuid, passenger_email text, trip_origin text,
  travel_date date, leg text, status text, created_at timestamptz, decided_at timestamptz
)
language plpgsql security definer set search_path = public stable
as $$
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  return query
  select b.id, b.trip_id, b.passenger_id, u.email, t.origin, t.travel_date,
    b.leg, b.status, b.created_at, b.decided_at
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  left join auth.users u on u.id = b.passenger_id
  order by b.created_at desc;
end;
$$;

revoke execute on function public.admin_get_bookings() from public, anon;
grant execute on function public.admin_get_bookings() to authenticated;

create or replace function public.admin_get_stats()
returns jsonb
language plpgsql security definer set search_path = public stable
as $$
declare result jsonb;
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'admins', (select count(*) from public.profiles where is_admin),
    'trips', (select count(*) from public.trips),
    'activeTrips', (select count(*) from public.trips where status = 'active'),
    'cancelledTrips', (select count(*) from public.trips where status = 'cancelled'),
    'bookings', (select count(*) from public.bookings),
    'confirmedBookings', (select count(*) from public.bookings where status = 'confirmed'),
    'pendingBookings', (select count(*) from public.bookings where status = 'pending'),
    'cancelledBookings', (select count(*) from public.bookings
      where status in ('withdrawn', 'cancelled_by_passenger', 'cancelled_by_driver'))
  ) into result;
  return result;
end;
$$;

revoke execute on function public.admin_get_stats() from public, anon;
grant execute on function public.admin_get_stats() to authenticated;

create or replace function public.admin_set_user_admin(target_user_id uuid, target_is_admin boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  if target_user_id = auth.uid() and not target_is_admin then
    raise exception 'No puedes retirar tu propio acceso de administración';
  end if;
  insert into public.profiles (id, is_admin, updated_at)
  values (target_user_id, target_is_admin, now())
  on conflict (id) do update set is_admin = excluded.is_admin, updated_at = excluded.updated_at;
end;
$$;

revoke execute on function public.admin_set_user_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_user_admin(uuid, boolean) to authenticated;

create or replace function public.admin_cancel_trip(target_trip_id uuid)
returns public.trips
language plpgsql security definer set search_path = public
as $$
declare updated_trip public.trips;
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  update public.trips set status = 'cancelled'
  where id = target_trip_id returning * into updated_trip;
  update public.bookings
  set status = 'cancelled_by_driver', decided_at = now()
  where trip_id = target_trip_id and status in ('pending', 'confirmed');
  return updated_trip;
end;
$$;

revoke execute on function public.admin_cancel_trip(uuid) from public, anon;
grant execute on function public.admin_cancel_trip(uuid) to authenticated;

create or replace function public.admin_cancel_booking(target_booking_id uuid)
returns public.bookings
language plpgsql security definer set search_path = public
as $$
declare updated_booking public.bookings;
begin
  if not public.is_authorized_admin() then raise exception 'Solo administración autorizada'; end if;
  update public.bookings
  set status = 'cancelled_by_driver', decided_at = now()
  where id = target_booking_id and status in ('pending', 'confirmed')
  returning * into updated_booking;
  if updated_booking.id is null then raise exception 'La reserva no puede cancelarse'; end if;
  return updated_booking;
end;
$$;

revoke execute on function public.admin_cancel_booking(uuid) from public, anon;
grant execute on function public.admin_cancel_booking(uuid) to authenticated;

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

  if public.is_authorized_admin() then
    if new.status not in ('pending', 'confirmed', 'rejected', 'cancelled_by_driver') then
      raise exception 'Estado de reserva no permitido';
    end if;
  elsif auth.uid() = new.passenger_id then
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
