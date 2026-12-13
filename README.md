# CSI Protocolo

Livro de protocolo de correspondência da CSI. Quem entrega ou recebe algo assina na tela do celular (sem login). Só o **painel** de histórico exige usuário e senha.

## Como funciona

- **Início** (`index.html`): três botões — Novo protocolo, Meus protocolos e Histórico. Um menu com os mesmos atalhos aparece no topo de todas as telas.
- **Criar protocolo** (`novo.html`): sem login. Escolhe-se o **modelo** (Correspondência, Material, Aviso…) e os campos seguem a folha impressa: assunto, remetente e destinatário (empresa + responsável), tabela de itens (descrição, nº de série, complemento, quantidade), observações e nº de assinaturas. A CSI entrega algo, ou alguém traz algo para a CSI.
- **Assinar** (`p.html#<token>`): sem login. Em dois passos: (1) nome completo e telefone, **os dois obrigatórios** (sem CPF), mais o aceite; (2) com os dois preenchidos, abre um **pop-up** para desenhar a assinatura com o dedo. Cada protocolo tem um **QR Code** que abre essa página em outro celular. Um protocolo pode ter de 1 a 20 assinaturas e fecha sozinho quando a última é colhida.
- **Histórico / painel** (`painel.html`): login e senha **dos Indicadores** (Supabase Auth). Busca por número, nome, telefone, data, modelo e situação (assinaturas antigas ainda podem ser achadas pelo CPF); mostra a assinatura, os dados de rastreio (data/hora do servidor, IP, aparelho, localização se autorizada) e imprime o comprovante.
- **Administrador** (coluna `admin` em `protocolo.painel_usuario`): no Histórico aparecem as abas **Modelos** (montar/editar/duplicar/apagar modelos, com prévia da folha), **Usuários** (cadastrar login, liberar/desativar acesso, tornar admin, nova senha) e o botão **Apagar** protocolo.

## Responsáveis (atribuir protocolo a um usuário)

Qualquer usuário do Histórico (administrador ou não) pode ser **responsável** por um protocolo, para colher as assinaturas dele.

- **Atribuir**: no detalhe do protocolo (Histórico), bloco *Responsáveis pelas assinaturas* (marcar usuários e salvar), ou já na criação em *Novo protocolo*, onde o campo *Atribuir a* aparece para quem está logado. Só em protocolo aberto; qualquer usuário do Histórico pode atribuir.
- **Ver**: em *Meus protocolos*, bloco *Atribuídos a mim*: entrar com o próprio usuário e senha mostra os protocolos atribuídos, em qualquer aparelho. Abertos trazem o botão *Abrir / assinar* (link e QR Code); encerrados ficam 30 dias na lista e abrem no Histórico.
- A atribuição é só organização: quem assina continua informando nome, telefone e assinatura (a assinatura não é feita "em nome" do usuário).
- Banco: tabela `protocolo.responsavel` (migração `20261207180000_protocolo_responsaveis.sql`). Rotas: `GET /painel/responsaveis`, `GET /painel/meus`, `POST /painel/protocolos/:id/responsaveis`.

## Modelos

Um modelo (`protocolo.modelo`, JSON em `config`, normalizado por `js/modelo.js` e pela API) define: título impresso, se pede assunto, rótulos dos quadros Remetente/Destinatário (campo vazio = não pede), colunas da tabela de itens (título vazio = esconde a coluna; ou esconde a tabela toda), observações, **declaração** (texto da folha e da tela de assinatura; aceita `**negrito**`), bloco "Entregue por" e nº de assinaturas padrão. É aqui que entrarão futuramente os **termos de ciência** da clínica (um modelo com a declaração/termo e sem itens).

O protocolo guarda uma **cópia** do modelo usado (`formulario`) e os campos preenchidos (`dados`): editar ou apagar um modelo depois não altera protocolos antigos nem a folha impressa deles. Protocolos antigos (sem modelo) continuam abrindo e imprimindo normalmente.

## Apagar protocolo

Só o administrador, pelo Histórico (lista ou detalhe), com confirmação e motivo opcional. Apaga o protocolo, as assinaturas e os eventos (função `protocolo.apagar_protocolo`, a única porta que ultrapassa a imutabilidade) e deixa em `protocolo.exclusao` apenas o rastro: número, situação, quantas assinaturas, motivo, quem apagou e quando. Não há como desfazer.

## Impressão (folha A4)

O botão **Imprimir comprovante** (na tela do protocolo e no painel) imprime a folha **Protocolo** em A4, no modelo "Protocolo em branco CSI": logo, Assunto/Nº, quadros Remetente e Destinatário, tabela de Itens, Observações, declaração de recebimento, **Entregue por / Recebido por** e rodapé com 1ª/2ª via.

- Preenchida com os dados do protocolo: o *assunto* vem do tipo (entrega/recebimento), cada linha da descrição vira um item e o endereço vai em Observações. Campos que o sistema não colhe (responsável do remetente, nº de série, complemento, quantidade, "Entregue por") ficam em branco para preencher à mão.
- **Depois de assinado**, cada pessoa aparece em *Recebido por* com nome, **assinatura desenhada**, data e (no painel) o telefone; assinaturas antigas mostram o CPF mascarado. Mais de uma assinatura segue em folhas de continuação.
- A imagem da assinatura fica guardada no banco (`assinatura.assinatura_png`). Ao tocar em **Imprimir comprovante** na tela pública, o site busca as imagens (`GET /protocolos/:token?imagens=1`, só com o link/QR do protocolo), espera carregarem e então abre a impressão: a folha sai com a assinatura de todos, em qualquer aparelho. Se a busca falhar (sem internet), usa a cópia da sessão do aparelho que assinou.
- Imprimindo pelo painel, uma última folha traz o **registro eletrônico** de cada assinatura (hora do servidor, IP, aparelho, localização e impressão digital).
- Arquivos: `js/folha.js` (monta a folha a partir do modelo), `css/folha.css` (layout e cores do PDF de referência), `img/logo-csi.png`.

## Onde ficam os dados

Projeto Supabase **Indicadores**, em um schema próprio e separado: `protocolo` (não toca em `public` nem em `dw`).
O schema **não é exposto** na API pública: `anon` e `authenticated` não têm nenhuma permissão. Só a Edge Function `protocolo-api` fala com ele, direto no Postgres.

| Tabela | Conteúdo |
|---|---|
| `protocolo` | Correspondência, número (`2026-000001`), token secreto do link/QR, situação |
| `assinatura` | Nome, telefone, (CPF cifrado + hash + mascarado só nas assinaturas antigas), imagem da assinatura, hora do servidor, IP, aparelho, localização, hash de integridade. **Imutável** |
| `evento` | Histórico (criado, assinado, concluído, cancelado, consulta no painel). Imutável |
| `painel_usuario` | Quem pode abrir o painel e quem é administrador |
| `modelo` | Modelos de protocolo (campos e folha) |
| `exclusao` | Rastro dos protocolos apagados (sem dados pessoais). Imutável |
| `limite` | Contador de requisições por IP (anti-abuso) |

Regras no banco: assinatura não pode ser editada nem apagada; protocolo encerrado não muda; protocolo só é apagado pela função do administrador (com rastro); assinaturas antigas não se repetem por CPF (as novas, sem CPF, não têm essa trava).

## Estrutura

```
index.html (início), novo.html, meus.html, p.html, painel.html   telas (HTML/CSS/JS puro, sem build)
css/ js/ img/ vendor/             estilos, scripts, logo e gerador de QR Code
supabase/functions/protocolo-api/index.ts   API (Edge Function, Deno)
supabase/migrations/              SQL do banco (aplicar em ordem antes de publicar a API e o site)
dev/servidor-local.cjs            servidor de teste local com API simulada (não faz parte do site)
```

O site é publicado pelo **GitHub Pages** (*Settings → Pages → Deploy from a branch → / (root)*), em `https://<conta>.github.io/Protocolo/`. O token do protocolo vai no fragmento do endereço (`#`), que não é enviado ao servidor nem aparece no *referer*. A política de segurança (CSP) está em `<meta>` em cada página, porque o Pages não permite cabeçalhos HTTP próprios.

## Configuração

1. **Segredo da API** (obrigatório para assinar): no Supabase, *Edge Functions → Secrets*, crie `PROTOCOLO_SEGREDO` com um texto aleatório longo (mínimo 24 caracteres; ex.: `openssl rand -base64 32`). Ele protege o CPF cifrado e o hash usado na busca por CPF. **Guarde uma cópia em local seguro: se for perdido ou trocado, os CPFs já gravados não poderão mais ser lidos nem buscados.**
2. **Painel**: o administrador cadastra e libera usuários na aba **Usuários** do Histórico (ou insira o `id` do usuário em `protocolo.painel_usuario`). Para o primeiro administrador: `update protocolo.painel_usuario set admin = true where user_id = '…'`.
3. **Site**: já sai pelo GitHub Pages ao enviar para a branch publicada. Os endereços do Supabase estão em `js/config.js` (são públicos).
4. **Cores/logo**: as cores ficam nas variáveis do topo de `css/app.css`.

## Testar localmente

```bash
node dev/servidor-local.cjs 5177   # abre http://localhost:5177
```

Login de teste do painel (somente no servidor local, já administrador): usuário `teste` / senha `ok`. Os modelos iniciais do servidor local vêm da própria migração.

## Observações legais

A assinatura é simples (desenhada na tela) com registro de rastreio. Serve como comprovante interno de entrega, mas não equivale a assinatura digital com certificado ICP-Brasil. A tela de assinatura exibe aviso de privacidade (LGPD) e só permite assinar após o aceite.
