// Modelo de protocolo: define o que aparece no formulário e na folha impressa.
// A mesma normalização roda na API (supabase/functions/protocolo-api/index.ts); aqui serve para montar a tela.
(function () {
  const PADRAO = {
    titulo: "Protocolo",
  endereco: false,
    assunto: { mostrar: true, rotulo: "Assunto", padrao: "" },
    remetente: { rotulo: "Remetente", empresa: "Empresa / Setor", responsavel: "Responsável" },
    destinatario: { rotulo: "Destinatário", empresa: "Empresa / Unidade", responsavel: "Responsável pelo recebimento" },
    // Coluna sem título (texto vazio) = coluna escondida. "Descrição" sempre aparece quando há itens.
    itens: { mostrar: true, titulo: "Itens", linhas: 5, descricao: "Descrição", serie: "Nº de Série / Identificação", complemento: "Complemento", qtd: "Qtd." },
    observacoes: { mostrar: true, rotulo: "Observações" },
    // **negrito** é permitido na declaração.
    declaracao: "Declaro que recebi os itens acima discriminados, em **perfeitas condições de uso e conservação**.",
    entregue: { mostrar: true, rotulo: "Entregue por" },
    recebido: { rotulo: "Recebido por" },
    assinaturas: 1,
  };

  const txt = (v, max, padrao) => {
    if (typeof v !== "string") return padrao;
    const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
    return s.slice(0, max);
  };
  const bool = (v, padrao) => (typeof v === "boolean" ? v : padrao);
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

  function normalizar(c) {
    c = obj(c);
    const P = PADRAO;
    const a = obj(c.assunto), r = obj(c.remetente), d = obj(c.destinatario), i = obj(c.itens), o = obj(c.observacoes), e = obj(c.entregue), rc = obj(c.recebido);
    const linhas = Number.isInteger(i.linhas) ? Math.min(20, Math.max(1, i.linhas)) : P.itens.linhas;
    const ass = Number.isInteger(c.assinaturas) ? Math.min(20, Math.max(1, c.assinaturas)) : P.assinaturas;
    return {
      titulo: txt(c.titulo, 60, P.titulo) || P.titulo,
      endereco: bool(c.endereco, false),
      assunto: { mostrar: bool(a.mostrar, true), rotulo: txt(a.rotulo, 40, P.assunto.rotulo) || P.assunto.rotulo, padrao: txt(a.padrao, 200, "") },
      remetente: { rotulo: txt(r.rotulo, 40, P.remetente.rotulo) || P.remetente.rotulo, empresa: txt(r.empresa, 50, P.remetente.empresa) || P.remetente.empresa, responsavel: txt(r.responsavel, 50, P.remetente.responsavel) },
      destinatario: { rotulo: txt(d.rotulo, 40, P.destinatario.rotulo) || P.destinatario.rotulo, empresa: txt(d.empresa, 50, P.destinatario.empresa) || P.destinatario.empresa, responsavel: txt(d.responsavel, 50, P.destinatario.responsavel) },
      itens: {
        mostrar: bool(i.mostrar, true), titulo: txt(i.titulo, 40, P.itens.titulo) || P.itens.titulo, linhas,
        descricao: txt(i.descricao, 40, P.itens.descricao) || P.itens.descricao,
        serie: txt(i.serie, 40, P.itens.serie), complemento: txt(i.complemento, 40, P.itens.complemento), qtd: txt(i.qtd, 20, P.itens.qtd),
      },
      observacoes: { mostrar: bool(o.mostrar, true), rotulo: txt(o.rotulo, 40, P.observacoes.rotulo) || P.observacoes.rotulo },
      declaracao: txt(c.declaracao, 1500, P.declaracao),
      entregue: { mostrar: bool(e.mostrar, true), rotulo: txt(e.rotulo, 40, P.entregue.rotulo) || P.entregue.rotulo },
      recebido: { rotulo: txt(rc.rotulo, 40, P.recebido.rotulo) || P.recebido.rotulo },
      assinaturas: ass,
    };
  }

  // Declaração com **negrito** → lista de pedaços [{ t, b }], sem HTML.
  function pedacos(texto) {
    return String(texto || "").split("**").map((t, n) => ({ t, b: n % 2 === 1 })).filter((p) => p.t);
  }

  window.CSIModelo = { PADRAO: normalizar({}), normalizar, pedacos };
})();
