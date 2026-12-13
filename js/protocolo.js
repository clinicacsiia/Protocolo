(function () {
  const { el, dataHora, mascaraTelefone, dispositivo, chamar } = window.CSIUtil;
  const $ = (id) => document.getElementById(id);

  // O token vai no fragmento (#): ele não é enviado ao servidor do site nem vaza no "referer".
  const token = (location.hash.match(/^#([0-9a-f]{36})$/) || [])[1];
  const link = location.origin + location.pathname + "#" + token;
  let proto = null, pad = null, enviando = false;

  // Imagens das assinaturas: o servidor só as entrega quando se pede (?imagens=1), na hora de imprimir,
  // para a lista não ficar pesada. Assim a folha sai com a assinatura de todos, em qualquer aparelho.
  // A cópia guardada nesta sessão (sessionStorage) só serve de reserva se a busca falhar (sem internet).
  const CHAVE_FIRMAS = "csi_firmas_" + token;
  let imagens = null; // [{ nome, assinado_em, assinatura_png }] vindas do servidor
  function lerFirmas() {
    try { return JSON.parse(sessionStorage.getItem(CHAVE_FIRMAS) || "[]"); } catch (_) { return []; }
  }
  function guardarFirma(f) {
    try { sessionStorage.setItem(CHAVE_FIRMAS, JSON.stringify([...lerFirmas(), f])); } catch (_) { /* sem a imagem na reserva */ }
  }
  function renderFolha() {
    const firmas = lerFirmas();
    const ass = proto.assinaturas.map((a) => {
      const doServidor = (imagens || []).find((x) => x.assinado_em === a.assinado_em && x.nome === a.nome);
      if (doServidor) return { ...a, assinatura_png: doServidor.assinatura_png };
      const f = firmas.find((x) => x.assinado_em === a.assinado_em) || firmas.find((x) => x.nome === a.nome);
      return f ? { ...a, assinatura_png: f.png, hash: f.hash } : a;
    });
    window.CSIFolha.montar($("folha"), proto, ass, { link });
  }

  // Busca as imagens, monta a folha e espera todas carregarem antes de abrir a impressão (no celular
  // imprimir antes das imagens decodificarem deixa o quadro da assinatura em branco).
  async function imprimir() {
    const b = $("imprimir");
    b.disabled = true;
    const texto = b.textContent; b.textContent = "Preparando…";
    try {
      try {
        const r = await chamar("GET", "/protocolos/" + token + "?imagens=1");
        proto = r;
        imagens = r.assinaturas.filter((a) => a.assinatura_png);
      } catch (_) { /* usa a reserva da sessão */ }
      renderFolha();
      const fotos = [...$("folha").querySelectorAll("img")];
      await Promise.all(fotos.map((i) => (i.decode ? i.decode().catch(() => {}) : Promise.resolve())));
      window.print();
    } finally {
      b.disabled = false; b.textContent = texto;
    }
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
    $("bloco-qr").hidden = !aberto && proto.situacao === "cancelado";
    if (!$("sucesso").hidden) { $("bloco-assinar").hidden = true; return; }
    $("bloco-assinar").hidden = !aberto;
    if (!aberto) fecharModal();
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
    const c = $("erro");
    c.textContent = msg || ""; c.hidden = !msg;
    if (msg) c.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function erroModal(msg) {
    const c = $("erro-modal");
    c.textContent = msg || ""; c.hidden = !msg;
  }

  function abrirModal() {
    $("modal-quem").textContent = $("nome").value.trim().replace(/\s+/g, " ") + " · " + $("telefone").value;
    erroModal("");
    $("modal-ass").hidden = false;
    document.body.classList.add("modal-aberto");
    pad.ajustar(); // o quadro só tem tamanho depois de aparecer
  }
  function fecharModal() {
    if ($("modal-ass").hidden) return;
    $("modal-ass").hidden = true;
    document.body.classList.remove("modal-aberto");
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
    pad.limpar(); erro(""); erroModal("");
  }

  function mostrarSucesso(r) {
    fecharModal();
    $("bloco-assinar").hidden = true;
    $("sucesso").hidden = false;
    const falta = r.previstas - r.assinaturas;
    $("sucesso-msg").textContent = r.situacao === "assinado"
      ? `Protocolo ${r.numero} concluído: todas as ${r.previstas} assinatura(s) foram registradas.`
      : `Protocolo ${r.numero}: ${r.assinaturas} de ${r.previstas} assinatura(s). Falta${falta > 1 ? "m" : ""} ${falta}.`;
    $("sucesso-hash").textContent = "Registro " + dataHora(r.assinado_em) + " · " + r.hash.slice(0, 16);
    const bt = $("sucesso-botoes");
    bt.replaceChildren();
    if (r.situacao === "aberto") {
      bt.append(el("button", { type: "button", class: "botao", onclick: () => {
        $("sucesso").hidden = true; $("bloco-assinar").hidden = false; limparFormulario();
        $("nome").focus();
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
      if (ok) erroModal("");
    });
    $("dica").hidden = false;
    $("limpar").addEventListener("click", () => { pad.limpar(); $("dica").hidden = false; });
    $("voltar").addEventListener("click", fecharModal);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !enviando) fecharModal(); });
    $("telefone").addEventListener("input", (e) => { e.target.value = mascaraTelefone(e.target.value); });

    // Passo 1: nome e telefone (os dois obrigatórios). Preenchidos, abre o pop-up para assinar.
    $("form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      erro("");
      const nome = $("nome").value.trim().replace(/\s+/g, " ");
      if (nome.length < 5 || !nome.includes(" ")) { $("nome").focus(); return erro("Informe o nome completo."); }
      const tel = $("telefone").value.replace(/\D/g, "");
      if (tel.length < 10 || tel.length > 13) { $("telefone").focus(); return erro("Informe o telefone com DDD."); }
      if (!$("aceite").checked) return erro("Marque a declaração para poder assinar.");
      abrirModal();
    });

    // Passo 2: desenhar a assinatura e enviar.
    $("enviar").addEventListener("click", async () => {
      if (enviando) return;
      erroModal("");
      const nome = $("nome").value.trim().replace(/\s+/g, " ");
      const tel = $("telefone").value.replace(/\D/g, "");
      if (!pad.valido()) return erroModal("Desenhe a sua assinatura no quadro.");

      enviando = true;
      const b = $("enviar");
      b.disabled = true; b.textContent = "Assinando…";
      try {
        const localizacao = $("geo").checked ? await posicao() : null;
        const png = pad.png();
        const r = await chamar("POST", "/protocolos/" + token + "/assinaturas", {
          nome, telefone: tel,
          assinatura_png: png, aceite: true, dispositivo: dispositivo(),
          localizacao: localizacao || undefined, site: $("site").value,
        });
        guardarFirma({ nome, assinado_em: r.assinado_em, png, hash: r.hash });
        mostrarSucesso(r);
        carregar(false);
      } catch (e) {
        erroModal(e.message);
        if (e.status === 409) carregar(false);
      } finally {
        enviando = false; b.disabled = false; b.textContent = "Assinar";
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
    $("imprimir").addEventListener("click", imprimir);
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
