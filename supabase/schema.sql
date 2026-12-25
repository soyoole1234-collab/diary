-- Supabase 대시보드 > SQL Editor에 전체를 붙여넣고 한 번 실행하세요.

-- 본인의 비밀번호와 복구 코드로 각각 잠근 "일기 열쇠"
create table public.keys (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  by_password text not null check (by_password ~ '^[A-Za-z0-9+/]{60,120}=*$'),
  by_recovery text not null check (by_recovery ~ '^[A-Za-z0-9+/]{60,120}=*$')
);

-- 잠긴 일기. 암호문 모양이 아니면 저장을 거부하므로, 실수로 원문이 들어올 수 없습니다.
create table public.entries (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  body text not null check (length(body) between 40 and 120000 and body ~ '^[A-Za-z0-9+/]+=*$'),
  primary key (user_id, day)
);

alter table public.keys enable row level security;
alter table public.entries enable row level security;

revoke all on public.keys, public.entries from anon, authenticated;
grant select, insert, update on public.keys to authenticated;
grant select, insert, update, delete on public.entries to authenticated;

create policy "본인 것만" on public.keys for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "본인 것만" on public.entries for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 탈퇴: 로그인한 본인의 계정과 일기를 모두 지웁니다.
create function public.delete_me() returns void
  language sql security definer set search_path = ''
  as $$ delete from auth.users where id = (select auth.uid()) $$;
revoke execute on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;
