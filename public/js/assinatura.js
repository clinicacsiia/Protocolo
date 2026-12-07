// Campo de assinatura com o dedo (ou mouse). Exporta PNG com fundo branco.
(function () {
  const LARG = 640; // largura do PNG exportado (a altura segue a proporção do campo)

  function criar(canvas, aoMudar) {
    const ctx = canvas.getContext("2d");
    let desenhando = false, tracos = 0, pontos = 0, ultimo = null;
    const traco = []; // lista de tracos, cada um uma lista de pontos {x,y} em 0..1

    function ajustar() {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      redesenhar();
    }

    function linha(c, w, h, esp) {
      c.lineCap = "round"; c.lineJoin = "round"; c.strokeStyle = "#0a2a5c"; c.lineWidth = esp;
      for (const t of traco) {
        if (!t.length) continue;
        c.beginPath();
        c.moveTo(t[0].x * w, t[0].y * h);
        if (t.length === 1) c.lineTo(t[0].x * w + 0.01, t[0].y * h);
        for (let i = 1; i < t.length - 1; i++) {
          const mx = (t[i].x + t[i + 1].x) / 2 * w, my = (t[i].y + t[i + 1].y) / 2 * h;
          c.quadraticCurveTo(t[i].x * w, t[i].y * h, mx, my);
        }
        if (t.length > 1) c.lineTo(t[t.length - 1].x * w, t[t.length - 1].y * h);
        c.stroke();
      }
    }

    function redesenhar() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      linha(ctx, canvas.width, canvas.height, 2.6 * (window.devicePixelRatio || 1));
    }

    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    }

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button > 0) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      desenhando = true;
      const p = pos(e);
      traco.push([p]); tracos++; pontos++;
      ultimo = p;
      redesenhar();
      aoMudar && aoMudar(valido());
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!desenhando) return;
      e.preventDefault();
      const p = pos(e);
      if (ultimo && Math.hypot((p.x - ultimo.x) * canvas.clientWidth, (p.y - ultimo.y) * canvas.clientHeight) < 1.5) return;
      traco[traco.length - 1].push(p); pontos++;
      ultimo = p;
      redesenhar();
      aoMudar && aoMudar(valido());
    });
    const fim = (e) => { if (desenhando) { desenhando = false; ultimo = null; aoMudar && aoMudar(valido()); } };
    canvas.addEventListener("pointerup", fim);
    canvas.addEventListener("pointercancel", fim);
    canvas.addEventListener("pointerleave", fim);

    // Exige um mínimo de traço para não aceitar um simples toque.
    function valido() { return pontos >= 12; }

    function limpar() {
      traco.length = 0; tracos = 0; pontos = 0; ultimo = null;
      redesenhar();
      aoMudar && aoMudar(false);
    }

    function png() {
      const ALT = Math.round(LARG * canvas.clientHeight / canvas.clientWidth);
      const c = document.createElement("canvas");
      c.width = LARG; c.height = ALT;
      const x = c.getContext("2d");
      x.fillStyle = "#ffffff"; x.fillRect(0, 0, LARG, ALT);
      linha(x, LARG, ALT, 3.2);
      return c.toDataURL("image/png");
    }

    window.addEventListener("resize", ajustar);
    ajustar();
    return { limpar, png, valido, ajustar };
  }

  window.CSIAssinatura = { criar };
})();
