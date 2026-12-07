// Lista "Meus protocolos" guardada SÓ neste celular (localStorage).
// Guarda o essencial para acompanhar: link (token), número, quem/para quem, descrição curta e andamento.
// Nunca guarda CPF nem a imagem da assinatura.
(function () {
  const CHAVE = "csi_meus_protocolos_v1";
  const MAX_ENCERRADOS = 100; // cópias de protocolos já assinados/cancelados que ficam no celular

  function ler() {
    try {
      const v = JSON.parse(localStorage.getItem(CHAVE));
      return Array.isArray(v) ? v.filter((x) => x && /^[0-9a-f]{36}$/.test(x.token)) : [];
    } catch (_) { return []; }
  }

  function gravar(lista) {
    const abertos = lista.filter((x) => x.situacao === "aberto");
    const encerrados = lista.filter((x) => x.situacao !== "aberto")
      .sort((a, b) => String(b.atualizado_em || "").localeCompare(String(a.atualizado_em || "")))
      .slice(0, MAX_ENCERRADOS);
    try { localStorage.setItem(CHAVE, JSON.stringify([...abertos, ...encerrados])); return true; }
    catch (_) { return false; } // armazenamento cheio ou bloqueado (aba anônima)
  }

  const agora = () => new Date().toISOString();
  const curto = (s, n) => (typeof s === "string" ? s.slice(0, n) : "");

  // Do que o servidor devolve (ou do formulário) para o que fica guardado.
  function resumo(p) {
    return {
      numero: curto(p.numero, 20),
      tipo: p.tipo === "recebimento" ? "recebimento" : "entrega",
      remetente: curto(p.remetente, 200),
      destinatario: curto(p.destinatario, 200),
      descricao: curto(p.descricao, 200),
      assinaturas_previstas: Number(p.assinaturas_previstas) || 1,
      assinaturas: Array.isArray(p.assinaturas) ? p.assinaturas.length : Number(p.assinaturas) || 0,
      situacao: ["aberto", "assinado", "cancelado", "indisponivel"].includes(p.situacao) ? p.situacao : "aberto",
      criado_em: p.criado_em || agora(),
      concluido_em: p.concluido_em || null,
    };
  }

  function obter(token) { return ler().find((x) => x.token === token) || null; }

  function salvar(token, dados) {
    const lista = ler().filter((x) => x.token !== token);
    lista.unshift({ token, ...resumo(dados), atualizado_em: agora() });
    return gravar(lista);
  }

  // Atualiza só se o protocolo já estiver na lista.
  function mesclar(token, dados) {
    const lista = ler();
    const i = lista.findIndex((x) => x.token === token);
    if (i < 0) return;
    lista[i] = { ...lista[i], ...resumo({ ...lista[i], ...dados }), token, atualizado_em: agora() };
    gravar(lista);
  }

  function remover(token) { gravar(ler().filter((x) => x.token !== token)); }
  function removerEncerrados() { gravar(ler().filter((x) => x.situacao === "aberto")); }
  function quantosAbertos() { return ler().filter((x) => x.situacao === "aberto").length; }

  window.CSIMeus = { ler, obter, salvar, mesclar, remover, removerEncerrados, quantosAbertos };
})();
