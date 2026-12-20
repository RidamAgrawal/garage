-- A session may claim one recovery grant. No passwords, OTPs or bearer tokens are stored.
begin;

create schema if not exists private;
create table private.ck_recovery (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  nonce_hash bytea,
  expires_at timestamptz not null
);
alter table private.ck_recovery enable row level security;
revoke all on private.ck_recovery from public, anon, authenticated;

create function public.issue_ck_recovery(nonce uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if nonce is null or not coalesce(
    auth.jwt()->'amr' @> '[{"method":"otp"}]'::jsonb or
    auth.jwt()->'amr' @> '[{"method":"recovery"}]'::jsonb, false
  ) then
    return false;
  end if;

  delete from private.ck_recovery where expires_at <= now();
  insert into private.ck_recovery(session_id, nonce_hash, expires_at)
  select id, sha256(uuid_send(nonce)), now() + interval '5 minutes'
  from auth.sessions
  where id = (auth.jwt()->>'session_id')::uuid
    and user_id = auth.uid()
    and created_at > now() - interval '5 minutes'
  on conflict do nothing;
  return found;
end;
$$;

create function public.consume_ck_recovery(nonce uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  -- Retain the session ID until expiry to prevent reissuing a consumed grant.
  update private.ck_recovery
  set nonce_hash = null
  where session_id = (auth.jwt()->>'session_id')::uuid
    and nonce_hash = sha256(uuid_send(nonce))
    and expires_at > now();
  return found;
end;
$$;

revoke all on function public.issue_ck_recovery(uuid), public.consume_ck_recovery(uuid) from public, anon;
grant execute on function public.issue_ck_recovery(uuid), public.consume_ck_recovery(uuid) to authenticated;

commit;
