-- Apenas o modelo Correspondência; protocolos anteriores mantêm sua cópia do formulário.
update protocolo.modelo
set config = config || $j${"endereco": true, "assunto": {"mostrar": false, "rotulo": "Assunto da correspondência", "padrao": "Entrega de correspondência"}, "destinatario": {"rotulo": "Destinatário", "empresa": "Nome / Empresa destinatária", "responsavel": "Aos cuidados de"}, "itens": {"mostrar": false, "titulo": "Correspondências / Documentos", "linhas": 5, "descricao": "Documento / Envelope", "serie": "Nº / Referência", "complemento": "", "qtd": "Volumes"}, "observacoes": {"mostrar": true, "rotulo": "Discriminação"}, "entregue": {"mostrar": false, "rotulo": "Entregue por"}, "recebido": {"rotulo": "Recebido por / Assinatura ou carimbo"}, "declaracao": "Recebi a **correspondência descrita acima**, para o destinatário e endereço informados."}$j$::jsonb,
    atualizado_em = now()
where lower(btrim(nome)) = 'correspondência';
