// Núcleo compartilhado: formatação pt-BR, inputs unificados, acessibilidade,
// legendas HTML, tabela de IR e barra contextual de premissas de mercado.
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

  function formatBRNumber(val, minDec = 0, maxDec = 2) {
    return Number(val).toLocaleString("pt-BR", {
      minimumFractionDigits: minDec,
      maximumFractionDigits: maxDec,
    });
  }

  function formatBRMoneyInput(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "";
    const hasFraction = Math.abs(n % 1) > 1e-6;
    return n.toLocaleString("pt-BR", {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: hasFraction ? 2 : 0,
    });
  }

  function formatBRRateInput(val, decimals = 2) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "";
    if (decimals === "auto") {
      return n.toLocaleString("pt-BR", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
    }
    return n.toLocaleString("pt-BR", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function parseBRNumber(raw, isCurrencyOrInt = false) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
    const cleaned = String(raw ?? "")
      .trim()
      .replace(/R\$/gi, "")
      .replace(/%/g, "")
      .replace(/\s+/g, "");
    if (!cleaned || cleaned === "-" || cleaned === "," || cleaned === ".") return NaN;

    const hasComma = cleaned.includes(",");
    const hasDot = cleaned.includes(".");
    let normalized = cleaned;

    if (hasComma && hasDot) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else if (hasComma) {
      normalized = cleaned.replace(",", ".");
    } else if (hasDot) {
      const dotCount = (cleaned.match(/\./g) || []).length;
      if (dotCount > 1) {
        normalized = cleaned.replace(/\./g, "");
      } else if (isCurrencyOrInt && /^-?\d{1,3}\.\d{3}$/.test(cleaned)) {
        normalized = cleaned.replace(/\./g, "");
      }
    }

    const parsed = parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : NaN;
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
  function getIrByDays(days) {
    if (days <= 180) return 0.225;
    if (days <= 360) return 0.20;
    if (days <= 720) return 0.175;
    return 0.15;
  }

  // ---------- Validação & Binding Unificado de Inputs pt-BR ----------
  function getOrCreateErrorEl(inputEl) {
    const fieldWrap = inputEl.closest(".field-group, .eq-field, .control-group, .offer-cell") || inputEl.parentElement;
    if (!fieldWrap) return null;
    let errEl = fieldWrap.querySelector(`.field-error-tip[data-for="${inputEl.id || ""}"]`);
    if (!errEl && !inputEl.id) {
      errEl = fieldWrap.querySelector(".field-error-tip");
    }
    if (!errEl) {
      errEl = document.createElement("span");
      errEl.className = "field-error-tip";
      errEl.setAttribute("role", "alert");
      if (inputEl.id) {
        errEl.dataset.for = inputEl.id;
        errEl.id = `${inputEl.id}-err`;
        const prevDesc = (inputEl.getAttribute("aria-describedby") || "").trim();
        if (!prevDesc.split(/\s+/).includes(errEl.id)) {
          inputEl.setAttribute("aria-describedby", prevDesc ? `${prevDesc} ${errEl.id}` : errEl.id);
        }
      }
      fieldWrap.appendChild(errEl);
    }
    return errEl;
  }

  function setFieldError(inputEl, message) {
    if (!inputEl) return;
    if (message) {
      inputEl.setAttribute("aria-invalid", "true");
      const box = inputEl.closest(".input-box");
      if (box) box.classList.add("is-invalid");
      const errEl = getOrCreateErrorEl(inputEl);
      if (errEl) {
        errEl.textContent = message;
        errEl.classList.add("visible");
      }
    } else {
      inputEl.removeAttribute("aria-invalid");
      const box = inputEl.closest(".input-box");
      if (box) box.classList.remove("is-invalid");
      const fieldWrap = inputEl.closest(".field-group, .eq-field, .control-group, .offer-cell") || inputEl.parentElement;
      const errEl = fieldWrap
        ? (inputEl.id
            ? fieldWrap.querySelector(`.field-error-tip[data-for="${inputEl.id}"]`)
            : fieldWrap.querySelector(".field-error-tip"))
        : null;
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.remove("visible");
      }
    }
  }

  function formatWithKind(val, kind, decimals) {
    if (kind === "money") return formatBRMoneyInput(val);
    if (kind === "int") return String(Math.round(Number(val)));
    return formatBRRateInput(val, decimals);
  }

  function bindFormattedInput(el, opts) {
    if (!el) return null;
    const {
      get,
      set,
      kind = "rate", // money | rate | int
      min = -Infinity,
      max = Infinity,
      strictMin = false,
      decimals = 2,
      step = parseFloat(el.dataset.step || (kind === "money" ? "100" : kind === "int" ? "1" : "0.1")),
      clampOnBlur = false,
      onChange = null,
      formatError = null,
    } = opts;

    const isCurrencyOrInt = kind === "money" || kind === "int";
    el.value = formatWithKind(get(), kind, decimals);

    const validateAndMsg = (v) => {
      if (!Number.isFinite(v)) return "Informe um número válido";
      if (strictMin ? v <= min : v < min) {
        if (formatError) return formatError(v, min, max);
        return strictMin
          ? `Deve ser maior que ${formatBRNumber(min, 0, 2)}`
          : `Mínimo: ${formatBRNumber(min, 0, 2)}`;
      }
      if (v > max) {
        if (formatError) return formatError(v, min, max);
        return `Máximo: ${formatBRNumber(max, 0, 2)}`;
      }
      return "";
    };

    const applyLiveMoneyFormatting = () => {
      if (kind !== "money") return;
      const raw = el.value;
      // Preserve editing while user types a decimal comma or negative sign
      if (raw.includes(",") || raw.startsWith("-")) return;
      const digitsOnly = raw.replace(/\D/g, "");
      if (!digitsOnly) return;
      const selStart = el.selectionStart ?? raw.length;
      const digitsBeforeCursor = raw.slice(0, selStart).replace(/\D/g, "").length;
      const num = parseInt(digitsOnly, 10);
      if (!Number.isFinite(num)) return;
      const formatted = num.toLocaleString("pt-BR");
      if (formatted === raw) return;
      el.value = formatted;
      // Restore caret after the same number of digits
      let seen = 0;
      let nextPos = formatted.length;
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i])) seen++;
        if (seen >= digitsBeforeCursor) {
          nextPos = i + 1;
          break;
        }
      }
      if (digitsBeforeCursor === 0) nextPos = 0;
      try {
        el.setSelectionRange(nextPos, nextPos);
      } catch (_) {}
    };

    el.addEventListener("input", () => {
      applyLiveMoneyFormatting();
      const raw = el.value.trim();
      if (!raw) {
        setFieldError(el, "Informe um valor");
        return;
      }
      let parsed = parseBRNumber(raw, isCurrencyOrInt);
      if (kind === "int" && Number.isFinite(parsed)) parsed = Math.round(parsed);
      const errMsg = validateAndMsg(parsed);
      if (errMsg) {
        setFieldError(el, errMsg);
        return;
      }
      setFieldError(el, "");
      set(parsed);
      if (typeof onChange === "function") onChange(parsed);
    });

    el.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const dir = e.key === "ArrowUp" ? 1 : -1;
      const mult = e.shiftKey ? 10 : 1;
      const delta = step * dir * mult;
      const currentRaw = parseBRNumber(el.value, isCurrencyOrInt);
      const base = Number.isFinite(currentRaw) ? currentRaw : Number(get());
      // Snap to step grid anchored at 0 (or min if finite integer year)
      const anchor = Number.isFinite(min) && kind === "int" && min >= 1000 ? min : 0;
      const scaled = (base - anchor) / step;
      const isOnGrid = Math.abs(scaled - Math.round(scaled)) < 1e-6;
      let next = isOnGrid
        ? base + delta
        : anchor + (dir > 0 ? Math.ceil(scaled) : Math.floor(scaled)) * step + (mult > 1 ? step * dir * (mult - 1) : 0);

      next = Number(next.toFixed(6));
      if (kind === "int") next = Math.round(next);
      if (Number.isFinite(min)) {
        const floorVal = strictMin ? Math.max(min + step, step) : min;
        if (next < floorVal) next = strictMin ? base : min;
      }
      if (Number.isFinite(max) && next > max) next = max;

      setFieldError(el, "");
      set(next);
      el.value = formatWithKind(next, kind, decimals);
      if (typeof onChange === "function") onChange(next);
    });

    el.addEventListener("blur", () => {
      const raw = el.value.trim();
      let parsed = parseBRNumber(raw, isCurrencyOrInt);
      if (kind === "int" && Number.isFinite(parsed)) parsed = Math.round(parsed);

      if (clampOnBlur && Number.isFinite(parsed) && Number.isFinite(min) && !strictMin) {
        const clamped = Math.min(max, Math.max(min, parsed));
        if (clamped !== parsed) {
          set(clamped);
          el.value = formatWithKind(clamped, kind, decimals);
          setFieldError(el, "");
          if (typeof onChange === "function") onChange(clamped);
          return;
        }
      }

      const errMsg = validateAndMsg(parsed);
      if (errMsg) {
        // Restaura o último valor válido e limpa a borda vermelha após o usuário sair
        el.value = formatWithKind(get(), kind, decimals);
        setFieldError(el, "");
        return;
      }
      setFieldError(el, "");
      el.value = formatWithKind(parsed, kind, decimals);
    });

    return {
      sync(val = get()) {
        if (document.activeElement !== el) {
          el.value = formatWithKind(val, kind, decimals);
          setFieldError(el, "");
        }
      },
      setValue(val) {
        el.value = formatWithKind(val, kind, decimals);
        setFieldError(el, "");
      },
      clearError() {
        setFieldError(el, "");
      },
    };
  }

  // ---------- Acessibilidade de Controles Segmentados ----------
  function syncSegmentedAria(containerOrSelector) {
    const el =
      typeof containerOrSelector === "string"
        ? document.querySelector(containerOrSelector)
        : containerOrSelector;
    if (!el) return;
    if (!el.hasAttribute("role")) el.setAttribute("role", "group");
    el.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.classList.contains("active") ? "true" : "false");
    });
  }

  // ---------- Legenda HTML Compartilhada para Gráficos ----------
  function renderChartLegend(containerEl, items, onToggle = null) {
    if (!containerEl) return;
    containerEl.innerHTML = "";
    items.forEach((it) => {
      const isHidden = Boolean(it.hidden);
      const node = document.createElement(onToggle ? "button" : "span");
      node.className = `legend-chip${onToggle ? " interactive" : ""}${isHidden ? " is-hidden" : ""}`;
      if (onToggle) {
        node.type = "button";
        node.setAttribute("aria-pressed", isHidden ? "false" : "true");
        node.title = isHidden ? `Mostrar ${it.label}` : `Ocultar ${it.label}`;
        node.addEventListener("click", () => onToggle(it, itemIndexOrKey(it)));
      }
      const dashClass = it.dashed ? " is-dashed" : "";
      node.innerHTML = `<span class="legend-swatch${dashClass}" style="--swatch-color:${escapeHtml(it.color)}"></span><span>${escapeHtml(it.label)}</span>`;
      containerEl.appendChild(node);
    });
  }

  function itemIndexOrKey(it) {
    return it.id !== undefined ? it.id : it.datasetIndex;
  }

  // ---------- Premissas de mercado ----------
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
  let currentTab = "history";
  let premCdiCtl = null;
  let premIpcaCtl = null;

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

  window.addEventListener("live-rates-updated", emitPremises);

  // ---------- Barra Compacta Contextual de Premissas ----------
  function updatePremisesVisibility(tabName) {
    currentTab = tabName || currentTab;
    const bar = document.getElementById("premisesBar");
    const cdiGroup = document.getElementById("premCdiGroup");
    const noteEl = document.getElementById("premScopeNote");
    if (!bar) return;

    if (currentTab === "history") {
      bar.classList.add("hidden");
      return;
    }

    bar.classList.remove("hidden");
    const isRunway = currentTab === "runway";
    if (cdiGroup) {
      cdiGroup.classList.toggle("hidden", isRunway);
    }
    if (noteEl) {
      const P = getPremises();
      const ipcaDesc = P.ipcaOverridden ? "IPCA Simulado" : "IPCA últimos 12 meses";
      noteEl.textContent = isRunway
        ? `${ipcaDesc} usado na correção de gastos`
        : "Premissas das projeções futuras";
    }
  }

  function paintPanel() {
    const srcEl = document.getElementById("premSource");
    const resetBtn = document.getElementById("premReset");
    const ipcaLabelEl = document.getElementById("premIpcaLabel");
    const ipcaInputEl = document.getElementById("premIpca");
    const noteEl = document.getElementById("premScopeNote");
    const P = getPremises();

    if (premCdiCtl) premCdiCtl.sync(P.cdi);
    if (premIpcaCtl) premIpcaCtl.sync(P.ipca);

    const ipcaLabelText = P.ipcaOverridden ? "IPCA Simulado" : "IPCA últimos 12 meses";
    if (ipcaLabelEl) ipcaLabelEl.textContent = ipcaLabelText;
    if (ipcaInputEl) ipcaInputEl.setAttribute("aria-label", ipcaLabelText);
    if (noteEl && currentTab === "runway") {
      noteEl.textContent = `${ipcaLabelText} usado na correção de gastos`;
    }

    const anyOverride = P.cdiOverridden || P.ipcaOverridden;
    let text;
    let mode = "local";
    if (anyOverride) {
      text = "Ajuste manual ativo";
      mode = "custom";
    } else if (P.source === "live") {
      text = "BCB ao vivo";
      mode = "live";
    } else if (P.source === "offline") {
      text = "Base local (offline)";
      mode = "offline";
    } else {
      text = "Referência local";
      mode = "local";
    }
    if (srcEl) {
      srcEl.textContent = text;
      srcEl.dataset.mode = mode;
    }
    if (resetBtn) {
      resetBtn.disabled = !anyOverride;
      resetBtn.classList.toggle("hidden", !anyOverride);
    }
    updatePremisesVisibility(currentTab);
  }

  function bindPanel() {
    const cdiEl = document.getElementById("premCdi");
    const ipcaEl = document.getElementById("premIpca");
    const resetBtn = document.getElementById("premReset");
    if (!cdiEl || !ipcaEl) return;

    premCdiCtl = bindFormattedInput(cdiEl, {
      get: () => getPremises().cdi,
      set: (v) => setPremise("cdi", v),
      kind: "rate",
      decimals: 2,
      min: 0,
      max: 100,
      step: 0.25,
      clampOnBlur: true,
    });

    premIpcaCtl = bindFormattedInput(ipcaEl, {
      get: () => getPremises().ipca,
      set: (v) => setPremise("ipca", v),
      kind: "rate",
      decimals: 2,
      min: -20,
      max: 100,
      step: 0.1,
      clampOnBlur: true,
    });

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (premCdiCtl) premCdiCtl.clearError();
        if (premIpcaCtl) premIpcaCtl.clearError();
        resetPremises();
      });
    }

    const activeTabBtn = document.querySelector(".tab-btn.active");
    if (activeTabBtn) currentTab = activeTabBtn.dataset.tab || "history";

    window.addEventListener("premises-changed", paintPanel);
    window.addEventListener("tabchanged", (e) => {
      updatePremisesVisibility(e.detail);
      paintPanel();
    });
    paintPanel();
  }

  // ---------- Paleta & Tokens de Tema (fonte única: styles.css) ----------
  function getThemeColors() {
    const s = getComputedStyle(document.documentElement);
    const read = (name, fallback) => s.getPropertyValue(name).trim() || fallback;
    return {
      fontFamily: read("--font-family", '"General Sans", ui-sans-serif, system-ui, sans-serif'),
      bg: read("--bg", "#ede9e3"),
      surface: read("--surface", "#fcfbf8"),
      surface2: read("--surface-2", "#f0ece6"),
      border: read("--border", "#ddd7ce"),
      text: read("--text", "#261f1b"),
      textSecondary: read("--text-secondary", "#3b322c"),
      textMuted: read("--text-muted", "#6a6058"),
      accent: read("--accent", "#c95335"),
      green: read("--green", "#2b734e"),
      greenBar: read("--green-bar", "rgba(43, 115, 78, 0.8)"),
      danger: read("--danger", "#b02a2a"),
      dangerBar: read("--danger-bar", "rgba(176, 42, 42, 0.8)"),
      amber: read("--amber", "#9c6215"),
      info: read("--info", "#2f647d"),
      violet: read("--violet", "#654991"),
      neutralLine: read("--neutral-line", "#74685f"),
      tooltipBg: read("--tooltip-bg", "#261f1b"),
      tooltipBorder: read("--tooltip-border", "#3b322c"),
      tooltipTitle: read("--tooltip-title", "#f7f4ef"),
      tooltipBody: read("--tooltip-body", "#d8d1c8"),
      grid: read("--grid", "rgba(38, 31, 27, 0.07)"),
    };
  }

  function getSeriesColors() {
    const s = getComputedStyle(document.documentElement);
    const defaults = [
      "#c95335",
      "#2b734e",
      "#2f647d",
      "#9c6215",
      "#b02a2a",
      "#654991",
      "#26726e",
      "#524740",
    ];
    return defaults.map((fallback, idx) => s.getPropertyValue(`--series-${idx + 1}`).trim() || fallback);
  }

  window.Core = {
    formatBRL,
    formatPct,
    formatBRNumber,
    formatBRMoneyInput,
    formatBRRateInput,
    parseBRNumber,
    escapeHtml,
    getIrByDays,
    setFieldError,
    bindFormattedInput,
    syncSegmentedAria,
    renderChartLegend,
    getThemeColors,
    getSeriesColors,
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
