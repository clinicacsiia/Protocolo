-- Diferencia os modelos padrão sem alterar modelos personalizados ou protocolos já criados.

update protocolo.modelo
set config = $novo${
 "titulo": "Protocolo de correspondência",
 "assunto": {
  "mostrar": true,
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
  "empresa": "Empresa / Unidade",
  "responsavel": "Responsável pelo recebimento"
 },
 "itens": {
  "mostrar": true,
  "titulo": "Correspondências / Documentos",
  "linhas": 5,
  "descricao": "Documento / Envelope",
  "serie": "Nº / Referência",
  "complemento": "",
  "qtd": "Volumes"
 },
 "observacoes": {
  "mostrar": true,
  "rotulo": "Observações da entrega"
 },
 "declaracao": "Declaro que recebi as **correspondências e os documentos** acima relacionados, para encaminhamento ao destinatário indicado. Este recebimento não atesta o conteúdo de envelopes fechados.",
 "entregue": {
  "mostrar": true,
  "rotulo": "Entregue por"
 },
 "recebido": {
  "rotulo": "Recebido por"
 },
 "assinaturas": 1
}$novo$::jsonb, atualizado_em = now()
where nome = 'Correspondência' and config = $anterior${"titulo": "Protocolo", "assunto": {"mostrar": true, "rotulo": "Assunto", "padrao": ""}, "remetente": {"rotulo": "Remetente", "empresa": "Empresa / Setor", "responsavel": "Responsável"}, "destinatario": {"rotulo": "Destinatário", "empresa": "Empresa / Unidade", "responsavel": "Responsável pelo recebimento"}, "itens": {"mostrar": true, "titulo": "Itens", "linhas": 5, "descricao": "Descrição", "serie": "Nº de Série / Identificação", "complemento": "Complemento", "qtd": "Qtd."}, "observacoes": {"mostrar": true, "rotulo": "Observações"}, "declaracao": "Declaro que recebi os itens acima discriminados, em **perfeitas condições de uso e conservação**.", "entregue": {"mostrar": true, "rotulo": "Entregue por"}, "recebido": {"rotulo": "Recebido por"}, "assinaturas": 1}$anterior$::jsonb;

update protocolo.modelo
set config = $novo${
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
}$novo$::jsonb, atualizado_em = now()
where nome = 'Material' and config = $anterior${"titulo": "Protocolo de material", "assunto": {"mostrar": true, "rotulo": "Assunto", "padrao": ""}, "remetente": {"rotulo": "Remetente", "empresa": "Empresa / Setor", "responsavel": "Responsável"}, "destinatario": {"rotulo": "Destinatário", "empresa": "Empresa / Unidade", "responsavel": "Responsável pelo recebimento"}, "itens": {"mostrar": true, "titulo": "Itens", "linhas": 5, "descricao": "Descrição", "serie": "Nº de Série / Identificação", "complemento": "Complemento", "qtd": "Qtd."}, "observacoes": {"mostrar": true, "rotulo": "Observações"}, "declaracao": "Declaro que recebi os materiais acima discriminados, em **perfeitas condições de uso e conservação**.", "entregue": {"mostrar": true, "rotulo": "Entregue por"}, "recebido": {"rotulo": "Recebido por"}, "assinaturas": 1}$anterior$::jsonb;

update protocolo.modelo
set config = $novo${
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
}$novo$::jsonb, atualizado_em = now()
where nome = 'Aviso' and config = $anterior${"titulo": "Aviso", "assunto": {"mostrar": true, "rotulo": "Assunto", "padrao": ""}, "remetente": {"rotulo": "De", "empresa": "Setor", "responsavel": "Responsável"}, "destinatario": {"rotulo": "Para", "empresa": "Setor / Equipe", "responsavel": ""}, "itens": {"mostrar": false, "titulo": "Itens", "linhas": 5, "descricao": "Descrição", "serie": "", "complemento": "", "qtd": ""}, "observacoes": {"mostrar": true, "rotulo": "Aviso"}, "declaracao": "Declaro que **tomei ciência** do aviso acima.", "entregue": {"mostrar": false, "rotulo": "Comunicado por"}, "recebido": {"rotulo": "Ciente"}, "assinaturas": 1}$anterior$::jsonb;
