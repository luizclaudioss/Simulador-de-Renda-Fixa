(() => {
  function getPalette() {
    return window.Core && typeof window.Core.getSeriesColors === "function"
      ? window.Core.getSeriesColors()
      : ["#c95335", "#2b734e", "#2f647d", "#9c6215", "#b02a2a", "#654991", "#26726e", "#524740"];
  }

  function resolveOfferColor(offer, idx) {
    const palette = getPalette();
    const colorIdx = Number.isInteger(offer?.colorIdx) ? offer.colorIdx : idx;
    return palette[colorIdx % palette.length];
  }

  const OFFERS_STORAGE_KEY = "cdi_ipca_comp_offers_v1";
  const COMP_STATE_KEY = "cdi_ipca_comp_state_v1";
  const DEFAULT_OFFERS = [
    { id: 1, name: "CDB Pós-fixado", type: "cdi_pct", rate: 115, tax: "ir", colorIdx: 0 },
    { id: 2, name: "LCI / LCA Isenta", type: "cdi_pct", rate: 94, tax: "exempt", colorIdx: 1 },
    { id: 3, name: "CDB Prefixado", type: "pre", rate: 14.5, tax: "ir", colorIdx: 2 },
    { id: 4, name: "Tesouro IPCA+", type: "ipca_plus", rate: 7.0, tax: "ir", colorIdx: 3 },
  ];

  const TAB_TITLES = {
    history: "CDI vs IPCA+ vs Pré — Histórico (desde 2000)",
    comparator: "Comparar Taxas — Renda Fixa Brasileira",
    simulator: "Simular Aplicação — Renda Fixa Brasileira",
    runway: "Quanto Dura Minha Renda — Renda Fixa Brasileira",
  };

  function loadOffers() {
    try {
      const saved = JSON.parse(localStorage.getItem(OFFERS_STORAGE_KEY) || "null");
      if (Array.isArray(saved) && saved.length > 0) {
        return saved.map((o, idx) => {
          const type = ["cdi_pct", "pre", "ipca_plus"].includes(o?.type) ? o.type : "cdi_pct";
          const rawRate = Number(o?.rate);
          const fallbackRate = type === "cdi_pct" ? 100 : 7.0;
          const validRate =
            Number.isFinite(rawRate) && (type === "cdi_pct" ? rawRate >= 0 : rawRate > -100)
              ? rawRate
              : fallbackRate;
          return {
            id: Number.isFinite(Number(o?.id)) && Number(o.id) > 0 ? Number(o.id) : idx + 1,
            name: typeof o?.name === "string" && o.name.trim() ? o.name : `Opção ${idx + 1}`,
            type,
            rate: validRate,
            tax: o?.tax === "exempt" ? "exempt" : "ir",
            colorIdx: Number.isInteger(o?.colorIdx) ? o.colorIdx : idx,
          };
        });
      }
    } catch (_) {}
    return DEFAULT_OFFERS.map((o) => ({ ...o }));
  }

  function loadCompMeta() {
    try {
      const saved = JSON.parse(localStorage.getItem(COMP_STATE_KEY) || "null");
      if (saved && typeof saved === "object") {
        return {
          mode: saved.mode === "compare" ? "compare" : "eq",
          termVal: Number.isFinite(Number(saved.termVal)) && Number(saved.termVal) >= 1 ? Math.round(Number(saved.termVal)) : 24,
          termUnit: saved.termUnit === "days" ? "days" : "months",
          amount: Number.isFinite(Number(saved.amount)) && Number(saved.amount) > 0 ? Number(saved.amount) : 10000,
          eqType: ["cdi_pct", "pre", "ipca_plus"].includes(saved.eqType) ? saved.eqType : "cdi_pct",
          eqRate: Number.isFinite(Number(saved.eqRate)) ? Number(saved.eqRate) : 100,
          eqTax: saved.eqTax === "exempt" ? "exempt" : "ir",
        };
      }
    } catch (_) {}
    return {
      mode: "eq",
      termVal: 24,
      termUnit: "months",
      amount: 10000,
      eqType: "cdi_pct",
      eqRate: 100,
      eqTax: "ir",
    };
  }

  function saveOffers() {
    try {
      localStorage.setItem(OFFERS_STORAGE_KEY, JSON.stringify(compState.offers));
    } catch (_) {}
  }

  function saveCompMeta() {
    try {
      localStorage.setItem(
        COMP_STATE_KEY,
        JSON.stringify({
          mode: sharedState.mode,
          termVal: sharedState.termVal,
          termUnit: sharedState.termUnit,
          amount: sharedState.amount,
          eqType: eqState.type,
          eqRate: eqState.rate,
          eqTax: eqState.tax,
        })
      );
    } catch (_) {}
  }

  function isValidRateForType(type, rate) {
    if (!Number.isFinite(rate)) return false;
    if (type === "cdi_pct") return rate >= 0;
    return rate > -100;
  }

  function isExemptNameHint(name) {
    return /\b(lci|lca|cri|cra|deb[eê]nture\s*incentivada)\b/i.test(String(name || ""));
  }

  const liveInit = window.LIVE_RATES || { cdi: 13.65, ipca12m: 4.63, source: "local" };
  const escapeHtml = Core.escapeHtml;
  const formatPct = Core.formatPct;
  const formatBRL = Core.formatBRL;

  const savedMeta = loadCompMeta();
  const sharedState = {
    mode: savedMeta.mode,
    termVal: savedMeta.termVal,
    termUnit: savedMeta.termUnit,
    amount: savedMeta.amount,
    cdi: liveInit.cdi,
    ipca: liveInit.ipca12m,
  };

  const eqState = {
    type: savedMeta.eqType,
    rate: savedMeta.eqRate,
    tax: savedMeta.eqTax,
  };

  const initialOffers = loadOffers();
  const compState = {
    offers: initialOffers,
    nextId: Math.max(0, ...initialOffers.map((o) => Number(o.id) || 0)) + 1,
    chart: null,
  };

  const DAYS_PER_MONTH = 30.4375;

  function getIrRate(termVal, termUnit) {
    const days = termUnit === "days" ? termVal : termVal * DAYS_PER_MONTH;
    return Core.getIrByDays(days);
  }

  function getTermYears(termVal, termUnit) {
    return termUnit === "days" ? termVal / 365 : termVal / 12;
  }

  function formatTermLabel(termVal, termUnit) {
    if (termUnit === "days") {
      return `${termVal} ${termVal === 1 ? "dia" : "dias"}`;
    }
    return `${termVal} ${termVal === 1 ? "mês" : "meses"}`;
  }

  function getRateAffix(type) {
    return type === "cdi_pct" ? "% CDI" : "% a.a.";
  }

  function calcAnnualGross(type, rate, cdiPct, ipcaPct) {
    const cdi = cdiPct / 100;
    const ipca = ipcaPct / 100;
    if (type === "cdi_pct") return cdi * (rate / 100);
    if (type === "pre") return rate / 100;
    return (1 + ipca) * (1 + rate / 100) - 1;
  }

  function evaluateOption(type, rate, tax) {
    const t = getTermYears(sharedState.termVal, sharedState.termUnit);
    const irStd = getIrRate(sharedState.termVal, sharedState.termUnit);
    const ir = tax === "exempt" ? 0 : irStd;
    const annualGross = calcAnnualGross(type, rate, sharedState.cdi, sharedState.ipca);
    const safeGrossBase = Math.max(1e-6, 1 + annualGross);
    const grossFactor = Math.pow(safeGrossBase, t);
    const netFactor = 1 + (grossFactor - 1) * (1 - ir);
    const safeNetBase = Math.max(1e-6, netFactor);
    const annualNet = Math.pow(safeNetBase, 1 / t) - 1;
    const safeIpcaBase = Math.max(1e-6, 1 + sharedState.ipca / 100);
    const realAnnualNet = (1 + annualNet) / safeIpcaBase - 1;
    const finalNet = sharedState.amount * netFactor;

    const reqGrossFactor = 1 + (netFactor - 1) / (1 - irStd);
    const safeReqGrossBase = Math.max(1e-6, reqGrossFactor);
    const reqAnnualGross = Math.pow(safeReqGrossBase, 1 / t) - 1;
    const equivCdiTaxed = sharedState.cdi > 0 ? (reqAnnualGross / (sharedState.cdi / 100)) * 100 : 0;

    return {
      ir,
      annualGross,
      grossFactor,
      netFactor,
      netPeriodPct: (netFactor - 1) * 100,
      annualNetPct: annualNet * 100,
      realAnnualNetPct: realAnnualNet * 100,
      finalNet,
      equivCdiTaxed,
    };
  }

  function grossRatesForNetFactor(netFactor, irRate) {
    const t = getTermYears(sharedState.termVal, sharedState.termUnit);
    const reqGrossFactor = 1 + (netFactor - 1) / (1 - irRate);
    const safeReqGrossBase = Math.max(1e-6, reqGrossFactor);
    const reqAnnualGross = Math.pow(safeReqGrossBase, 1 / t) - 1;
    const cdi = sharedState.cdi / 100;
    const safeIpcaBase = Math.max(1e-6, 1 + sharedState.ipca / 100);

    return {
      cdiPct: cdi > 0 ? (reqAnnualGross / cdi) * 100 : 0,
      prePct: reqAnnualGross * 100,
      ipcaPlusPct: ((1 + reqAnnualGross) / safeIpcaBase - 1) * 100,
    };
  }

  function formatTypeLabel(type, rate) {
    const r = Number(rate).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    if (type === "cdi_pct") return `${r}% CDI`;
    if (type === "pre") return `Pré ${r}% a.a.`;
    return `IPCA + ${r}%`;
  }

  // DOM refs
  const sharedAmountEl = document.getElementById("sharedAmount");
  const sharedTermValEl = document.getElementById("sharedTermVal");
  const sharedTermUnitEl = document.getElementById("sharedTermUnit");
  const eqTypeEl = document.getElementById("eqType");
  const eqRateEl = document.getElementById("eqRate");
  const eqRateAffixEl = document.getElementById("eqRateAffix");
  const eqTaxEl = document.getElementById("eqTax");
  const eqGridEl = document.getElementById("eqGrid");
  const eqSubtitleEl = document.getElementById("eqSubtitle");
  const offersListEl = document.getElementById("offersList");
  const addOfferBtn = document.getElementById("addOfferBtn");
  const resetOffersBtn = document.getElementById("resetOffersBtn");
  const compChartSubEl = document.getElementById("compChartSub");
  const downloadCompPngBtn = document.getElementById("downloadCompPngBtn");

  let sharedAmountCtl = null;
  let sharedTermValCtl = null;
  let eqRateCtl = null;

  function renderEquivalence() {
    const res = evaluateOption(eqState.type, eqState.rate, eqState.tax);
    const irStd = getIrRate(sharedState.termVal, sharedState.termUnit);
    const taxed = grossRatesForNetFactor(res.netFactor, irStd);
    const exempt = grossRatesForNetFactor(res.netFactor, 0);
    const isOriginTaxed = eqState.tax === "ir";

    eqSubtitleEl.textContent =
      `Prazo de ${formatTermLabel(sharedState.termVal, sharedState.termUnit)} • Alíquota de IR regressivo: ${(irStd * 100).toFixed(1).replace(".", ",")}% sobre tributados`;

    const cdiIsOrigin = eqState.type === "cdi_pct";
    const preIsOrigin = eqState.type === "pre";
    const ipcaIsOrigin = eqState.type === "ipca_plus";

    const cards = [
      {
        label: "Rendimento líquido",
        val: `${formatPct(res.annualNetPct)} a.a.`,
        sub: `${formatBRL(sharedState.amount, 0)} → ${formatBRL(res.finalNet)} (${res.netPeriodPct >= 0 ? "+" : ""}${formatPct(res.netPeriodPct)})`,
        badge: isOriginTaxed ? `IR ${(irStd * 100).toFixed(1).replace(".", ",")}%` : "Isento IR",
        tone: "accent",
        isOrigin: false,
      },
      {
        label: "% do CDI equivalente",
        val: cdiIsOrigin
          ? `${formatPct(isOriginTaxed ? exempt.cdiPct : taxed.cdiPct, 1)} ${isOriginTaxed ? "isento" : "c/ IR"}`
          : `${formatPct(taxed.cdiPct, 1)} c/ IR`,
        sub: cdiIsOrigin
          ? `Taxa informada: ${formatPct(eqState.rate, 1)} ${isOriginTaxed ? "c/ IR" : "isento"}`
          : `Isento (LCI/LCA): ${formatPct(exempt.cdiPct, 1)} do CDI`,
        badge: cdiIsOrigin ? "Origem" : "",
        tone: "neutral",
        isOrigin: cdiIsOrigin,
      },
      {
        label: "Prefixado equivalente",
        val: preIsOrigin
          ? `${formatPct(isOriginTaxed ? exempt.prePct : taxed.prePct)} a.a. ${isOriginTaxed ? "isento" : "c/ IR"}`
          : `${formatPct(taxed.prePct)} a.a. c/ IR`,
        sub: preIsOrigin
          ? `Taxa informada: ${formatPct(eqState.rate)} a.a. ${isOriginTaxed ? "c/ IR" : "isento"}`
          : `Isento: ${formatPct(exempt.prePct)} a.a.`,
        badge: preIsOrigin ? "Origem" : "",
        tone: "neutral",
        isOrigin: preIsOrigin,
      },
      {
        label: "IPCA+ equivalente",
        val: ipcaIsOrigin
          ? `IPCA+${formatPct(isOriginTaxed ? exempt.ipcaPlusPct : taxed.ipcaPlusPct)} ${isOriginTaxed ? "isento" : "c/ IR"}`
          : `IPCA+${formatPct(taxed.ipcaPlusPct)} c/ IR`,
        sub: ipcaIsOrigin
          ? `Taxa informada: IPCA+${formatPct(eqState.rate)} ${isOriginTaxed ? "c/ IR" : "isento"}`
          : `Isento: IPCA+${formatPct(exempt.ipcaPlusPct)}`,
        badge: ipcaIsOrigin ? "Origem" : "",
        tone: "neutral",
        isOrigin: ipcaIsOrigin,
      },
    ];

    eqGridEl.innerHTML = cards
      .map(
        (c) => `
      <div class="eq-card${c.isOrigin ? " is-origin" : ""}">
        <div class="eq-card-head">
          <span class="eq-card-label">${c.label}</span>
          ${c.badge ? `<span class="kpi-leader tone-${c.tone}">${c.badge}</span>` : ""}
        </div>
        <span class="eq-card-val">${c.val}</span>
        <span class="eq-card-sub">${c.sub}</span>
      </div>
    `
      )
      .join("");
  }

  function renderOffersEditor() {
    offersListEl.innerHTML = "";
    const onlyOneOffer = compState.offers.length <= 1;

    compState.offers.forEach((offer, idx) => {
      const row = document.createElement("div");
      row.className = "offer-row";
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", `Oferta ${idx + 1}: ${offer.name}`);
      row.style.setProperty("--offer-color", resolveOfferColor(offer, idx));

      let userToggledTax = false;

      row.innerHTML = `
        <div class="offer-name-wrap">
          <span class="offer-swatch" aria-hidden="true"></span>
          <input type="text" class="offer-name" aria-label="Nome da oferta ${idx + 1}" />
        </div>
        <select class="std-select offer-type" aria-label="Indexador de ${escapeHtml(offer.name)}">
          <option value="cdi_pct" ${offer.type === "cdi_pct" ? "selected" : ""}>% do CDI</option>
          <option value="pre" ${offer.type === "pre" ? "selected" : ""}>Prefixado</option>
          <option value="ipca_plus" ${offer.type === "ipca_plus" ? "selected" : ""}>IPCA +</option>
        </select>
        <div class="offer-cell">
          <div class="input-box">
            <input type="text" inputmode="decimal" class="offer-rate" data-step="0.5" aria-label="Taxa bruta de ${escapeHtml(offer.name)}" />
            <span class="input-affix offer-rate-affix">${getRateAffix(offer.type)}</span>
          </div>
        </div>
        <label class="offer-exempt-check">
          <input type="checkbox" class="offer-tax-check" ${offer.tax === "exempt" ? "checked" : ""} />
          <span>Isento de IR</span>
        </label>
        <button type="button" class="remove-offer-btn" title="Remover oferta" aria-label="Remover ${escapeHtml(offer.name)}">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      `;

      const nameInput = row.querySelector(".offer-name");
      const typeSelect = row.querySelector(".offer-type");
      const rateInput = row.querySelector(".offer-rate");
      const rateAffix = row.querySelector(".offer-rate-affix");
      const taxCheck = row.querySelector(".offer-tax-check");
      const removeBtn = row.querySelector(".remove-offer-btn");

      nameInput.value = offer.name;
      removeBtn.disabled = onlyOneOffer;

      const rateCtl = Core.bindFormattedInput(rateInput, {
        get: () => offer.rate,
        set: (v) => {
          offer.rate = v;
          saveOffers();
          renderComparisonOutputs();
        },
        kind: "rate",
        decimals: "auto",
        min: offer.type === "cdi_pct" ? 0 : -50,
        max: 500,
        step: offer.type === "cdi_pct" ? 1 : 0.25,
      });

      nameInput.addEventListener("input", (e) => {
        offer.name = e.target.value || "Opção";
        row.setAttribute("aria-label", `Oferta ${idx + 1}: ${offer.name}`);
        if (!userToggledTax && isExemptNameHint(offer.name) && offer.tax !== "exempt") {
          offer.tax = "exempt";
          taxCheck.checked = true;
        }
        saveOffers();
        renderComparisonOutputs();
      });

      typeSelect.addEventListener("change", (e) => {
        offer.type = e.target.value;
        rateAffix.textContent = getRateAffix(offer.type);
        if (!isValidRateForType(offer.type, offer.rate)) {
          offer.rate = offer.type === "cdi_pct" ? 100 : 7.0;
          rateCtl.setValue(offer.rate);
        }
        rateCtl.clearError();
        saveOffers();
        renderComparisonOutputs();
      });

      taxCheck.addEventListener("change", (e) => {
        userToggledTax = true;
        offer.tax = e.target.checked ? "exempt" : "ir";
        saveOffers();
        renderComparisonOutputs();
      });

      removeBtn.addEventListener("click", () => {
        if (compState.offers.length <= 1) return;
        compState.offers = compState.offers.filter((o) => o.id !== offer.id);
        saveOffers();
        renderOffersEditor();
        renderComparisonOutputs();
      });

      offersListEl.appendChild(row);
    });
  }

  // Inline plugin para exibir valor líquido e % diretamente na ponta das barras horizontais
  const barValueLabelsPlugin = {
    id: "barValueLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      if (!meta || !meta.data) return;
      const items = chart.$evaluatedItems || [];
      const theme = window.Core.getThemeColors();
      const labelColor = theme.text;

      ctx.save();
      ctx.font = `600 11.5px ${theme.fontFamily}`;
      ctx.fillStyle = labelColor;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";

      meta.data.forEach((bar, idx) => {
        const item = items[idx];
        if (!item) return;
        const text = `${formatBRL(item.finalNet)} (${item.netPeriodPct >= 0 ? "+" : ""}${formatPct(item.netPeriodPct)})`;
        ctx.fillText(text, bar.x + 8, bar.y);
      });
      ctx.restore();
    },
  };

  function renderComparisonOutputs() {
    const evaluated = compState.offers
      .map((o, idx) => ({
        ...o,
        color: resolveOfferColor(o, idx),
        ...evaluateOption(o.type, o.rate, o.tax),
      }))
      .sort((a, b) => b.finalNet - a.finalNet);

    const bestNet = evaluated.length ? evaluated[0].finalNet : 0;

    // Table
    const tbody = document.querySelector("#compTable tbody");
    tbody.innerHTML = evaluated
      .map((item, idx) => {
        const isWinner = idx === 0;
        const diff = item.finalNet - bestNet;
        const diffText = isWinner ? "" : ` (${formatBRL(diff)})`;
        return `
          <tr>
            <td>${escapeHtml(item.name)}${isWinner ? '<span class="winner-badge">Melhor</span>' : ""}</td>
            <td>${formatTypeLabel(item.type, item.rate)}</td>
            <td>${item.ir === 0 ? "Isento" : formatPct(item.ir * 100, 1)}</td>
            <td>${formatPct(item.annualNetPct)}</td>
            <td>${formatPct(item.equivCdiTaxed, 1)}</td>
            <td class="${isWinner ? "best-cell" : ""}">${formatBRL(item.finalNet)}${diffText}</td>
          </tr>
        `;
      })
      .join("");

    // Chart
    const winnerText = evaluated.length ? ` • Melhor: ${evaluated[0].name} (${formatBRL(bestNet)})` : "";
    compChartSubEl.textContent =
      `Aplicação de ${formatBRL(sharedState.amount)} por ${formatTermLabel(sharedState.termVal, sharedState.termUnit)}${winnerText}`;

    const theme = window.Core.getThemeColors();
    const textColor = theme.textMuted;
    const gridColor = theme.grid;
    const tooltipBg = theme.tooltipBg;
    const tooltipBorder = theme.tooltipBorder;
    const tooltipTitle = theme.tooltipTitle;
    const tooltipBody = theme.tooltipBody;

    const maxPct = evaluated.length ? Math.max(...evaluated.map((e) => e.netPeriodPct), 0) : 10;
    const canvas = document.getElementById("compChart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (compState.chart) compState.chart.destroy();

    compState.chart = new Chart(ctx, {
      type: "bar",
      data: {
        labels: evaluated.map((e) => e.name),
        datasets: [
          {
            label: "Retorno Líquido (%)",
            data: evaluated.map((e) => Number(e.netPeriodPct.toFixed(2))),
            backgroundColor: evaluated.map((e) => e.color),
            borderRadius: 6,
            barThickness: 26,
          },
        ],
      },
      plugins: [barValueLabelsPlugin],
      options: {
        animation: { duration: 180 },
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: {
            right: 175,
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            titleColor: tooltipTitle,
            bodyColor: tooltipBody,
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const item = evaluated[ctx.dataIndex];
                return ` Líquido: ${formatBRL(item.finalNet)} (${formatPct(item.netPeriodPct)})`;
              },
            },
          },
        },
        scales: {
          x: {
            suggestedMax: maxPct * 1.12,
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { family: theme.fontFamily, size: 11 },
              callback: (v) => `${Number(v).toLocaleString("pt-BR")}%`,
            },
          },
          y: {
            grid: { display: false },
            ticks: {
              color: textColor,
              font: { weight: "600" },
            },
          },
        },
      },
    });
    compState.chart.$evaluatedItems = evaluated;

    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
  }

  function syncPremises() {
    const P = Core.getPremises();
    sharedState.cdi = P.cdi;
    sharedState.ipca = P.ipca;
  }

  function renderAllComparator() {
    syncPremises();
    renderEquivalence();
    const panel = document.getElementById("tab-comparator");
    if (panel && panel.classList.contains("active") && sharedState.mode === "compare") {
      renderComparisonOutputs();
    }
    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
  }

  function applyCompMode(mode) {
    sharedState.mode = mode === "compare" ? "compare" : "eq";
    document.querySelectorAll("#compModeSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.compmode === sharedState.mode);
    });
    Core.syncSegmentedAria("#compModeSelector");
    document.getElementById("compViewEq").classList.toggle("active", sharedState.mode === "eq");
    document.getElementById("compViewCompare").classList.toggle("active", sharedState.mode === "compare");
    saveCompMeta();
    if (sharedState.mode === "compare") {
      renderComparisonOutputs();
    }
    if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const isActive = b.dataset.tab === tabName;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", isActive ? "true" : "false");
      b.setAttribute("tabindex", isActive ? "0" : "-1");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabName}`);
    });
    const mobileTabSelect = document.getElementById("mobileTabSelect");
    if (mobileTabSelect) mobileTabSelect.value = tabName;
    document.title = TAB_TITLES[tabName] || TAB_TITLES.history;
    if (typeof window.updateHeaderSubtitleForTab === "function") {
      window.updateHeaderSubtitleForTab(tabName);
    }
    if (tabName === "comparator" && sharedState.mode === "compare") {
      renderComparisonOutputs();
    }
    window.dispatchEvent(new CustomEvent("tabchanged", { detail: tabName }));
    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
  }

  function initComparator() {
    // Tabs + ARIA keyboard navigation
    const tabButtons = Array.from(document.querySelectorAll(".main-tabs .tab-btn"));
    tabButtons.forEach((btn, idx) => {
      btn.setAttribute("tabindex", btn.classList.contains("active") ? "0" : "-1");
      if (btn.classList.contains("active")) {
        document.title = TAB_TITLES[btn.dataset.tab] || TAB_TITLES.history;
      }
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
      btn.addEventListener("keydown", (e) => {
        let targetIdx = null;
        if (e.key === "ArrowRight") targetIdx = (idx + 1) % tabButtons.length;
        else if (e.key === "ArrowLeft") targetIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
        else if (e.key === "Home") targetIdx = 0;
        else if (e.key === "End") targetIdx = tabButtons.length - 1;
        if (targetIdx !== null) {
          e.preventDefault();
          const target = tabButtons[targetIdx];
          target.focus();
          switchTab(target.dataset.tab);
        }
      });
    });

    const mobileTabSelect = document.getElementById("mobileTabSelect");
    if (mobileTabSelect) {
      mobileTabSelect.addEventListener("change", () => switchTab(mobileTabSelect.value));
    }

    // Shared inputs
    sharedAmountCtl = Core.bindFormattedInput(sharedAmountEl, {
      get: () => sharedState.amount,
      set: (v) => {
        sharedState.amount = v;
        saveCompMeta();
        renderAllComparator();
      },
      kind: "money",
      min: 0,
      strictMin: true,
      max: 1e12,
      step: 100,
    });

    sharedTermValCtl = Core.bindFormattedInput(sharedTermValEl, {
      get: () => sharedState.termVal,
      set: (v) => {
        sharedState.termVal = v;
        saveCompMeta();
        renderAllComparator();
      },
      kind: "int",
      min: 1,
      max: 36500,
      step: 1,
    });

    if (sharedTermUnitEl) {
      sharedTermUnitEl.value = sharedState.termUnit;
      sharedTermUnitEl.addEventListener("change", () => {
        const prevUnit = sharedState.termUnit;
        sharedState.termUnit = sharedTermUnitEl.value;
        if (prevUnit !== sharedState.termUnit) {
          sharedState.termVal =
            sharedState.termUnit === "days"
              ? Math.round(sharedState.termVal * DAYS_PER_MONTH)
              : Math.max(1, Math.round(sharedState.termVal / DAYS_PER_MONTH));
          if (sharedTermValCtl) sharedTermValCtl.setValue(sharedState.termVal);
        }
        saveCompMeta();
        renderAllComparator();
      });
    }

    // Equivalence inputs
    if (eqTypeEl) {
      eqTypeEl.value = eqState.type;
      if (eqRateAffixEl) eqRateAffixEl.textContent = getRateAffix(eqState.type);
      eqTypeEl.addEventListener("change", () => {
        eqState.type = eqTypeEl.value;
        if (eqRateAffixEl) eqRateAffixEl.textContent = getRateAffix(eqState.type);
        if (!isValidRateForType(eqState.type, eqState.rate)) {
          eqState.rate = eqState.type === "cdi_pct" ? 100 : 7.0;
          if (eqRateCtl) eqRateCtl.setValue(eqState.rate);
        }
        if (eqRateCtl) eqRateCtl.clearError();
        saveCompMeta();
        renderEquivalence();
        if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
      });
    }

    eqRateCtl = Core.bindFormattedInput(eqRateEl, {
      get: () => eqState.rate,
      set: (v) => {
        eqState.rate = v;
        saveCompMeta();
        renderEquivalence();
        if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
      },
      kind: "rate",
      decimals: "auto",
      min: eqState.type === "cdi_pct" ? 0 : -50,
      max: 500,
      step: 0.5,
    });

    if (eqTaxEl) {
      eqTaxEl.value = eqState.tax;
      eqTaxEl.addEventListener("change", () => {
        eqState.tax = eqTaxEl.value;
        saveCompMeta();
        renderEquivalence();
        if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
      });
    }

    document.querySelectorAll("#compModeSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyCompMode(btn.dataset.compmode));
    });

    addOfferBtn.addEventListener("click", () => {
      const palette = getPalette();
      const colorIdx = (compState.nextId - 1) % palette.length;
      compState.offers.push({
        id: compState.nextId++,
        name: `Opção ${compState.nextId - 1}`,
        type: "cdi_pct",
        rate: 100,
        tax: "ir",
        colorIdx,
      });
      saveOffers();
      renderOffersEditor();
      renderComparisonOutputs();
    });

    if (resetOffersBtn) {
      resetOffersBtn.addEventListener("click", () => {
        compState.offers = DEFAULT_OFFERS.map((o) => ({ ...o }));
        compState.nextId = Math.max(0, ...compState.offers.map((o) => Number(o.id) || 0)) + 1;
        if (sharedTermValCtl) sharedTermValCtl.clearError();
        if (sharedAmountCtl) sharedAmountCtl.clearError();
        saveOffers();
        renderOffersEditor();
        renderComparisonOutputs();
      });
    }

    if (downloadCompPngBtn) {
      downloadCompPngBtn.addEventListener("click", () => {
        if (typeof window.exportChartAsPng === "function") {
          window.exportChartAsPng(
            "compChart",
            "Ranking Líquido no Vencimento",
            compChartSubEl ? compChartSubEl.textContent : "",
            "comparador-taxas.png"
          );
        }
      });
    }

    window.addEventListener("premises-changed", renderAllComparator);

    document.getElementById("themeToggle").addEventListener("click", () => {
      setTimeout(() => {
        renderOffersEditor();
        const panel = document.getElementById("tab-comparator");
        if (panel && panel.classList.contains("active") && sharedState.mode === "compare") {
          renderComparisonOutputs();
        }
      }, 10);
    });

    renderOffersEditor();
    applyCompMode(sharedState.mode);
    renderAllComparator();
  }

  initComparator();
})();
