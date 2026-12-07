(function () {
  const { chamar, dispositivo } = window.CSIUtil;
  const $ = (id) => document.getElementById(id);
  const PADRAO = "CSI";

  // Sugere "CSI" do lado que é a clínica, sem sobrescrever o que a pessoa digitou.
  let sugerido = { remetente: "", destinatario: "" };
  function sugerir() {
    const tipo = document.querySelector("input[name=tipo]:checked").value;
    const alvo = tipo === "entrega" ? "remetente" : "destinatario";
    const outro = tipo === "entrega" ? "destinatario" : "remetente";
    if ($(outro).value === PADRAO && sugerido[outro] === PADRAO) $(outro).value = "";
    sugerido[outro] = "";
    if (!$(alvo).value.trim()) { $(alvo).value = PADRAO; sugerido[alvo] = PADRAO; }
  }
  document.querySelectorAll("input[name=tipo]").forEach((r) => r.addEventListener("change", sugerir));
  sugerir();

  // Atalho no topo com a quantidade de protocolos ainda aguardando assinatura neste celular.
  const abertos = window.CSIMeus.quantosAbertos();
  if (abertos) {
    const e = document.createElement("span"); e.className = "contador"; e.textContent = String(abertos);
    $("meus").append(e);
  }

  function erro(msg) {
    const c = $("erro");
    c.textContent = msg || "";
    c.hidden = !msg;
    if (msg) c.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  $("form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    erro("");
    const dados = {
      tipo: document.querySelector("input[name=tipo]:checked").value,
      remetente: $("remetente").value.trim(),
      destinatario: $("destinatario").value.trim(),
      endereco: $("endereco").value.trim(),
      descricao: $("descricao").value.trim(),
      assinaturas_previstas: Number($("previstas").value || 1),
      site: $("site").value,
      dispositivo: dispositivo(),
    };
    if (!dados.remetente) return erro("Preencha: de quem (remetente).");
    if (!dados.destinatario) return erro("Preencha: para quem (destinatário).");
    if (!dados.descricao) return erro("Descreva o que está sendo entregue.");
    if (!Number.isInteger(dados.assinaturas_previstas) || dados.assinaturas_previstas < 1 || dados.assinaturas_previstas > 20)
      return erro("A quantidade de assinaturas deve ser de 1 a 20.");

    const b = $("enviar");
    b.disabled = true; b.textContent = "Criando…";
    try {
      const r = await chamar("POST", "/protocolos", dados);
      window.CSIMeus.salvar(r.token, { ...dados, numero: r.numero, assinaturas: 0, situacao: "aberto", criado_em: new Date().toISOString() });
      try { sessionStorage.setItem("csi_novo", r.token); } catch (_) { /* sem aviso de "novo" */ }
      location.href = "p.html#" + r.token;
    } catch (e) {
      erro(e.message);
      b.disabled = false; b.textContent = "Criar protocolo";
    }
  });
})();
