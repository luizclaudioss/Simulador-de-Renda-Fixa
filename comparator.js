(() => {
  const COLORS = ["#38bdf8", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#ef4444", "#14b8a6"];
  const OFFERS_STORAGE_KEY = "cdi_ipca_comp_offers_v1";
  const DEFAULT_OFFERS = [
    { id: 1, name: "CDB Pós-fixado", type: "cdi_pct", rate: 115, tax: "ir", color: COLORS[0] },
    { id: 2, name: "LCI / LCA Isenta", type: "cdi_pct", rate: 94, tax: "exempt", color: COLORS[1] },
    { id: 3, name: "CDB Prefixado", type: "pre", rate: 14.5, tax: "ir", color: COLORS[2] },
    { id: 4, name: "Tesouro IPCA+", type: "ipca_plus", rate: 7.0, tax: "ir", color: COLORS[3] },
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
            color: typeof o?.color === "string" && o.color ? o.color : COLORS[idx % COLORS.length],
          };
        });
      }
    } catch (_) {}
    return DEFAULT_OFFERS.map((o) => ({ ...o }));
  }

  function saveOffers() {
    try {
      localStorage.setItem(OFFERS_STORAGE_KEY, JSON.stringify(compState.offers));
    } catch (_) {}
  }

  function isValidRateForType(type, rate) {
    if (!Number.isFinite(rate)) return false;
    if (type === "cdi_pct") return rate >= 0;
    return rate > -100;
  }

  const liveInit = window.LIVE_RATES || { cdi: 13.65, ipca12m: 4.63, source: "local" };
  let liveSource = liveInit.source || "local";
  let premisesOverridden = false;

  const escapeHtml = Core.escapeHtml;

  const eqState = {
    cdi: liveInit.cdi,
    ipca: liveInit.ipca12m,
    termVal: 24,
    termUnit: "months", // months | days
    amount: 10000,
    type: "cdi_pct",
    rate: 100,
    tax: "ir",
  };

  const initialOffers = loadOffers();

  const compState = {
    cdi: liveInit.cdi,
    ipca: liveInit.ipca12m,
    termVal: 24,
    termUnit: "months", // months | days
    amount: 10000,
    offers: initialOffers,
    nextId: Math.max(0, ...initialOffers.map((o) => Number(o.id) || 0)) + 1,
    chart: null,
  };

  const DAYS_PER_MONTH = 30.4375;

  function getIrRate(termVal, termUnit) {
    const days = termUnit === "days" ? termVal : termVal * DAYS_PER_MONTH;
    if (days <= 180) return 0.225;
    if (days <= 360) return 0.20;
    if (days <= 720) return 0.175;
    return 0.15;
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

  const formatPct = Core.formatPct;

  const formatBRL = Core.formatBRL;

  function calcAnnualGross(type, rate, cdiPct, ipcaPct) {
    const cdi = cdiPct / 100;
    const ipca = ipcaPct / 100;
    if (type === "cdi_pct") return cdi * (rate / 100);
    if (type === "pre") return rate / 100;
    return (1 + ipca) * (1 + rate / 100) - 1;
  }

  function evaluateOption(type, rate, tax, ctxState = compState) {
    const t = getTermYears(ctxState.termVal, ctxState.termUnit);
    const irStd = getIrRate(ctxState.termVal, ctxState.termUnit);
    const ir = tax === "exempt" ? 0 : irStd;
    const annualGross = calcAnnualGross(type, rate, ctxState.cdi, ctxState.ipca);
    const safeGrossBase = Math.max(1e-6, 1 + annualGross);
    const grossFactor = Math.pow(safeGrossBase, t);
    const netFactor = 1 + (grossFactor - 1) * (1 - ir);
    const safeNetBase = Math.max(1e-6, netFactor);
    const annualNet = Math.pow(safeNetBase, 1 / t) - 1;
    const safeIpcaBase = Math.max(1e-6, 1 + ctxState.ipca / 100);
    const realAnnualNet = (1 + annualNet) / safeIpcaBase - 1;
    const finalNet = ctxState.amount * netFactor;

    const reqGrossFactor = 1 + (netFactor - 1) / (1 - irStd);
    const safeReqGrossBase = Math.max(1e-6, reqGrossFactor);
    const reqAnnualGross = Math.pow(safeReqGrossBase, 1 / t) - 1;
    const equivCdiTaxed = ctxState.cdi > 0 ? (reqAnnualGross / (ctxState.cdi / 100)) * 100 : 0;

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

  function grossRatesForNetFactor(netFactor, irRate, ctxState = eqState) {
    const t = getTermYears(ctxState.termVal, ctxState.termUnit);
    const reqGrossFactor = 1 + (netFactor - 1) / (1 - irRate);
    const safeReqGrossBase = Math.max(1e-6, reqGrossFactor);
    const reqAnnualGross = Math.pow(safeReqGrossBase, 1 / t) - 1;
    const cdi = ctxState.cdi / 100;
    const safeIpcaBase = Math.max(1e-6, 1 + ctxState.ipca / 100);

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
  const amountEl = document.getElementById("compAmount");
  const eqAmountEl = document.getElementById("eqAmount");
  const eqTypeEl = document.getElementById("eqType");
  const eqRateEl = document.getElementById("eqRate");
  const eqTaxEl = document.getElementById("eqTax");
  const eqTermValEl = document.getElementById("eqTermVal");
  const eqTermUnitEl = document.getElementById("eqTermUnit");
  const compTermValEl = document.getElementById("compTermVal");
  const compTermUnitEl = document.getElementById("compTermUnit");
  const compLiveRatesEl = document.getElementById("compLiveRates");
  const eqGridEl = document.getElementById("eqGrid");
  const eqSubtitleEl = document.getElementById("eqSubtitle");
  const offersListEl = document.getElementById("offersList");
  const addOfferBtn = document.getElementById("addOfferBtn");
  const resetOffersBtn = document.getElementById("resetOffersBtn");
  const compChartSubEl = document.getElementById("compChartSub");
  const downloadCompPngBtn = document.getElementById("downloadCompPngBtn");

  function renderEquivalence() {
    const res = evaluateOption(eqState.type, eqState.rate, eqState.tax, eqState);
    const irStd = getIrRate(eqState.termVal, eqState.termUnit);
    const taxed = grossRatesForNetFactor(res.netFactor, irStd, eqState);
    const exempt = grossRatesForNetFactor(res.netFactor, 0, eqState);

    eqSubtitleEl.textContent = `Prazo de ${formatTermLabel(eqState.termVal, eqState.termUnit)} (IR regressivo de ${(irStd * 100).toFixed(1).replace(".", ",")}% sobre tributados) • CDI ${formatPct(eqState.cdi)} | IPCA ${formatPct(eqState.ipca)}`;

    const cards = [
      {
        label: "Rendimento Líquido",
        val: `${formatPct(res.annualNetPct)} a.a.`,
        sub: `Base ${formatBRL(eqState.amount, 0)} • ${formatPct(res.netPeriodPct)} no período • ${formatBRL(res.finalNet)}`,
      },
      {
        label: "Equiv. % do CDI (c/ IR)",
        val: `${formatPct(taxed.cdiPct, 1)} do CDI`,
        sub: `Isento: ${formatPct(exempt.cdiPct, 1)} do CDI`,
      },
      {
        label: "Equiv. Prefixado (c/ IR)",
        val: `${formatPct(taxed.prePct)} a.a.`,
        sub: `Isento: ${formatPct(exempt.prePct)} a.a.`,
      },
      {
        label: "Equiv. IPCA+ (c/ IR)",
        val: `IPCA + ${formatPct(taxed.ipcaPlusPct)}`,
        sub: `Isento: IPCA + ${formatPct(exempt.ipcaPlusPct)}`,
      },
    ];

    eqGridEl.innerHTML = cards
      .map(
        (c) => `
      <div class="eq-card">
        <span class="eq-card-label">${c.label}</span>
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
    compState.offers.forEach((offer) => {
      const row = document.createElement("div");
      row.className = "offer-row";
      row.style.setProperty("--offer-color", offer.color);
      row.innerHTML = `
        <div class="offer-name-wrap">
          <span class="offer-swatch" aria-hidden="true"></span>
          <input type="text" class="offer-name" aria-label="Nome do investimento" />
        </div>
        <select class="offer-type" aria-label="Indexador">
          <option value="cdi_pct" ${offer.type === "cdi_pct" ? "selected" : ""}>% do CDI</option>
          <option value="pre" ${offer.type === "pre" ? "selected" : ""}>Pré (% a.a.)</option>
          <option value="ipca_plus" ${offer.type === "ipca_plus" ? "selected" : ""}>IPCA + (% a.a.)</option>
        </select>
        <input type="number" class="offer-rate" step="0.1" value="${offer.rate}" aria-label="Taxa" />
        <label class="offer-exempt-check">
          <input type="checkbox" class="offer-tax-check" ${offer.tax === "exempt" ? "checked" : ""} />
          <span>Isento de IR</span>
        </label>
        <button type="button" class="remove-offer-btn" title="Remover" aria-label="Remover opção">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      `;
      const nameInput = row.querySelector(".offer-name");
      const typeSelect = row.querySelector(".offer-type");
      const rateInput = row.querySelector(".offer-rate");
      const taxCheck = row.querySelector(".offer-tax-check");
      const removeBtn = row.querySelector(".remove-offer-btn");

      nameInput.value = offer.name;
      removeBtn.disabled = onlyOneOffer;

      nameInput.addEventListener("input", (e) => {
        offer.name = e.target.value || "Opção";
        saveOffers();
        renderComparisonOutputs();
      });
      typeSelect.addEventListener("change", (e) => {
        offer.type = e.target.value;
        if (!isValidRateForType(offer.type, offer.rate)) {
          offer.rate = offer.type === "cdi_pct" ? 100 : 7.0;
          rateInput.value = offer.rate;
        }
        rateInput.removeAttribute("aria-invalid");
        saveOffers();
        renderComparisonOutputs();
      });
      rateInput.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        if (!isValidRateForType(offer.type, v)) {
          rateInput.setAttribute("aria-invalid", "true");
          return;
        }
        rateInput.removeAttribute("aria-invalid");
        offer.rate = v;
        saveOffers();
        renderComparisonOutputs();
      });
      rateInput.addEventListener("blur", () => {
        rateInput.removeAttribute("aria-invalid");
        rateInput.value = offer.rate;
      });
      taxCheck.addEventListener("change", (e) => {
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

  function renderComparisonOutputs() {
    const evaluated = compState.offers
      .map((o) => ({
        ...o,
        ...evaluateOption(o.type, o.rate, o.tax),
      }))
      .sort((a, b) => b.finalNet - a.finalNet);

    const bestNet = evaluated.length ? evaluated[0].finalNet : 0;

    const answerEl = document.getElementById("ansComparator");
    if (answerEl) {
      answerEl.textContent = evaluated.length
        ? `Melhor resultado líquido no prazo: ${evaluated[0].name}, com ${formatBRL(bestNet)}.`
        : "Adicione uma opção para comparar.";
    }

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
    compChartSubEl.textContent = `Aplicação de ${formatBRL(compState.amount)} por ${formatTermLabel(compState.termVal, compState.termUnit)} • Rentabilidade líquida acumulada no período (%)`;

    const styles = getComputedStyle(document.documentElement);
    const textColor = styles.getPropertyValue("--text-muted").trim();
    const gridColor = styles.getPropertyValue("--grid").trim();
    const tooltipBg = styles.getPropertyValue("--tooltip-bg").trim() || "#0a2540";
    const tooltipBorder = styles.getPropertyValue("--tooltip-border").trim() || "#1e3a5f";
    const tooltipTitle = styles.getPropertyValue("--tooltip-title").trim() || "#ffffff";
    const tooltipBody = styles.getPropertyValue("--tooltip-body").trim() || "#e2e8f0";

    const ctx = document.getElementById("compChart").getContext("2d");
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
            borderRadius: 8,
            barThickness: 28,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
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
                return ` Líquido: ${formatPct(item.netPeriodPct)} (${formatBRL(item.finalNet)})`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { family: "JetBrains Mono, monospace", size: 11 },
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

    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
  }

  function updateLiveRatesBadge() {
    if (!compLiveRatesEl) return;
    const prefix = premisesOverridden
      ? "Premissa ajustada"
      : liveSource === "live"
      ? "BCB ao vivo"
      : liveSource === "offline"
      ? "Base local (offline)"
      : "Taxa ref.";
    compLiveRatesEl.textContent = `${prefix}: CDI ${formatPct(eqState.cdi)} • IPCA ${formatPct(eqState.ipca)}`;
  }

  // Lê CDI e IPCA do painel de premissas (valem para todas as abas)
  function syncPremises() {
    const P = Core.getPremises();
    eqState.cdi = compState.cdi = P.cdi;
    eqState.ipca = compState.ipca = P.ipca;
    liveSource = P.source;
    premisesOverridden = Boolean(P.cdiOverridden || P.ipcaOverridden);
  }

  function renderAllComparator() {
    syncPremises();
    updateLiveRatesBadge();
    renderEquivalence();
    const panel = document.getElementById("tab-comparator");
    if (panel && panel.classList.contains("active")) {
      renderComparisonOutputs();
    }
    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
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
    if (tabName === "comparator") {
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

    function syncAmountInputs(val, sourceEl) {
      eqState.amount = val;
      compState.amount = val;
      if (amountEl) {
        amountEl.removeAttribute("aria-invalid");
        if (sourceEl !== amountEl) amountEl.value = val;
      }
      if (eqAmountEl) {
        eqAmountEl.removeAttribute("aria-invalid");
        if (sourceEl !== eqAmountEl) eqAmountEl.value = val;
      }
      renderAllComparator();
    }

    if (amountEl) {
      amountEl.value = compState.amount;
      amountEl.addEventListener("input", () => {
        const v = parseFloat(amountEl.value);
        if (!Number.isFinite(v) || v <= 0) {
          amountEl.setAttribute("aria-invalid", "true");
          return;
        }
        syncAmountInputs(v, amountEl);
      });
      amountEl.addEventListener("blur", () => {
        amountEl.removeAttribute("aria-invalid");
        amountEl.value = compState.amount;
      });
    }

    if (eqAmountEl) {
      eqAmountEl.value = eqState.amount;
      eqAmountEl.addEventListener("input", () => {
        const v = parseFloat(eqAmountEl.value);
        if (!Number.isFinite(v) || v <= 0) {
          eqAmountEl.setAttribute("aria-invalid", "true");
          return;
        }
        syncAmountInputs(v, eqAmountEl);
      });
      eqAmountEl.addEventListener("blur", () => {
        eqAmountEl.removeAttribute("aria-invalid");
        eqAmountEl.value = eqState.amount;
      });
    }

    eqTypeEl.addEventListener("change", () => {
      eqState.type = eqTypeEl.value;
      const cur = parseFloat(eqRateEl.value);
      if (!isValidRateForType(eqState.type, cur)) {
        eqState.rate = eqState.type === "cdi_pct" ? 100 : 7.0;
        eqRateEl.value = eqState.rate;
      }
      eqRateEl.removeAttribute("aria-invalid");
      renderEquivalence();
      if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
    });
    eqRateEl.addEventListener("input", () => {
      const v = parseFloat(eqRateEl.value);
      if (!isValidRateForType(eqState.type, v)) {
        eqRateEl.setAttribute("aria-invalid", "true");
        return;
      }
      eqRateEl.removeAttribute("aria-invalid");
      eqState.rate = v;
      renderEquivalence();
      if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
    });
    eqRateEl.addEventListener("blur", () => {
      eqRateEl.removeAttribute("aria-invalid");
      eqRateEl.value = eqState.rate;
    });
    eqTaxEl.addEventListener("change", () => {
      eqState.tax = eqTaxEl.value;
      renderEquivalence();
      if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
    });

    document.querySelectorAll("#compModeSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#compModeSelector .seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const mode = btn.dataset.compmode;
        document.getElementById("compViewEq").classList.toggle("active", mode === "eq");
        document.getElementById("compViewCompare").classList.toggle("active", mode === "compare");
        if (mode === "compare") {
          renderComparisonOutputs();
        }
        if (typeof window.updatePrintSummary === "function") window.updatePrintSummary();
      });
    });

    if (eqTermValEl) {
      eqTermValEl.addEventListener("input", () => {
        const v = parseInt(eqTermValEl.value, 10);
        if (!Number.isFinite(v) || v < 1) {
          eqTermValEl.setAttribute("aria-invalid", "true");
          return;
        }
        eqTermValEl.removeAttribute("aria-invalid");
        eqState.termVal = v;
        renderEquivalence();
      });
      eqTermValEl.addEventListener("blur", () => {
        eqTermValEl.removeAttribute("aria-invalid");
        eqTermValEl.value = eqState.termVal;
      });
    }
    if (eqTermUnitEl) {
      eqTermUnitEl.addEventListener("change", () => {
        const prevUnit = eqState.termUnit;
        eqState.termUnit = eqTermUnitEl.value;
        if (prevUnit !== eqState.termUnit) {
          eqState.termVal =
            eqState.termUnit === "days"
              ? Math.round(eqState.termVal * DAYS_PER_MONTH)
              : Math.max(1, Math.round(eqState.termVal / DAYS_PER_MONTH));
          if (eqTermValEl) {
            eqTermValEl.value = eqState.termVal;
            eqTermValEl.removeAttribute("aria-invalid");
          }
        }
        renderEquivalence();
      });
    }

    if (compTermValEl) {
      compTermValEl.addEventListener("input", () => {
        const v = parseInt(compTermValEl.value, 10);
        if (!Number.isFinite(v) || v < 1) {
          compTermValEl.setAttribute("aria-invalid", "true");
          return;
        }
        compTermValEl.removeAttribute("aria-invalid");
        compState.termVal = v;
        renderComparisonOutputs();
      });
      compTermValEl.addEventListener("blur", () => {
        compTermValEl.removeAttribute("aria-invalid");
        compTermValEl.value = compState.termVal;
      });
    }
    if (compTermUnitEl) {
      compTermUnitEl.addEventListener("change", () => {
        const prevUnit = compState.termUnit;
        compState.termUnit = compTermUnitEl.value;
        if (prevUnit !== compState.termUnit) {
          compState.termVal =
            compState.termUnit === "days"
              ? Math.round(compState.termVal * DAYS_PER_MONTH)
              : Math.max(1, Math.round(compState.termVal / DAYS_PER_MONTH));
          if (compTermValEl) {
            compTermValEl.value = compState.termVal;
            compTermValEl.removeAttribute("aria-invalid");
          }
        }
        renderComparisonOutputs();
      });
    }

    addOfferBtn.addEventListener("click", () => {
      const color = COLORS[(compState.nextId - 1) % COLORS.length];
      compState.offers.push({
        id: compState.nextId++,
        name: `Opção ${compState.nextId - 1}`,
        type: "cdi_pct",
        rate: 100,
        tax: "ir",
        color,
      });
      saveOffers();
      renderOffersEditor();
      renderComparisonOutputs();
    });

    if (resetOffersBtn) {
      resetOffersBtn.addEventListener("click", () => {
        compState.offers = DEFAULT_OFFERS.map((o) => ({ ...o }));
        compState.nextId = Math.max(0, ...compState.offers.map((o) => Number(o.id) || 0)) + 1;
        if (compTermValEl) compTermValEl.removeAttribute("aria-invalid");
        if (amountEl) amountEl.removeAttribute("aria-invalid");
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

    window.addEventListener("premises-changed", () => {
      renderAllComparator();
    });

    // Re-render comparator chart when theme changes (only when visible)
    document.getElementById("themeToggle").addEventListener("click", () => {
      const panel = document.getElementById("tab-comparator");
      if (panel && panel.classList.contains("active")) {
        setTimeout(() => renderComparisonOutputs(), 10);
      }
    });

    renderOffersEditor();
    renderAllComparator();
  }

  initComparator();
})();
