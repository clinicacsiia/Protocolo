# CSI Protocolo

Livro de protocolo de correspondência da CSI. Quem entrega ou recebe algo assina na tela do celular (sem login). Só o **painel** de histórico exige usuário e senha.

## Como funciona

- **Início** (`index.html`): três botões — Novo protocolo, Meus protocolos e Histórico. Um menu com os mesmos atalhos aparece no topo de todas as telas.
- **Criar protocolo** (`novo.html`): sem login. A CSI entrega algo, ou alguém traz algo para a CSI.
- **Assinar** (`p.html#<token>`): sem login. Nome completo, CPF, telefone (opcional) e assinatura com o dedo. Cada protocolo tem um **QR Code** que abre essa página em outro celular. Um protocolo pode ter de 1 a 20 assinaturas e fecha sozinho quando a última é colhida.
- **Histórico / painel** (`painel.html`): login e senha **dos Indicadores** (Supabase Auth). Busca por número, nome, CPF, data e situação; mostra a assinatura, os dados de rastreio (data/hora do servidor, IP, aparelho, localização se autorizada) e imprime o comprovante.

## Onde ficam os dados

Projeto Supabase **Indicadores**, em um schema próprio e separado: `protocolo` (não toca em `public` nem em `dw`).
O schema **não é exposto** na API pública: `anon` e `authenticated` não têm nenhuma permissão. Só a Edge Function `protocolo-api` fala com ele, direto no Postgres.

| Tabela | Conteúdo |
|---|---|
| `protocolo` | Correspondência, número (`2026-000001`), token secreto do link/QR, situação |
| `assinatura` | Nome, CPF (cifrado + hash + mascarado), telefone, imagem da assinatura, hora do servidor, IP, aparelho, localização, hash de integridade. **Imutável** |
| `evento` | Histórico (criado, assinado, concluído, cancelado, consulta no painel). Imutável |
| `painel_usuario` | Quem pode abrir o painel |
| `limite` | Contador de requisições por IP (anti-abuso) |

Regras no banco: assinatura não pode ser editada nem apagada; protocolo encerrado não muda; protocolo nunca é apagado; o mesmo CPF não assina duas vezes o mesmo protocolo.

## Estrutura

```
index.html (início), novo.html, meus.html, p.html, painel.html   telas (HTML/CSS/JS puro, sem build)
css/ js/ vendor/                  estilos, scripts e gerador de QR Code
supabase/functions/protocolo-api/index.ts   API (Edge Function, Deno)
dev/servidor-local.cjs            servidor de teste local com API simulada (não faz parte do site)
```

O site é publicado pelo **GitHub Pages** (*Settings → Pages → Deploy from a branch → / (root)*), em `https://<conta>.github.io/Protocolo/`. O token do protocolo vai no fragmento do endereço (`#`), que não é enviado ao servidor nem aparece no *referer*. A política de segurança (CSP) está em `<meta>` em cada página, porque o Pages não permite cabeçalhos HTTP próprios.

## Configuração

1. **Segredo da API** (obrigatório para assinar): no Supabase, *Edge Functions → Secrets*, crie `PROTOCOLO_SEGREDO` com um texto aleatório longo (mínimo 24 caracteres; ex.: `openssl rand -base64 32`). Ele protege o CPF cifrado e o hash usado na busca por CPF. **Guarde uma cópia em local seguro: se for perdido ou trocado, os CPFs já gravados não poderão mais ser lidos nem buscados.**
2. **Painel**: libere usuários inserindo o `id` do usuário em `protocolo.painel_usuario`.
3. **Site**: já sai pelo GitHub Pages ao enviar para a branch publicada. Os endereços do Supabase estão em `js/config.js` (são públicos).
4. **Cores/logo**: as cores ficam nas variáveis do topo de `css/app.css`.

## Testar localmente

```bash
node dev/servidor-local.cjs 5177   # abre http://localhost:5177
```

Login de teste do painel (somente no servidor local): `teste@csi` / `ok`.

## Observações legais

A assinatura é simples (desenhada na tela) com registro de rastreio. Serve como comprovante interno de entrega, mas não equivale a assinatura digital com certificado ICP-Brasil. A tela de assinatura exibe aviso de privacidade (LGPD) e só permite assinar após o aceite.
