-- دوري التوقعات: every table lives in a private schema; the site only reaches the functions in public.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.config (key text primary key, value text not null);
insert into private.config values
  ('invite', translate(encode(extensions.gen_random_bytes(5), 'hex'), '01', 'xy')),
  ('sync_secret', encode(extensions.gen_random_bytes(24), 'hex'));

create table private.players (
  id bigint generated always as identity primary key,
  name text not null,
  pin_hash text not null,
  is_admin boolean not null default false,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index players_name_key on private.players (lower(name));

create table private.sessions (
  token_hash text primary key,
  player_id bigint not null references private.players on delete cascade,
  created_at timestamptz not null default now()
);
create index on private.sessions (player_id);

create table private.matches (
  id text primary key,
  league text not null,
  kickoff timestamptz not null,
  time_tbd boolean not null default false,
  home_id text not null, home_name text not null, home_logo text,
  away_id text not null, away_name text not null, away_logo text,
  home_score int, away_score int,
  home_pens int, away_pens int,
  -- pre: not started, in: being played, post: finished, off: postponed or cancelled
  state text not null check (state in ('pre', 'in', 'post', 'off')),
  clock text,
  -- true: left out of the league by choice; kept with its predictions but never shown or scored
  excluded boolean not null default false,
  updated_at timestamptz not null default now()
);
create index on private.matches (kickoff);

create table private.predictions (
  player_id bigint not null references private.players on delete cascade,
  match_id text not null references private.matches on delete cascade,
  home int not null check (home between 0 and 20),
  away int not null check (away between 0 and 20),
  updated_at timestamptz not null default now(),
  primary key (player_id, match_id)
);
create index on private.predictions (match_id);

alter table private.config enable row level security;
alter table private.players enable row level security;
alter table private.sessions enable row level security;
alter table private.matches enable row level security;
alter table private.predictions enable row level security;

-- 3 exact score, 1 right outcome, 0 wrong
create function private.points(ph int, pa int, h int, a int) returns int
language sql immutable set search_path = '' as $$
  select case
    when h is null or a is null then null
    when ph = h and pa = a then 3
    when sign(ph - pa) = sign(h - a) then 1
    else 0 end
$$;

create function private.is_locked(m private.matches) returns boolean
language sql stable set search_path = '' as $$
  select m.state in ('in', 'post') or (m.state <> 'off' and m.kickoff <= now())
$$;

create function private.whoami(p_token text) returns bigint
language sql stable set search_path = '' as $$
  select player_id from private.sessions
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

create function private.new_session(p_player bigint) returns text
language plpgsql set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into private.sessions values (encode(extensions.digest(t, 'sha256'), 'hex'), p_player, now());
  return t;
end $$;

create function public.join_league(p_code text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_id bigint;
begin
  perform pg_advisory_xact_lock(7301);
  if lower(btrim(coalesce(p_code, ''))) <> (select value from private.config where key = 'invite') then
    return jsonb_build_object('error', 'bad_code'); end if;
  if char_length(v_name) not between 2 and 20 then return jsonb_build_object('error', 'bad_name'); end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then return jsonb_build_object('error', 'bad_pin'); end if;
  if exists (select 1 from private.players where lower(name) = lower(v_name)) then
    return jsonb_build_object('error', 'name_taken'); end if;
  if (select count(*) from private.players) >= 60 then return jsonb_build_object('error', 'full'); end if;
  insert into private.players (name, pin_hash, is_admin)
  values (v_name, extensions.crypt(p_pin, extensions.gen_salt('bf')), not exists (select 1 from private.players))
  returning id into v_id;
  return jsonb_build_object('token', private.new_session(v_id));
end $$;

create function public.login(p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.players;
begin
  select * into p from private.players
  where lower(name) = lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g')) for update;
  if p.id is null then return jsonb_build_object('error', 'bad_login'); end if;
  if p.locked_until > now() then return jsonb_build_object('error', 'locked'); end if;
  if p.pin_hash <> extensions.crypt(coalesce(p_pin, ''), p.pin_hash) then
    update private.players set
      fails = case when p.fails >= 4 then 0 else p.fails + 1 end,
      locked_until = case when p.fails >= 4 then now() + interval '15 minutes' end
    where id = p.id;
    return jsonb_build_object('error', 'bad_login');
  end if;
  update private.players set fails = 0, locked_until = null where id = p.id;
  return jsonb_build_object('token', private.new_session(p.id));
end $$;

create function public.logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from private.sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

create function public.predict(p_token text, p_match text, p_home int, p_away int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := private.whoami(p_token); m private.matches;
begin
  if v_me is null then return jsonb_build_object('error', 'signed_out'); end if;
  if p_home is null or p_away is null or p_home not between 0 and 20 or p_away not between 0 and 20 then
    return jsonb_build_object('error', 'bad_score'); end if;
  select * into m from private.matches where id = p_match for share;
  if m.id is null then return jsonb_build_object('error', 'no_match'); end if;
  if m.excluded or m.state <> 'pre' or private.is_locked(m) then return jsonb_build_object('error', 'closed'); end if;
  insert into private.predictions values (v_me, p_match, p_home, p_away, now())
  on conflict (player_id, match_id) do update set home = excluded.home, away = excluded.away, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- Everything one screen needs. Other people's predictions are only included once the match is locked.
create function public.league_state(p_token text, p_back int default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := private.whoami(p_token);
begin
  if v_me is null then return jsonb_build_object('error', 'signed_out'); end if;
  return jsonb_build_object(
    'now', now(),
    'synced', (select value from private.config where key = 'last_sync'),
    'invite', (select value from private.config where key = 'invite' and exists (select 1 from private.players where id = v_me and is_admin)),
    'me', (select jsonb_build_object('id', id, 'name', name, 'admin', is_admin) from private.players where id = v_me),
    'table', (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.rank, r.name), '[]') from (
        select p.id, p.name,
          rank() over (order by coalesce(sum(s.pts), 0) desc, count(*) filter (where s.pts = 3) desc) as rank,
          coalesce(sum(s.pts), 0) as points,
          count(*) filter (where s.pts = 3) as exact,
          count(*) filter (where s.pts = 1) as outcome,
          count(s.pts) as played,
          coalesce(sum(s.pts) filter (where s.live), 0) as live
        from private.players p
        left join lateral (
          select private.points(x.home, x.away, m.home_score, m.away_score) as pts, m.state = 'in' as live
          from private.predictions x join private.matches m on m.id = x.match_id
          where x.player_id = p.id and not m.excluded and m.state in ('in', 'post')
        ) s on true
        group by p.id) r),
    'matches', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'league', m.league, 'kickoff', m.kickoff, 'tbd', m.time_tbd, 'state', m.state, 'clock', m.clock,
        'locked', private.is_locked(m),
        'home', jsonb_build_object('id', m.home_id, 'name', m.home_name, 'logo', m.home_logo, 'score', m.home_score, 'pens', m.home_pens),
        'away', jsonb_build_object('id', m.away_id, 'name', m.away_name, 'logo', m.away_logo, 'score', m.away_score, 'pens', m.away_pens),
        'mine', (select jsonb_build_object('home', x.home, 'away', x.away,
            'pts', case when m.state in ('in', 'post') then private.points(x.home, x.away, m.home_score, m.away_score) end)
          from private.predictions x where x.match_id = m.id and x.player_id = v_me),
        'count', (select count(*) from private.predictions x where x.match_id = m.id),
        'all', case when private.is_locked(m) then (
          select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'home', x.home, 'away', x.away,
            'pts', case when m.state in ('in', 'post') then private.points(x.home, x.away, m.home_score, m.away_score) end)
            order by private.points(x.home, x.away, m.home_score, m.away_score) desc nulls last, p.name), '[]')
          from private.predictions x join private.players p on p.id = x.player_id where x.match_id = m.id) end
      ) order by m.kickoff, m.id), '[]')
      from private.matches m
      where m.kickoff between now() - make_interval(days => least(greatest(coalesce(p_back, 7), 1), 300)) and now() + interval '14 days'
        and not m.excluded and (m.state <> 'off' or exists (select 1 from private.predictions x where x.match_id = m.id and x.player_id = v_me)))
  );
end $$;

-- One player's full record, newest first. Unlocked predictions are only shown to their owner.
create function public.player_history(p_token text, p_player bigint, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := private.whoami(p_token);
begin
  if v_me is null then return jsonb_build_object('error', 'signed_out'); end if;
  return jsonb_build_object(
    'player', (select jsonb_build_object('id', id, 'name', name, 'since', created_at) from private.players where id = p_player),
    'items', (select coalesce(jsonb_agg(to_jsonb(q) order by q.kickoff desc, q.id), '[]') from (
      select m.id, m.league, m.kickoff, m.state,
        jsonb_build_object('id', m.home_id, 'name', m.home_name, 'logo', m.home_logo, 'score', m.home_score) as home,
        jsonb_build_object('id', m.away_id, 'name', m.away_name, 'logo', m.away_logo, 'score', m.away_score) as away,
        jsonb_build_object('home', x.home, 'away', x.away, 'pts',
          case when m.state in ('in', 'post') then private.points(x.home, x.away, m.home_score, m.away_score) end) as pick
      from private.predictions x join private.matches m on m.id = x.match_id
      where x.player_id = p_player and not m.excluded and (p_player = v_me or private.is_locked(m))
      order by m.kickoff desc, m.id limit 50 offset greatest(coalesce(p_offset, 0), 0)) q));
end $$;

create function public.admin_reset_pin(p_token text, p_player bigint, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.players where id = private.whoami(p_token) and is_admin) then
    return jsonb_build_object('error', 'not_admin'); end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then return jsonb_build_object('error', 'bad_pin'); end if;
  update private.players set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')), fails = 0, locked_until = null
  where id = p_player;
  delete from private.sessions where player_id = p_player and player_id <> private.whoami(p_token);
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_remove(p_token text, p_player bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.players where id = private.whoami(p_token) and is_admin and id <> p_player) then
    return jsonb_build_object('error', 'not_admin'); end if;
  delete from private.players where id = p_player;
  return jsonb_build_object('ok', true);
end $$;

-- Used only by the sync edge function ---------------------------------------
create function public.sync_plan(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_secret is distinct from (select value from private.config where key = 'sync_secret') then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('league', league, 'from', f, 'to', t, 'ids', ids)), '[]') from (
    select league, min(kickoff) - interval '1 day' f, max(kickoff) + interval '1 day' t, jsonb_agg(id) ids
    from private.matches
    where kickoff between now() - interval '6 hours' and now() + interval '5 minutes' and state in ('pre', 'in') and not excluded
    group by league) q);
end $$;

create function public.sync_apply(p_matches jsonb, p_full_leagues text[] default '{}', p_until timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int; gone int := 0;
begin
  insert into private.matches as m (id, league, kickoff, time_tbd, home_id, home_name, home_logo, away_id, away_name, away_logo,
      home_score, away_score, home_pens, away_pens, state, clock, updated_at)
  select id, league, kickoff, time_tbd, home_id, home_name, home_logo, away_id, away_name, away_logo,
      home_score, away_score, home_pens, away_pens, state, clock, now()
  from jsonb_populate_recordset(null::private.matches, p_matches)
  on conflict (id) do update set league = excluded.league, kickoff = excluded.kickoff, time_tbd = excluded.time_tbd,
    home_id = excluded.home_id, home_name = excluded.home_name, home_logo = excluded.home_logo,
    away_id = excluded.away_id, away_name = excluded.away_name, away_logo = excluded.away_logo,
    home_score = excluded.home_score, away_score = excluded.away_score,
    home_pens = excluded.home_pens, away_pens = excluded.away_pens,
    state = excluded.state, clock = excluded.clock, updated_at = now();
  get diagnostics n = row_count;
  -- a future match that vanished from the feed was moved or cancelled
  update private.matches set state = 'off' where league = any (p_full_leagues) and state = 'pre'
    and kickoff > now() + interval '1 day' and kickoff < p_until
    and id not in (select e ->> 'id' from jsonb_array_elements(p_matches) e);
  get diagnostics gone = row_count;
  insert into private.config values ('last_sync', now()::text) on conflict (key) do update set value = excluded.value;
  if cardinality(p_full_leagues) > 0 then
    insert into private.config values ('last_full', now()::text) on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('saved', n, 'gone', gone);
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function public.join_league, public.login, public.logout, public.predict, public.league_state, public.player_history,
  public.admin_reset_pin, public.admin_remove to anon;
grant execute on function public.sync_plan, public.sync_apply to service_role;
