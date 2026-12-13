// Novo protocolo: os campos vêm do modelo escolhido (Correspondência, Material, Aviso…), na mesma ordem da folha impressa.
(function () {
  const { el, chamar, dispositivo } = window.CSIUtil;
  const $ = (id) => document.getElementById(id);
  const PADRAO_CSI = "CSI";
  const MAX_ITENS = 30;

  let modelos = [], atual = null; // atual = { id, nome, config }
  let linhasItens = [];           // [{ descricao, serie, complemento, qtd }] (elementos <input>)

  function campo(rotulo, entrada, opc) {
    return el("div", { class: "campo" }, el("label", { for: entrada.id }, rotulo, opc ? el("span", { class: "opc" }, " (opcional)") : null), entrada);
  }
  const texto = (id, max) => el("input", { type: "text", id, maxlength: max, autocomplete: "off" });

  function erro(msg) {
    const c = $("erro");
    c.textContent = msg || ""; c.hidden = !msg;
    if (msg) c.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // Sugere "CSI" do lado que é a clínica, sem sobrescrever o que a pessoa digitou.
  let sugerido = { remetente: "", destinatario: "" };
  function sugerir() {
    if (!$("remetente")) return;
    const tipo = document.querySelector("input[name=tipo]:checked").value;
    const alvo = tipo === "entrega" ? "remetente" : "destinatario";
    const outro = tipo === "entrega" ? "destinatario" : "remetente";
    if ($(outro).value === PADRAO_CSI && sugerido[outro] === PADRAO_CSI) $(outro).value = "";
    sugerido[outro] = "";
    if (!$(alvo).value.trim()) { $(alvo).value = PADRAO_CSI; sugerido[alvo] = PADRAO_CSI; }
  }

  let seqItem = 0; // só para dar ids únicos aos campos (ligam rótulo e campo)
  function linhaItem(cfg, n) {
    const ci = cfg.itens, uid = ++seqItem;
    const f = { descricao: texto(`item-${uid}-descricao`, 300) };
    const extras = [];
    for (const [k, max] of [["serie", 100], ["complemento", 200], ["qtd", 20]]) {
      if (!ci[k]) continue;
      f[k] = texto(`item-${uid}-${k}`, max);
      if (k === "qtd") { f[k].inputMode = "numeric"; f[k].maxLength = 6; }
      extras.push(campo(ci[k], f[k]));
    }
    const caixa = el("div", { class: "item-linha" },
      el("div", { class: "item-cab" }, el("strong", {}, "Item " + String(n + 1).padStart(2, "0")),
        n === 0 ? null : el("button", { type: "button", class: "botao sec pequeno", onclick: () => { caixa.remove(); linhasItens = linhasItens.filter((x) => x !== f); renumerar(); } }, "Remover")),
      campo(ci.descricao, f.descricao), extras.length ? el("div", { class: "linha " + (extras.length > 1 ? "tres" : "duas") }, extras) : null);
    linhasItens.push(f);
    return caixa;
  }
  function renumerar() {
    document.querySelectorAll("#lista-itens .item-linha .item-cab strong").forEach((s, i) => { s.textContent = "Item " + String(i + 1).padStart(2, "0"); });
  }

  function montarCampos() {
    const cfg = atual.config;
    linhasItens = []; sugerido = { remetente: "", destinatario: "" };
    const partes = [];
    if (cfg.assunto.mostrar) {
      const a = texto("assunto", 200); a.value = cfg.assunto.padrao || "";
      partes.push(campo(cfg.assunto.rotulo, a, true));
    }
    const lado = (c, idEmpresa, idResp) => el("fieldset", { class: "quadro-form" }, el("legend", {}, c.rotulo),
      campo(c.empresa, texto(idEmpresa, 200)), c.responsavel ? campo(c.responsavel, texto(idResp, 200), true) : null);
    partes.push(el("div", { class: "linha duas" }, lado(cfg.remetente, "remetente", "rem-resp"), lado(cfg.destinatario, "destinatario", "dest-resp")));
    if (cfg.endereco) {
      partes.push(el("fieldset", { class: "quadro-form" }, el("legend", {}, "Endereço de entrega"),
        el("div", { class: "linha duas" }, campo("Rua", texto("rua", 200)), campo("Número (ou s/n)", texto("numero-endereco", 30))),
        campo("Complemento / Bairro / Cidade", texto("complemento-endereco", 200), true)));
    }
    if (cfg.itens.mostrar) {
      const lista = el("div", { id: "lista-itens" });
      lista.append(linhaItem(cfg, 0));
      const mais = el("button", { type: "button", class: "botao sec pequeno", onclick: () => {
        if (linhasItens.length >= MAX_ITENS) return erro(`No máximo ${MAX_ITENS} itens.`);
        lista.append(linhaItem(cfg, linhasItens.length));
        linhasItens[linhasItens.length - 1].descricao.focus();
      } }, "+ Adicionar item");
      partes.push(el("fieldset", { class: "quadro-form" }, el("legend", {}, cfg.itens.titulo), lista, mais));
    }
    if (cfg.observacoes.mostrar) {
      const t = el("textarea", { id: "observacoes", maxlength: 1000 });
      partes.push(campo(cfg.observacoes.rotulo, t, !cfg.endereco));
    }
    $("campos").replaceChildren(...partes);
    $("previstas").value = cfg.assinaturas;
    sugerir();
  }

  // Escolher o modelo carrega as perguntas; sem escolha, só o seletor aparece.
  function escolher(m) {
    atual = m;
    erro("");
    $("resto").hidden = !m;
    $("ajuda-modelo").textContent = m && m.descricao ? m.descricao : "Ao escolher o modelo, os campos são carregados.";
    if (m) montarCampos(); else $("campos").replaceChildren();
  }

  function montarModelos() {
    $("modelo").append(...modelos.map((m) => el("option", { value: m.id }, m.nome)));
    $("modelo").addEventListener("change", () => escolher(modelos.find((m) => m.id === $("modelo").value) || null));
  }

  // Logado no Histórico: dá para já atribuir o protocolo a quem vai colher as assinaturas.
  async function carregarResponsaveis() {
    const t = await window.CSISessao.tokenValido();
    if (!t) return;
    try {
      const r = await chamar("GET", "/painel/responsaveis", undefined, t);
      if (!r.itens.length) return;
      $("resp-lista").replaceChildren(...r.itens.map((u) => el("div", { class: "marcar" },
        el("input", { type: "checkbox", id: "resp-" + u.id, value: u.id }),
        el("label", { for: "resp-" + u.id }, u.nome, el("span", { class: "opc" }, "  (" + u.usuario + ")")))));
      $("bloco-resp").hidden = false;
    } catch (_) { /* sem login válido: o campo simplesmente não aparece */ }
  }

  async function iniciar() {
    carregarResponsaveis();
    try {
      const r = await chamar("GET", "/modelos");
      modelos = r.itens || [];
    } catch (e) {
      $("carregando").textContent = e.message; $("carregando").className = "caixa-erro";
      return;
    }
    // Sem nenhum modelo ativo, usa o modelo padrão (igual ao PDF "Protocolo em branco").
    if (!modelos.length) modelos = [{ id: "", nome: "Protocolo", descricao: "", config: window.CSIModelo.PADRAO }];
    $("carregando").hidden = true; $("form").hidden = false;
    if (modelos.length === 1 && !modelos[0].id) { // só o modelo padrão embutido: não há o que escolher
      $("bloco-modelos").hidden = true;
      escolher(modelos[0]);
    } else montarModelos();
  }

  document.querySelectorAll("input[name=tipo]").forEach((r) => r.addEventListener("change", sugerir));

  $("form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    erro("");
    if (!atual) return erro("Selecione o modelo.");
    const cfg = atual.config;
    const v = (id) => ($(id) ? $(id).value.trim() : "");
    const dados = {
      assunto: v("assunto"), remetente: v("remetente"), remetente_responsavel: v("rem-resp"),
      destinatario: v("destinatario"), destinatario_responsavel: v("dest-resp"), observacoes: v("observacoes"),
      rua: v("rua"), numero: v("numero-endereco"), complemento_endereco: v("complemento-endereco"),
      itens: linhasItens.map((f) => Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value.trim()]))),
    };
    const corpo = {
      tipo: document.querySelector("input[name=tipo]:checked").value,
      modelo_id: atual.id || undefined, dados,
      assinaturas_previstas: Number($("previstas").value || 1),
      site: $("site").value, dispositivo: dispositivo(),
    };
    if (!dados.remetente) return erro(`Preencha: ${cfg.remetente.empresa} (${cfg.remetente.rotulo}).`);
    if (!dados.destinatario) return erro(`Preencha: ${cfg.destinatario.empresa} (${cfg.destinatario.rotulo}).`);
    if (cfg.endereco && (!dados.rua || !dados.numero)) return erro("Preencha a rua e o número (ou s/n) da entrega.");
    if (cfg.endereco && !dados.observacoes) return erro("Preencha a discriminação da correspondência.");
    if (cfg.itens.mostrar) {
      const preenchidos = dados.itens.filter((i) => Object.values(i).some(Boolean));
      if (!preenchidos.length) return erro(`Informe pelo menos um item (${cfg.itens.descricao}).`);
      if (preenchidos.some((i) => !i.descricao)) return erro(`Preencha o campo "${cfg.itens.descricao}" de cada item.`);
    }
    if (!Number.isInteger(corpo.assinaturas_previstas) || corpo.assinaturas_previstas < 1 || corpo.assinaturas_previstas > 20)
      return erro("A quantidade de assinaturas deve ser de 1 a 20.");

    const b = $("enviar");
    b.disabled = true; b.textContent = "Criando…";
    try {
      const resp = [...document.querySelectorAll("#resp-lista input:checked")].map((i) => i.value);
      let tk;
      if (resp.length) { corpo.responsaveis = resp; tk = await window.CSISessao.tokenValido(); }
      const r = await chamar("POST", "/protocolos", corpo, tk);
      const resumo = dados.itens.map((i) => i.descricao).filter(Boolean).join(", ") || dados.assunto || dados.observacoes || "";
      window.CSIMeus.salvar(r.token, { tipo: corpo.tipo, remetente: dados.remetente, destinatario: dados.destinatario, descricao: resumo,
        assinaturas_previstas: corpo.assinaturas_previstas, numero: r.numero, assinaturas: 0, situacao: "aberto", criado_em: new Date().toISOString() });
      try { sessionStorage.setItem("csi_novo", r.token); } catch (_) { /* sem aviso de "novo" */ }
      location.href = "p.html#" + r.token;
    } catch (e) {
      erro(e.message);
      b.disabled = false; b.textContent = "Criar protocolo";
    }
  });

  iniciar();
})();
