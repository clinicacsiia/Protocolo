(function () {
  const { el, dataHora, fmtTelefone, chamar } = window.CSIUtil;
  const $ = (id) => document.getElementById(id);
  const CHAVE = "csi_protocolo_sessao";
  const SB = window.CSI.SUPABASE_URL, KEY = window.CSI.SUPABASE_PUBLISHABLE_KEY;

  const ROTULO_TIPO = { entrega: "A CSI entrega", recebimento: "A CSI recebe" };
  const ROTULO_SIT = { aberto: "Aguardando assinatura", assinado: "Assinado", cancelado: "Cancelado" };
  const ROTULO_EVENTO = {
    criado: "Protocolo criado", assinado: "Assinatura registrada", concluido: "Protocolo concluído",
    cancelado: "Protocolo cancelado", consulta_painel: "Consultado no painel",
  };

  // ---------- sessão (Supabase Auth, mesmo login dos Indicadores) ----------
  function lerSessao() { try { return JSON.parse(sessionStorage.getItem(CHAVE)); } catch (_) { return null; } }
  function gravarSessao(s) {
    const o = { access_token: s.access_token, refresh_token: s.refresh_token, expira: Date.now() + (s.expires_in - 30) * 1000 };
    sessionStorage.setItem(CHAVE, JSON.stringify(o));
    return o;
  }
  function sairLocal() { sessionStorage.removeItem(CHAVE); }

  // Mesma regra dos Indicadores: quem digita só o usuário (ex.: "ana") entra como "ana@csi.local".
  const DOMINIO_INTERNO = "csi.local";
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

  async function tokenValido() {
    let s = lerSessao();
    if (!s) return null;
    if (Date.now() < s.expira) return s.access_token;
    try { s = gravarSessao(await authFetch("refresh_token", { refresh_token: s.refresh_token })); return s.access_token; }
    catch (_) { sairLocal(); return null; }
  }

  async function api(metodo, caminho, corpo) {
    const t = await tokenValido();
    if (!t) { irLogin("Sua sessão expirou. Entre novamente."); throw new Error("sem sessão"); }
    try { return await chamar(metodo, caminho, corpo, t); }
    catch (e) {
      if (e.status === 401) { sairLocal(); irLogin("Sua sessão expirou. Entre novamente."); }
      throw e;
    }
  }

  // ---------- telas ----------
  function tela(qual) {
    for (const id of ["tela-login", "tela-lista", "tela-detalhe"]) $(id).hidden = id !== qual;
    const logado = qual !== "tela-login";
    $("sair").hidden = !logado;
    if (!logado) $("usuario").textContent = "";
  }
  function irLogin(msg) {
    tela("tela-login");
    const c = $("erro-login"); c.textContent = msg || ""; c.hidden = !msg;
  }

  $("form-login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const c = $("erro-login"); c.hidden = true;
    const usuario = $("usuario-login").value.trim(), senha = $("senha").value;
    if (!usuario || !senha) { c.textContent = "Informe usuário e senha."; c.hidden = false; return; }
    const email = usuarioParaEmail(usuario);
    const b = $("entrar"); b.disabled = true; b.textContent = "Entrando…";
    try {
      gravarSessao(await authFetch("password", { email, password: senha }));
      $("senha").value = "";
      await iniciar();
    } catch (e) {
      c.textContent = e.message; c.hidden = false;
    } finally { b.disabled = false; b.textContent = "Entrar"; }
  });
  $("sair").addEventListener("click", () => { sairLocal(); irLogin(""); });

  // ---------- lista ----------
  let pagina = 1, total = 0, timer = null;

  function filtros() {
    const p = new URLSearchParams();
    const v = (id) => $(id).value.trim();
    if (v("f-q")) p.set("q", v("f-q"));
    if (v("f-sit")) p.set("situacao", v("f-sit"));
    if (v("f-tipo")) p.set("tipo", v("f-tipo"));
    if (v("f-de")) p.set("de", v("f-de"));
    if (v("f-ate")) p.set("ate", v("f-ate"));
    p.set("pagina", String(pagina));
    return p.toString();
  }

  async function carregarLista() {
    $("lista-msg").hidden = false; $("lista-msg").textContent = "Carregando…";
    $("tabela").hidden = true; $("paginacao").hidden = true;
    let r;
    try { r = await api("GET", "/painel/protocolos?" + filtros()); }
    catch (e) { $("lista-msg").textContent = e.message; return; }
    total = r.total;
    if (!r.itens.length) { $("lista-msg").textContent = "Nenhum protocolo encontrado."; return; }
    $("lista-msg").hidden = true; $("tabela").hidden = false; $("paginacao").hidden = false;
    $("corpo").replaceChildren(...r.itens.map((p) => {
      const tr = el("tr", { tabindex: 0, role: "link", "aria-label": "Abrir protocolo " + p.numero },
        el("td", { class: "num" }, p.numero),
        el("td", {}, dataHora(p.criado_em)),
        el("td", {}, ROTULO_TIPO[p.tipo] || p.tipo),
        el("td", {}, `${p.remetente} → ${p.destinatario}`),
        el("td", {}, `${p.assinaturas}/${p.assinaturas_previstas}`),
        el("td", {}, el("span", { class: "selo " + p.situacao }, ROTULO_SIT[p.situacao] || p.situacao)));
      const abrir = () => { location.hash = "#/" + p.id; };
      tr.addEventListener("click", abrir);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") abrir(); });
      return tr;
    }));
    const ate = Math.min(pagina * 50, total);
    $("pag-info").textContent = `${(pagina - 1) * 50 + 1}–${ate} de ${total}`;
    $("ant").disabled = pagina <= 1; $("prox").disabled = ate >= total;
  }

  function refiltrar(atraso) {
    pagina = 1; clearTimeout(timer);
    timer = setTimeout(carregarLista, atraso);
  }
  $("form-filtros").addEventListener("submit", (e) => { e.preventDefault(); refiltrar(0); });
  $("f-q").addEventListener("input", () => refiltrar(350));
  for (const id of ["f-sit", "f-tipo", "f-de", "f-ate"]) $(id).addEventListener("change", () => refiltrar(0));
  $("ant").addEventListener("click", () => { pagina--; carregarLista(); });
  $("prox").addEventListener("click", () => { pagina++; carregarLista(); });

  // ---------- detalhe ----------
  function linhaDado(rotulo, valor, largo) {
    return el("div", { class: largo ? "largo" : "" }, el("dt", {}, rotulo), el("dd", {}, valor || "—"));
  }

  function cartaoAssinatura(a, n) {
    const ap = (a.dispositivo && a.dispositivo.aparelho) || {}, sv = (a.dispositivo && a.dispositivo.servidor) || {};
    const loc = a.localizacao;
    return el("div", { class: "cartao-ass" },
      el("h3", {}, `Assinatura ${n}`),
      el("img", { class: "firma", src: a.assinatura_png, alt: "Assinatura de " + a.nome }),
      el("dl", { class: "dados" },
        linhaDado("Nome", a.nome),
        linhaDado("CPF", a.cpf),
        linhaDado("Telefone", a.telefone ? fmtTelefone(a.telefone) : "não informado"),
        linhaDado("Data e hora (servidor)", dataHora(a.assinado_em)),
        linhaDado("Endereço IP", a.ip),
        linhaDado("Hora no aparelho", ap.hora_aparelho ? dataHora(ap.hora_aparelho) : null),
        linhaDado("Aparelho / navegador", sv.user_agent, true),
        linhaDado("Plataforma · tela · fuso · idioma",
          [ap.plataforma, ap.tela, ap.fuso, ap.idioma].filter(Boolean).join(" · ") || null, true),
        el("div", { class: "largo" }, el("dt", {}, "Localização"),
          el("dd", {}, loc
            ? [`${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}` + (loc.precisao_m ? ` (±${loc.precisao_m} m) ` : " "),
               el("a", { href: `https://www.google.com/maps?q=${loc.lat},${loc.lng}`, target: "_blank", rel: "noopener noreferrer", class: "nao-imprimir" }, "ver no mapa")]
            : "não autorizada")),
        el("div", { class: "largo" }, el("dt", {}, "Integridade do registro"),
          el("dd", {}, el("span", { class: "integro" + (a.integridade ? "" : " falha") },
            a.integridade ? "✓ Registro íntegro (não foi alterado)" : "⚠ O registro não confere com a impressão digital"),
            el("div", { class: "mono" }, a.hash_registro)))));
  }

  async function abrirDetalhe(id) {
    tela("tela-detalhe");
    $("detalhe").replaceChildren(el("div", { class: "cartao vazio" }, "Carregando…"));
    let p;
    try { p = await api("GET", "/painel/protocolos/" + id); }
    catch (e) { $("detalhe").replaceChildren(el("div", { class: "cartao caixa-erro" }, e.message)); return; }

    const acoes = el("div", { class: "botoes nao-imprimir" },
      el("button", { type: "button", class: "botao sec", onclick: () => window.print() }, "Imprimir comprovante"));
    if (p.situacao === "aberto") {
      if (p.token) acoes.append(el("a", { class: "botao sec", href: "p.html#" + p.token }, "Abrir link de assinatura"));
      acoes.append(el("button", { type: "button", class: "botao perigo", onclick: async () => {
        const motivo = window.prompt("Por que este protocolo será cancelado? (obrigatório)");
        if (!motivo || motivo.trim().length < 3) return;
        try { await api("POST", `/painel/protocolos/${id}/cancelar`, { motivo }); abrirDetalhe(id); }
        catch (e) { window.alert(e.message); }
      } }, "Cancelar protocolo"));
    }

    window.CSIFolha.montar($("folha"), p, p.assinaturas, { anexo: true });
    $("detalhe").replaceChildren(
      el("section", { class: "cartao nao-imprimir" },
        el("div", { class: "titulo-protocolo" },
          el("span", { class: "numero" }, "Nº " + p.numero),
          el("span", { class: "selo " + p.situacao }, ROTULO_SIT[p.situacao] || p.situacao)),
        el("dl", { class: "dados" },
          linhaDado("Tipo", ROTULO_TIPO[p.tipo] || p.tipo),
          linhaDado("Criado em", dataHora(p.criado_em)),
          linhaDado("De (remetente)", p.remetente),
          linhaDado("Para (destinatário)", p.destinatario),
          p.endereco ? linhaDado("Endereço", p.endereco, true) : null,
          linhaDado("Descrição", p.descricao, true),
          linhaDado("Assinaturas", `${p.assinaturas.length} de ${p.assinaturas_previstas}`),
          p.concluido_em ? linhaDado(p.situacao === "cancelado" ? "Cancelado em" : "Concluído em", dataHora(p.concluido_em)) : null,
          linhaDado("Criado a partir do IP", p.criado_ip)),
        acoes),
      p.assinaturas.length
        ? el("section", { class: "nao-imprimir" }, p.assinaturas.map((a, i) => cartaoAssinatura(a, i + 1)))
        : el("section", { class: "cartao vazio nao-imprimir" }, "Nenhuma assinatura registrada."),
      el("section", { class: "cartao nao-imprimir" },
        el("h2", {}, "Histórico"),
        el("ul", { class: "linha-tempo" }, p.eventos.map((e) => {
          const extra = e.detalhe && (e.detalhe.motivo ? ` — ${e.detalhe.motivo}` : e.detalhe.usuario ? ` — ${e.detalhe.usuario}` : e.detalhe.n ? ` (${e.detalhe.n} de ${e.detalhe.de})` : "");
          return el("li", {}, (ROTULO_EVENTO[e.tipo] || e.tipo) + (extra || ""), " ", el("small", {}, dataHora(e.criado_em)));
        }))));
  }

  $("voltar").addEventListener("click", (e) => { e.preventDefault(); location.hash = ""; });

  // ---------- roteamento ----------
  function rotear() {
    const m = location.hash.match(/^#\/([0-9a-f-]{36})$/);
    if (m) { abrirDetalhe(m[1]); return; }
    tela("tela-lista");
    window.CSIFolha.limpar($("folha"));
    carregarLista();
  }
  window.addEventListener("hashchange", () => { if (lerSessao()) rotear(); });

  async function iniciar() {
    if (!(await tokenValido())) return irLogin("");
    try {
      const eu = await api("GET", "/painel/eu");
      $("usuario").textContent = semDominio(eu.nome);
    } catch (e) {
      if (e.status === 403) { sairLocal(); irLogin(e.message); }
      else if (e.status !== 401 && e.message !== "sem sessão") irLogin(e.message);
      return;
    }
    rotear();
  }

  iniciar();
})();
