// Núcleo compartilhado: formatação, tabela de IR e premissas de mercado.
// Carregado antes dos demais scripts. Premissas valem para todas as abas.
(() => {
  const PREM_KEY = "rendafixa_premissas_v1";
  const FALLBACK = { cdi: 13.65, ipca12m: 4.63, source: "local" };

  // ---------- Formatação ----------
  function formatBRL(val, decimals = 2) {
    return Number(val).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function formatPct(val, decimals = 2) {
    return (
      Number(val).toLocaleString("pt-BR", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }) + "%"
    );
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case "&": return "&amp;";
        case "<": return "&lt;";
        case ">": return "&gt;";
        case '"': return "&quot;";
        case "'": return "&#39;";
        default: return ch;
      }
    });
  }

  // ---------- Imposto de Renda (regressivo, renda fixa) ----------
  // Alíquota pelo prazo em dias corridos: até 180d 22,5%; até 360d 20%; até 720d 17,5%; acima 15%.
  function getIrByDays(days) {
    if (days <= 180) return 0.225;
    if (days <= 360) return 0.20;
    if (days <= 720) return 0.175;
    return 0.15;
  }

  // ---------- Premissas de mercado ----------
  // Padrão: valores do BCB (window.LIVE_RATES). O usuário pode sobrescrever CDI e IPCA.
  function loadOverrides() {
    try {
      const o = JSON.parse(localStorage.getItem(PREM_KEY) || "null");
      if (o && typeof o === "object") {
        return {
          cdi: Number.isFinite(Number(o.cdi)) && o.cdi !== null ? Number(o.cdi) : null,
          ipca: Number.isFinite(Number(o.ipca)) && o.ipca !== null ? Number(o.ipca) : null,
        };
      }
    } catch (_) {}
    return { cdi: null, ipca: null };
  }

  let overrides = loadOverrides();

  function liveRates() {
    return window.LIVE_RATES || FALLBACK;
  }

  function getPremises() {
    const live = liveRates();
    return {
      cdi: overrides.cdi ?? live.cdi,
      ipca: overrides.ipca ?? live.ipca12m,
      source: live.source || "local",
      cdiOverridden: overrides.cdi !== null,
      ipcaOverridden: overrides.ipca !== null,
    };
  }

  function saveOverrides() {
    try {
      localStorage.setItem(PREM_KEY, JSON.stringify(overrides));
    } catch (_) {}
  }

  function emitPremises() {
    window.dispatchEvent(new CustomEvent("premises-changed", { detail: getPremises() }));
  }

  function setPremise(key, value) {
    if (key !== "cdi" && key !== "ipca") return;
    overrides[key] = Number.isFinite(value) ? value : null;
    saveOverrides();
    emitPremises();
  }

  function resetPremises() {
    overrides = { cdi: null, ipca: null };
    saveOverrides();
    emitPremises();
  }

  // Quando o BCB responde, as premissas automáticas mudam; avisa as abas.
  window.addEventListener("live-rates-updated", emitPremises);

  // ---------- Painel de premissas (topo da página) ----------
  function paintPanel() {
    const cdiEl = document.getElementById("premCdi");
    const ipcaEl = document.getElementById("premIpca");
    const srcEl = document.getElementById("premSource");
    const resetBtn = document.getElementById("premReset");
    if (!cdiEl || !ipcaEl) return;

    const P = getPremises();
    if (document.activeElement !== cdiEl) {
      cdiEl.value = Number(P.cdi).toFixed(2);
      cdiEl.removeAttribute("aria-invalid");
    }
    if (document.activeElement !== ipcaEl) {
      ipcaEl.value = Number(P.ipca).toFixed(2);
      ipcaEl.removeAttribute("aria-invalid");
    }

    let text;
    if (P.cdiOverridden || P.ipcaOverridden) {
      text = "Você alterou ao menos uma premissa. Ela vale para todas as abas até você usar os valores do BCB.";
    } else if (P.source === "live") {
      text = "Valores automáticos do Banco Central (ao vivo).";
    } else if (P.source === "offline") {
      text = "Sem conexão com o Banco Central. Usando a base local até a última data disponível.";
    } else {
      text = "Valores de referência locais.";
    }
    if (srcEl) srcEl.textContent = text;
    if (resetBtn) resetBtn.disabled = !(P.cdiOverridden || P.ipcaOverridden);
  }

  function bindPanel() {
    const cdiEl = document.getElementById("premCdi");
    const ipcaEl = document.getElementById("premIpca");
    const resetBtn = document.getElementById("premReset");
    if (!cdiEl || !ipcaEl) return;

    const onInput = (el, key, min) => {
      el.addEventListener("input", () => {
        const v = parseFloat(el.value);
        if (!Number.isFinite(v) || v < min) {
          el.setAttribute("aria-invalid", "true");
          return;
        }
        el.removeAttribute("aria-invalid");
        setPremise(key, v);
      });
      el.addEventListener("blur", () => {
        el.removeAttribute("aria-invalid");
        const P = getPremises();
        el.value = Number(P[key]).toFixed(2);
      });
    };
    onInput(cdiEl, "cdi", 0);
    onInput(ipcaEl, "ipca", -50);

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        cdiEl.removeAttribute("aria-invalid");
        ipcaEl.removeAttribute("aria-invalid");
        resetPremises();
      });
    }

    window.addEventListener("premises-changed", paintPanel);
    paintPanel();
  }

  window.Core = {
    formatBRL,
    formatPct,
    escapeHtml,
    getIrByDays,
    getPremises,
    setPremise,
    resetPremises,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindPanel);
  } else {
    bindPanel();
  }
})();
