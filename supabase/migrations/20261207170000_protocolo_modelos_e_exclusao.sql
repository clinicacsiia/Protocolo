-- CSI Protocolo — modelos de protocolo (montados pelo administrador no Histórico) e exclusão controlada.
-- Só adiciona: nada do que já existe é removido ou reescrito, exceto a função trg_imutavel (ver abaixo).

-- 1) Quem é administrador do painel (monta modelos e apaga protocolos).
alter table protocolo.painel_usuario add column if not exists admin boolean not null default false;
comment on column protocolo.painel_usuario.admin is 'Administrador: monta modelos, apaga protocolos e cadastra usuários do painel.';
-- Administradores iniciais (outros podem ser promovidos na aba Usuários do Histórico).
update protocolo.painel_usuario set admin = true
 where user_id in (select id from auth.users where email in ('csiadmin@csi.local', 'alisson@csi.local'));

-- 2) Modelos. "config" define o que aparece no formulário e na folha impressa (ver js/modelo.js).
create table if not exists protocolo.modelo (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (length(btrim(nome)) between 2 and 80),
  descricao     text check (length(descricao) <= 300),
  config        jsonb not null,
  ativo         boolean not null default true,
  ordem         int not null default 0,
  criado_por    text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists modelo_nome_unico on protocolo.modelo (lower(btrim(nome)));
alter table protocolo.modelo enable row level security;
comment on table protocolo.modelo is 'Modelos de protocolo (Correspondência, Material, Aviso…). Só a Edge Function protocolo-api acessa.';

-- 3) O protocolo guarda uma cópia do modelo usado (mudar o modelo depois não altera protocolos antigos) e os campos preenchidos.
alter table protocolo.protocolo
  add column if not exists modelo_id   uuid, -- sem chave estrangeira de propósito: apagar um modelo não pode mexer em protocolo já encerrado
  add column if not exists modelo_nome text,
  add column if not exists formulario  jsonb,
  add column if not exists dados       jsonb;

-- 4) Registro das exclusões (sem dados pessoais): sobra o rastro de que algo foi apagado, por quem e quando.
create table if not exists protocolo.exclusao (
  id         bigint generated always as identity primary key,
  numero     text not null,
  situacao   text,
  assinaturas int not null default 0,
  motivo     text,
  usuario    text not null,
  criado_em  timestamptz not null default now()
);
alter table protocolo.exclusao enable row level security;
comment on table protocolo.exclusao is 'Rastro das exclusões feitas pelo administrador (número, quem, quando, motivo). Imutável.';

-- 5) Imutabilidade: continua valendo para tudo, exceto durante protocolo.apagar_protocolo().
create or replace function protocolo.trg_imutavel() returns trigger
language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' and tg_table_name <> 'exclusao' and current_setting('protocolo.apagando', true) = 'on' then
    return old;
  end if;
  raise exception 'Registro do livro de protocolo não pode ser alterado ou apagado (%.%)', tg_table_schema, tg_table_name using errcode = 'P0001';
end $$;

drop trigger if exists exclusao_imutavel on protocolo.exclusao;
create trigger exclusao_imutavel before update or delete on protocolo.exclusao
  for each row execute function protocolo.trg_imutavel();

-- 6) Única porta para apagar: apaga o protocolo com assinaturas e eventos e deixa o rastro em protocolo.exclusao.
create or replace function protocolo.apagar_protocolo(p_id uuid, p_usuario text, p_motivo text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_num text; v_sit text; v_ass int;
begin
  select numero, situacao into v_num, v_sit from protocolo.protocolo where id = p_id for update;
  if v_num is null then return null; end if;
  select count(*) into v_ass from protocolo.assinatura where protocolo_id = p_id;
  insert into protocolo.exclusao (numero, situacao, assinaturas, motivo, usuario) values (v_num, v_sit, v_ass, p_motivo, p_usuario);
  perform set_config('protocolo.apagando', 'on', true); -- vale só nesta transação
  delete from protocolo.assinatura where protocolo_id = p_id;
  delete from protocolo.evento where protocolo_id = p_id;
  delete from protocolo.protocolo where id = p_id;
  perform set_config('protocolo.apagando', 'off', true);
  return v_num;
end $$;
revoke all on function protocolo.apagar_protocolo(uuid, text, text) from public, anon, authenticated;
grant execute on function protocolo.apagar_protocolo(uuid, text, text) to service_role;

-- 7) Modelos iniciais (o administrador pode editar, desativar ou apagar).
insert into protocolo.modelo (nome, descricao, ordem, config) values
('Correspondência', 'Envelopes, laudos, documentos.', 1, $j$
{
 "titulo": "Protocolo de correspondência",
 "assunto": {
  "mostrar": false,
  "rotulo": "Assunto da correspondência",
  "padrao": "Entrega de correspondência"
 },
 "remetente": {
  "rotulo": "Remetente",
  "empresa": "Empresa / Setor",
  "responsavel": "Responsável"
 },
 "destinatario": {
  "rotulo": "Destinatário",
  "empresa": "Nome / Empresa destinatária",
  "responsavel": "Aos cuidados de"
 },
 "itens": {
  "mostrar": false,
  "titulo": "Correspondências / Documentos",
  "linhas": 5,
  "descricao": "Documento / Envelope",
  "serie": "Nº / Referência",
  "complemento": "",
  "qtd": "Volumes"
 },
 "observacoes": {
  "mostrar": true,
  "rotulo": "Discriminação"
 },
 "declaracao": "Recebi a **correspondência descrita acima**, para o destinatário e endereço informados.",
 "entregue": {
  "mostrar": false,
  "rotulo": "Entregue por"
 },
 "recebido": {
  "rotulo": "Recebido por / Assinatura ou carimbo"
 },
 "assinaturas": 1,
 "endereco": true
}
$j$::jsonb),
('Material', 'Materiais e equipamentos.', 2, $j$
{
 "titulo": "Protocolo de material",
 "assunto": {
  "mostrar": true,
  "rotulo": "Finalidade da entrega",
  "padrao": "Entrega de material"
 },
 "remetente": {
  "rotulo": "Setor de origem",
  "empresa": "Empresa / Setor",
  "responsavel": "Responsável"
 },
 "destinatario": {
  "rotulo": "Setor / Pessoa destinatária",
  "empresa": "Empresa / Unidade",
  "responsavel": "Responsável pelo recebimento"
 },
 "itens": {
  "mostrar": true,
  "titulo": "Materiais / Equipamentos",
  "linhas": 5,
  "descricao": "Material / Equipamento",
  "serie": "Nº de série / Patrimônio",
  "complemento": "Estado / Acessórios",
  "qtd": "Quantidade"
 },
 "observacoes": {
  "mostrar": true,
  "rotulo": "Condições / Ressalvas da entrega"
 },
 "declaracao": "Recebi os **materiais e equipamentos** nas quantidades e condições descritas, com as ressalvas registradas.",
 "entregue": {
  "mostrar": true,
  "rotulo": "Entregue por"
 },
 "recebido": {
  "rotulo": "Recebido por"
 },
 "assinaturas": 1
}
$j$::jsonb),
('Aviso', 'Comunicado com ciência.', 3, $j$
{
 "titulo": "Aviso / Termo de ciência",
 "assunto": {
  "mostrar": true,
  "rotulo": "Título do aviso",
  "padrao": ""
 },
 "remetente": {
  "rotulo": "De",
  "empresa": "Setor",
  "responsavel": "Responsável"
 },
 "destinatario": {
  "rotulo": "Para",
  "empresa": "Setor / Equipe",
  "responsavel": ""
 },
 "itens": {
  "mostrar": false,
  "titulo": "Itens",
  "linhas": 5,
  "descricao": "Descrição",
  "serie": "",
  "complemento": "",
  "qtd": ""
 },
 "observacoes": {
  "mostrar": true,
  "rotulo": "Texto do comunicado"
 },
 "declaracao": "**Li e estou ciente** do comunicado acima.",
 "entregue": {
  "mostrar": false,
  "rotulo": "Comunicado por"
 },
 "recebido": {
  "rotulo": "Ciente"
 },
 "assinaturas": 1
}
$j$::jsonb)
on conflict do nothing;
