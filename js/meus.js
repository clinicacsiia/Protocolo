(function () {
  const { el, dataHora, chamar } = window.CSIUtil;
  const M = window.CSIMeus;
  const $ = (id) => document.getElementById(id);

  const ROTULO_TIPO = { entrega: "A CSI entrega", recebimento: "A CSI recebe" };
  const ROTULO_SIT = { aberto: "Aguardando assinatura", assinado: "Assinado", cancelado: "Cancelado", indisponivel: "Indisponível" };
  const S = window.CSISessao;
  const link = (token) => new URL("p.html#" + token, location.href).href;

  let sincronizando = false;

  function aviso(msg) { const c = $("aviso"); c.textContent = msg || ""; c.hidden = !msg; }

  function cartao(x, atribuido) {
    const aberto = x.situacao === "aberto";
    const barra = el("div", { class: "progresso", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": x.assinaturas_previstas, "aria-valuenow": x.assinaturas });
    const i = el("i"); i.style.width = Math.min(100, Math.round((x.assinaturas / x.assinaturas_previstas) * 100)) + "%"; barra.append(i);
    const botoes = el("div", { class: "botoes" },
      // Protocolo encerrado não tem mais link de assinatura: o atribuído abre no Histórico.
      el("a", { class: "botao" + (aberto ? "" : " sec") + " pequeno", href: x.token ? "p.html#" + x.token : "painel.html#/" + x.id }, aberto ? "Abrir / assinar" : "Ver"),
      aberto ? el("button", { type: "button", class: "botao sec pequeno", onclick: async (ev) => {
        try { await navigator.clipboard.writeText(link(x.token)); ev.target.textContent = "Link copiado"; }
        catch (_) { window.prompt("Copie o link:", link(x.token)); }
      } }, "Copiar link") : null,
      atribuido ? null : el("button", { type: "button", class: "botao perigo pequeno", onclick: () => {
        const txt = aberto
          ? "Tirar este protocolo da lista? Ele continua aguardando assinatura no livro da CSI."
          : "Apagar esta cópia do celular?";
        if (window.confirm(txt)) { M.remover(x.token); desenhar(); }
      } }, "Remover"));
    return el("article", { class: "item-meu" },
      el("div", { class: "titulo-protocolo" },
        el("strong", { class: "numero-menor" }, "Nº " + (x.numero || "—")),
        el("span", { class: "selo " + x.situacao }, ROTULO_SIT[x.situacao] || x.situacao)),
      el("p", { class: "linha-item" }, `${ROTULO_TIPO[x.tipo] || x.tipo} · ${x.remetente} → ${x.destinatario}`),
      x.descricao ? el("p", { class: "ajuda" }, x.descricao) : null,
      el("p", { class: "ajuda" },
        `Criado em ${dataHora(x.criado_em)}` + (x.concluido_em ? ` · ${x.situacao === "cancelado" ? "cancelado" : "concluído"} em ${dataHora(x.concluido_em)}` : "")),
      el("p", { class: "ajuda" }, `Assinaturas: ${x.assinaturas} de ${x.assinaturas_previstas}`),
      barra,
      botoes);
  }

  function desenhar() {
    const lista = M.ler();
    const abertos = lista.filter((x) => x.situacao === "aberto").sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
    const encerrados = lista.filter((x) => x.situacao !== "aberto").sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)));
    $("n-abertos").textContent = abertos.length;
    $("n-encerrados").textContent = encerrados.length;
    $("abertos").replaceChildren(...(abertos.length
      ? abertos.map(cartao)
      : [el("div", { class: "vazio" },
          el("p", {}, "Nenhum protocolo aguardando assinatura."),
          el("a", { class: "botao", href: "novo.html" }, "Criar um protocolo"))]));
    $("bloco-encerrados").hidden = !encerrados.length;
    $("encerrados").replaceChildren(...encerrados.map(cartao));
  }

  // ---------- atribuídos a mim (servidor; exige login) ----------
  function formLogin(msg) {
    $("form-login-meus").hidden = false; $("sair-meus").hidden = true;
    $("atribuidos").replaceChildren(); $("n-atribuidos").textContent = "0";
    $("ajuda-atribuidos").hidden = false;
    const c = $("erro-login-meus"); c.textContent = msg || ""; c.hidden = !msg;
  }

  async function carregarAtribuidos() {
    const t = await S.tokenValido();
    if (!t) { formLogin(""); return; }
    try {
      const r = await chamar("GET", "/painel/meus", undefined, t);
      $("form-login-meus").hidden = true; $("sair-meus").hidden = false;
      $("n-atribuidos").textContent = r.itens.filter((x) => x.situacao === "aberto").length;
      $("ajuda-atribuidos").hidden = !!r.itens.length;
      $("ajuda-atribuidos").textContent = "Nenhum protocolo atribuído a você no momento.";
      $("atribuidos").replaceChildren(...r.itens.map((x) => cartao(x, true)));
    } catch (e) {
      if (e.status === 401 || e.status === 403) { S.sair(); formLogin(e.status === 403 ? e.message : "Sua sessão expirou. Entre novamente."); }
      else aviso(e.message);
    }
  }

  $("form-login-meus").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const c = $("erro-login-meus"); c.hidden = true;
    const u = $("meus-usuario").value.trim(), senha = $("meus-senha").value;
    if (!u || !senha) { c.textContent = "Informe usuário e senha."; c.hidden = false; return; }
    const b = $("meus-entrar"); b.disabled = true; b.textContent = "Entrando…";
    try { await S.entrar(u, senha); $("meus-senha").value = ""; await carregarAtribuidos(); }
    catch (e) { c.textContent = e.message; c.hidden = false; }
    finally { b.disabled = false; b.textContent = "Entrar"; }
  });
  $("sair-meus").addEventListener("click", () => { S.sair(); $("ajuda-atribuidos").textContent = "Entre com seu usuário para ver os protocolos que foram atribuídos a você, em qualquer aparelho."; formLogin(""); });

  async function sincronizar() {
    carregarAtribuidos();
    if (sincronizando) return;
    const tokens = M.ler().filter((x) => x.situacao === "aberto").map((x) => x.token);
    if (!tokens.length) { desenhar(); return; }
    sincronizando = true;
    $("atualizar").disabled = true;
    try {
      const r = await chamar("POST", "/protocolos/situacao", { tokens: tokens.slice(0, 50) });
      const achados = new Map(r.itens.map((i) => [i.token, i]));
      for (const t of tokens) {
        const i = achados.get(t);
        if (i) M.mesclar(t, { numero: i.numero, situacao: i.situacao, assinaturas: i.assinaturas, assinaturas_previstas: i.assinaturas_previstas, concluido_em: i.concluido_em });
        else M.mesclar(t, { situacao: "indisponivel" });
      }
      aviso("");
      $("atualizado").textContent = "Atualizado às " + new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Bahia" }) + " · esta lista fica guardada só neste celular.";
    } catch (e) {
      aviso(e.status === 0
        ? "Sem conexão. Mostrando o que está salvo neste celular; a situação pode estar desatualizada."
        : e.message);
    } finally {
      sincronizando = false;
      $("atualizar").disabled = false;
      desenhar();
    }
  }

  $("atualizar").addEventListener("click", sincronizar);
  $("limpar-encerrados").addEventListener("click", () => {
    if (window.confirm("Apagar do celular as cópias dos protocolos já assinados ou cancelados?")) { M.removerEncerrados(); desenhar(); }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sincronizar(); });
  window.addEventListener("online", sincronizar);
  window.addEventListener("storage", desenhar);

  desenhar();
  sincronizar();
  setInterval(() => { if (!document.hidden) sincronizar(); }, 30000);
})();
