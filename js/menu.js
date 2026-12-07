// Menu principal: mostra no botão "Meus protocolos" quantos ainda aguardam assinatura neste celular.
(function () {
  if (!window.CSIMeus) return;
  const n = window.CSIMeus.quantosAbertos();
  if (!n) return;
  for (const a of document.querySelectorAll(".menu [data-menu=meus]")) {
    const c = document.createElement("span");
    c.className = "contador";
    c.textContent = String(n);
    a.append(" ", c);
  }
})();
