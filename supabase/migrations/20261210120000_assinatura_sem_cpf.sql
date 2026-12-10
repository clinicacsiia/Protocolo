-- A assinatura deixa de pedir CPF. Os registros antigos mantêm o que já tinham;
-- os novos entram sem CPF (colunas passam a aceitar vazio e a unicidade por CPF deixa de valer).

alter table protocolo.assinatura alter column cpf_cifrado drop not null;
alter table protocolo.assinatura alter column cpf_hash drop not null;
alter table protocolo.assinatura alter column cpf_mascarado drop not null;

-- Remove restrições e índices únicos que envolvem o CPF (o nome varia conforme a criação original).
do $$
declare r record;
begin
  for r in
    select c.conname as nome
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'protocolo.assinatura'::regclass and c.contype = 'u' and a.attname = 'cpf_hash'
  loop
    execute format('alter table protocolo.assinatura drop constraint %I', r.nome);
  end loop;

  for r in
    select i.relname as nome
    from pg_index x
    join pg_class i on i.oid = x.indexrelid
    join pg_attribute a on a.attrelid = x.indrelid and a.attnum = any (x.indkey)
    where x.indrelid = 'protocolo.assinatura'::regclass and x.indisunique and not x.indisprimary and a.attname = 'cpf_hash'
      and not exists (select 1 from pg_constraint c where c.conindid = x.indexrelid)
  loop
    execute format('drop index protocolo.%I', r.nome);
  end loop;
end $$;
