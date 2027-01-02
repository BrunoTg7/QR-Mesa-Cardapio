-- ============================================================
-- QR Mesa Cardápio - 13_pg_cron.sql
-- Execute no Supabase Dashboard → SQL Editor → New query → Run
-- Migração IDEMPOTENTE: liga o pg_cron e agenda o job
-- `s9-mesa-ociosa` (fecha mesa ociosa a cada minuto, D30 do S9).
--
-- A 12_sessao_ociosa.sql já tenta agendar, mas se a extensão estava
-- desligada na época o DO só emitiu `raise notice` e o job não nasceu:
-- habilitar a extensão depois não agenda nada sozinho. Este arquivo faz
-- as duas coisas na ordem certa.
--
-- Pode rodar mais de uma vez sem erro.
--
-- Se o `create extension` falhar por permissão, ligue pg_cron em
-- Database → Extensions e rode ESTE arquivo de novo (o agendamento é
-- idempotente: `unschedule` antes de `schedule`).
--
-- Sem ele o fechamento por ociosidade depende do aparelho do cliente
-- ficar com o QR aberto; com ele, o banco fecha sozinho em até 60 s.
-- ============================================================

-- ------------------------------------------------------------
-- 1. EXTENSÃO
-- ------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron with schema cron;
exception when others then
  raise notice 'pg_cron nao pôde ser criado via SQL (%): habilite em Database -> Extensions e rode o arquivo de novo', sqlerrm;
end $$;

-- ------------------------------------------------------------
-- 2. JOB - fecha mesa expirada sem pedido, a cada minuto
--     Mesmo bloco da 12_sessao_ociosa.sql seção 8. `session_expires_at`
--     não é zerado de propósito: é a prova que alimenta o texto do aviso
--     no aparelho alheio.
-- ------------------------------------------------------------
do $$
begin
  begin
    -- remove o job anterior (a versão do pg_cron que não tem o nome único
    -- chega a duplicar; unschedule por nome pode falhar se não existe)
    perform cron.unschedule('s9-mesa-ociosa');
  exception when others then
    null;
  end;

  perform cron.schedule('s9-mesa-ociosa', '* * * * *', $job$
    with closed as (
      update public.restaurant_tables t
         set session_active = false,
             session_opened_by = '',
             session_opened_at = null,
             session_close_reason = 'idle'
       where t.session_active
         and t.session_expires_at is not null
         and t.session_expires_at < now()
         and not exists (
           select 1 from public.orders o
            where o.table_id = t.id
              and o.created_at >= t.session_opened_at
         )
      returning t.id
    )
    delete from public.table_pins where table_id in (select id from closed);
  $job$);

  raise notice 'job s9-mesa-ociosa agendado';
exception when others then
  raise notice 'pg_cron indisponivel (%): fallback no aparelho cobre', sqlerrm;
end $$;

-- Fim do 13_pg_cron.sql.
