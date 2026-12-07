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
  numero: string; nome: string; cpf_hash: string; telefone: string | null; png: string;
  assinado_em: Date; ip: string | null; dispositivo: unknown; localizacao: unknown;
}) {
  return await sha256(stable({
    numero: r.numero, nome: r.nome, cpf_hash: r.cpf_hash, telefone: r.telefone ?? "",
    png_sha256: await sha256(r.png), assinado_em: r.assinado_em.toISOString(), ip: r.ip ?? "",
    dispositivo: r.dispositivo ?? null, localizacao: r.localizacao ?? null, consentimento: true,
  }));
}

// ---------- rotas públicas ----------
async function criarProtocolo(req: Request) {
  const ip = ipDe(req);
  await limitar(`criar:${ip}`, 20, "1 hour");
  const b = await corpo(req);
  if (b.site) throw new HttpErr(400, "Dados inválidos"); // isca para robôs
  const tipo = b.tipo === "recebimento" ? "recebimento" : b.tipo === "entrega" ? "entrega" : null;
  if (!tipo) throw new HttpErr(400, "Escolha o tipo: entrega ou recebimento");
  const destinatario = texto(b.destinatario, 200, true, "Destinatário")!;
  const remetente = texto(b.remetente, 200, true, "Remetente")!;
  const descricao = texto(b.descricao, 1000, true, "Descrição")!;
  const endereco = texto(b.endereco, 300, false, "Endereço");
  const previstas = b.assinaturas_previstas === undefined ? 1 : Number(b.assinaturas_previstas);
  if (!Number.isInteger(previstas) || previstas < 1 || previstas > 20) throw new HttpErr(400, "Assinaturas previstas: de 1 a 20");
  const disp = dispositivo(req, b.dispositivo);

  const r = await sql.begin(async (tx) => {
    const [p] = await tx`
      insert into protocolo.protocolo (tipo, destinatario, endereco, remetente, descricao, assinaturas_previstas, criado_ip, criado_dispositivo)
      values (${tipo}, ${destinatario}, ${endereco}, ${remetente}, ${descricao}, ${previstas}, ${ip}, ${tx.json(disp)})
      returning id, numero, token`;
    await tx`insert into protocolo.evento (protocolo_id, tipo, ip) values (${p.id}, 'criado', ${ip})`;
    return p;
  });
  return json({ numero: r.numero, token: r.token }, 201);
}

async function verProtocolo(req: Request, token: string) {
  await limitar(`ver:${ipDe(req)}`, 120, "1 minute");
  const [p] = await sql`
    select id, numero, tipo, destinatario, endereco, remetente, descricao, situacao, assinaturas_previstas, criado_em, concluido_em
    from protocolo.protocolo where token = ${token}`;
  if (!p) throw new HttpErr(404, "Protocolo não encontrado");
  const ass = await sql`select nome, assinado_em from protocolo.assinatura where protocolo_id = ${p.id} order by assinado_em`;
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
  const cpf = soDigitos(b.cpf);
  if (!cpfValido(cpf)) throw new HttpErr(400, "CPF inválido");
  let telefone: string | null = null;
  if (b.telefone) {
    telefone = soDigitos(b.telefone);
    if (telefone.length < 10 || telefone.length > 13) throw new HttpErr(400, "Telefone inválido (informe DDD + número)");
  }
  if (b.aceite !== true) throw new HttpErr(400, "É preciso aceitar o aviso de privacidade");
  if (!pngOk(b.assinatura_png)) throw new HttpErr(400, "Assinatura ausente ou inválida");
  const png: string = b.assinatura_png;
  const disp = dispositivo(req, b.dispositivo);
  const loc = localizacao(b.localizacao);
  const cpf_hash = await hashCpf(cpf);
  const cpf_cifrado = await cifrar(cpf);

  try {
    const r = await sql.begin(async (tx) => {
      const [p] = await tx`select id, numero, situacao from protocolo.protocolo where token = ${token} for update`;
      if (!p) throw new HttpErr(404, "Protocolo não encontrado");
      if (p.situacao !== "aberto") throw new HttpErr(409, "Este protocolo já foi encerrado");
      const [{ t }] = await tx`select date_trunc('milliseconds', now()) as t`;
      const assinado_em = new Date(t);
      const hash = await hashRegistro({ numero: p.numero, nome, cpf_hash, telefone, png, assinado_em, ip, dispositivo: disp, localizacao: loc });
      await tx`
        insert into protocolo.assinatura (protocolo_id, nome, cpf_cifrado, cpf_hash, cpf_mascarado, telefone, assinatura_png, assinado_em, ip, dispositivo, localizacao, consentimento, hash_registro)
        values (${p.id}, ${nome}, ${cpf_cifrado}, ${cpf_hash}, ${mascara(cpf)}, ${telefone}, ${png}, ${assinado_em}, ${ip}, ${tx.json(disp)}, ${loc ? tx.json(loc) : null}, true, ${hash})`;
      const [s] = await tx`
        select situacao, assinaturas_previstas, (select count(*) from protocolo.assinatura where protocolo_id = ${p.id})::int as qtd
        from protocolo.protocolo where id = ${p.id}`;
      return { numero: p.numero, situacao: s.situacao, previstas: s.assinaturas_previstas, qtd: s.qtd, assinado_em, hash };
    });
    return json({ ok: true, numero: r.numero, situacao: r.situacao, assinaturas: r.qtd, previstas: r.previstas, assinado_em: r.assinado_em, hash: r.hash }, 201);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpErr(409, "Este CPF já assinou este protocolo");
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
  const [pu] = await sql`select nome from protocolo.painel_usuario where user_id = ${u.id} and ativo`;
  if (!pu) throw new HttpErr(403, "Seu usuário não tem acesso ao painel do Protocolo");
  return { id: u.id as string, email: u.email as string, nome: (pu.nome ?? u.email) as string };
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
  const cpfh = q && cpfq.length === 11 ? await hashCpf(cpfq) : null;

  const rows = await sql`
    select p.id, p.numero, p.tipo, p.destinatario, p.remetente, p.descricao, p.situacao, p.assinaturas_previstas,
           p.criado_em, p.concluido_em,
           (select count(*) from protocolo.assinatura a where a.protocolo_id = p.id)::int as assinaturas,
           count(*) over()::int as total
    from protocolo.protocolo p
    where (${sit}::text is null or p.situacao = ${sit})
      and (${tipo}::text is null or p.tipo = ${tipo})
      and (${de}::text is null or p.criado_em >= (${de}::date)::timestamp at time zone 'America/Bahia')
      and (${ate}::text is null or p.criado_em < ((${ate}::date + 1))::timestamp at time zone 'America/Bahia')
      and (${q}::text is null
           or p.numero ilike ${like}::text or p.destinatario ilike ${like}::text or p.remetente ilike ${like}::text or p.descricao ilike ${like}::text
           or exists (select 1 from protocolo.assinatura a where a.protocolo_id = p.id
                      and (a.nome ilike ${like}::text or (${cpfh}::text is not null and a.cpf_hash = ${cpfh}::text))))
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
  return json({ ...pub, token: p.situacao === "aberto" ? token : undefined, criado_ip, criado_dispositivo, assinaturas, eventos: ev });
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

// ---------- roteador ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/(functions\/v1\/)?protocolo-api/, "").replace(/\/+$/, "") || "/";
    const seg = path.split("/").filter(Boolean);
    const m = req.method;

    if (path === "/" && m === "GET") return json({ servico: "csi-protocolo", ok: true });

    if (seg[0] === "protocolos") {
      if (seg.length === 1 && m === "POST") return await criarProtocolo(req);
      if (seg.length === 2 && seg[1] === "situacao" && m === "POST") return await situacaoLote(req);
      if (seg.length >= 2 && !TOKEN_RE.test(seg[1])) throw new HttpErr(404, "Protocolo não encontrado");
      if (seg.length === 2 && m === "GET") return await verProtocolo(req, seg[1]);
      if (seg.length === 3 && seg[2] === "assinaturas" && m === "POST") return await assinar(req, seg[1]);
    }

    if (seg[0] === "painel") {
      const user = await usuarioPainel(req);
      if (seg.length === 2 && seg[1] === "eu" && m === "GET") return json({ email: user.email, nome: user.nome });
      if (seg.length === 2 && seg[1] === "protocolos" && m === "GET") return await listarPainel(url);
      if (seg[1] === "protocolos" && seg.length >= 3) {
        if (!UUID_RE.test(seg[2])) throw new HttpErr(404, "Protocolo não encontrado");
        if (seg.length === 3 && m === "GET") return await detalhePainel(seg[2], user);
        if (seg.length === 4 && seg[3] === "cancelar" && m === "POST") return await cancelar(req, seg[2], user);
      }
    }
    throw new HttpErr(404, "Rota não encontrada");
  } catch (e) {
    if (e instanceof HttpErr) return json({ erro: e.message }, e.status);
    console.error("erro interno:", e);
    return json({ erro: "Erro interno. Tente novamente." }, 500);
  }
});
