begin;

-- ============================================
-- 1. Player profiles
-- ============================================

create table public.ck_player_profiles (
    user_id uuid primary key default auth.uid()
        references auth.users(id) on delete cascade,

    username text
        check (username collate "C" ~ '^[A-Za-z0-9_]{3,20}$'),

    avatar_id smallint not null default 1
        check (avatar_id between 1 and 28),

    created_at timestamptz not null default now()
);

-- Case-insensitive username uniqueness
create unique index ck_username_unique
    on public.ck_player_profiles (
        lower(username collate "C")
    );

-- ============================================
-- 2. Player cloud saves
-- ============================================

create table public.ck_player_saves (
    user_id uuid primary key default auth.uid()
        references auth.users(id) on delete cascade,

    high_score integer not null default 0
        check (high_score >= 0),

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now()
);

-- ============================================
-- 3. Enable Row Level Security
-- ============================================

alter table public.ck_player_profiles
    enable row level security;

alter table public.ck_player_saves
    enable row level security;

-- ============================================
-- 4. Restrict database permissions
-- ============================================

revoke all on
    public.ck_player_profiles,
    public.ck_player_saves
from public, anon, authenticated;

grant select,
    insert (username, avatar_id),
    update (username, avatar_id)
on public.ck_player_profiles
to authenticated;

grant select,
    insert (high_score),
    update (high_score)
on public.ck_player_saves
to authenticated;

-- ============================================
-- 5. Player profile policies
-- ============================================

create policy profile_read
on public.ck_player_profiles
for select
to authenticated
using (user_id = (select auth.uid()));

create policy profile_insert
on public.ck_player_profiles
for insert
to authenticated
with check (user_id = (select auth.uid()));

create policy profile_edit
on public.ck_player_profiles
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- ============================================
-- 6. Cloud save policies
-- ============================================

create policy save_read
on public.ck_player_saves
for select
to authenticated
using (user_id = (select auth.uid()));

create policy save_insert
on public.ck_player_saves
for insert
to authenticated
with check (user_id = (select auth.uid()));

create policy save_edit
on public.ck_player_saves
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- ============================================
-- 7. Prevent high score regression
-- ============================================

create function public.ck_keep_best_score()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.high_score <= old.high_score then
        return null;
    end if;

    new.updated_at := now();

    return new;
end;
$$;

revoke execute
on function public.ck_keep_best_score()
from public, anon, authenticated;

create trigger ck_best_score
before update on public.ck_player_saves
for each row
execute function public.ck_keep_best_score();

commit;