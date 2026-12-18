-- =====================================================================
--  LA BARBER — Sistema de gestión de turnos
--  Esquema de base de datos para Supabase (PostgreSQL)
--
--  Cómo usarlo: en el panel de Supabase abrí "SQL Editor", pegá TODO
--  este archivo y presioná "Run". Se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------

-- Configuración general del negocio (una sola fila, id = 1)
create table if not exists public.settings (
  id            smallint primary key default 1 check (id = 1),
  whatsapp      text     not null default '5491100000000',
  slot_minutes  smallint not null default 30 check (slot_minutes between 10 and 240),
  days_ahead    smallint not null default 30 check (days_ahead between 1 and 120),
  timezone      text     not null default 'America/Argentina/Buenos_Aires',
  updated_at    timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- Horarios de atención. Puede haber varias franjas por día (ej. 09-14 y 15-02).
-- weekday: 0 = domingo, 1 = lunes, ... 6 = sábado
--
-- La jornada va de 06:00 a 06:00 del día siguiente. Una franja puede cerrar
-- después de medianoche (ej. 15:00 a 02:00): los turnos de 00:00 a 01:30
-- se guardan con la fecha del día de la jornada (la noche del sábado = sábado).
create table if not exists public.working_hours (
  id          bigint generated always as identity primary key,
  weekday     smallint not null check (weekday between 0 and 6),
  open_time   time     not null,
  close_time  time     not null
);
alter table public.working_hours drop constraint if exists working_hours_check;
alter table public.working_hours drop constraint if exists working_hours_rango;
alter table public.working_hours add constraint working_hours_rango check (
  open_time >= '06:00'
  and close_time <> open_time
  and (close_time > open_time or close_time <= '06:00')
);

-- Fechas completas bloqueadas (feriados, vacaciones, etc.)
create table if not exists public.blocked_dates (
  date    date primary key,
  reason  text
);

-- Horarios puntuales bloqueados
create table if not exists public.blocked_slots (
  date  date not null,
  time  time not null,
  primary key (date, time)
);

-- Turnos
create table if not exists public.appointments (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  time        time not null,
  name        text not null,
  phone       text not null,
  status      text not null default 'pendiente'
              check (status in ('pendiente', 'confirmado', 'cancelado')),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Evita reservas duplicadas: un solo turno activo por fecha y horario.
create unique index if not exists appointments_unique_active_slot
  on public.appointments (date, time)
  where status <> 'cancelado';

create index if not exists appointments_date_idx  on public.appointments (date);
create index if not exists appointments_phone_idx on public.appointments (phone);

-- Servicios y precios (en pesos, sin decimales)
create table if not exists public.services (
  id        bigint generated always as identity primary key,
  name      text     not null check (length(name) between 2 and 60),
  price     integer  not null check (price >= 0),
  position  smallint not null default 0,
  active    boolean  not null default true
);
insert into public.services (name, price, position)
select * from (values ('Corte', 14000, 1), ('Barba', 5000, 2), ('Perfilado de cejas', 4000, 3)) as v(name, price, position)
where not exists (select 1 from public.services);

-- Promo: precio especial al elegir todos los servicios juntos (null = sin promo)
alter table public.settings add column if not exists promo_price integer check (promo_price is null or promo_price >= 0);
update public.settings set promo_price = 17000 where id = 1 and promo_price is null;

-- Servicio elegido y precio en cada turno
alter table public.appointments add column if not exists services text;
alter table public.appointments add column if not exists total integer;

-- Administradores (dueño del negocio). Solo estos usuarios ven el panel.
create table if not exists public.admins (
  user_id  uuid primary key references auth.users (id) on delete cascade
);

-- Horario por defecto (solo si la tabla está vacía):
-- lunes a sábado de 09:00 a 14:00 (último turno 13:30)
-- y de 15:00 a 02:00 (último turno 01:30, madrugada del día siguiente)
insert into public.working_hours (weekday, open_time, close_time)
select d, t.o, t.c
from generate_series(1, 6) as d,
     (values ('09:00'::time, '14:00'::time), ('15:00'::time, '02:00'::time)) as t(o, c)
where not exists (select 1 from public.working_hours);

-- ---------------------------------------------------------------------
-- 2. Funciones auxiliares
-- ---------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists appointments_touch on public.appointments;
create trigger appointments_touch before update on public.appointments
  for each row execute function public.touch_updated_at();

drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 3. Funciones públicas (las usa la página de reservas)
-- ---------------------------------------------------------------------

-- Devuelve solo los horarios ocupados (sin datos personales de los clientes).
create or replace function public.get_taken_slots(p_from date, p_to date)
returns table (date date, "time" time)
language sql stable security definer set search_path = public
as $$
  select a.date, a.time
  from public.appointments a
  where a.status <> 'cancelado'
    and a.date between p_from and least(p_to, p_from + 130)
$$;

-- Crea una solicitud de turno validando todas las reglas del negocio.
drop function if exists public.create_appointment(date, time, text, text);
create or replace function public.create_appointment(
  p_date date, p_time time, p_name text, p_phone text, p_services text[] default null
)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare
  s        public.settings;
  v_now    timestamp;
  v_name   text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_phone  text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_start  int;   -- minutos dentro de la jornada (00:30 -> 1470)
  v_when   timestamp;
  v_id     uuid;
  v_names  text;
  v_total  integer;
  v_count  integer;
  v_all    integer;
begin
  select * into s from public.settings where id = 1;
  v_now := now() at time zone s.timezone;

  if length(v_name) < 3 or length(v_name) > 80 then
    raise exception 'NOMBRE_INVALIDO';
  end if;
  if length(v_digits) < 8 or length(v_digits) > 15 then
    raise exception 'TELEFONO_INVALIDO';
  end if;
  if p_date is null or p_time is null then
    raise exception 'HORARIO_PASADO';
  end if;
  v_start := (extract(epoch from p_time)::int / 60)
             + case when p_time < '06:00' then 1440 else 0 end;
  v_when  := p_date + p_time + case when p_time < '06:00' then interval '1 day' else interval '0' end;
  if v_when <= v_now then
    raise exception 'HORARIO_PASADO';
  end if;
  if p_date > v_now::date + s.days_ahead then
    raise exception 'FECHA_FUERA_DE_RANGO';
  end if;
  if exists (select 1 from public.blocked_dates b where b.date = p_date) then
    raise exception 'FECHA_BLOQUEADA';
  end if;
  if exists (select 1 from public.blocked_slots b where b.date = p_date and b.time = p_time) then
    raise exception 'HORARIO_BLOQUEADO';
  end if;

  if not exists (
    select 1
    from public.working_hours w,
         lateral (select extract(epoch from w.open_time)::int / 60 as o,
                         extract(epoch from w.close_time)::int / 60
                           + case when w.close_time <= w.open_time then 1440 else 0 end as c) r
    where w.weekday = extract(dow from p_date)::int
      and v_start >= r.o
      and v_start + s.slot_minutes <= r.c
      and (v_start - r.o) % s.slot_minutes = 0
  ) then
    raise exception 'FUERA_DE_HORARIO';
  end if;

  -- Servicios: deben existir y estar activos. El precio lo calcula la base.
  if exists (select 1 from public.services where active) then
    if p_services is null or cardinality(p_services) = 0 then
      raise exception 'SERVICIO_INVALIDO';
    end if;
    select string_agg(sv.name, ' + ' order by sv.position, sv.id), sum(sv.price), count(*)
      into v_names, v_total, v_count
      from public.services sv
      where sv.active and sv.name = any (p_services);
    if v_count is null or v_count <> (select count(distinct x) from unnest(p_services) x) then
      raise exception 'SERVICIO_INVALIDO';
    end if;
    select count(*) into v_all from public.services where active;
    if v_count = v_all and v_all > 1 and s.promo_price is not null then
      v_total := s.promo_price;
    end if;
  end if;

  -- Antispam: máximo 3 turnos activos a futuro por teléfono
  if (select count(*) from public.appointments a
      where a.phone = v_phone and a.status <> 'cancelado'
        and a.date >= (v_now - interval '6 hours')::date) >= 3 then
    raise exception 'DEMASIADOS_TURNOS';
  end if;

  begin
    insert into public.appointments (date, time, name, phone, services, total)
    values (p_date, p_time, v_name, v_phone, v_names, v_total)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'HORARIO_OCUPADO';
  end;

  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 4. Seguridad (Row Level Security)
-- ---------------------------------------------------------------------

alter table public.settings      enable row level security;
alter table public.working_hours enable row level security;
alter table public.blocked_dates enable row level security;
alter table public.blocked_slots enable row level security;
alter table public.appointments  enable row level security;
alter table public.admins        enable row level security;
alter table public.services      enable row level security;

-- Lectura pública de la configuración (no contiene datos de clientes)
drop policy if exists "lectura publica" on public.settings;
create policy "lectura publica" on public.settings      for select using (true);
drop policy if exists "lectura publica" on public.working_hours;
create policy "lectura publica" on public.working_hours for select using (true);
drop policy if exists "lectura publica" on public.blocked_dates;
create policy "lectura publica" on public.blocked_dates for select using (true);
drop policy if exists "lectura publica" on public.blocked_slots;
create policy "lectura publica" on public.blocked_slots for select using (true);
drop policy if exists "lectura publica" on public.services;
create policy "lectura publica" on public.services      for select using (true);

-- Escritura solo para administradores
drop policy if exists "admin escribe" on public.settings;
create policy "admin escribe" on public.settings      for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin escribe" on public.working_hours;
create policy "admin escribe" on public.working_hours for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin escribe" on public.blocked_dates;
create policy "admin escribe" on public.blocked_dates for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin escribe" on public.blocked_slots;
create policy "admin escribe" on public.blocked_slots for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin escribe" on public.services;
create policy "admin escribe" on public.services      for all using (public.is_admin()) with check (public.is_admin());

-- Los turnos (con nombre y teléfono) solo los ve y modifica el administrador.
-- Los clientes crean turnos únicamente a través de create_appointment().
drop policy if exists "admin gestiona turnos" on public.appointments;
create policy "admin gestiona turnos" on public.appointments for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin se ve a si mismo" on public.admins;
create policy "admin se ve a si mismo" on public.admins for select using (user_id = auth.uid());

-- Permisos sobre las tablas (las reglas de arriba deciden qué filas se ven)
grant usage on schema public to anon, authenticated;
grant select on public.settings, public.working_hours, public.blocked_dates, public.blocked_slots,
  public.services to anon, authenticated;
grant select, insert, update, delete on public.settings, public.working_hours, public.blocked_dates,
  public.blocked_slots, public.appointments, public.services to authenticated;
grant select on public.admins to authenticated;

-- Permisos de ejecución
revoke all on function public.create_appointment(date, time, text, text, text[]) from public;
revoke all on function public.get_taken_slots(date, date) from public;
grant execute on function public.create_appointment(date, time, text, text, text[]) to anon, authenticated;
grant execute on function public.get_taken_slots(date, date)               to anon, authenticated;
grant execute on function public.is_admin()                                to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Dar acceso de administrador al dueño
--    (1) Authentication → Users → "Add user" con su email y contraseña.
--    (2) Reemplazá el email y ejecutá esta línea:
-- ---------------------------------------------------------------------
-- insert into public.admins (user_id)
--   select id from auth.users where email = 'dueño@ejemplo.com'
--   on conflict do nothing;
