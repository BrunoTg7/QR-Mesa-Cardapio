-- 21. profiles: leitura restrita ao próprio perfil e à equipe
--      (auditoria 2026-10-29, item D-9)
--
-- Problema: `profiles_select` (01:356-358) era `using (true)` para TODO
-- autenticado - qualquer conta logada podia derrubar a tabela inteira
-- (`select email from public.profiles`) e enumerar os e-mails de todos os
-- usuários do SaaS. A policy existia como "diretório": o dono procura
-- colegas por e-mail pra adicionar na equipe (01:353-354).
--
-- Solução (decisão consciente - RESTRINGIR, não documentar):
--   1. policy nova: o próprio perfil + perfis de quem divide loja comigo
--      (mesmo `restaurant_members.restaurant_id`) - cobre a lista de equipe
--      do painel (fetchTeam) e a atualização do próprio nome;
--   2. o "diretório" por e-mail vira RPC `security definer`
--      `private.find_profile_by_email`: só dono/gerente de alguma loja,
--      comparação EXATA case-insensitive (sem curinga - `%` seria
--      enumeração em massa) e devolve no máximo 1 linha.
--
-- ORDEM DE PUBLICAÇÃO (importante): publique o FRONT PRIMEIRO e esta
-- migração depois. O front novo chama a RPC e, se ela não existe, cai no
-- select direto (fail-open - e o select direto ainda vale ANTES desta
-- migração). Depois dela, o select direto de terceiros devolve 0 linhas.
-- ATENÇÃO: assim que aplicar a migração, habilite `find_profile_by_email`
-- em Settings -> API -> Functions - sem isso, "adicionar membro" fica sem
-- o caminho novo até a habilitação.
--
-- Idempotentente: reexecutar recria policy/RPC/grants sem erro.

-- ------------------------------------------------------------
-- 1. Policy - próprio perfil + equipe da mesma loja
-- ------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
        from public.restaurant_members mine
        join public.restaurant_members theirs
          on theirs.restaurant_id = mine.restaurant_id
       where mine.user_id = auth.uid()
         and theirs.user_id = profiles.id
    )
  );

-- ------------------------------------------------------------
-- 2. RPC - diretório por e-mail (quem monta equipe)
--     SECURITY DEFINER lê profiles direto; o gate é a linha de
--     gerência: sem loja em que o caller seja dono/gerente, a
--     consulta devolve 0 linhas (sem vazar se o e-mail existe).
-- ------------------------------------------------------------
create or replace function private.find_profile_by_email(p_email text)
returns table (id uuid, name text, email text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.name, p.email
    from public.profiles p
   where exists (
           select 1
             from public.restaurant_members m
            where m.user_id = auth.uid()
              and m.role in ('dono', 'gerente')
         )
     and lower(p.email) = lower(trim(p_email))
   limit 1;
$$;

comment on function private.find_profile_by_email(text) is
  'Diretório de perfis por e-mail para montar equipe (dono/gerente). '
  'Exato case-insensitive, 1 linha - sem curinga (auditoria D-9).';

-- ------------------------------------------------------------
-- 3. Grants (mesmo molde da migração 20, §4): só authenticated.
--     Habilitar a função em Settings -> API -> Functions.
-- ------------------------------------------------------------
revoke all on function private.find_profile_by_email(text) from public, anon, authenticated;
grant execute on function private.find_profile_by_email(text) to authenticated;

-- Fim do 21_restringe_profiles.sql.
