// Folha de impressão do protocolo (A4), no modelo "Protocolo em branco CSI".
// Monta a folha com os dados do protocolo e, depois de assinado, com a assinatura de cada pessoa.
// Tudo entra por textContent/atributos (sem innerHTML), como no resto do site.
(function () {
  const { el, soData, dataHora, fmtTelefone } = window.CSIUtil;

  const POR_FOLHA = 8; // assinaturas por folha de continuação
  const ASSUNTO = { entrega: "Entrega de correspondência", recebimento: "Recebimento de correspondência" };

  // O que vai na folha. Protocolos novos trazem o modelo usado (`formulario`) e os campos preenchidos (`dados`);
  // os antigos só têm remetente, destinatário, endereço e uma descrição em texto.
  function visao(p) {
    const cfg = window.CSIModelo.normalizar(p.formulario);
    if (p.dados) {
      const d = p.dados;
      return { cfg, assunto: d.assunto || cfg.assunto.padrao || (p.formulario ? "" : ASSUNTO[p.tipo]) || "", respRem: d.remetente_responsavel || "", respDest: d.destinatario_responsavel || "",
        itens: Array.isArray(d.itens) ? d.itens : [], obs: d.observacoes || "" };
    }
    const itens = String(p.descricao || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((descricao) => ({ descricao }));
    return { cfg, assunto: ASSUNTO[p.tipo] || "", respRem: "", respDest: "", itens, obs: p.endereco ? "Endereço: " + p.endereco : "" };
  }

  // Campo com o rótulo em cima e a linha embaixo (quadros Remetente / Destinatário).
  function campo(rotulo, valor) {
    return el("div", { class: "fl-campo" }, el("div", { class: "fl-rot-campo" }, rotulo), el("div", { class: "fl-valor" }, valor || ""));
  }

  function quadro(titulo, ...campos) {
    return el("section", { class: "fl-quadro" }, el("h2", { class: "fl-faixa" }, titulo), el("div", { class: "fl-quadro-corpo" }, campos.filter(Boolean)));
  }

  function itens(v) {
    const ci = v.cfg.itens;
    const cols = [["serie", "fl-c-serie"], ["complemento", "fl-c-compl"], ["qtd", "fl-c-qtd"]].filter(([k]) => ci[k]);
    const n = Math.max(ci.linhas, v.itens.length);
    const corpo = [];
    for (let i = 0; i < n; i++) {
      const it = v.itens[i] || {};
      corpo.push(el("tr", {},
        el("td", { class: "fl-n" }, String(i + 1).padStart(2, "0")),
        el("td", { class: "fl-desc" }, it.descricao || ""),
        cols.map(([k]) => el("td", {}, it[k] || ""))));
    }
    return el("section", { class: "fl-itens" },
      el("h2", { class: "fl-faixa" }, ci.titulo),
      el("table", {},
        el("thead", {}, el("tr", {},
          el("th", { class: "fl-c-item" }, "Item"), el("th", { class: "fl-c-desc" }, ci.descricao),
          cols.map(([k, cl]) => el("th", { class: cl }, ci[k])))),
        el("tbody", {}, corpo)));
  }

  function observacoes(v) {
    return el("section", { class: "fl-obs" },
      el("h2", { class: "fl-faixa escura" }, v.cfg.observacoes.rotulo),
      el("div", { class: "fl-obs-corpo" },
        el("div", { class: "fl-linha-obs" }, v.obs),
        el("div", { class: "fl-linha-obs" })));
  }

  // Bloco "ENTREGUE POR" / "RECEBIDO POR". Sem `a`, sai em branco para preencher à mão.
  function blocoAssinatura(titulo, a) {
    let data = "Data: ____ / ____ / ______";
    if (a && a.assinado_em) data = "Data: " + soData(a.assinado_em).split("/").join(" / ");
    const meta = [];
    if (a && a.cpf) meta.push("CPF " + a.cpf);
    if (a && a.assinado_em) meta.push("Assinado em " + dataHora(a.assinado_em));
    const hash = a && (a.hash || a.hash_registro);
    if (hash) meta.push("Reg. " + hash.slice(0, 16));
    return el("section", { class: "fl-quadro fl-ass" },
      el("div", { class: "fl-quadro-corpo" },
        el("h2", { class: "fl-rot-ass" }, titulo),
        el("div", { class: "fl-valor fl-nome" }, a ? a.nome : ""),
        el("div", { class: "fl-cap" }, "Nome"),
        el("div", { class: "fl-valor fl-firma" }, a && a.assinatura_png ? el("img", { src: a.assinatura_png, alt: "Assinatura de " + a.nome }) : null),
        el("div", { class: "fl-cap" }, "Assinatura"),
        el("div", { class: "fl-data" }, data),
        meta.length ? el("div", { class: "fl-meta" }, meta.join(" · ")) : null));
  }

  function rodape(comVias) {
    return el("footer", { class: "fl-rodape" },
      el("span", {}, el("b", {}, "CSI"), " · Clínica de Saúde e Imagem"),
      !comVias ? null : el("span", { class: "fl-vias" },
        el("span", { class: "fl-via" }, el("i", { class: "fl-caixinha" }), "1ª via – Remetente"),
        el("span", { class: "fl-via" }, el("i", { class: "fl-caixinha" }), "2ª via – Destinatário")));
  }

  function cabecalho() {
    return [el("div", { class: "fl-logo" }, el("img", { src: "img/logo-csi.png", alt: "CSI — Clínica de Saúde e Imagem" })), el("div", { class: "fl-barra" })];
  }

  // QR Code do link de assinatura, no canto da primeira folha. SVG gerado pela biblioteca a partir do próprio link.
  function qrCanto(link) {
    if (!link || typeof window.qrcode !== "function") return null;
    const q = window.qrcode(0, "M");
    q.addData(link);
    q.make();
    const svg = el("div", { class: "fl-qr-img" });
    svg.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    return el("div", { class: "fl-qr" }, svg, el("div", { class: "fl-qr-leg" }, "Assinar pelo celular"));
  }

  function pagina(p, assinaturas, link) {
    const v = visao(p), cfg = v.cfg;
    const ass = assinaturas || [];
    const lugares = p.situacao === "cancelado" ? ass.length : Math.max(p.assinaturas_previstas || 1, ass.length, 1);
    const recebidos = [];
    for (let i = 0; i < Math.max(lugares, 1); i++) recebidos.push(blocoAssinatura(cfg.recebido.rotulo, ass[i]));
    const nomes = ass.map((a) => a.nome).join("; ");
    // A folha principal leva o primeiro bloco de assinatura (ao lado de "Entregue por", se houver); o resto segue em folhas de continuação.
    const naPrimeira = cfg.entregue.mostrar ? 1 : 2;
    const primeiros = recebidos.slice(0, naPrimeira), demais = recebidos.slice(naPrimeira);

    const folhas = [el("section", { class: "fl-pagina" },
      p.situacao === "cancelado" ? null : qrCanto(link),
      cabecalho(),
      el("h1", { class: "fl-titulo" }, cfg.titulo),
      p.situacao === "cancelado" ? el("div", { class: "fl-cancelado" }, "Protocolo cancelado") : null,
      el("div", { class: "fl-assunto" },
        cfg.assunto.mostrar ? [el("span", { class: "fl-rot" }, cfg.assunto.rotulo + ":"), el("span", { class: "fl-linha fl-cresce" }, v.assunto)] : el("span", { class: "fl-cresce" }),
        el("span", { class: "fl-rot" }, "Nº:"), el("span", { class: "fl-linha fl-num" }, p.numero)),
      el("div", { class: "fl-duas" },
        quadro(cfg.remetente.rotulo, campo(cfg.remetente.empresa, p.remetente), cfg.remetente.responsavel ? campo(cfg.remetente.responsavel, v.respRem) : null),
        quadro(cfg.destinatario.rotulo, campo(cfg.destinatario.empresa, p.destinatario),
          cfg.destinatario.responsavel ? campo(cfg.destinatario.responsavel, v.respDest || nomes) : null)),
      cfg.endereco ? quadro("Endereço de entrega",
        el("div", { class: "fl-duas" }, campo("Rua", p.dados && p.dados.rua), campo("Nº", p.dados && p.dados.numero)),
        campo("Complemento / Bairro / Cidade", p.dados && p.dados.complemento_endereco)) : null,
      cfg.itens.mostrar ? itens(v) : null,
      cfg.observacoes.mostrar ? observacoes(v) : null,
      cfg.declaracao ? el("p", { class: "fl-declaro" }, window.CSIModelo.pedacos(cfg.declaracao).map((x) => (x.b ? el("b", {}, x.t) : x.t))) : null,
      el("div", { class: "fl-duas fl-assinaturas" }, cfg.entregue.mostrar ? blocoAssinatura(cfg.entregue.rotulo, null) : null, primeiros),
      rodape(true))];
    for (let i = 0; i < demais.length; i += POR_FOLHA) {
      folhas.push(el("section", { class: "fl-pagina" },
        cabecalho(),
        el("h1", { class: "fl-titulo menor" }, cfg.titulo),
        el("p", { class: "fl-sub" }, `Nº ${p.numero} · assinaturas (continuação)`),
        el("div", { class: "fl-duas fl-assinaturas" }, demais.slice(i, i + POR_FOLHA)),
        rodape(true)));
    }
    return folhas;
  }

  // Segunda folha (só no painel): dados de rastreio de cada assinatura.
  function anexo(p, assinaturas) {
    const blocos = assinaturas.map((a, i) => {
      const ap = (a.dispositivo && a.dispositivo.aparelho) || {}, sv = (a.dispositivo && a.dispositivo.servidor) || {};
      const loc = a.localizacao;
      const linha = (r, v) => el("tr", {}, el("th", {}, r), el("td", {}, v || "—"));
      return el("section", { class: "fl-reg" },
        el("h2", { class: "fl-faixa" }, `Assinatura ${i + 1} de ${assinaturas.length}`),
        el("table", {}, el("tbody", {},
          linha("Nome", a.nome), a.cpf ? linha("CPF (registro antigo)", a.cpf) : null, linha("Telefone", a.telefone ? fmtTelefone(a.telefone) : "não informado"),
          linha("Data e hora (servidor)", dataHora(a.assinado_em)), linha("Endereço IP", a.ip),
          linha("Hora no aparelho", ap.hora_aparelho ? dataHora(ap.hora_aparelho) : null),
          linha("Aparelho / navegador", sv.user_agent),
          linha("Plataforma · tela · fuso · idioma", [ap.plataforma, ap.tela, ap.fuso, ap.idioma].filter(Boolean).join(" · ")),
          linha("Localização", loc ? `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}` + (loc.precisao_m ? ` (±${loc.precisao_m} m)` : "") : "não autorizada"),
          linha("Integridade do registro", a.integridade === undefined ? null : a.integridade ? "Registro íntegro (não foi alterado)" : "O registro não confere com a impressão digital"),
          linha("Impressão digital (SHA-256)", a.hash_registro || a.hash))));
    });
    return el("section", { class: "fl-pagina fl-anexo" },
      cabecalho(),
      el("h1", { class: "fl-titulo menor" }, "Registro eletrônico das assinaturas"),
      el("p", { class: "fl-sub" }, `Protocolo Nº ${p.numero}`),
      blocos,
      rodape(false));
  }

  // assinaturas: [{ nome, assinado_em, assinatura_png?, cpf?, hash?, ... }]. Com `anexo: true` inclui a folha de rastreio;
  // com `link` imprime o QR Code que abre a página de assinatura.
  function montar(destino, p, assinaturas, opcoes) {
    const ass = assinaturas || [];
    const partes = pagina(p, ass, opcoes && opcoes.link);
    if (opcoes && opcoes.anexo && ass.some((a) => a.hash_registro)) partes.push(anexo(p, ass));
    destino.replaceChildren(...partes);
  }

  window.CSIFolha = { montar, limpar: (destino) => destino.replaceChildren() };
})();
