-- CSI Protocolo — responsáveis: vincula usuários do Histórico (protocolo.painel_usuario) a protocolos.
-- Quem está vinculado vê o protocolo em "Meus protocolos" depois do login, de qualquer aparelho,
-- e usa o link/QR Code dele para colher as assinaturas. Só adiciona; nada existente é alterado.

create table if not exists protocolo.responsavel (
  protocolo_id uuid not null references protocolo.protocolo (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  atribuido_por text,
  criado_em    timestamptz not null default now(),
  primary key (protocolo_id, user_id)
);
create index if not exists responsavel_user_idx on protocolo.responsavel (user_id);

-- Mesmo padrão das demais tabelas: só a Edge Function protocolo-api (service role) acessa.
alter table protocolo.responsavel enable row level security;
revoke all on protocolo.responsavel from public, anon, authenticated;
comment on table protocolo.responsavel is 'Usuários do Histórico responsáveis por colher as assinaturas de um protocolo (aparece em Meus protocolos).';
