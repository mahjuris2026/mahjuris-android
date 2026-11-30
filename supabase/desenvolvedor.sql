-- Mahjuris · aba Desenvolvedor: pacotes de cartas de presente e cupons
-- Como usar: no painel do Supabase, abra SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem problema (não apaga dados). Precisa do conta-mestra.sql já aplicado antes.
-- Só a conta mestra (profiles.admin = true) usa as funções admin_*. Tudo é conferido aqui no servidor.

-- ---------- 1) Pacotes de cartas de presente ----------
-- A conta mestra manda um ou mais baralhos para um e-mail. Quando a pessoa abre o app ou o site
-- com essa conta, os baralhos entram na lista dela (e ficam liberados mesmo no Free).
create table if not exists public.deck_gifts (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(btrim(email))),
  title       text not null check (length(btrim(title)) between 1 and 80),
  decks       jsonb not null check (jsonb_typeof(decks) = 'array' and pg_column_size(decks) <= 8000000),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz
);
create index if not exists deck_gifts_email on public.deck_gifts (email) where claimed_at is null;
alter table public.deck_gifts enable row level security;

-- p_emails: um ou vários e-mails separados por vírgula, ponto e vírgula, espaço ou linha
-- p_decks: [{"name":"...","group":"...","pairs":[{"type":"...","front":"...","back":"...","sub":"..."}]}]
create or replace function public.admin_gift_decks(p_emails text, p_title text, p_decks jsonb) returns json language plpgsql security definer set search_path = public as $$
declare e text; n int := 0; bad text[] := '{}';
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  if jsonb_typeof(p_decks) <> 'array' or jsonb_array_length(p_decks) = 0 then raise exception 'sem_baralho'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 80 then raise exception 'titulo_invalido'; end if;
  for e in select distinct lower(btrim(x)) from regexp_split_to_table(coalesce(p_emails, ''), '[\s,;]+') x where btrim(x) <> '' loop
    if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then bad := bad || e; continue; end if;
    insert into deck_gifts (email, title, decks, created_by) values (e, btrim(p_title), p_decks, auth.uid());
    n := n + 1;
    exit when n >= 200;
  end loop;
  if n = 0 then raise exception 'email_invalido'; end if;
  return json_build_object('enviados', n, 'invalidos', bad);
end $$;

create or replace function public.admin_gift_list() returns table (id uuid, email text, title text, baralhos int, cartas int, created_at timestamptz, claimed_at timestamptz, conta boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  return query select g.id, g.email, g.title, jsonb_array_length(g.decks),
    (select coalesce(sum(jsonb_array_length(d->'pairs')), 0)::int from jsonb_array_elements(g.decks) d),
    g.created_at, g.claimed_at, exists (select 1 from profiles p where lower(p.email) = g.email)
  from deck_gifts g order by g.created_at desc limit 200;
end $$;

-- cancelar um presente que ainda não foi aberto
create or replace function public.admin_gift_cancel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  delete from deck_gifts where id = p_id and claimed_at is null;
  if not found then raise exception 'ja_aberto'; end if;
end $$;

-- a pessoa (qualquer conta) busca os presentes dela e marca como recebidos
create or replace function public.my_gifts() returns table (id uuid, title text, decks jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare e text;
begin
  if auth.uid() is null then raise exception 'sem login'; end if;
  select lower(email) into e from profiles where id = auth.uid();
  return query select g.id, g.title, g.decks from deck_gifts g where g.email = e and g.claimed_at is null order by g.created_at limit 20;
end $$;

create or replace function public.claim_gift(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem login'; end if;
  update deck_gifts set claimed_at = now()
  where id = p_id and claimed_at is null and email = (select lower(email) from profiles where id = auth.uid());
end $$;

-- ---------- 2) Cupons ----------
-- tipo 'acesso':   a pessoa digita o código no app ou no site e ganha o plano por X dias, de graça.
-- tipo 'desconto': vale na compra pelo site (Mercado Pago), com X% de desconto. Na Google Play não dá
--                  para aplicar desconto próprio: lá se usa o "código promocional" criado no Play Console.
create table if not exists public.coupons (
  code        text primary key check (code ~ '^[A-Z0-9_-]{3,30}$'),
  tipo        text not null check (tipo in ('acesso', 'desconto')),
  plano       text check (plano in ('premium', 'premium_plus', 'turma')),   -- acesso: plano dado; desconto: só vale para este plano (vazio = qualquer)
  dias        int check (dias between 1 and 3650),                          -- acesso: dias de plano
  percent     int check (percent between 1 and 100),                        -- desconto: % de desconto
  max_usos    int check (max_usos >= 1),                                    -- vazio = sem limite
  usos        int not null default 0,
  valid_until timestamptz,                                                  -- vazio = sem data para acabar
  ativo       boolean not null default true,
  nota        text,
  created_at  timestamptz not null default now(),
  check ((tipo = 'acesso' and plano is not null and dias is not null) or (tipo = 'desconto' and percent is not null))
);
create table if not exists public.coupon_uses (
  code     text not null references public.coupons(code) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  used_at  timestamptz not null default now(),
  ref      text,                           -- desconto: número do pagamento
  primary key (code, user_id)
);
alter table public.coupons enable row level security;
alter table public.coupon_uses enable row level security;

create or replace function public.admin_coupon_save(p_code text, p_tipo text, p_plano text default null, p_dias int default null,
  p_percent int default null, p_max_usos int default null, p_valid_until timestamptz default null, p_nota text default null)
returns json language plpgsql security definer set search_path = public as $$
declare c text := upper(btrim(coalesce(p_code, '')));
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  if c !~ '^[A-Z0-9_-]{3,30}$' then raise exception 'codigo_invalido'; end if;
  if p_tipo = 'acesso' and (p_plano is null or p_dias is null) then raise exception 'falta_plano_dias'; end if;
  if p_tipo = 'desconto' and p_percent is null then raise exception 'falta_percent'; end if;
  insert into coupons (code, tipo, plano, dias, percent, max_usos, valid_until, nota)
  values (c, p_tipo, nullif(p_plano, ''), case when p_tipo = 'acesso' then p_dias end, case when p_tipo = 'desconto' then p_percent end,
          p_max_usos, p_valid_until, nullif(btrim(coalesce(p_nota, '')), ''))
  on conflict (code) do update set tipo = excluded.tipo, plano = excluded.plano, dias = excluded.dias, percent = excluded.percent,
    max_usos = excluded.max_usos, valid_until = excluded.valid_until, nota = excluded.nota, ativo = true;
  return json_build_object('code', c);
end $$;

create or replace function public.admin_coupon_list() returns setof public.coupons language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  return query select * from coupons order by created_at desc;
end $$;

create or replace function public.admin_coupon_active(p_code text, p_ativo boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  update coupons set ativo = coalesce(p_ativo, false) where code = upper(btrim(p_code));
end $$;

-- confere se o cupom vale para esta conta agora (uso interno)
create or replace function public.coupon_valid(p_code text, p_user uuid) returns public.coupons language plpgsql stable security definer set search_path = public as $$
declare k coupons;
begin
  select * into k from coupons where code = upper(btrim(coalesce(p_code, '')));
  if k.code is null or not k.ativo then raise exception 'cupom_invalido'; end if;
  if k.valid_until is not null and k.valid_until < now() then raise exception 'cupom_vencido'; end if;
  if k.max_usos is not null and k.usos >= k.max_usos then raise exception 'cupom_esgotado'; end if;
  if exists (select 1 from coupon_uses where code = k.code and user_id = p_user) then raise exception 'cupom_ja_usado'; end if;
  return k;
end $$;
revoke all on function public.coupon_valid(text, uuid) from public, anon, authenticated;

-- a pessoa digita o cupom. Acesso: libera na hora. Desconto: só informa (é usado na compra pelo site).
create or replace function public.redeem_coupon(p_code text) returns json language plpgsql security definer set search_path = public as $$
declare k coupons; pr profiles; base timestamptz; u timestamptz; pl text;
begin
  if auth.uid() is null then raise exception 'sem login'; end if;
  k := coupon_valid(p_code, auth.uid());
  if k.tipo = 'desconto' then
    return json_build_object('tipo', 'desconto', 'code', k.code, 'percent', k.percent, 'plano', k.plano);
  end if;
  select * into pr from profiles where id = auth.uid();
  if pr.admin or pr.premium_source = 'mestre' then raise exception 'conta_mestra'; end if;
  -- soma os dias ao que a pessoa já tem
  base := case when pr.premium and pr.premium_until > now() then pr.premium_until else now() end;
  if pr.premium and pr.premium_until is null then
    u := null;   -- Premium sem prazo continua sem prazo
  else
    u := base + make_interval(days => k.dias);
    update profiles set premium = true, premium_until = u,
      premium_source = case when premium and coalesce(premium_source, '') not in ('', 'cupom') and premium_until > now() then premium_source else 'cupom' end,
      premium_ref = case when premium and coalesce(premium_source, '') not in ('', 'cupom') and premium_until > now() then premium_ref else 'cupom ' || k.code end
    where id = auth.uid();
  end if;
  pl := case k.plano when 'premium_plus' then 'plus' when 'turma' then 'turma' end;
  if pl is not null and not coalesce(pr.plano = 'turma' and pl = 'plus' and (pr.plano_until is null or pr.plano_until > now()), false) then
    update profiles set plano = pl,
      plano_until = case when plano = pl and plano_until is null then null
                         else (case when plano = pl and plano_until > now() then plano_until else now() end) + make_interval(days => k.dias) end
    where id = auth.uid();
  end if;
  insert into coupon_uses (code, user_id) values (k.code, auth.uid());
  update coupons set usos = usos + 1 where code = k.code;
  return json_build_object('tipo', 'acesso', 'code', k.code, 'plano', k.plano, 'dias', k.dias, 'until', u);
end $$;

-- para o checkout do site (Edge Functions com a service_role): confere o desconto e depois registra o uso
create or replace function public.coupon_discount(p_code text, p_user uuid, p_plano text) returns int language plpgsql stable security definer set search_path = public as $$
declare k coupons;
begin
  k := coupon_valid(p_code, p_user);
  if k.tipo <> 'desconto' then raise exception 'cupom_nao_e_desconto'; end if;
  if k.plano is not null and k.plano <> p_plano then raise exception 'cupom_outro_plano'; end if;
  return k.percent;
end $$;
create or replace function public.coupon_mark_used(p_code text, p_user uuid, p_ref text) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into coupon_uses (code, user_id, ref) values (upper(btrim(p_code)), p_user, p_ref) on conflict do nothing;
  if found then update coupons set usos = usos + 1 where code = upper(btrim(p_code)); end if;
end $$;
revoke all on function public.coupon_discount(text, uuid, text) from public, anon, authenticated;
revoke all on function public.coupon_mark_used(text, uuid, text) from public, anon, authenticated;
grant execute on function public.coupon_discount(text, uuid, text) to service_role;
grant execute on function public.coupon_mark_used(text, uuid, text) to service_role;

-- ---------- 3) Permissões ----------
do $$ declare f text; begin
  foreach f in array array['admin_gift_decks(text, text, jsonb)','admin_gift_list()','admin_gift_cancel(uuid)','my_gifts()','claim_gift(uuid)',
    'admin_coupon_save(text, text, text, int, int, int, timestamptz, text)','admin_coupon_list()','admin_coupon_active(text, boolean)','redeem_coupon(text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
