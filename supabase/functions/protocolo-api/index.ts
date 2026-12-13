// CSI Protocolo — API (Supabase Edge Function).
// Fala direto com o Postgres (schema "protocolo"), que NÃO é exposto na API pública.
// Rotas públicas (sem login): criar protocolo, ver protocolo pelo token, assinar.
// Rotas do painel (login Supabase Auth dos Indicadores + tabela protocolo.painel_usuario).
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, prepare: false, idle_timeout: 20 });
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

class HttpErr extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// ---------- utilidades ----------
const enc = new TextEncoder();

function toB64(u8: Uint8Array) {
  let s = "";
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s);
}
function fromB64(s: string) {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
function toHex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(s: string) {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}
function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
}

let keysP: Promise<{ aes: CryptoKey; hmac: CryptoKey }> | null = null;
function keys() {
  keysP ??= (async () => {
    const segredo = Deno.env.get("PROTOCOLO_SEGREDO") ?? "";
    if (segredo.length < 24) throw new Error("PROTOCOLO_SEGREDO ausente ou curto");
    const base = await crypto.subtle.importKey("raw", enc.encode(segredo), "HKDF", false, ["deriveKey"]);
    const salt = enc.encode("csi-protocolo-v1");
    const aes = await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt, info: enc.encode("cpf-aes") },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
    );
    const hmac = await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt, info: enc.encode("cpf-hmac") },
      base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"],
    );
    return { aes, hmac };
  })();
  return keysP;
}
async function cifrar(texto: string) {
  const { aes } = await keys();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, enc.encode(texto)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv); out.set(ct, iv.length);
  return toB64(out);
}
async function hashCpf(cpf: string) {
  const { hmac } = await keys();
  return toHex(await crypto.subtle.sign("HMAC", hmac, enc.encode(cpf)));
}

function soDigitos(s: unknown) {
  return String(s ?? "").replace(/\D/g, "");
}
function cpfValido(c: string) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(c[i]) * (t + 1 - i);
    const d = ((soma * 10) % 11) % 10;
    if (d !== Number(c[t])) return false;
  }
  return true;
}
const mascara = (c: string) => `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**`;

function texto(v: unknown, max: number, obrigatorio: boolean, campo: string): string | null {
  const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (!s) {
    if (obrigatorio) throw new HttpErr(400, `Preencha: ${campo}`);
    return null;
  }
  if (s.length > max) throw new HttpErr(400, `${campo} muito longo (máximo ${max} caracteres)`);
  return s;
}

// Texto com várias linhas (observações): mantém as quebras de linha.
function textoLongo(v: unknown, max: number, campo: string): string | null {
  const s = typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim() : "";
  if (!s) return null;
  if (s.length > max) throw new HttpErr(400, `${campo} muito longo (máximo ${max} caracteres)`);
  return s;
}

// ---------- modelos ----------
// Mesma normalização de js/modelo.js: só guarda chaves conhecidas, com tamanho limitado.
const PADRAO = {
  titulo: "Protocolo",
  endereco: false,
  assunto: { mostrar: true, rotulo: "Assunto", padrao: "" },
  remetente: { rotulo: "Remetente", empresa: "Empresa / Setor", responsavel: "Responsável" },
  destinatario: { rotulo: "Destinatário", empresa: "Empresa / Unidade", responsavel: "Responsável pelo recebimento" },
  itens: { mostrar: true, titulo: "Itens", linhas: 5, descricao: "Descrição", serie: "Nº de Série / Identificação", complemento: "Complemento", qtd: "Qtd." },
  observacoes: { mostrar: true, rotulo: "Observações" },
  declaracao: "Declaro que recebi os itens acima discriminados, em **perfeitas condições de uso e conservação**.",
  entregue: { mostrar: true, rotulo: "Entregue por" },
  recebido: { rotulo: "Recebido por" },
  assinaturas: 1,
};
type Config = typeof PADRAO;

function normalizarConfig(c: any): Config {
  const o = (v: any) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const t = (v: unknown, max: number, padrao: string) =>
    typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : padrao;
  const b = (v: unknown, padrao: boolean) => (typeof v === "boolean" ? v : padrao);
  const P = PADRAO;
  c = o(c);
  const a = o(c.assunto), r = o(c.remetente), d = o(c.destinatario), i = o(c.itens), ob = o(c.observacoes), e = o(c.entregue), rc = o(c.recebido);
  return {
    titulo: t(c.titulo, 60, P.titulo) || P.titulo,
    endereco: b(c.endereco, false),
    assunto: { mostrar: b(a.mostrar, true), rotulo: t(a.rotulo, 40, P.assunto.rotulo) || P.assunto.rotulo, padrao: t(a.padrao, 200, "") },
    remetente: { rotulo: t(r.rotulo, 40, P.remetente.rotulo) || P.remetente.rotulo, empresa: t(r.empresa, 50, P.remetente.empresa) || P.remetente.empresa, responsavel: t(r.responsavel, 50, P.remetente.responsavel) },
    destinatario: { rotulo: t(d.rotulo, 40, P.destinatario.rotulo) || P.destinatario.rotulo, empresa: t(d.empresa, 50, P.destinatario.empresa) || P.destinatario.empresa, responsavel: t(d.responsavel, 50, P.destinatario.responsavel) },
    itens: {
      mostrar: b(i.mostrar, true), titulo: t(i.titulo, 40, P.itens.titulo) || P.itens.titulo,
      linhas: Number.isInteger(i.linhas) ? Math.min(20, Math.max(1, i.linhas)) : P.itens.linhas,
      descricao: t(i.descricao, 40, P.itens.descricao) || P.itens.descricao,
      serie: t(i.serie, 40, P.itens.serie), complemento: t(i.complemento, 40, P.itens.complemento), qtd: t(i.qtd, 20, P.itens.qtd),
    },
    observacoes: { mostrar: b(ob.mostrar, true), rotulo: t(ob.rotulo, 40, P.observacoes.rotulo) || P.observacoes.rotulo },
    declaracao: t(c.declaracao, 1500, P.declaracao),
    entregue: { mostrar: b(e.mostrar, true), rotulo: t(e.rotulo, 40, P.entregue.rotulo) || P.entregue.rotulo },
    recebido: { rotulo: t(rc.rotulo, 40, P.recebido.rotulo) || P.recebido.rotulo },
    assinaturas: Number.isInteger(c.assinaturas) ? Math.min(20, Math.max(1, c.assinaturas)) : P.assinaturas,
  };
}

const TOKEN_RE = /^[0-9a-f]{36}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function ipDe(req: Request) {
  return (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "desconhecido").trim().slice(0, 64);
}

async function limitar(chave: string, max: number, janela: string) {
  const [{ ok }] = await sql`select protocolo.limite_ok(${chave}, ${max}::int, ${janela}::interval) as ok`;
  if (!ok) throw new HttpErr(429, "Muitas tentativas. Aguarde um pouco e tente de novo.");
}

async function corpo(req: Request) {
  const t = await req.text();
  if (t.length > 600_000) throw new HttpErr(413, "Requisição grande demais");
  try {
    const o = JSON.parse(t || "{}");
    if (o === null || typeof o !== "object" || Array.isArray(o)) throw 0;
    return o as Record<string, any>;
  } catch {
    throw new HttpErr(400, "Dados inválidos");
  }
}

// Só guarda chaves conhecidas e de tamanho limitado (o que vem do aparelho não é de confiança).
function dispositivo(req: Request, d: any) {
  const c = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : null);
  const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);
  d = d && typeof d === "object" ? d : {};
  return {
    servidor: {
      user_agent: c(req.headers.get("user-agent"), 300),
      idioma_http: c(req.headers.get("accept-language"), 100),
    },
    aparelho: {
      fuso: c(d.fuso, 60),
      idioma: c(d.idioma, 20),
      tela: c(d.tela, 20),
      pixel_ratio: n(d.pixel_ratio),
      plataforma: c(d.plataforma, 60),
      hora_aparelho: c(d.hora_aparelho, 40),
      toque: typeof d.toque === "boolean" ? d.toque : null,
    },
  };
}

function localizacao(l: any) {
  if (!l || typeof l !== "object") return null;
  const lat = Number(l.lat), lng = Number(l.lng), prec = Number(l.precisao);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, precisao_m: isFinite(prec) ? Math.round(prec) : null };
}

function pngOk(s: unknown): s is string {
  if (typeof s !== "string" || !s.startsWith("data:image/png;base64,") || s.length > 400_000 || s.length < 1500) return false;
  try {
    const bin = atob(s.slice(22, 38));
    return bin.charCodeAt(0) === 0x89 && bin.slice(1, 4) === "PNG";
  } catch {
    return false;
  }
}

// Registro canônico usado para a impressão digital (hash) da assinatura.
async function hashRegistro(r: {
  numero: string; nome: string; cpf_hash: string | null; telefone: string | null; png: string;
  assinado_em: Date; ip: string | null; dispositivo: unknown; localizacao: unknown;
}) {
  return await sha256(stable({
    numero: r.numero, nome: r.nome, cpf_hash: r.cpf_hash, telefone: r.telefone ?? "",
    png_sha256: await sha256(r.png), assinado_em: r.assinado_em.toISOString(), ip: r.ip ?? "",
    dispositivo: r.dispositivo ?? null, localizacao: r.localizacao ?? null, consentimento: true,
  }));
}

// ---------- rotas públicas ----------
// Modelos ativos (o formulário "Novo protocolo" monta os campos a partir deles).
async function modelosPublicos(req: Request) {
  await limitar(`modelos:${ipDe(req)}`, 120, "1 minute");
  const rows = await sql`select id, nome, descricao, config from protocolo.modelo where ativo order by ordem, nome`;
  return json({ itens: rows.map((m) => ({ id: m.id, nome: m.nome, descricao: m.descricao, config: normalizarConfig(m.config) })) });
}

// Valida os campos preenchidos conforme o modelo e devolve o que vai para o banco.
function conferirDados(cfg: Config, d: any) {
  d = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  const remetente = texto(d.remetente, 200, true, cfg.remetente.empresa)!;
  const destinatario = texto(d.destinatario, 200, true, cfg.destinatario.empresa)!;
  const assunto = cfg.assunto.mostrar ? texto(d.assunto, 200, false, cfg.assunto.rotulo) : null;
  const remResp = cfg.remetente.responsavel ? texto(d.remetente_responsavel, 200, false, cfg.remetente.responsavel) : null;
  const destResp = cfg.destinatario.responsavel ? texto(d.destinatario_responsavel, 200, false, cfg.destinatario.responsavel) : null;
  const obs = cfg.observacoes.mostrar ? textoLongo(d.observacoes, 1000, cfg.observacoes.rotulo) : null;
  const itens: Record<string, string>[] = [];
  if (cfg.itens.mostrar) {
    const lista = Array.isArray(d.itens) ? d.itens.slice(0, 30) : [];
    lista.forEach((x: any, n: number) => {
      x = x && typeof x === "object" ? x : {};
      const it = {
        descricao: texto(x.descricao, 300, false, cfg.itens.descricao),
        serie: cfg.itens.serie ? texto(x.serie, 100, false, cfg.itens.serie) : null,
        complemento: cfg.itens.complemento ? texto(x.complemento, 200, false, cfg.itens.complemento) : null,
        qtd: cfg.itens.qtd ? texto(x.qtd, 20, false, cfg.itens.qtd) : null,
      };
      if (!it.descricao && !it.serie && !it.complemento && !it.qtd) return;
      if (!it.descricao) throw new HttpErr(400, `Preencha: ${cfg.itens.descricao} do item ${n + 1}`);
      itens.push(Object.fromEntries(Object.entries(it).filter(([, v]) => v)) as Record<string, string>);
    });
    if (!itens.length) throw new HttpErr(400, `Informe pelo menos um item (${cfg.itens.descricao})`);
  }
  const rua = cfg.endereco ? texto(d.rua, 200, true, "Rua") : null;
  const numero = cfg.endereco ? texto(d.numero, 30, true, "Número (ou s/n)") : null;
  const complemento_endereco = cfg.endereco ? texto(d.complemento_endereco, 200, false, "Complemento / Bairro / Cidade") : null;
  if (cfg.endereco && !obs) throw new HttpErr(400, "Preencha a discriminação da correspondência");
  const dados = {
    rua, numero, complemento_endereco,
    assunto, remetente_responsavel: remResp, destinatario_responsavel: destResp, itens, observacoes: obs,
  };
  // Texto corrido para a lista e a busca do painel (coluna "descricao", obrigatória).
  const descricao = (itens.map((i) => i.descricao).join("\n") || assunto || obs || "—").slice(0, 1000);
  return { remetente, destinatario, descricao, dados };
}

// Ids de usuários ativos do Histórico que ficam responsáveis por colher as assinaturas.
async function validarResponsaveis(v: unknown): Promise<string[]> {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 20) throw new HttpErr(400, "Responsáveis inválidos");
  const ids = [...new Set(v)] as string[];
  if (!ids.every((x) => typeof x === "string" && UUID_RE.test(x))) throw new HttpErr(400, "Responsáveis inválidos");
  if (!ids.length) return [];
  const rows = await sql`select user_id from protocolo.painel_usuario where ativo and user_id::text in ${sql(ids)}`;
  if (rows.length !== ids.length) throw new HttpErr(400, "Escolha só usuários ativos do Histórico");
  return ids;
}

async function criarProtocolo(req: Request) {
  const ip = ipDe(req);
  await limitar(`criar:${ip}`, 20, "1 hour");
  const b = await corpo(req);
  if (b.site) throw new HttpErr(400, "Dados inválidos"); // isca para robôs
  const tipo = b.tipo === "recebimento" ? "recebimento" : b.tipo === "entrega" ? "entrega" : null;
  if (!tipo) throw new HttpErr(400, "Escolha o tipo: entrega ou recebimento");
  const disp = dispositivo(req, b.dispositivo);

  let remetente: string, destinatario: string, descricao: string, endereco: string | null = null;
  let modelo: { id: string | null; nome: string | null; cfg: Config | null; dados: unknown } = { id: null, nome: null, cfg: null, dados: null };
  let previstas: number;

  if (b.dados !== undefined) {
    // Formulário novo: campos do modelo escolhido.
    let cfg = normalizarConfig({});
    let nome: string | null = null, id: string | null = null;
    if (b.modelo_id !== undefined && b.modelo_id !== null && b.modelo_id !== "") {
      if (typeof b.modelo_id !== "string" || !UUID_RE.test(b.modelo_id)) throw new HttpErr(400, "Modelo inválido");
      const [m] = await sql`select id, nome, config from protocolo.modelo where id = ${b.modelo_id} and ativo`;
      if (!m) throw new HttpErr(400, "Modelo não encontrado ou desativado");
      cfg = normalizarConfig(m.config); nome = m.nome; id = m.id;
    }
    const c = conferirDados(cfg, b.dados);
    remetente = c.remetente; destinatario = c.destinatario; descricao = c.descricao;
    modelo = { id, nome, cfg, dados: c.dados };
    previstas = b.assinaturas_previstas === undefined ? cfg.assinaturas : Number(b.assinaturas_previstas);
  } else {
    // Formato antigo (remetente, destinatário, descrição, endereço), mantido para telas ainda não atualizadas.
    destinatario = texto(b.destinatario, 200, true, "Destinatário")!;
    remetente = texto(b.remetente, 200, true, "Remetente")!;
    descricao = texto(b.descricao, 1000, true, "Descrição")!;
    endereco = texto(b.endereco, 300, false, "Endereço");
    previstas = b.assinaturas_previstas === undefined ? 1 : Number(b.assinaturas_previstas);
  }
  if (!Number.isInteger(previstas) || previstas < 1 || previstas > 20) throw new HttpErr(400, "Assinaturas previstas: de 1 a 20");

  // Atribuir responsáveis na criação exige estar logado no Histórico.
  let responsaveis: string[] = [];
  let quem = "";
  if (Array.isArray(b.responsaveis) && b.responsaveis.length) {
    const u = await usuarioPainel(req);
    quem = u.email;
    responsaveis = await validarResponsaveis(b.responsaveis);
  }

  const r = await sql.begin(async (tx) => {
    const [p] = await tx`
      insert into protocolo.protocolo (tipo, destinatario, endereco, remetente, descricao, assinaturas_previstas, criado_ip, criado_dispositivo, modelo_id, modelo_nome, formulario, dados)
      values (${tipo}, ${destinatario}, ${endereco}, ${remetente}, ${descricao}, ${previstas}, ${ip}, ${tx.json(disp)},
              ${modelo.id}, ${modelo.nome}, ${modelo.cfg ? tx.json(modelo.cfg) : null}, ${modelo.dados ? tx.json(modelo.dados as never) : null})
      returning id, numero, token`;
    await tx`insert into protocolo.evento (protocolo_id, tipo, ip) values (${p.id}, 'criado', ${ip})`;
    for (const uid of responsaveis) {
      await tx`insert into protocolo.responsavel (protocolo_id, user_id, atribuido_por) values (${p.id}, ${uid}, ${quem})`;
    }
    return p;
  });
  return json({ numero: r.numero, token: r.token }, 201);
}

async function verProtocolo(req: Request, token: string) {
  await limitar(`ver:${ipDe(req)}`, 120, "1 minute");
  const [p] = await sql`
    select id, numero, tipo, destinatario, endereco, remetente, descricao, situacao, assinaturas_previstas, criado_em, concluido_em,
           modelo_nome, formulario, dados
    from protocolo.protocolo where token = ${token}`;
  if (!p) throw new HttpErr(404, "Protocolo não encontrado");
  // Com ?imagens=1 vem também o desenho de cada assinatura (usado só na hora de imprimir o comprovante).
  const comImagens = new URL(req.url).searchParams.get("imagens") === "1";
  if (comImagens) await limitar(`ver-img:${ipDe(req)}`, 20, "1 minute");
  const ass = comImagens
    ? await sql`select nome, assinado_em, assinatura_png from protocolo.assinatura where protocolo_id = ${p.id} order by assinado_em`
    : await sql`select nome, assinado_em from protocolo.assinatura where protocolo_id = ${p.id} order by assinado_em`;
  const { id: _id, ...pub } = p;
  return json({ ...pub, assinaturas: ass });
}

// Situação de vários protocolos de uma vez (tela "Meus protocolos"; os tokens vêm da lista guardada no celular).
async function situacaoLote(req: Request) {
  await limitar(`lote:${ipDe(req)}`, 60, "1 minute");
  const b = await corpo(req);
  const tokens = [...new Set(Array.isArray(b.tokens) ? b.tokens.filter((t: unknown) => typeof t === "string" && TOKEN_RE.test(t)) : [])].slice(0, 50) as string[];
  if (!tokens.length) return json({ itens: [] });
  const rows = await sql`
    select p.token, p.numero, p.situacao, p.assinaturas_previstas, p.concluido_em,
           (select count(*) from protocolo.assinatura a where a.protocolo_id = p.id)::int as assinaturas
    from protocolo.protocolo p
    where p.token in ${sql(tokens)}`;
  return json({ itens: rows });
}

async function assinar(req: Request, token: string) {
  const ip = ipDe(req);
  await limitar(`assinar:${ip}`, 30, "1 hour");
  const b = await corpo(req);
  if (b.site) throw new HttpErr(400, "Dados inválidos");
  const nome = texto(b.nome, 200, true, "Nome completo")!;
  if (nome.length < 5 || !nome.includes(" ")) throw new HttpErr(400, "Informe o nome completo");
  // Sem CPF: a pessoa se identifica por nome completo + telefone (obrigatório) + desenho da assinatura.
  const telefone = soDigitos(b.telefone);
  if (telefone.length < 10 || telefone.length > 13) throw new HttpErr(400, "Telefone inválido (informe DDD + número)");
  if (b.aceite !== true) throw new HttpErr(400, "É preciso aceitar o aviso de privacidade");
  if (!pngOk(b.assinatura_png)) throw new HttpErr(400, "Assinatura ausente ou inválida");
  const png: string = b.assinatura_png;
  const disp = dispositivo(req, b.dispositivo);
  const loc = localizacao(b.localizacao);
  const cpf_hash = null;

  try {
    const r = await sql.begin(async (tx) => {
      const [p] = await tx`select id, numero, situacao from protocolo.protocolo where token = ${token} for update`;
      if (!p) throw new HttpErr(404, "Protocolo não encontrado");
      if (p.situacao !== "aberto") throw new HttpErr(409, "Este protocolo já foi encerrado");
      const [{ t }] = await tx`select date_trunc('milliseconds', now()) as t`;
      const assinado_em = new Date(t);
      const hash = await hashRegistro({ numero: p.numero, nome, cpf_hash, telefone, png, assinado_em, ip, dispositivo: disp, localizacao: loc });
      await tx`
        insert into protocolo.assinatura (protocolo_id, nome, telefone, assinatura_png, assinado_em, ip, dispositivo, localizacao, consentimento, hash_registro)
        values (${p.id}, ${nome}, ${telefone}, ${png}, ${assinado_em}, ${ip}, ${tx.json(disp)}, ${loc ? tx.json(loc) : null}, true, ${hash})`;
      const [s] = await tx`
        select situacao, assinaturas_previstas, (select count(*) from protocolo.assinatura where protocolo_id = ${p.id})::int as qtd
        from protocolo.protocolo where id = ${p.id}`;
      return { numero: p.numero, situacao: s.situacao, previstas: s.assinaturas_previstas, qtd: s.qtd, assinado_em, hash };
    });
    return json({ ok: true, numero: r.numero, situacao: r.situacao, assinaturas: r.qtd, previstas: r.previstas, assinado_em: r.assinado_em, hash: r.hash }, 201);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpErr(409, "Esta assinatura já foi registrada neste protocolo");
    throw e;
  }
}

// ---------- painel (com login) ----------
async function usuarioPainel(req: Request) {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer (.+)$/i);
  if (!m) throw new HttpErr(401, "Faça login");
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${m[1]}`, apikey: ANON_KEY } });
  if (!r.ok) throw new HttpErr(401, "Sessão expirada. Entre novamente.");
  const u = await r.json();
  const [pu] = await sql`select nome, admin from protocolo.painel_usuario where user_id = ${u.id} and ativo`;
  if (!pu) throw new HttpErr(403, "Seu usuário não tem acesso ao painel do Protocolo");
  return { id: u.id as string, email: u.email as string, nome: (pu.nome ?? u.email) as string, admin: pu.admin === true };
}

async function listarPainel(url: URL) {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100) || null;
  const sit = ["aberto", "assinado", "cancelado"].includes(url.searchParams.get("situacao") ?? "") ? url.searchParams.get("situacao") : null;
  const tipo = ["entrega", "recebimento"].includes(url.searchParams.get("tipo") ?? "") ? url.searchParams.get("tipo") : null;
  const dt = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get(k) ?? "") ? url.searchParams.get(k) : null);
  const de = dt("de"), ate = dt("ate");
  const pagina = Math.max(1, Math.min(1000, Number(url.searchParams.get("pagina")) || 1));
  const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const cpfq = q ? soDigitos(q) : "";
  const cpfh = q && cpfq.length === 11 ? await hashCpf(cpfq) : null; // protocolos antigos, assinados com CPF
  const telq = cpfq.length >= 8 && cpfq.length <= 13 ? `%${cpfq}%` : null;

  const rows = await sql`
    select p.id, p.numero, p.tipo, p.destinatario, p.remetente, p.descricao, p.situacao, p.assinaturas_previstas,
           p.criado_em, p.concluido_em, p.modelo_nome,
           (select count(*) from protocolo.assinatura a where a.protocolo_id = p.id)::int as assinaturas,
           coalesce((select array_agg(coalesce(pu.nome, split_part(u.email, '@', 1)) order by pu.nome)
                     from protocolo.responsavel r join protocolo.painel_usuario pu on pu.user_id = r.user_id
                     join auth.users u on u.id = r.user_id where r.protocolo_id = p.id), '{}') as responsaveis,
           count(*) over()::int as total
    from protocolo.protocolo p
    where (${sit}::text is null or p.situacao = ${sit})
      and (${tipo}::text is null or p.tipo = ${tipo})
      and (${de}::text is null or p.criado_em >= (${de}::date)::timestamp at time zone 'America/Bahia')
      and (${ate}::text is null or p.criado_em < ((${ate}::date + 1))::timestamp at time zone 'America/Bahia')
      and (${q}::text is null
           or p.numero ilike ${like}::text or p.destinatario ilike ${like}::text or p.remetente ilike ${like}::text or p.descricao ilike ${like}::text
           or p.modelo_nome ilike ${like}::text or p.dados::text ilike ${like}::text
           or exists (select 1 from protocolo.assinatura a where a.protocolo_id = p.id
                      and (a.nome ilike ${like}::text or (${cpfh}::text is not null and a.cpf_hash = ${cpfh}::text)
                           or (${telq}::text is not null and a.telefone like ${telq}::text))))
    order by p.criado_em desc
    limit 50 offset ${(pagina - 1) * 50}`;
  return json({ pagina, total: rows[0]?.total ?? 0, itens: rows.map(({ total: _t, ...r }) => r) });
}

async function detalhePainel(id: string, user: { id: string; email: string }) {
  const [p] = await sql`select * from protocolo.protocolo where id = ${id}`;
  if (!p) throw new HttpErr(404, "Protocolo não encontrado");
  const ass = await sql`select * from protocolo.assinatura where protocolo_id = ${id} order by assinado_em`;
  const ev = await sql`select tipo, detalhe, ip, criado_em from protocolo.evento where protocolo_id = ${id} order by id`;
  await sql`insert into protocolo.evento (protocolo_id, tipo, detalhe) values (${id}, 'consulta_painel', ${sql.json({ usuario: user.email })})`;
  const responsaveis = await sql`
    select r.user_id as id, coalesce(pu.nome, split_part(u.email, '@', 1)) as nome
    from protocolo.responsavel r join protocolo.painel_usuario pu on pu.user_id = r.user_id join auth.users u on u.id = r.user_id
    where r.protocolo_id = ${id} order by nome`;
  const assinaturas = [];
  for (const a of ass) {
    const esperado = await hashRegistro({
      numero: p.numero, nome: a.nome, cpf_hash: a.cpf_hash, telefone: a.telefone, png: a.assinatura_png,
      assinado_em: new Date(a.assinado_em), ip: a.ip, dispositivo: a.dispositivo, localizacao: a.localizacao,
    });
    assinaturas.push({
      id: a.id, nome: a.nome, cpf: a.cpf_mascarado, telefone: a.telefone, assinatura_png: a.assinatura_png,
      assinado_em: a.assinado_em, ip: a.ip, dispositivo: a.dispositivo, localizacao: a.localizacao,
      hash_registro: a.hash_registro, integridade: esperado === a.hash_registro,
    });
  }
  // O token (parte secreta do link) só sai para o painel enquanto o protocolo ainda aceita assinatura.
  const { token, criado_ip, criado_dispositivo, ...pub } = p;
  return json({ ...pub, token: p.situacao === "aberto" ? token : undefined, criado_ip, criado_dispositivo, assinaturas, eventos: ev, responsaveis });
}

async function cancelar(req: Request, id: string, user: { id: string; email: string }) {
  const b = await corpo(req);
  const motivo = texto(b.motivo, 300, true, "Motivo do cancelamento")!;
  if (motivo.length < 3) throw new HttpErr(400, "Informe o motivo do cancelamento");
  const r = await sql.begin(async (tx) => {
    const rows = await tx`update protocolo.protocolo set situacao = 'cancelado', concluido_em = now() where id = ${id} and situacao = 'aberto' returning numero`;
    if (!rows.length) return null;
    await tx`insert into protocolo.evento (protocolo_id, tipo, detalhe) values (${id}, 'cancelado', ${tx.json({ motivo, usuario: user.email })})`;
    return rows[0];
  });
  if (!r) throw new HttpErr(409, "Só é possível cancelar protocolo aberto");
  return json({ ok: true, numero: r.numero });
}

// ---------- responsáveis (qualquer usuário do Histórico) ----------
// Quem pode ser escolhido: usuários ativos do Histórico (administrador ou não).
async function listarResponsaveis() {
  const rows = await sql`
    select p.user_id as id, coalesce(p.nome, split_part(u.email, '@', 1)) as nome, split_part(u.email, '@', 1) as usuario
    from protocolo.painel_usuario p join auth.users u on u.id = p.user_id
    where p.ativo order by nome`;
  return json({ itens: rows });
}

// Troca a lista de responsáveis de um protocolo aberto.
async function definirResponsaveis(req: Request, id: string, user: { email: string }) {
  const b = await corpo(req);
  const ids = await validarResponsaveis(b.user_ids ?? []);
  const r = await sql.begin(async (tx) => {
    const [p] = await tx`select numero, situacao from protocolo.protocolo where id = ${id} for update`;
    if (!p) throw new HttpErr(404, "Protocolo não encontrado");
    if (p.situacao !== "aberto") throw new HttpErr(409, "Só dá para atribuir em protocolo aberto");
    await tx`delete from protocolo.responsavel where protocolo_id = ${id}`;
    for (const uid of ids) {
      await tx`insert into protocolo.responsavel (protocolo_id, user_id, atribuido_por) values (${id}, ${uid}, ${user.email})`;
    }
    const nomes = ids.length
      ? await tx`select coalesce(pu.nome, split_part(u.email, '@', 1)) as nome from protocolo.painel_usuario pu join auth.users u on u.id = pu.user_id where pu.user_id::text in ${tx(ids)} order by 1`
      : [];
    await tx`insert into protocolo.evento (protocolo_id, tipo, detalhe) values (${id}, 'responsaveis', ${tx.json({ usuario: user.email, responsaveis: nomes.map((n) => n.nome) })})`;
    return p;
  });
  return json({ ok: true, numero: r.numero });
}

// "Meus protocolos" no servidor: os que foram atribuídos a quem está logado (o link só sai enquanto estiver aberto).
async function meusProtocolos(user: { id: string }) {
  const rows = await sql`
    select p.id, p.numero, p.tipo, p.remetente, p.destinatario, p.descricao, p.situacao, p.assinaturas_previstas,
           p.criado_em, p.concluido_em, p.modelo_nome,
           case when p.situacao = 'aberto' then p.token end as token,
           (select count(*) from protocolo.assinatura a where a.protocolo_id = p.id)::int as assinaturas
    from protocolo.responsavel r join protocolo.protocolo p on p.id = r.protocolo_id
    where r.user_id = ${user.id}
      and (p.situacao = 'aberto' or coalesce(p.concluido_em, p.criado_em) > now() - interval '30 days')
    order by (p.situacao = 'aberto') desc, p.criado_em desc
    limit 100`;
  return json({ itens: rows });
}

// Só administrador monta modelos e apaga protocolos.
function exigirAdmin(user: { admin: boolean }) {
  if (!user.admin) throw new HttpErr(403, "Só o administrador pode fazer isso");
}

async function modelosPainel() {
  const rows = await sql`
    select m.id, m.nome, m.descricao, m.config, m.ativo, m.ordem, m.atualizado_em,
           (select count(*) from protocolo.protocolo p where p.modelo_id = m.id)::int as usos
    from protocolo.modelo m order by m.ordem, m.nome`;
  return json({ itens: rows.map((m) => ({ ...m, config: normalizarConfig(m.config) })) });
}

async function salvarModelo(req: Request, id: string | null, user: { email: string }) {
  const b = await corpo(req);
  const nome = texto(b.nome, 80, true, "Nome do modelo")!;
  if (nome.length < 2) throw new HttpErr(400, "Nome do modelo muito curto");
  const descricao = texto(b.descricao, 300, false, "Descrição");
  const ativo = b.ativo !== false;
  const ordem = Number.isInteger(b.ordem) ? Math.min(999, Math.max(0, b.ordem)) : 0;
  const cfg = normalizarConfig(b.config);
  try {
    if (id) {
      const rows = await sql`
        update protocolo.modelo set nome = ${nome}, descricao = ${descricao}, config = ${sql.json(cfg)}, ativo = ${ativo}, ordem = ${ordem}, atualizado_em = now()
        where id = ${id} returning id`;
      if (!rows.length) throw new HttpErr(404, "Modelo não encontrado");
      return json({ ok: true, id });
    }
    const [{ n }] = await sql`select count(*)::int as n from protocolo.modelo`;
    if (n >= 50) throw new HttpErr(400, "Limite de 50 modelos atingido");
    const [m] = await sql`
      insert into protocolo.modelo (nome, descricao, config, ativo, ordem, criado_por)
      values (${nome}, ${descricao}, ${sql.json(cfg)}, ${ativo}, ${ordem}, ${user.email}) returning id`;
    return json({ ok: true, id: m.id }, 201);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpErr(409, "Já existe um modelo com esse nome");
    throw e;
  }
}

async function apagarModelo(id: string) {
  const rows = await sql`delete from protocolo.modelo where id = ${id} returning id`;
  if (!rows.length) throw new HttpErr(404, "Modelo não encontrado");
  return json({ ok: true });
}

// Apaga o protocolo com suas assinaturas e eventos (a função do banco deixa o rastro em protocolo.exclusao).
async function apagarProtocolo(req: Request, id: string, user: { email: string }) {
  const b = await corpo(req);
  const motivo = texto(b.motivo, 300, false, "Motivo");
  const [r] = await sql`select protocolo.apagar_protocolo(${id}::uuid, ${user.email}, ${motivo}) as numero`;
  if (!r.numero) throw new HttpErr(404, "Protocolo não encontrado");
  return json({ ok: true, numero: r.numero });
}

// ---------- usuários do painel (administrador) ----------
const DOMINIO = "csi.local"; // mesmo padrão dos Indicadores: "ana" entra como ana@csi.local
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

async function authAdmin(metodo: string, caminho: string, corpoJson?: unknown) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    body: corpoJson === undefined ? undefined : JSON.stringify(corpoJson),
  });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, d };
}

async function usuariosPainel() {
  const rows = await sql`
    select p.user_id as id, split_part(u.email, '@', 1) as usuario, p.nome, p.ativo, p.admin, p.criado_em
    from protocolo.painel_usuario p join auth.users u on u.id = p.user_id
    order by p.ativo desc, p.nome nulls last, u.email`;
  return json({ itens: rows });
}

// Cria o login (se ainda não existir) e libera o acesso ao painel. Login que já existe nos Indicadores só ganha o acesso.
async function adicionarUsuario(req: Request, admin: { email: string }) {
  const b = await corpo(req);
  const usuario = String(b.usuario ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,39}$/.test(usuario)) throw new HttpErr(400, "Usuário: de 2 a 40 letras minúsculas, números, ponto, hífen ou sublinhado (sem espaços e sem @)");
  const email = `${usuario}@${DOMINIO}`;
  const nome = texto(b.nome, 120, false, "Nome") ?? usuario;
  const ehAdmin = b.admin === true;
  const senha = typeof b.senha === "string" ? b.senha : "";
  let [u] = await sql`select id from auth.users where lower(email) = ${email}`;
  if (!u) {
    if (senha.length < 8 || senha.length > 72) throw new HttpErr(400, "Defina uma senha provisória de 8 a 72 caracteres");
    const c = await authAdmin("POST", "users", { email, password: senha, email_confirm: true });
    if (!c.ok) throw new HttpErr(400, c.d?.msg || c.d?.message || "Não foi possível criar o login");
    u = { id: c.d.id };
  } else if (senha) {
    throw new HttpErr(409, "Esse login já existe: deixe a senha em branco para só liberar o acesso (a senha dele não muda aqui)");
  }
  const [ja] = await sql`select 1 as x from protocolo.painel_usuario where user_id = ${u.id}`;
  if (ja) throw new HttpErr(409, "Esse usuário já está na lista do painel");
  await sql`insert into protocolo.painel_usuario (user_id, nome, ativo, admin) values (${u.id}, ${nome}, true, ${ehAdmin})`;
  await sql`insert into protocolo.evento (protocolo_id, tipo, detalhe) values (null, 'usuario_liberado', ${sql.json({ usuario: email, por: admin.email, admin: ehAdmin })})`;
  return json({ ok: true, id: u.id }, 201);
}

async function alterarUsuario(req: Request, id: string, eu: { id: string; email: string }) {
  const b = await corpo(req);
  const [alvo] = await sql`select p.user_id, p.ativo, p.admin, u.email from protocolo.painel_usuario p join auth.users u on u.id = p.user_id where p.user_id = ${id}`;
  if (!alvo) throw new HttpErr(404, "Usuário não encontrado");
  const ativo = typeof b.ativo === "boolean" ? b.ativo : alvo.ativo;
  const ehAdmin = typeof b.admin === "boolean" ? b.admin : alvo.admin;
  const nome = b.nome === undefined ? undefined : texto(b.nome, 120, true, "Nome")!;
  if (id === eu.id && (!ativo || !ehAdmin)) throw new HttpErr(400, "Você não pode desativar nem tirar o próprio acesso de administrador");
  if (b.senha !== undefined) {
    if (typeof b.senha !== "string" || b.senha.length < 8 || b.senha.length > 72) throw new HttpErr(400, "A senha deve ter de 8 a 72 caracteres");
    const c = await authAdmin("PUT", `users/${id}`, { password: b.senha });
    if (!c.ok) throw new HttpErr(400, c.d?.msg || c.d?.message || "Não foi possível trocar a senha");
  }
  await sql`update protocolo.painel_usuario set ativo = ${ativo}, admin = ${ehAdmin}, nome = coalesce(${nome ?? null}, nome) where user_id = ${id}`;
  // Sempre sobra um administrador ativo: quem chama é admin ativo e não pode mexer no próprio acesso.
  await sql`insert into protocolo.evento (protocolo_id, tipo, detalhe) values (null, 'usuario_alterado', ${sql.json({ usuario: alvo.email, por: eu.email, ativo, admin: ehAdmin, senha_trocada: b.senha !== undefined })})`;
  return json({ ok: true });
}

// ---------- roteador ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?protocolo-api/, "").replace(/\/+$/, "") || "/";
    const seg = path.split("/").filter(Boolean);
    const m = req.method;

    if (path === "/" && m === "GET") return json({ servico: "csi-protocolo", ok: true });

    if (seg.length === 1 && seg[0] === "modelos" && m === "GET") return await modelosPublicos(req);

    if (seg[0] === "protocolos") {
      if (seg.length === 1 && m === "POST") return await criarProtocolo(req);
      if (seg.length === 2 && seg[1] === "situacao" && m === "POST") return await situacaoLote(req);
      if (seg.length >= 2 && !TOKEN_RE.test(seg[1])) throw new HttpErr(404, "Protocolo não encontrado");
      if (seg.length === 2 && m === "GET") return await verProtocolo(req, seg[1]);
      if (seg.length === 3 && seg[2] === "assinaturas" && m === "POST") return await assinar(req, seg[1]);
    }

    if (seg[0] === "painel") {
      const user = await usuarioPainel(req);
      if (seg.length === 2 && seg[1] === "eu" && m === "GET") return json({ email: user.email, nome: user.nome, admin: user.admin });
      if (seg.length === 2 && seg[1] === "protocolos" && m === "GET") return await listarPainel(url);
      if (seg.length === 2 && seg[1] === "meus" && m === "GET") return await meusProtocolos(user);
      if (seg.length === 2 && seg[1] === "responsaveis" && m === "GET") return await listarResponsaveis();
      if (seg[1] === "protocolos" && seg.length >= 3) {
        if (!UUID_RE.test(seg[2])) throw new HttpErr(404, "Protocolo não encontrado");
        if (seg.length === 3 && m === "GET") return await detalhePainel(seg[2], user);
        if (seg.length === 4 && seg[3] === "cancelar" && m === "POST") return await cancelar(req, seg[2], user);
        if (seg.length === 4 && seg[3] === "responsaveis" && m === "POST") return await definirResponsaveis(req, seg[2], user);
        if (seg.length === 4 && seg[3] === "apagar" && m === "POST") { exigirAdmin(user); return await apagarProtocolo(req, seg[2], user); }
      }
      if (seg[1] === "usuarios") {
        exigirAdmin(user);
        if (seg.length === 2 && m === "GET") return await usuariosPainel();
        if (seg.length === 2 && m === "POST") return await adicionarUsuario(req, user);
        if (seg.length === 3 && UUID_RE.test(seg[2]) && m === "POST") return await alterarUsuario(req, seg[2], user);
      }
      if (seg[1] === "modelos") {
        if (seg.length === 2 && m === "GET") return await modelosPainel();
        exigirAdmin(user);
        if (seg.length === 2 && m === "POST") return await salvarModelo(req, null, user);
        if (seg.length >= 3 && !UUID_RE.test(seg[2])) throw new HttpErr(404, "Modelo não encontrado");
        if (seg.length === 3 && m === "POST") return await salvarModelo(req, seg[2], user);
        if (seg.length === 4 && seg[3] === "apagar" && m === "POST") return await apagarModelo(seg[2]);
      }
    }
    throw new HttpErr(404, "Rota não encontrada");
  } catch (e) {
    if (e instanceof HttpErr) return json({ erro: e.message }, e.status);
    console.error("erro interno:", e);
    return json({ erro: "Erro interno. Tente novamente." }, 500);
  }
});
