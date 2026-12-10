(function () {
  const { el, dataHora, fmtTelefone, chamar } = window.CSIUtil;
  const $ = (id) => document.getElementById(id);

  const ROTULO_TIPO = { entrega: "A CSI entrega", recebimento: "A CSI recebe" };
  const ROTULO_SIT = { aberto: "Aguardando assinatura", assinado: "Assinado", cancelado: "Cancelado" };
  const ROTULO_EVENTO = {
    criado: "Protocolo criado", assinado: "Assinatura registrada", concluido: "Protocolo concluído",
    cancelado: "Protocolo cancelado", consulta_painel: "Consultado no painel", responsaveis: "Responsáveis definidos",
  };

  // ---------- sessão (Supabase Auth, mesmo login dos Indicadores; ver js/sessao.js) ----------
  const S = window.CSISessao;
  const lerSessao = S.ler, sairLocal = S.sair, tokenValido = S.tokenValido, semDominio = S.semDominio;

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
  let admin = false; // administrador: monta modelos e apaga protocolos
  function tela(qual) {
    for (const id of ["tela-login", "tela-lista", "tela-detalhe", "tela-modelos", "tela-usuarios"]) $(id).hidden = id !== qual;
    const abas = qual === "tela-lista" || qual === "tela-modelos" || qual === "tela-usuarios";
    $("abas").hidden = !abas || !admin;
    $("aba-modelos").hidden = !admin; $("aba-usuarios").hidden = !admin;
    for (const [id, ativa] of [["aba-protocolos", qual === "tela-lista"], ["aba-modelos", qual === "tela-modelos"], ["aba-usuarios", qual === "tela-usuarios"]]) {
      if (ativa) $(id).setAttribute("aria-current", "page"); else $(id).removeAttribute("aria-current");
    }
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
    const b = $("entrar"); b.disabled = true; b.textContent = "Entrando…";
    try {
      await S.entrar(usuario, senha);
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
    if (!r.itens.length) { $("corpo").replaceChildren(); $("lista-msg").textContent = "Nenhum protocolo encontrado."; return; }
    $("lista-msg").hidden = true; $("tabela").hidden = false; $("paginacao").hidden = false;
    $("corpo").replaceChildren(...r.itens.map((p) => {
      const tr = el("tr", { tabindex: 0, role: "link", "aria-label": "Abrir protocolo " + p.numero },
        el("td", { class: "num" }, p.numero),
        el("td", {}, dataHora(p.criado_em)),
        el("td", {}, p.modelo_nome || "—"),
        el("td", {}, ROTULO_TIPO[p.tipo] || p.tipo),
        el("td", {}, `${p.remetente} → ${p.destinatario}`,
          p.responsaveis && p.responsaveis.length ? el("small", { class: "ajuda sub-resp" }, "Responsável: " + p.responsaveis.join(", ")) : null),
        el("td", {}, `${p.assinaturas}/${p.assinaturas_previstas}`),
        el("td", {}, el("span", { class: "selo " + p.situacao }, ROTULO_SIT[p.situacao] || p.situacao)),
        el("td", { class: "acoes" }, admin ? el("button", { type: "button", class: "botao perigo pequeno", "aria-label": "Apagar protocolo " + p.numero,
          onclick: (e) => { e.stopPropagation(); apagarProtocolo(p, carregarLista); } }, "Apagar") : null));
      const abrir = () => { location.hash = "#/" + p.id; };
      tr.addEventListener("click", abrir);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === tr) abrir(); });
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
        a.cpf ? linhaDado("CPF (registro antigo)", a.cpf) : null,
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

  function camposDoModelo(p) {
    const d = p.dados, cfg = window.CSIModelo.normalizar(p.formulario), ci = cfg.itens;
    const itens = (d.itens || []).map((i) => [i.descricao, ...["serie", "complemento", "qtd"].filter((k) => i[k]).map((k) => `${ci[k]}: ${i[k]}`)].join(" · "));
    return [
      cfg.endereco ? linhaDado("Endereço de entrega", [d.rua, d.numero, d.complemento_endereco].filter(Boolean).join(", "), true) : null,
      d.assunto ? linhaDado(cfg.assunto.rotulo, d.assunto, true) : null,
      d.remetente_responsavel ? linhaDado(cfg.remetente.responsavel, d.remetente_responsavel) : null,
      d.destinatario_responsavel ? linhaDado(cfg.destinatario.responsavel, d.destinatario_responsavel) : null,
      itens.length ? el("div", { class: "largo" }, el("dt", {}, ci.titulo), el("dd", {}, el("ul", { class: "itens-resumo" }, itens.map((t) => el("li", {}, t))))) : null,
      d.observacoes ? el("div", { class: "largo" }, el("dt", {}, cfg.observacoes.rotulo), el("dd", { class: "quebra" }, d.observacoes)) : null,
    ];
  }

  // Apagar de verdade (só administrador): some do histórico, junto com assinaturas e eventos. Fica só o rastro em protocolo.exclusao.
  async function apagarProtocolo(p, depois) {
    const n = p.assinaturas && p.assinaturas.length !== undefined ? p.assinaturas.length : p.assinaturas;
    if (!window.confirm(`Apagar o protocolo ${p.numero}?\n\nIsso remove o protocolo${n ? ` e ${n} assinatura(s)` : ""} do histórico e NÃO pode ser desfeito.`)) return;
    const motivo = window.prompt("Motivo (opcional):") ;
    if (motivo === null) return;
    try { await api("POST", `/painel/protocolos/${p.id}/apagar`, { motivo: motivo.trim() || undefined }); }
    catch (e) { window.alert(e.message); return; }
    window.CSIFolha.limpar($("folha"));
    depois();
  }

  // Quem fica responsável por colher as assinaturas: o protocolo aparece em "Meus protocolos" deles, em qualquer aparelho.
  function blocoResponsaveis(p) {
    const aberto = p.situacao === "aberto";
    const atuais = new Set((p.responsaveis || []).map((r) => r.id));
    const secao = el("section", { class: "cartao nao-imprimir" }, el("h2", {}, "Responsáveis pelas assinaturas"));
    if (!aberto) {
      secao.append(el("p", { class: "ajuda" }, (p.responsaveis || []).map((r) => r.nome).join(", ") || "Nenhum responsável atribuído."));
      return secao;
    }
    secao.append(el("p", { class: "ajuda" }, "Quem for marcado vê este protocolo em “Meus protocolos” ao entrar com o próprio login, de qualquer aparelho, e usa o link/QR Code dele para colher as assinaturas."));
    const lista = el("div", {}, el("p", { class: "vazio" }, "Carregando usuários…"));
    const erro = el("div", { class: "caixa-erro", role: "alert", hidden: true });
    const salvar = el("button", { type: "button", class: "botao", hidden: true }, "Salvar responsáveis");
    secao.append(lista, erro, salvar);
    api("GET", "/painel/responsaveis").then((r) => {
      lista.replaceChildren(...r.itens.map((u) => {
        const id = "resp-" + u.id;
        const c = el("input", { type: "checkbox", id, value: u.id });
        c.checked = atuais.has(u.id);
        return el("div", { class: "marcar" }, c, el("label", { for: id }, u.nome, el("span", { class: "opc" }, "  (" + u.usuario + ")")));
      }));
      salvar.hidden = false;
    }).catch((e) => { lista.replaceChildren(el("div", { class: "caixa-erro" }, e.message)); });
    salvar.addEventListener("click", async () => {
      erro.hidden = true; salvar.disabled = true; salvar.textContent = "Salvando…";
      const ids = [...lista.querySelectorAll("input:checked")].map((i) => i.value);
      try { await api("POST", `/painel/protocolos/${p.id}/responsaveis`, { user_ids: ids }); abrirDetalhe(p.id); }
      catch (e) { erro.textContent = e.message; erro.hidden = false; salvar.disabled = false; salvar.textContent = "Salvar responsáveis"; }
    });
    return secao;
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

    if (admin) acoes.append(el("button", { type: "button", class: "botao perigo", onclick: () => apagarProtocolo(p, () => { location.hash = ""; }) }, "Apagar protocolo"));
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
          p.modelo_nome ? linhaDado("Modelo", p.modelo_nome) : null,
          ...(p.dados ? camposDoModelo(p) : [linhaDado("Descrição", p.descricao, true)]),
          linhaDado("Assinaturas", `${p.assinaturas.length} de ${p.assinaturas_previstas}`),
          p.concluido_em ? linhaDado(p.situacao === "cancelado" ? "Cancelado em" : "Concluído em", dataHora(p.concluido_em)) : null,
          linhaDado("Criado a partir do IP", p.criado_ip)),
        acoes),
      blocoResponsaveis(p),
      p.assinaturas.length
        ? el("section", { class: "nao-imprimir" }, p.assinaturas.map((a, i) => cartaoAssinatura(a, i + 1)))
        : el("section", { class: "cartao vazio nao-imprimir" }, "Nenhuma assinatura registrada."),
      el("section", { class: "cartao nao-imprimir" },
        el("h2", {}, "Histórico"),
        el("ul", { class: "linha-tempo" }, p.eventos.map((e) => {
          const extra = e.detalhe && (e.detalhe.responsaveis ? ` — ${e.detalhe.responsaveis.join(", ") || "nenhum"} (por ${e.detalhe.usuario})` : e.detalhe.motivo ? ` — ${e.detalhe.motivo}` : e.detalhe.usuario ? ` — ${e.detalhe.usuario}` : e.detalhe.n ? ` (${e.detalhe.n} de ${e.detalhe.de})` : "");
          return el("li", {}, (ROTULO_EVENTO[e.tipo] || e.tipo) + (extra || ""), " ", el("small", {}, dataHora(e.criado_em)));
        }))));
  }

  $("voltar").addEventListener("click", (e) => { e.preventDefault(); location.hash = ""; });

  // ---------- modelos (administrador) ----------
  const MODELO_NOVO = () => ({ id: null, nome: "", descricao: "", ativo: true, ordem: 0, config: window.CSIModelo.normalizar({}) });

  async function abrirModelos() {
    tela("tela-modelos");
    $("editor-modelo").hidden = true; $("bloco-lista-modelos").hidden = false;
    const caixa = $("lista-modelos");
    caixa.replaceChildren(el("p", { class: "vazio" }, "Carregando…"));
    let r;
    try { r = await api("GET", "/painel/modelos"); }
    catch (e) { caixa.replaceChildren(el("div", { class: "caixa-erro" }, e.message)); return; }
    if (!r.itens.length) { caixa.replaceChildren(el("p", { class: "vazio" }, "Nenhum modelo ainda. Crie o primeiro em “Novo modelo”.")); return; }
    caixa.replaceChildren(...r.itens.map((m) => el("div", { class: "item-meu" },
      el("p", { class: "linha-item" }, m.nome, " ", el("span", { class: "selo " + (m.ativo ? "assinado" : "cancelado") }, m.ativo ? "Ativo" : "Desativado")),
      m.descricao ? el("p", { class: "ajuda" }, m.descricao) : null,
      el("p", { class: "ajuda" }, `${m.usos} protocolo(s) criado(s) com este modelo`),
      el("div", { class: "botoes" },
        el("button", { type: "button", class: "botao sec pequeno", onclick: () => editarModelo(m) }, "Editar"),
        el("button", { type: "button", class: "botao sec pequeno", onclick: () => editarModelo({ ...m, id: null, nome: m.nome + " (cópia)" }) }, "Duplicar"),
        el("button", { type: "button", class: "botao perigo pequeno", onclick: async () => {
          if (!window.confirm(`Apagar o modelo “${m.nome}”?\n\nOs protocolos já criados continuam como estão.`)) return;
          try { await api("POST", `/painel/modelos/${m.id}/apagar`); abrirModelos(); } catch (e) { window.alert(e.message); }
        } }, "Apagar")))));
  }

  // Campo do editor: rótulo + entrada. `ajuda` explica o que acontece quando fica vazio.
  function cmp(rotulo, entrada, ajuda) {
    return el("div", { class: "campo" }, el("label", { for: entrada.id }, rotulo), entrada, ajuda ? el("p", { class: "ajuda" }, ajuda) : null);
  }
  const caixa = (id, marcado, rotulo) => el("div", { class: "marcar" }, el("input", { type: "checkbox", id, checked: marcado }), el("label", { for: id }, rotulo));
  const entrada = (id, valor, max) => { const i = el("input", { type: "text", id, maxlength: max }); i.value = valor || ""; return i; };

  function editarModelo(m) {
    const c = window.CSIModelo.normalizar(m.config), ed = $("editor-modelo");
    $("bloco-lista-modelos").hidden = true; ed.hidden = false;
    const f = (id) => ed.querySelector("#" + id);
    const num = (id, v, min, max) => { const i = el("input", { type: "number", id, min, max, inputmode: "numeric" }); i.value = v; return i; };
    const tx = el("textarea", { id: "m-decl", maxlength: 1500 }); tx.value = c.declaracao;

    const previa = el("div", { class: "folha previa", "aria-hidden": "true" });
    const lerConfig = () => {
      const v = (id) => f(id).value, ck = (id) => f(id).checked, n = (id, d) => (Number.isInteger(Number(v(id))) && v(id) !== "" ? Number(v(id)) : d);
      return window.CSIModelo.normalizar({
        titulo: v("m-titulo"), endereco: ck("m-endereco"),
        assunto: { mostrar: ck("m-ass-mostrar"), rotulo: v("m-ass-rotulo"), padrao: v("m-ass-padrao") },
        remetente: { rotulo: v("m-rem-rotulo"), empresa: v("m-rem-empresa"), responsavel: v("m-rem-resp") },
        destinatario: { rotulo: v("m-dest-rotulo"), empresa: v("m-dest-empresa"), responsavel: v("m-dest-resp") },
        itens: { mostrar: ck("m-it-mostrar"), titulo: v("m-it-titulo"), linhas: n("m-it-linhas", 5), descricao: v("m-it-descricao"), serie: v("m-it-serie"), complemento: v("m-it-complemento"), qtd: v("m-it-qtd") },
        observacoes: { mostrar: ck("m-obs-mostrar"), rotulo: v("m-obs-rotulo") },
        declaracao: v("m-decl"),
        entregue: { mostrar: ck("m-ent-mostrar"), rotulo: v("m-ent-rotulo") },
        recebido: { rotulo: v("m-rec-rotulo") },
        assinaturas: n("m-assinaturas", 1),
      });
    };
    let t = null;
    const atualizarPrevia = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const cfg = lerConfig();
        window.CSIFolha.montar(previa, {
          numero: "2026-000000", tipo: "entrega", remetente: "CSI", destinatario: "Nome do destinatário", situacao: "aberto",
          assinaturas_previstas: cfg.assinaturas, formulario: cfg, descricao: "Exemplo",
          dados: { assunto: cfg.assunto.padrao || "Exemplo de assunto", remetente_responsavel: "", destinatario_responsavel: "", observacoes: "",
            itens: [{ descricao: "Exemplo de item", serie: "ABC123", complemento: "—", qtd: "1" }] },
        }, []);
      }, 120);
    };

    const erro = el("div", { class: "caixa-erro", role: "alert", hidden: true });
    const form = el("form", { class: "cartao", novalidate: true, autocomplete: "off" },
      el("h1", {}, m.id ? "Editar modelo" : "Novo modelo"),
      el("div", { class: "linha duas" },
        cmp("Nome do modelo", entrada("m-nome", m.nome, 80)),
        cmp("Descrição curta (aparece ao escolher o modelo)", entrada("m-desc", m.descricao, 300))),
      el("div", { class: "linha duas" }, caixa("m-ativo", m.ativo, "Modelo ativo (aparece em “Novo protocolo”)"),
        cmp("Ordem na lista", num("m-ordem", m.ordem || 0, 0, 999))),
      el("h2", {}, "Folha"),
      cmp("Título impresso", entrada("m-titulo", c.titulo, 60), "Ex.: Protocolo, Protocolo de material, Aviso."),
      el("fieldset", { class: "quadro-form" }, el("legend", {}, "Assunto"),
        caixa("m-ass-mostrar", c.assunto.mostrar, "Pedir o assunto"),
        el("div", { class: "linha duas" }, cmp("Rótulo", entrada("m-ass-rotulo", c.assunto.rotulo, 40)), cmp("Texto já preenchido (opcional)", entrada("m-ass-padrao", c.assunto.padrao, 200)))),
      el("div", { class: "linha duas" },
        el("fieldset", { class: "quadro-form" }, el("legend", {}, "Quadro de quem envia"),
          cmp("Título do quadro", entrada("m-rem-rotulo", c.remetente.rotulo, 40)), cmp("Rótulo do 1º campo", entrada("m-rem-empresa", c.remetente.empresa, 50)),
          cmp("Rótulo do 2º campo", entrada("m-rem-resp", c.remetente.responsavel, 50), "Deixe vazio para não pedir.")),
        el("fieldset", { class: "quadro-form" }, el("legend", {}, "Quadro de quem recebe"),
          cmp("Título do quadro", entrada("m-dest-rotulo", c.destinatario.rotulo, 40)), cmp("Rótulo do 1º campo", entrada("m-dest-empresa", c.destinatario.empresa, 50)),
          cmp("Rótulo do 2º campo", entrada("m-dest-resp", c.destinatario.responsavel, 50), "Deixe vazio para não pedir. Se ficar sem preencher, sai o nome de quem assinar."))),
      el("fieldset", { class: "quadro-form" }, el("legend", {}, "Tabela de itens"),
        caixa("m-endereco", c.endereco, "Pedir endereço de entrega (rua e número) e discriminação obrigatória"),
        caixa("m-it-mostrar", c.itens.mostrar, "Pedir itens"),
        el("div", { class: "linha duas" }, cmp("Título da tabela", entrada("m-it-titulo", c.itens.titulo, 40)), cmp("Linhas impressas (mínimo)", num("m-it-linhas", c.itens.linhas, 1, 20))),
        el("p", { class: "ajuda" }, "Título de cada coluna. Deixe vazio para esconder a coluna."),
        el("div", { class: "linha duas" }, cmp("Coluna 1 (sempre aparece)", entrada("m-it-descricao", c.itens.descricao, 40)), cmp("Coluna 2", entrada("m-it-serie", c.itens.serie, 40))),
        el("div", { class: "linha duas" }, cmp("Coluna 3", entrada("m-it-complemento", c.itens.complemento, 40)), cmp("Coluna 4", entrada("m-it-qtd", c.itens.qtd, 20)))),
      el("fieldset", { class: "quadro-form" }, el("legend", {}, "Observações"),
        caixa("m-obs-mostrar", c.observacoes.mostrar, "Pedir observações"), cmp("Rótulo", entrada("m-obs-rotulo", c.observacoes.rotulo, 40))),
      cmp("Declaração / termo de ciência", tx, "Aparece na folha e na tela de assinatura. Use **duas estrelas** para negrito. Deixe vazio para não mostrar."),
      el("div", { class: "linha duas" },
        el("fieldset", { class: "quadro-form" }, el("legend", {}, "Bloco de quem entrega"),
          caixa("m-ent-mostrar", c.entregue.mostrar, "Mostrar (para assinar à mão)"), cmp("Rótulo", entrada("m-ent-rotulo", c.entregue.rotulo, 40))),
        el("fieldset", { class: "quadro-form" }, el("legend", {}, "Bloco de quem assina no celular"),
          cmp("Rótulo", entrada("m-rec-rotulo", c.recebido.rotulo, 40)), cmp("Assinaturas por padrão", num("m-assinaturas", c.assinaturas, 1, 20)))),
      erro,
      el("div", { class: "botoes" },
        el("button", { class: "botao", type: "submit", id: "m-salvar" }, "Salvar modelo"),
        el("button", { class: "botao sec", type: "button", onclick: () => abrirModelos() }, "Cancelar")));
    form.addEventListener("input", atualizarPrevia);
    form.addEventListener("change", atualizarPrevia);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      erro.hidden = true;
      const corpo = { nome: f("m-nome").value.trim(), descricao: f("m-desc").value.trim() || undefined, ativo: f("m-ativo").checked,
        ordem: Number.isInteger(Number(f("m-ordem").value)) ? Number(f("m-ordem").value) : 0, config: lerConfig() };
      if (corpo.nome.length < 2) { erro.textContent = "Dê um nome ao modelo."; erro.hidden = false; return; }
      const b = f("m-salvar"); b.disabled = true; b.textContent = "Salvando…";
      try { await api("POST", m.id ? `/painel/modelos/${m.id}` : "/painel/modelos", corpo); abrirModelos(); }
      catch (e) { erro.textContent = e.message; erro.hidden = false; b.disabled = false; b.textContent = "Salvar modelo"; }
    });
    ed.replaceChildren(form, el("section", { class: "cartao" }, el("h2", {}, "Prévia da folha"),
      el("p", { class: "ajuda" }, "Assim sairá impresso (com dados de exemplo). Atualiza enquanto você edita."), el("div", { class: "previa-caixa" }, previa)));
    atualizarPrevia();
    window.scrollTo({ top: 0 });
  }
  $("novo-modelo").addEventListener("click", () => editarModelo(MODELO_NOVO()));

  // ---------- usuários do painel (administrador) ----------
  async function abrirUsuarios() {
    tela("tela-usuarios");
    const caixa = $("lista-usuarios");
    caixa.replaceChildren(el("p", { class: "vazio" }, "Carregando…"));
    let r;
    try { r = await api("GET", "/painel/usuarios"); }
    catch (e) { caixa.replaceChildren(el("div", { class: "caixa-erro" }, e.message)); return; }
    const alterar = async (u, corpo, msg) => {
      if (msg && !window.confirm(msg)) return;
      try { await api("POST", "/painel/usuarios/" + u.id, corpo); abrirUsuarios(); } catch (e) { window.alert(e.message); }
    };
    caixa.replaceChildren(...r.itens.map((u) => el("div", { class: "item-meu" },
      el("p", { class: "linha-item" }, u.nome || u.usuario, " ",
        el("span", { class: "selo " + (u.ativo ? "assinado" : "cancelado") }, u.ativo ? "Ativo" : "Desativado"), " ",
        u.admin ? el("span", { class: "selo aberto" }, "Administrador") : null),
      el("p", { class: "ajuda" }, "Usuário: " + u.usuario),
      el("div", { class: "botoes" },
        el("button", { type: "button", class: "botao sec pequeno", onclick: () => alterar(u, { ativo: !u.ativo }, u.ativo ? `Desativar ${u.usuario}? Ele deixa de entrar no Histórico.` : null) }, u.ativo ? "Desativar" : "Reativar"),
        el("button", { type: "button", class: "botao sec pequeno", onclick: () => alterar(u, { admin: !u.admin }, u.admin ? `Tirar o acesso de administrador de ${u.usuario}?` : `Tornar ${u.usuario} administrador? Ele poderá montar modelos, apagar protocolos e cadastrar usuários.`) }, u.admin ? "Tirar admin" : "Tornar admin"),
        el("button", { type: "button", class: "botao sec pequeno", onclick: () => {
          const s = window.prompt(`Nova senha para ${u.usuario} (mínimo 8 caracteres).\nAtenção: o login é o mesmo dos Indicadores, a senha muda lá também.`);
          if (s) alterar(u, { senha: s });
        } }, "Nova senha")))));
  }

  $("form-usuario").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const c = $("erro-usuario"); c.hidden = true;
    const corpo = { usuario: $("u-usuario").value.trim(), nome: $("u-nome").value.trim() || undefined, senha: $("u-senha").value || undefined, admin: $("u-admin").checked };
    const b = $("u-salvar"); b.disabled = true; b.textContent = "Salvando…";
    try {
      await api("POST", "/painel/usuarios", corpo);
      ev.target.reset();
      abrirUsuarios();
    } catch (e) { c.textContent = e.message; c.hidden = false; }
    finally { b.disabled = false; b.textContent = "Cadastrar usuário"; }
  });

  // ---------- roteamento ----------
  function rotear() {
    const m = location.hash.match(/^#\/([0-9a-f-]{36})$/);
    if (m) { abrirDetalhe(m[1]); return; }
    if (location.hash === "#/modelos" && admin) { window.CSIFolha.limpar($("folha")); abrirModelos(); return; }
    if (location.hash === "#/usuarios" && admin) { window.CSIFolha.limpar($("folha")); abrirUsuarios(); return; }
    tela("tela-lista");
    window.CSIFolha.limpar($("folha"));
    $("tabela").classList.toggle("com-acoes", admin);
    carregarLista();
  }
  window.addEventListener("hashchange", () => { if (lerSessao()) rotear(); });

  async function iniciar() {
    if (!(await tokenValido())) return irLogin("");
    try {
      const eu = await api("GET", "/painel/eu");
      $("usuario").textContent = semDominio(eu.nome);
      admin = eu.admin === true;
    } catch (e) {
      if (e.status === 403) { sairLocal(); irLogin(e.message); }
      else if (e.status !== 401 && e.message !== "sem sessão") irLogin(e.message);
      return;
    }
    rotear();
  }

  iniciar();
})();
