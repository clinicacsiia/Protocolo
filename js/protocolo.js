(function () {
  const { el, dataHora, mascaraTelefone, dispositivo, chamar } = window.CSIUtil;
  const $ = (id) => document.getElementById(id);

  // O token vai no fragmento (#): ele não é enviado ao servidor do site nem vaza no "referer".
  const token = (location.hash.match(/^#([0-9a-f]{36})$/) || [])[1];
  const link = location.origin + location.pathname + "#" + token;
  let proto = null, pad = null, enviando = false;
  let etapa = 1; // 1 = dados de quem assina · 2 = tela da assinatura

  // A imagem da assinatura não sai do servidor por este link (só pelo painel, com login).
  // Por isso a folha impressa aqui mostra a assinatura de quem assinou NESTE aparelho, nesta sessão.
  const CHAVE_FIRMAS = "csi_firmas_" + token;
  function lerFirmas() {
    try { return JSON.parse(sessionStorage.getItem(CHAVE_FIRMAS) || "[]"); } catch (_) { return []; }
  }
  function guardarFirma(f) {
    try { sessionStorage.setItem(CHAVE_FIRMAS, JSON.stringify([...lerFirmas(), f])); } catch (_) { /* sem a imagem na impressão */ }
  }
  function renderFolha() {
    const firmas = lerFirmas();
    const ass = proto.assinaturas.map((a) => {
      const f = firmas.find((x) => x.assinado_em === a.assinado_em) || firmas.find((x) => x.nome === a.nome);
      return f ? { ...a, assinatura_png: f.png, hash: f.hash } : a;
    });
    window.CSIFolha.montar($("folha"), proto, ass, { link });
  }

  function mostrarFalha(msg) {
    $("carregando").hidden = true; $("conteudo").hidden = true; $("falha").hidden = false;
    if (msg) $("falha-msg").textContent = msg;
  }

  const ROTULO_TIPO = { entrega: "A CSI entrega", recebimento: "A CSI recebe" };
  const ROTULO_SIT = { aberto: "Aguardando assinatura", assinado: "Assinado", cancelado: "Cancelado" };

  // Campos preenchidos conforme o modelo (protocolos novos) ou descrição simples (protocolos antigos).
  function linhasConteudo(p) {
    const d = p.dados;
    if (!d) return [
      p.endereco ? el("div", { class: "largo" }, el("dt", {}, "Endereço"), el("dd", {}, p.endereco)) : null,
      el("div", { class: "largo" }, el("dt", {}, "Descrição"), el("dd", {}, p.descricao))];
    const cfg = window.CSIModelo.normalizar(p.formulario);
    const ci = cfg.itens;
    const lista = (d.itens || []).map((i) => el("li", {}, [i.descricao, ...["serie", "complemento", "qtd"].filter((k) => i[k]).map((k) => ` · ${ci[k]}: ${i[k]}`)].join("")));
    return [
      d.assunto ? el("div", { class: "largo" }, el("dt", {}, cfg.assunto.rotulo), el("dd", {}, d.assunto)) : null,
      d.remetente_responsavel ? el("div", {}, el("dt", {}, cfg.remetente.responsavel), el("dd", {}, d.remetente_responsavel)) : null,
      d.destinatario_responsavel ? el("div", {}, el("dt", {}, cfg.destinatario.responsavel), el("dd", {}, d.destinatario_responsavel)) : null,
      lista.length ? el("div", { class: "largo" }, el("dt", {}, ci.titulo), el("dd", {}, el("ul", { class: "itens-resumo" }, lista))) : null,
      d.observacoes ? el("div", { class: "largo" }, el("dt", {}, cfg.observacoes.rotulo), el("dd", { class: "quebra" }, d.observacoes)) : null];
  }

  function renderDeclaracao() {
    const cfg = window.CSIModelo.normalizar(proto.formulario);
    const c = $("declaracao");
    c.hidden = !cfg.declaracao;
    c.replaceChildren(...window.CSIModelo.pedacos(cfg.declaracao).map((x) => (x.b ? el("b", {}, x.t) : document.createTextNode(x.t))));
  }

  function renderResumo() {
    const p = proto;
    const n = p.assinaturas.length, tot = p.assinaturas_previstas;
    const barra = el("div", { class: "progresso", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": tot, "aria-valuenow": n });
    const i = el("i"); i.style.width = Math.min(100, Math.round((n / tot) * 100)) + "%"; barra.append(i);
    const lista = el("ul", { class: "lista-ass" },
      p.assinaturas.map((a) => el("li", {}, el("span", {}, a.nome), el("small", {}, dataHora(a.assinado_em)))));
    $("resumo").replaceChildren(
      el("div", { class: "titulo-protocolo" },
        el("span", { class: "numero" }, "Nº " + p.numero),
        el("span", { class: "selo " + p.situacao }, ROTULO_SIT[p.situacao] || p.situacao)),
      el("dl", { class: "dados" },
        el("div", {}, el("dt", {}, "Tipo"), el("dd", {}, ROTULO_TIPO[p.tipo] || p.tipo)),
        el("div", {}, el("dt", {}, "Criado em"), el("dd", {}, dataHora(p.criado_em))),
        el("div", {}, el("dt", {}, "De (remetente)"), el("dd", {}, p.remetente)),
        el("div", {}, el("dt", {}, "Para (destinatário)"), el("dd", {}, p.destinatario)),
        p.modelo_nome ? el("div", {}, el("dt", {}, "Modelo"), el("dd", {}, p.modelo_nome)) : null,
        linhasConteudo(p),
        p.concluido_em ? el("div", {}, el("dt", {}, p.situacao === "cancelado" ? "Cancelado em" : "Concluído em"), el("dd", {}, dataHora(p.concluido_em))) : null),
      el("h3", {}, `Assinaturas: ${n} de ${tot}`),
      barra,
      n ? lista : el("p", { class: "ajuda" }, "Nenhuma assinatura ainda."));
    document.title = `Protocolo ${p.numero} — CSI Protocolo`;
    renderDeclaracao();
    renderFolha();
  }

  function renderQr() {
    const q = qrcode(0, "M");
    q.addData(link);
    q.make();
    $("qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); // SVG gerado pela biblioteca a partir do próprio link
  }

  function atualizarBlocos() {
    const aberto = proto.situacao === "aberto";
    if (!aberto && etapa === 2) etapa = 1; // encerrado enquanto a pessoa assinava
    const noSucesso = !$("sucesso").hidden;
    const naAssinatura = aberto && etapa === 2 && !noSucesso;
    // Na tela da assinatura só aparece o quadro de assinar; o resto da página fica de lado.
    $("resumo").hidden = naAssinatura;
    $("bloco-qr").hidden = naAssinatura || (!aberto && proto.situacao === "cancelado");
    $("aviso-novo").hidden = naAssinatura || $("aviso-novo").hidden;
    $("bloco-assinar").hidden = !aberto || noSucesso || naAssinatura;
    $("tela-assinatura").hidden = !naAssinatura;
    if (naAssinatura && pad) pad.ajustar();
  }

  function irParaEtapa(n) {
    etapa = n;
    atualizarBlocos();
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (n === 1) $("nome").focus({ preventScroll: true });
  }

  // Mantém a cópia local (lista "Meus protocolos") em dia e mostra o botão certo.
  function sincronizarLista() {
    const M = window.CSIMeus;
    if (M.obter(token)) M.mesclar(token, proto);
    const salvo = !!M.obter(token);
    $("acompanhar").hidden = salvo;
    $("ver-meus").hidden = !salvo;
  }

  async function carregar(primeira) {
    try {
      proto = await chamar("GET", "/protocolos/" + token);
    } catch (e) {
      if (primeira) mostrarFalha(e.status === 404 ? "Confira se o link ou o QR Code está completo." : e.message);
      return;
    }
    $("carregando").hidden = true; $("falha").hidden = true; $("conteudo").hidden = false;
    renderResumo();
    atualizarBlocos();
    sincronizarLista();
    if (primeira) {
      renderQr();
      let novo = null;
      try { novo = sessionStorage.getItem("csi_novo"); sessionStorage.removeItem("csi_novo"); } catch (_) { /* ignora */ }
      if (novo === token) $("aviso-novo").hidden = false;
    }
  }

  // ---------- assinatura ----------
  function erro(msg) {
    const c = $(etapa === 2 ? "erro-ass" : "erro");
    c.textContent = msg || ""; c.hidden = !msg;
    if (msg) c.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function posicao() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
        () => resolve(null),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
    });
  }

  function limparFormulario() {
    $("nome").value = ""; $("telefone").value = "";
    $("aceite").checked = false; $("geo").checked = false;
    pad.limpar(); $("dica").hidden = false; erro("");
  }

  function mostrarSucesso(r) {
    etapa = 1;
    $("sucesso").hidden = false;
    atualizarBlocos();
    const falta = r.previstas - r.assinaturas;
    $("sucesso-msg").textContent = r.situacao === "assinado"
      ? `Protocolo ${r.numero} concluído: todas as ${r.previstas} assinatura(s) foram registradas.`
      : `Protocolo ${r.numero}: ${r.assinaturas} de ${r.previstas} assinatura(s). Falta${falta > 1 ? "m" : ""} ${falta}.`;
    $("sucesso-hash").textContent = "Registro " + dataHora(r.assinado_em) + " · " + r.hash.slice(0, 16);
    const bt = $("sucesso-botoes");
    bt.replaceChildren();
    if (r.situacao === "aberto") {
      bt.append(el("button", { type: "button", class: "botao", onclick: () => {
        $("sucesso").hidden = true; limparFormulario(); irParaEtapa(1);
      } }, "Adicionar outra assinatura"));
    }
    bt.append(
      el("a", { class: "botao sec", href: "meus.html" }, "Meus protocolos"),
      el("a", { class: "botao sec", href: "./" }, "Início"));
    $("sucesso").scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function iniciarForm() {
    pad = window.CSIAssinatura.criar($("canvas"), (ok) => {
      $("dica").hidden = ok || false;
      $("ass-status").textContent = ok ? "Assinatura desenhada" : "Ainda sem assinatura";
      if (ok) $("erro-ass").hidden = true;
    });
    $("dica").hidden = false;
    $("limpar").addEventListener("click", () => { pad.limpar(); $("dica").hidden = false; });
    $("telefone").addEventListener("input", (e) => { e.target.value = mascaraTelefone(e.target.value); });

    // Tela 1: confere os dados e segue para a tela da assinatura.
    $("form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      erro("");
      const nome = $("nome").value.trim().replace(/\s+/g, " ");
      if (nome.length < 5 || !nome.includes(" ")) return erro("Informe o nome completo.");
      const tel = $("telefone").value.replace(/\D/g, "");
      if (tel && (tel.length < 10 || tel.length > 13)) return erro("Telefone inválido. Informe DDD + número ou deixe em branco.");
      if (!$("aceite").checked) return erro("Marque a declaração para poder assinar.");
      $("ass-quem").textContent = "Assinatura de " + nome + ".";
      // O botão "voltar" do celular volta para os dados, sem sair da página.
      try { history.pushState({ etapa: 2 }, "", location.href); } catch (_) { /* ignora */ }
      irParaEtapa(2);
    });
    window.addEventListener("popstate", () => { if (etapa === 2 && !enviando) irParaEtapa(1); });
    $("voltar").addEventListener("click", () => {
      if (enviando) return;
      if (history.state && history.state.etapa === 2) history.back(); else irParaEtapa(1);
    });

    // Tela 2: envia o registro com a assinatura desenhada.
    $("enviar").addEventListener("click", async () => {
      if (enviando) return;
      erro("");
      const nome = $("nome").value.trim().replace(/\s+/g, " ");
      const tel = $("telefone").value.replace(/\D/g, "");
      if (!pad.valido()) return erro("Desenhe a sua assinatura no quadro.");

      enviando = true;
      const b = $("enviar");
      b.disabled = true; $("voltar").disabled = true; b.textContent = "Assinando…";
      try {
        const localizacao = $("geo").checked ? await posicao() : null;
        const png = pad.png();
        const r = await chamar("POST", "/protocolos/" + token + "/assinaturas", {
          nome, telefone: tel || undefined,
          assinatura_png: png, aceite: true, dispositivo: dispositivo(),
          localizacao: localizacao || undefined, site: $("site").value,
        });
        guardarFirma({ nome, assinado_em: r.assinado_em, png, hash: r.hash });
        if (history.state && history.state.etapa === 2) { try { history.replaceState(null, "", location.href); } catch (_) { /* ignora */ } }
        mostrarSucesso(r);
        carregar(false);
      } catch (e) {
        erro(e.message);
        if (e.status === 409) carregar(false);
      } finally {
        enviando = false; b.disabled = false; $("voltar").disabled = false; b.textContent = "Assinar";
      }
    });
  }

  // ---------- botões do QR ----------
  function iniciarBotoes() {
    $("copiar").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(link); $("copiado").textContent = "Link copiado."; }
      catch (_) { window.prompt("Copie o link:", link); }
    });
    if (navigator.share) {
      $("compartilhar").hidden = false;
      $("compartilhar").addEventListener("click", () => {
        navigator.share({ title: "Protocolo " + proto.numero, text: "Protocolo CSI " + proto.numero, url: link }).catch(() => {});
      });
    }
    $("imprimir").addEventListener("click", () => window.print());
    $("acompanhar").addEventListener("click", () => {
      window.CSIMeus.salvar(token, proto);
      sincronizarLista();
    });
  }

  window.addEventListener("hashchange", () => location.reload());
  if (!token) { mostrarFalha("O endereço do protocolo está incompleto."); return; }
  iniciarForm();
  iniciarBotoes();
  carregar(true);
  // Se outra pessoa assinar pelo próprio celular (QR Code), esta tela atualiza sozinha.
  setInterval(() => { if (!document.hidden && proto && proto.situacao === "aberto" && !enviando) carregar(false); }, 10000);
})();
