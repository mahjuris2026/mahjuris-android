-- Mahjuris · lista de quem usa o app e o site (aba Desenvolvedor > Quem usa)
-- Como usar: no painel do Supabase, abra SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem problema (não apaga dados). Precisa do conta-mestra.sql já aplicado antes.
--
-- O que faz:
--   * Guarda a última vez que cada conta abriu o SITE (web_login_at). O app já guardava a dele (android_login_at).
--   * admin_users: lista as contas para a conta mestra, com onde a pessoa usa, último acesso e plano.
--     Quem só criou a conta no site antes deste arquivo aparece como "site" pela origem do cadastro.

alter table public.profiles add column if not exists web_login_at timestamptz;

create or replace function public.note_web_login() returns void language sql security definer set search_path = public as $$
  update public.profiles set web_login_at = now() where id = auth.uid();
$$;
revoke all on function public.note_web_login() from public, anon;
grant execute on function public.note_web_login() to authenticated;

-- p_onde: 'site' (usou pelo site), 'app' (usou pelo app), 'so_site' (nunca entrou pelo app), 'todos'
-- p_so_free: true = só quem não tem Premium nem plano de grupos valendo agora
create or replace function public.admin_users(p_onde text default 'site', p_so_free boolean default true, p_busca text default null)
returns table (email text, nickname text, criada_em timestamptz, origem text, site_em timestamptz, app_em timestamptz,
               ultimo_acesso timestamptz, premium boolean, premium_until timestamptz, premium_source text, plano text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare b text := nullif(lower(btrim(coalesce(p_busca, ''))), '');
begin
  if not is_admin() then raise exception 'so_admin'; end if;
  return query
  with base as (
    select p.email, pl.nickname, p.created_at, p.origem, p.web_login_at, p.android_login_at, u.last_sign_in_at,
      (p.premium and (p.premium_until is null or p.premium_until > now())) as prem,
      p.premium_until, p.premium_source,
      case when p.plano is not null and (p.plano_until is null or p.plano_until > now()) then p.plano end as plano,
      (p.web_login_at is not null or p.origem = 'web') as site,
      (p.android_login_at is not null or p.origem = 'android') as app
    from profiles p
    left join auth.users u on u.id = p.id
    left join players pl on pl.id = p.id
    where not coalesce(p.admin, false) and p.email is not null
  )
  select email, nickname, created_at, origem, web_login_at, android_login_at,
         greatest(last_sign_in_at, web_login_at, android_login_at), prem, premium_until, premium_source, plano
  from base
  where (coalesce(p_onde, 'todos') = 'todos'
         or (p_onde = 'site' and site) or (p_onde = 'app' and app) or (p_onde = 'so_site' and site and not app))
    and (not coalesce(p_so_free, false) or (not prem and plano is null))
    and (b is null or lower(email) like '%' || b || '%' or lower(coalesce(nickname, '')) like '%' || b || '%')
  order by greatest(last_sign_in_at, web_login_at, android_login_at) desc nulls last
  limit 1000;
end $$;
revoke all on function public.admin_users(text, boolean, text) from public, anon;
grant execute on function public.admin_users(text, boolean, text) to authenticated;
