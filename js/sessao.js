// Login do Histórico (Supabase Auth, o mesmo dos Indicadores), compartilhado por Histórico, Meus protocolos e Novo protocolo.
// A sessão fica em sessionStorage: vale nesta aba e some ao fechar o navegador.
(function () {
  const CHAVE = "csi_protocolo_sessao";
  const SB = window.CSI.SUPABASE_URL, KEY = window.CSI.SUPABASE_PUBLISHABLE_KEY;
  const DOMINIO_INTERNO = "csi.local";

  function ler() { try { return JSON.parse(sessionStorage.getItem(CHAVE)); } catch (_) { return null; } }
  function gravar(s) {
    const o = { access_token: s.access_token, refresh_token: s.refresh_token, expira: Date.now() + (s.expires_in - 30) * 1000 };
    sessionStorage.setItem(CHAVE, JSON.stringify(o));
    return o;
  }
  function sair() { sessionStorage.removeItem(CHAVE); }

  // Quem digita só o usuário (ex.: "ana") entra como "ana@csi.local".
  function usuarioParaEmail(v) {
    const u = String(v || "").trim().toLowerCase();
    return u.includes("@") ? u : `${u}@${DOMINIO_INTERNO}`;
  }
  const semDominio = (e) => String(e || "").replace(/@csi\.local$/i, "");

  async function authFetch(rota, corpo) {
    let r;
    try {
      r = await fetch(SB + "/auth/v1/token?grant_type=" + rota, {
        method: "POST", headers: { "Content-Type": "application/json", apikey: KEY }, body: JSON.stringify(corpo),
      });
    } catch (_) {
      const e = new Error("Sem conexão. Verifique a internet e tente de novo.");
      e.status = 0; throw e;
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      let msg = "Não foi possível entrar agora. Tente de novo.";
      if (d.error_code === "user_banned" || /banned/i.test(d.msg || d.message || ""))
        msg = "Seu pedido de acesso ainda aguarda a aprovação de um administrador.";
      else if (r.status === 400 || r.status === 401) msg = "Usuário ou senha incorretos.";
      else if (r.status === 429) msg = "Muitas tentativas. Aguarde um pouco e tente de novo.";
      const e = new Error(msg);
      e.status = r.status; throw e;
    }
    return d;
  }

  async function entrar(usuario, senha) {
    gravar(await authFetch("password", { email: usuarioParaEmail(usuario), password: senha }));
  }

  // Token de acesso válido (renova com o refresh_token quando vence) ou null.
  async function tokenValido() {
    let s = ler();
    if (!s) return null;
    if (Date.now() < s.expira) return s.access_token;
    try { s = gravar(await authFetch("refresh_token", { refresh_token: s.refresh_token })); return s.access_token; }
    catch (_) { sair(); return null; }
  }

  window.CSISessao = { ler, sair, entrar, tokenValido, semDominio, logado: () => !!ler() };
})();
