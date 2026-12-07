// Funções comuns às telas. Sem innerHTML com dados: tudo entra por textContent.
(function () {
  const FUSO = "America/Bahia";

  function el(tag, attrs, ...filhos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const f of filhos.flat()) {
      if (f === null || f === undefined || f === false) continue;
      e.append(f.nodeType ? f : document.createTextNode(String(f)));
    }
    return e;
  }

  function dataHora(v) {
    if (!v) return "—";
    return new Date(v).toLocaleString("pt-BR", { timeZone: FUSO, dateStyle: "short", timeStyle: "medium" });
  }
  function soData(v) {
    if (!v) return "—";
    return new Date(v).toLocaleDateString("pt-BR", { timeZone: FUSO });
  }

  function fmtTelefone(t) {
    const d = String(t || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return t || "";
  }
  function mascaraCpf(v) {
    const d = String(v).replace(/\D/g, "").slice(0, 11);
    return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  function mascaraTelefone(v) {
    const d = String(v).replace(/\D/g, "").slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  function cpfValido(c) {
    c = String(c).replace(/\D/g, "");
    if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
    for (const t of [9, 10]) {
      let s = 0;
      for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
      if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
    }
    return true;
  }

  // O que o celular informa sozinho (o servidor registra a hora e o IP por conta própria).
  function dispositivo() {
    let fuso = null;
    try { fuso = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) { /* ignora */ }
    return {
      fuso,
      idioma: navigator.language || null,
      tela: `${screen.width}x${screen.height}`,
      pixel_ratio: window.devicePixelRatio || null,
      plataforma: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || null,
      hora_aparelho: new Date().toISOString(),
      toque: "ontouchstart" in window || navigator.maxTouchPoints > 0,
    };
  }

  async function chamar(metodo, caminho, corpo, token) {
    const cab = {};
    if (corpo !== undefined) cab["Content-Type"] = "application/json";
    if (token) cab.Authorization = "Bearer " + token;
    let r;
    try {
      r = await fetch(window.CSI.API + caminho, {
        method: metodo, headers: cab, body: corpo === undefined ? undefined : JSON.stringify(corpo),
      });
    } catch (_) {
      const e = new Error("Sem conexão. Verifique a internet e tente de novo.");
      e.status = 0;
      throw e;
    }
    let dados = null;
    try { dados = await r.json(); } catch (_) { /* sem corpo */ }
    if (!r.ok) {
      const e = new Error((dados && dados.erro) || "Não foi possível concluir. Tente de novo.");
      e.status = r.status;
      throw e;
    }
    return dados;
  }

  window.CSIUtil = { el, dataHora, soData, fmtTelefone, mascaraCpf, mascaraTelefone, cpfValido, dispositivo, chamar };
})();
