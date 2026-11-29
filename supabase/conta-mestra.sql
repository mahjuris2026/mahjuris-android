-- Mahjuris · conta mestra (administração) e liberação de acesso grátis
-- Como usar: no painel do Supabase, abra SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem problema (não apaga dados). Precisa do schema.sql e do ranking-grupos.sql já aplicados.
--
-- O que faz:
--   * A conta mestra (profiles.admin = true) tem Premium e grupos sem prazo e sem pagar.
--   * Pelo app ou pelo site, a conta mestra libera Premium, Premium Plus ou Plano Turma de graça
--     para qualquer e-mail, com ou sem prazo, e pode tirar a liberação depois.
--   * Se a pessoa ainda não tem conta, a liberação fica guardada e vale assim que ela criar a conta com esse e-mail.
--   * A conta mestra também pode colocar uma pessoa (pelo e-mail) direto num grupo que ela criou.
-- Tudo é conferido aqui no servidor: só quem tem admin = true consegue usar essas funções.
-- Ninguém consegue se marcar como admin pelo app (a pessoa só lê o próprio perfil).

-- 1) Quem é administrador
alter table public.profiles add column if not exists admin boolean not null default false;

-- 2) Liberações grátis (uma por e-mail). Fechada para acesso direto: só as funções abaixo leem e gravam.
create table if not exists public.premium_grants (
  email       text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  tipo        text not null check (tipo in ('premium','plus','turma')),
  until       timestamptz,                 -- vazio = sem prazo
  granted_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  applied_at  timestamptz                  -- quando entrou na conta da pessoa (vazio = conta ainda não criada)
);
alter table public.premium_grants enable row level security;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select admin from profiles where id = auth.uid()), false);
$$;

-- aplica a liberação na conta (uso interno: não fica disponível para o app)
create or replace function public.apply_premium_grant(p_email text) returns boolean language plpgsql security definer set search_path = public as $$
declare g premium_grants; pr profiles; pago boolean;
begin
  select * into g from premium_grants where email = lower(btrim(p_email));
  if g.email is null then return false; end if;
  select * into pr from profiles where lower(email) = g.email order by created_at limit 1;
  if pr.id is null then return false; end if;
  if pr.admin then return false; end if;
  -- quem já pagou continua com o pagamento; a liberação só estende o prazo
  pago := pr.premium and coalesce(pr.premium_source, '') not in ('cortesia', '') and (pr.premium_until is null or pr.premium_until > now());
  if pago then
    update profiles set premium_until = case when premium_until is null or g.until is null then null else greatest(premium_until, g.until) end
    where id = pr.id;
  else
    update profiles set premium = true, premium_until = g.until, premium_source = 'cortesia', premium_ref = 'liberado pela conta mestra'
    where id = pr.id;
  end if;
  if g.tipo in ('plus', 'turma') then
    update profiles set plano = g.tipo, plano_until = g.until where id = pr.id;
  end if;
  update premium_grants set applied_at = now() where email = g.email;
  return true;
end $$;
revoke all on function public.apply_premium_grant(text) from public, anon, authenticated;

-- quando alguém cria a conta com um e-mail que já foi liberado, a liberação entra na hora
create or replace function public.profiles_apply_grant() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null then perform apply_premium_grant(new.email); end if;
  return new;
end $$;
drop trigger if exists profiles_apply_grant on public.profiles;
create trigger profiles_apply_grant after insert on public.profiles for each row execute function public.profiles_apply_grant();

-- ---------- funções que a conta mestra chama pelo app ou pelo site ----------

-- liberar: p_tipo 'premium' | 'plus' | 'turma'; p_dias = quantos dias (vazio = sem prazo)
create or replace function public.admin_grant(p_email text, p_tipo text default 'premium', p_dias int default null) returns json language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email, ''))); u timestamptz; ok boolean;
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'email_invalido'; end if;
  if p_tipo not in ('premium', 'plus', 'turma') then raise exception 'tipo_invalido'; end if;
  if p_dias is not null and (p_dias < 1 or p_dias > 3650) then raise exception 'prazo_invalido'; end if;
  if exists (select 1 from profiles where lower(email) = e and admin) then raise exception 'conta_mestra'; end if;
  u := case when p_dias is null then null else now() + make_interval(days => p_dias) end;
  insert into premium_grants (email, tipo, until, granted_by) values (e, p_tipo, u, auth.uid())
  on conflict (email) do update set tipo = excluded.tipo, until = excluded.until, granted_by = excluded.granted_by,
    created_at = now(), applied_at = null;
  -- se a pessoa já tinha um plano de grupos liberado e agora é só Premium, tira o plano de grupos
  if p_tipo = 'premium' then
    update profiles set plano = null, plano_until = null
    where lower(email) = e and plano is not null and coalesce(premium_source, '') = 'cortesia';
  end if;
  ok := apply_premium_grant(e);
  return json_build_object('email', e, 'tipo', p_tipo, 'until', u, 'conta', ok);
end $$;

-- tirar a liberação (não mexe em quem pagou)
create or replace function public.admin_revoke(p_email text) returns void language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email, ''))); g premium_grants;
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  select * into g from premium_grants where email = e;
  if g.email is null then raise exception 'sem_liberacao'; end if;
  update profiles set premium = false, premium_until = null, premium_source = null, premium_ref = null
  where lower(email) = e and premium_source = 'cortesia' and not admin;
  if g.tipo in ('plus', 'turma') then
    update profiles set plano = null, plano_until = null where lower(email) = e and plano = g.tipo and not admin;
  end if;
  delete from premium_grants where email = e;
end $$;

-- lista das liberações, com a situação de cada uma
create or replace function public.admin_list() returns table (email text, tipo text, until timestamptz, created_at timestamptz, conta boolean, nickname text, situacao text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  return query
  select g.email, g.tipo, g.until, g.created_at, pr.id is not null, pl.nickname,
    case when pr.id is null then 'aguardando'
         when g.until is not null and g.until <= now() then 'vencida'
         when pr.premium_source = 'cortesia' then 'ativa'
         when pr.premium then 'pagante'
         else 'ativa' end
  from premium_grants g
  left join lateral (select * from profiles p where lower(p.email) = g.email order by p.created_at limit 1) pr on true
  left join players pl on pl.id = pr.id
  order by g.created_at desc;
end $$;

-- colocar uma pessoa (pelo e-mail da conta) direto num grupo que a conta mestra criou
create or replace function public.admin_add_to_group(p_group uuid, p_email text) returns json language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email, ''))); g groups; uid uuid;
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  select * into g from groups where id = p_group and owner = auth.uid();
  if g.id is null then raise exception 'so_o_dono'; end if;
  select id into uid from profiles where lower(email) = e order by created_at limit 1;
  if uid is null then raise exception 'sem_conta'; end if;
  if exists (select 1 from group_members where group_id = g.id and user_id = uid) then
    return json_build_object('ja', true, 'nickname', (select nickname from players where id = uid)); end if;
  if (select count(*) from group_members where group_id = g.id) >= g.max_members then raise exception 'grupo_cheio'; end if;
  insert into group_members (group_id, user_id) values (g.id, uid);
  return json_build_object('ja', false, 'nickname', (select nickname from players where id = uid));
end $$;

-- 3) Permissões: só as funções, só para quem está logado (e cada uma confere se é a conta mestra)
do $$ declare f text; begin
  foreach f in array array['is_admin()','admin_grant(text, text, int)','admin_revoke(text)','admin_list()','admin_add_to_group(uuid, text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 4) Marcar a SUA conta como conta mestra (troque o e-mail pelo seu e rode também esta parte):
--   update public.profiles
--      set admin = true, premium = true, premium_until = null, premium_source = 'mestre', plano = 'plus', plano_until = null
--    where lower(email) = lower('seu-email@exemplo.com');
-- Para conferir:  select email, admin, premium, premium_source, plano from public.profiles where admin;
