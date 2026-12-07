// SOMENTE PARA TESTE LOCAL. Serve a raiz do repositório como o GitHub Pages (dentro de /Protocolo/, sem rotas especiais)
// e simula a API (/__api) e o login (/__sb) em memória. Não é usado em produção.
// Uso: node dev/servidor-local.cjs [porta]
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORTA = Number(process.argv[2] || 5177);
const RAIZ = path.join(__dirname, "..");
const BASE = "/Protocolo"; // o Pages de um repositório publica nesta subpasta
const TIPOS = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png" };

// ----- API simulada (mesmo contrato da Edge Function) -----
global.window = {};
require("../js/modelo.js"); // mesma normalização dos modelos usada no navegador e na API
const { normalizar } = global.window.CSIModelo;
// Modelos iniciais: lidos da própria migração, para ficarem iguais aos do banco.
const sqlMigracao = fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", "20261207170000_protocolo_modelos_e_exclusao.sql"), "utf8");
const modelos = [...sqlMigracao.matchAll(/\('([^']+)', '([^']+)', (\d+), \$j\$([\s\S]*?)\$j\$::jsonb\)/g)].map((m) => ({
  id: crypto.randomUUID(), nome: m[1], descricao: m[2], ordem: Number(m[3]), ativo: true, config: normalizar(JSON.parse(m[4])), atualizado_em: new Date().toISOString() }));
const usuarios = [
  { id: crypto.randomUUID(), usuario: "teste", nome: "teste", ativo: true, admin: true, criado_em: new Date().toISOString() },
  { id: crypto.randomUUID(), usuario: "ana", nome: "Ana (equipe)", ativo: true, admin: false, criado_em: new Date().toISOString() },
];
const protocolos = []; // {id, numero, token, ..., assinaturas:[]}
let seq = 0;
const eventos = [];
const cpfOk = (c) => {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
  return true;
};
const enviar = (res, status, obj) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
const ler = (req) => new Promise((ok) => { let t = ""; req.on("data", (d) => (t += d)); req.on("end", () => { try { ok(JSON.parse(t || "{}")); } catch { ok({}); } }); });

async function api(req, res, rota, url) {
  const seg = rota.split("/").filter(Boolean);
  const m = req.method;
  if (seg[0] === "modelos" && m === "GET") return enviar(res, 200, { itens: modelos.filter((x) => x.ativo).sort((a, b) => a.ordem - b.ordem).map(({ ativo, atualizado_em, ...r }) => r) });
  if (seg[0] === "protocolos") {
    if (seg.length === 1 && m === "POST") {
      const b = await ler(req);
      if (b.site) return enviar(res, 400, { erro: "Dados inválidos" });
      if (!["entrega", "recebimento"].includes(b.tipo)) return enviar(res, 400, { erro: "Escolha o tipo: entrega ou recebimento" });
      let extra = { modelo_nome: null, formulario: null, dados: null };
      if (b.dados) {
        const m = b.modelo_id ? modelos.find((x) => x.id === b.modelo_id && x.ativo) : null;
        if (b.modelo_id && !m) return enviar(res, 400, { erro: "Modelo não encontrado ou desativado" });
        const cfg = m ? m.config : normalizar({}), d = b.dados;
        if (cfg.endereco && (![d.rua, d.numero, d.observacoes].every((v) => typeof v === "string" && v.trim())))
          return enviar(res, 400, { erro: "Preencha rua, número e discriminação" });
        const lim = (v) => String(v || "").trim();
        if (!lim(d.remetente)) return enviar(res, 400, { erro: "Preencha: " + cfg.remetente.empresa });
        if (!lim(d.destinatario)) return enviar(res, 400, { erro: "Preencha: " + cfg.destinatario.empresa });
        const itens = cfg.itens.mostrar ? (d.itens || []).filter((i) => lim(i.descricao) || lim(i.serie) || lim(i.complemento) || lim(i.qtd)).map((i) => {
          if (!lim(i.descricao)) throw Object.assign(new Error("item sem descrição"), { http: 400 });
          return Object.fromEntries(["descricao", "serie", "complemento", "qtd"].filter((k) => lim(i[k]) && (k === "descricao" || cfg.itens[k])).map((k) => [k, lim(i[k])]));
        }) : [];
        if (cfg.itens.mostrar && !itens.length) return enviar(res, 400, { erro: `Informe pelo menos um item (${cfg.itens.descricao})` });
        b.remetente = lim(d.remetente); b.destinatario = lim(d.destinatario);
        b.descricao = itens.map((i) => i.descricao).join("\n") || lim(d.assunto) || lim(d.observacoes) || "—";
        b.assinaturas_previstas = b.assinaturas_previstas || cfg.assinaturas;
        extra = { modelo_nome: m ? m.nome : null, formulario: cfg, dados: { assunto: cfg.assunto.mostrar ? lim(d.assunto) || null : null,
          remetente_responsavel: cfg.remetente.responsavel ? lim(d.remetente_responsavel) || null : null,
          destinatario_responsavel: cfg.destinatario.responsavel ? lim(d.destinatario_responsavel) || null : null,
          rua: cfg.endereco ? String(d.rua).trim().slice(0, 200) : null, numero: cfg.endereco ? String(d.numero).trim().slice(0, 30) : null, complemento_endereco: cfg.endereco ? String(d.complemento_endereco || "").trim().slice(0, 200) : null,
          itens, observacoes: cfg.observacoes.mostrar ? lim(d.observacoes) || null : null } };
      } else {
        for (const [k, n] of [["destinatario", "Destinatário"], ["remetente", "Remetente"], ["descricao", "Descrição"]])
          if (!String(b[k] || "").trim()) return enviar(res, 400, { erro: "Preencha: " + n });
      }
      let resp = [];
      if (Array.isArray(b.responsaveis) && b.responsaveis.length) {
        if (req.headers.authorization !== "Bearer token-teste") return enviar(res, 401, { erro: "Faça login" });
        resp = [...new Set(b.responsaveis)];
        if (!resp.every((id) => usuarios.some((u) => u.id === id && u.ativo))) return enviar(res, 400, { erro: "Escolha só usuários ativos do Histórico" });
      }
      const p = { resp, id: crypto.randomUUID(), numero: `2026-${String(++seq).padStart(6, "0")}`, token: crypto.randomBytes(18).toString("hex"),
        tipo: b.tipo, destinatario: b.destinatario, remetente: b.remetente, descricao: b.descricao, endereco: b.endereco || null, ...extra,
        assinaturas_previstas: b.assinaturas_previstas || 1, situacao: "aberto", criado_em: new Date().toISOString(), concluido_em: null, assinaturas: [] };
      protocolos.unshift(p); eventos.push({ pid: p.id, tipo: "criado", criado_em: p.criado_em });
      return enviar(res, 201, { numero: p.numero, token: p.token });
    }
    if (seg[1] === "situacao" && m === "POST") {
      const b = await ler(req);
      const itens = protocolos.filter((x) => (b.tokens || []).includes(x.token))
        .map((x) => ({ token: x.token, numero: x.numero, situacao: x.situacao, assinaturas_previstas: x.assinaturas_previstas, concluido_em: x.concluido_em, assinaturas: x.assinaturas.length }));
      return enviar(res, 200, { itens });
    }
    const p = protocolos.find((x) => x.token === seg[1]);
    if (!p) return enviar(res, 404, { erro: "Protocolo não encontrado" });
    if (seg.length === 2 && m === "GET") {
      const { id, token, assinaturas, ...pub } = p;
      return enviar(res, 200, { ...pub, assinaturas: assinaturas.map((a) => ({ nome: a.nome, assinado_em: a.assinado_em })) });
    }
    if (seg[2] === "assinaturas" && m === "POST") {
      const b = await ler(req);
      if (p.situacao !== "aberto") return enviar(res, 409, { erro: "Este protocolo já foi encerrado" });
      const cpf = String(b.cpf || "").replace(/\D/g, "");
      if (!cpfOk(cpf)) return enviar(res, 400, { erro: "CPF inválido" });
      if (!b.aceite) return enviar(res, 400, { erro: "É preciso aceitar o aviso de privacidade" });
      if (!String(b.assinatura_png || "").startsWith("data:image/png;base64,") || b.assinatura_png.length < 1500) return enviar(res, 400, { erro: "Assinatura ausente ou inválida" });
      if (p.assinaturas.some((a) => a.cpf === cpf)) return enviar(res, 409, { erro: "Este CPF já assinou este protocolo" });
      const a = { id: crypto.randomUUID(), nome: b.nome, cpf, cpf_mascarado: `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`, telefone: b.telefone || null,
        assinatura_png: b.assinatura_png, assinado_em: new Date().toISOString(), ip: "127.0.0.1", dispositivo: { servidor: { user_agent: req.headers["user-agent"] }, aparelho: b.dispositivo },
        localizacao: b.localizacao ? { lat: b.localizacao.lat, lng: b.localizacao.lng, precisao_m: Math.round(b.localizacao.precisao || 0) } : null,
        hash_registro: crypto.createHash("sha256").update(b.assinatura_png + b.nome).digest("hex") };
      p.assinaturas.push(a); eventos.push({ pid: p.id, tipo: "assinado", detalhe: { n: p.assinaturas.length, de: p.assinaturas_previstas }, criado_em: a.assinado_em });
      if (p.assinaturas.length >= p.assinaturas_previstas) { p.situacao = "assinado"; p.concluido_em = a.assinado_em; eventos.push({ pid: p.id, tipo: "concluido", criado_em: a.assinado_em }); }
      return enviar(res, 201, { ok: true, numero: p.numero, situacao: p.situacao, assinaturas: p.assinaturas.length, previstas: p.assinaturas_previstas, assinado_em: a.assinado_em, hash: a.hash_registro });
    }
  }
  if (seg[0] === "painel") {
    if (req.headers.authorization !== "Bearer token-teste") return enviar(res, 401, { erro: "Sessão expirada. Entre novamente." });
    if (seg[1] === "eu") return enviar(res, 200, { email: "teste@csi.local", nome: "teste@csi.local", admin: !req.headers["x-sem-admin"] });
    const eu = usuarios.find((u) => u.usuario === "teste");
    const nomesResp = (p) => (p.resp || []).map((id) => usuarios.find((u) => u.id === id)).filter(Boolean).map((u) => ({ id: u.id, nome: u.nome }));
    if (seg[1] === "responsaveis" && m === "GET") return enviar(res, 200, { itens: usuarios.filter((u) => u.ativo).map((u) => ({ id: u.id, nome: u.nome, usuario: u.usuario })) });
    if (seg[1] === "meus" && m === "GET") {
      const itens = protocolos.filter((p) => (p.resp || []).includes(eu.id)).map(({ token, assinaturas, resp, ...r }) => ({ ...r, token: r.situacao === "aberto" ? token : undefined, assinaturas: assinaturas.length }));
      return enviar(res, 200, { itens });
    }
    if (seg[1] === "usuarios") {
      if (seg.length === 2 && m === "GET") return enviar(res, 200, { itens: usuarios });
      const b = await ler(req);
      if (seg.length === 2 && m === "POST") {
        const u = String(b.usuario || "").trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9._-]{1,39}$/.test(u)) return enviar(res, 400, { erro: "Usuário inválido" });
        if (usuarios.some((x) => x.usuario === u)) return enviar(res, 409, { erro: "Esse usuário já está na lista do painel" });
        if (String(b.senha || "").length < 8) return enviar(res, 400, { erro: "Defina uma senha provisória de 8 a 72 caracteres" });
        usuarios.push({ id: crypto.randomUUID(), usuario: u, nome: b.nome || u, ativo: true, admin: b.admin === true, criado_em: new Date().toISOString() });
        return enviar(res, 201, { ok: true });
      }
      const x = usuarios.find((o) => o.id === seg[2]);
      if (!x) return enviar(res, 404, { erro: "Usuário não encontrado" });
      if (x.usuario === "teste" && (b.ativo === false || b.admin === false)) return enviar(res, 400, { erro: "Você não pode desativar nem tirar o próprio acesso de administrador" });
      for (const k of ["ativo", "admin"]) if (typeof b[k] === "boolean") x[k] = b[k];
      if (b.nome) x.nome = b.nome;
      return enviar(res, 200, { ok: true });
    }
    if (seg[1] === "modelos") {
      if (seg.length === 2 && m === "GET") return enviar(res, 200, { itens: modelos.map((x) => ({ ...x, usos: protocolos.filter((p) => p.modelo_nome === x.nome).length })) });
      const b = m === "POST" ? await ler(req) : {};
      const grava = (x) => {
        if (String(b.nome || "").trim().length < 2) return enviar(res, 400, { erro: "Preencha: Nome do modelo" });
        if (modelos.some((o) => o !== x && o.nome.toLowerCase() === String(b.nome).trim().toLowerCase())) return enviar(res, 409, { erro: "Já existe um modelo com esse nome" });
        Object.assign(x, { nome: String(b.nome).trim(), descricao: b.descricao || null, ativo: b.ativo !== false, ordem: Number.isInteger(b.ordem) ? b.ordem : 0, config: normalizar(b.config), atualizado_em: new Date().toISOString() });
        if (!modelos.includes(x)) modelos.push(x);
        return enviar(res, 200, { ok: true, id: x.id });
      };
      if (seg.length === 2 && m === "POST") return grava({ id: crypto.randomUUID() });
      const x = modelos.find((o) => o.id === seg[2]);
      if (!x) return enviar(res, 404, { erro: "Modelo não encontrado" });
      if (seg.length === 3 && m === "POST") return grava(x);
      if (seg[3] === "apagar") { modelos.splice(modelos.indexOf(x), 1); return enviar(res, 200, { ok: true }); }
    }
    if (seg[1] === "protocolos" && seg.length === 2) {
      const q = (url.searchParams.get("q") || "").toLowerCase(), sit = url.searchParams.get("situacao");
      const itens = protocolos.filter((p) => (!sit || p.situacao === sit) && (!q || [p.numero, p.destinatario, p.remetente, p.descricao, ...p.assinaturas.map((a) => a.nome)].join(" ").toLowerCase().includes(q)))
        .map(({ token, assinaturas, resp, ...r }) => ({ ...r, responsaveis: nomesResp({ resp }).map((x) => x.nome), assinaturas: assinaturas.length }));
      return enviar(res, 200, { pagina: 1, total: itens.length, itens });
    }
    const p = protocolos.find((x) => x.id === seg[2]);
    if (!p) return enviar(res, 404, { erro: "Protocolo não encontrado" });
    if (seg.length === 4 && seg[3] === "responsaveis" && m === "POST") {
      const b = await ler(req);
      if (p.situacao !== "aberto") return enviar(res, 409, { erro: "Só dá para atribuir em protocolo aberto" });
      const ids = [...new Set(b.user_ids || [])];
      if (!ids.every((id) => usuarios.some((u) => u.id === id && u.ativo))) return enviar(res, 400, { erro: "Escolha só usuários ativos do Histórico" });
      p.resp = ids;
      eventos.push({ pid: p.id, tipo: "responsaveis", detalhe: { usuario: "teste@csi.local", responsaveis: nomesResp(p).map((x) => x.nome) }, criado_em: new Date().toISOString() });
      return enviar(res, 200, { ok: true, numero: p.numero });
    }
    if (seg.length === 3) return enviar(res, 200, { ...p, responsaveis: nomesResp(p), resp: undefined, token: p.situacao === "aberto" ? p.token : undefined, criado_ip: "127.0.0.1",
      assinaturas: p.assinaturas.map((a) => ({ ...a, cpf: a.cpf_mascarado, integridade: true })), eventos: eventos.filter((e) => e.pid === p.id) });
    if (seg[3] === "apagar") {
      const b = await ler(req);
      protocolos.splice(protocolos.indexOf(p), 1);
      eventos.push({ pid: null, tipo: "exclusao", detalhe: { numero: p.numero, motivo: b.motivo || null }, criado_em: new Date().toISOString() });
      return enviar(res, 200, { ok: true, numero: p.numero });
    }
    if (seg[3] === "cancelar") { const b = await ler(req); p.situacao = "cancelado"; eventos.push({ pid: p.id, tipo: "cancelado", detalhe: { motivo: b.motivo }, criado_em: new Date().toISOString() }); return enviar(res, 200, { ok: true }); }
  }
  enviar(res, 404, { erro: "Rota não encontrada" });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/__api")) return api(req, res, url.pathname.slice(6), url);
  if (url.pathname === "/__sb/auth/v1/token") {
    const b = await ler(req);
    if (url.searchParams.get("grant_type") === "password" && b.email === "teste@csi.local" && b.password === "ok")
      return enviar(res, 200, { access_token: "token-teste", refresh_token: "r", expires_in: 3600 });
    return enviar(res, 400, { error: "invalid_grant" });
  }
  if (url.pathname === "/") { res.writeHead(302, { Location: BASE + "/" }); return res.end(); }
  if (!url.pathname.startsWith(BASE + "/")) { res.writeHead(404); return res.end("não encontrado"); }
  let arq = url.pathname.slice(BASE.length);
  if (arq === "/") arq = "/index.html";
  if (arq === "/js/config.js") {
    res.writeHead(200, { "Content-Type": TIPOS[".js"] });
    return res.end(`window.CSI={API:location.origin+"/__api",SUPABASE_URL:location.origin+"/__sb",SUPABASE_PUBLISHABLE_KEY:"teste"};`);
  }
  const f = path.join(RAIZ, path.normalize(arq));
  if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("não encontrado"); }
  res.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(PORTA, () => console.log("http://localhost:" + PORTA + BASE + "/"));
