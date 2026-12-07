-- Encurta apenas textos padrão; preserva personalizações e protocolos anteriores.

update protocolo.modelo set config = jsonb_set(config, '{declaracao}', to_jsonb($t$Recebi a **correspondência descrita acima**, para o destinatário e endereço informados.$t$::text)), atualizado_em = now() where config->>'declaracao' = $t$Declaro que recebi a **correspondência discriminada acima**, destinada à pessoa ou empresa e ao endereço indicados neste protocolo.$t$;

update protocolo.modelo set config = jsonb_set(config, '{declaracao}', to_jsonb($t$Recebi os **materiais e equipamentos** nas quantidades e condições descritas, com as ressalvas registradas.$t$::text)), atualizado_em = now() where config->>'declaracao' = $t$Declaro que recebi os **materiais e equipamentos** acima relacionados, nas quantidades e condições registradas, incluindo os acessórios e as ressalvas informados neste protocolo.$t$;

update protocolo.modelo set config = jsonb_set(config, '{declaracao}', to_jsonb($t$**Li e estou ciente** do comunicado acima.$t$::text)), atualizado_em = now() where config->>'declaracao' = $t$Declaro que **li e tomei ciência do comunicado** acima, destinado ao setor ou à equipe indicados neste aviso.$t$;

update protocolo.modelo set descricao = 'Materiais e equipamentos.', atualizado_em = now() where descricao = 'Equipamentos e materiais com número de série.';

update protocolo.modelo set descricao = 'Comunicado com ciência.', atualizado_em = now() where descricao = 'Comunicado com ciência de quem recebe (sem lista de itens).';
