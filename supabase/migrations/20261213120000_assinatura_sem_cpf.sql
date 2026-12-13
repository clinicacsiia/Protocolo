-- A tela de assinatura deixou de pedir CPF (nome + telefone + desenho da assinatura).
-- As colunas de CPF passam a aceitar vazio; assinaturas antigas mantêm o CPF cifrado/hash/mascarado como estavam.
-- O índice único (protocolo_id, cpf_hash) continua valendo para as antigas; com cpf_hash nulo ele não bloqueia nada.
alter table protocolo.assinatura alter column cpf_cifrado drop not null;
alter table protocolo.assinatura alter column cpf_hash drop not null;
alter table protocolo.assinatura alter column cpf_mascarado drop not null;
