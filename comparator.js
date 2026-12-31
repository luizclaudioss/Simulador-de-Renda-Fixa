(() => {
  const COLORS = ["#38bdf8", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#ef4444", "#14b8a6"];

  const liveInit = window.LIVE_RATES || { cdi: 13.65, ipca12m: 4.63, source: "local" };
  let liveSource = liveInit.source || "local";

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

  const compState = {
    cdi: liveInit.cdi,
    ipca: liveInit.ipca12m,
    termVal: 24,
    termUnit: "months", // months | days
    amount: 10000,
    offers: [
      { id: 1, name: "CDB Pós-fixado", type: "cdi_pct", rate: 115, tax: "ir", color: COLORS[0] },
      { id: 2, name: "LCI / LCA Isenta", type: "cdi_pct", rate: 94, tax: "exempt", color: COLORS[1] },
      { id: 3, name: "CDB Prefixado", type: "pre", rate: 14.5, tax: "ir", color: COLORS[2] },
      { id: 4, name: "Tesouro IPCA+", type: "ipca_plus", rate: 7.0, tax: "ir", color: COLORS[3] },
    ],
    nextId: 5,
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

  function formatPct(val, decimals = 2) {
    return (
      val.toLocaleString("pt-BR", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }) + "%"
    );
  }

  function formatBRL(val) {
    return val.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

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
    const grossFactor = Math.pow(1 + annualGross, t);
    const netFactor = 1 + (grossFactor - 1) * (1 - ir);
    const annualNet = Math.pow(netFactor, 1 / t) - 1;
    const realAnnualNet = (1 + annualNet) / (1 + ctxState.ipca / 100) - 1;
    const finalNet = ctxState.amount * netFactor;

    const reqGrossFactor = 1 + (netFactor - 1) / (1 - irStd);
    const reqAnnualGross = Math.pow(reqGrossFactor, 1 / t) - 1;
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
    const reqAnnualGross = Math.pow(reqGrossFactor, 1 / t) - 1;
    const cdi = ctxState.cdi / 100;
    const ipca = ctxState.ipca / 100;

    return {
      cdiPct: cdi > 0 ? (reqAnnualGross / cdi) * 100 : 0,
      prePct: reqAnnualGross * 100,
      ipcaPlusPct: ((1 + reqAnnualGross) / (1 + ipca) - 1) * 100,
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
  const eqTypeEl = document.getElementById("eqType");
  const eqRateEl = document.getElementById("eqRate");
  const eqTaxEl = document.getElementById("eqTax");
  const eqTermValEl = document.getElementById("eqTermVal");
  const eqTermUnitEl = document.getElementById("eqTermUnit");
  const compTermValEl = document.getElementById("compTermVal");
  const compTermUnitEl = document.getElementById("compTermUnit");
  const compIpcaProjEl = document.getElementById("compIpcaProj");
  const compCdiProjEl = document.getElementById("compCdiProj");
  const compLiveRatesEl = document.getElementById("compLiveRates");
  const eqGridEl = document.getElementById("eqGrid");
  const eqSubtitleEl = document.getElementById("eqSubtitle");
  const offersListEl = document.getElementById("offersList");
  const addOfferBtn = document.getElementById("addOfferBtn");
  const compChartSubEl = document.getElementById("compChartSub");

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
        sub: `${formatPct(res.netPeriodPct)} no período • ${formatBRL(res.finalNet)}`,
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
    compState.offers.forEach((offer) => {
      const row = document.createElement("div");
      row.className = "offer-row";
      row.style.setProperty("--offer-color", offer.color);
      row.innerHTML = `
        <input type="text" class="offer-name" aria-label="Nome do investimento" />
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
        <button type="button" class="remove-offer-btn" title="Remover">✕</button>
      `;
      row.querySelector(".offer-name").value = offer.name;

      row.querySelector(".offer-name").addEventListener("input", (e) => {
        offer.name = e.target.value || "Opção";
        renderComparisonOutputs();
      });
      row.querySelector(".offer-type").addEventListener("change", (e) => {
        offer.type = e.target.value;
        renderComparisonOutputs();
      });
      row.querySelector(".offer-rate").addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        if (!Number.isFinite(v)) return;
        offer.rate = v;
        renderComparisonOutputs();
      });
      row.querySelector(".offer-tax-check").addEventListener("change", (e) => {
        offer.tax = e.target.checked ? "exempt" : "ir";
        renderComparisonOutputs();
      });
      row.querySelector(".remove-offer-btn").addEventListener("click", () => {
        if (compState.offers.length <= 1) return;
        compState.offers = compState.offers.filter((o) => o.id !== offer.id);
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
            backgroundColor: "#0a2540",
            titleColor: "#ffffff",
            bodyColor: "#e2e8f0",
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
  }

  function updateLiveRatesBadge() {
    if (!compLiveRatesEl) return;
    const prefix = liveSource === "live" ? "BCB ao vivo" : liveSource === "offline" ? "Base local (offline)" : "Taxa ref.";
    compLiveRatesEl.textContent = `${prefix}: CDI ${formatPct(eqState.cdi)} • IPCA ${formatPct(eqState.ipca)}`;
  }

  function renderAllComparator() {
    updateLiveRatesBadge();
    renderEquivalence();
    renderComparisonOutputs();
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const isActive = b.dataset.tab === tabName;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", isActive ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabName}`);
    });
    const mobileTabSelect = document.getElementById("mobileTabSelect");
    if (mobileTabSelect) mobileTabSelect.value = tabName;
    if (tabName === "comparator") {
      renderComparisonOutputs();
    }
    window.dispatchEvent(new CustomEvent("tabchanged", { detail: tabName }));
  }

  function initComparator() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    const mobileTabSelect = document.getElementById("mobileTabSelect");
    if (mobileTabSelect) {
      mobileTabSelect.addEventListener("change", () => switchTab(mobileTabSelect.value));
    }

    if (amountEl) {
      amountEl.addEventListener("input", () => {
        const v = parseFloat(amountEl.value);
        if (!Number.isFinite(v) || v <= 0) return;
        compState.amount = v;
        updateLiveRatesBadge();
      renderEquivalence();
      const panel = document.getElementById("tab-comparator");
      if (panel && panel.classList.contains("active")) {
        renderComparisonOutputs();
      }
      });
    }

    eqTypeEl.addEventListener("change", () => {
      eqState.type = eqTypeEl.value;
      renderEquivalence();
    });
    eqRateEl.addEventListener("input", () => {
      const v = parseFloat(eqRateEl.value);
      if (!Number.isFinite(v)) return;
      eqState.rate = v;
      renderEquivalence();
    });
    eqTaxEl.addEventListener("change", () => {
      eqState.tax = eqTaxEl.value;
      renderEquivalence();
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
      });
    });

    if (eqTermValEl) {
      eqTermValEl.addEventListener("input", () => {
        const v = parseInt(eqTermValEl.value, 10);
        if (!Number.isFinite(v) || v < 1) return;
        eqState.termVal = v;
        renderEquivalence();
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
          if (eqTermValEl) eqTermValEl.value = eqState.termVal;
        }
        renderEquivalence();
      });
    }

    if (compTermValEl) {
      compTermValEl.addEventListener("input", () => {
        const v = parseInt(compTermValEl.value, 10);
        if (!Number.isFinite(v) || v < 1) return;
        compState.termVal = v;
        renderComparisonOutputs();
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
          if (compTermValEl) compTermValEl.value = compState.termVal;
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
      renderOffersEditor();
      renderComparisonOutputs();
    });

    let userEditedCompIpca = false;
    let userEditedCompCdi = false;

    if (compIpcaProjEl) {
      compIpcaProjEl.value = compState.ipca.toFixed(2);
      compIpcaProjEl.addEventListener("input", () => {
        const v = parseFloat(compIpcaProjEl.value);
        if (!Number.isFinite(v) || v <= -100) return;
        userEditedCompIpca = true;
        compState.ipca = v;
        updateLiveRatesBadge();
      renderEquivalence();
      const panel = document.getElementById("tab-comparator");
      if (panel && panel.classList.contains("active")) {
        renderComparisonOutputs();
      }
      });
    }

    if (compCdiProjEl) {
      compCdiProjEl.value = compState.cdi.toFixed(2);
      compCdiProjEl.addEventListener("input", () => {
        const v = parseFloat(compCdiProjEl.value);
        if (!Number.isFinite(v) || v < 0) return;
        userEditedCompCdi = true;
        compState.cdi = v;
        updateLiveRatesBadge();
      renderEquivalence();
      const panel = document.getElementById("tab-comparator");
      if (panel && panel.classList.contains("active")) {
        renderComparisonOutputs();
      }
      });
    }

    window.addEventListener("live-rates-updated", (e) => {
      if (!e.detail) return;
      if (e.detail.source) liveSource = e.detail.source;
      if (Number.isFinite(e.detail.cdi)) eqState.cdi = e.detail.cdi;
      if (Number.isFinite(e.detail.ipca12m)) eqState.ipca = e.detail.ipca12m;
      if (!userEditedCompCdi && Number.isFinite(e.detail.cdi)) {
        compState.cdi = e.detail.cdi;
        if (compCdiProjEl) compCdiProjEl.value = compState.cdi.toFixed(2);
      }
      if (!userEditedCompIpca && Number.isFinite(e.detail.ipca12m)) {
        compState.ipca = e.detail.ipca12m;
        if (compIpcaProjEl) compIpcaProjEl.value = compState.ipca.toFixed(2);
      }
      updateLiveRatesBadge();
      renderEquivalence();
      const panel = document.getElementById("tab-comparator");
      if (panel && panel.classList.contains("active")) {
        renderComparisonOutputs();
      }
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
