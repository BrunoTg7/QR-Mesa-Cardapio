-- Smoke: a suíte pgTAP executa de ponta a ponta (runner + extensão).
begin;
create extension if not exists pgtap;
select plan(1);
select ok(true, 'suíte pgTAP executa');
select finish();
rollback;
