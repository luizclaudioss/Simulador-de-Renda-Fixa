(() => {
  let DATA = Array.isArray(window.HISTORICAL_DATA) ? [...window.HISTORICAL_DATA] : [];

  const RATE_PALETTE = [
    "#635bff",
    "#d97706",
    "#09825d",
    "#e11d48",
    "#7c3aed",
    "#0d9488",
    "#ea580c",
    "#4f46e5",
  ];

  const DEFAULT_CUSTOM_RATES = [
    { id: "r1", kind: "ipca", rate: 6.0, color: "#635bff", visible: true },
    { id: "r2", kind: "pre", rate: 10.0, color: "#d97706", visible: true },
  ];

  const STORAGE_KEY = "cdi_ipca_dynamic_rates_v3";

  function loadCustomRates() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (Array.isArray(saved)) {
        return saved.map((item, idx) => ({
          id: item.id || `r_${Date.now()}_${idx}`,
          kind: item.kind === "pre" ? "pre" : "ipca",
          rate: Number.isFinite(Number(item.rate)) ? Number(item.rate) : 7.0,
          color: item.color || RATE_PALETTE[idx % RATE_PALETTE.length],
          visible: item.visible !== false,
        }));
      }
    } catch (_) {}
    return DEFAULT_CUSTOM_RATES.map((r) => ({ ...r }));
  }

  function saveCustomRates() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customRates));
    } catch (_) {}
  }

  function formatRateLabel(val) {
    return Number(val).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  let customRates = loadCustomRates();
  let nextRateSeq = 10;

  const FIXED_BENCHMARKS = [
    {
      id: "cdi",
      label: "CDI",
      color: "#0284c7",
      visible: true,
      isBenchmark: false,
      monthlyFactor: (row) => 1 + row.cdi / 100,
    },
    {
      id: "ipca",
      label: "IPCA (Inflação)",
      color: "#94a3b8",
      visible: false,
      isBenchmark: true,
      dashed: true,
      monthlyFactor: (row) => 1 + row.ipca / 100,
    },
  ];

  function getSeriesConfig() {
    const customSeries = customRates.map((cr) => ({
      id: cr.id,
      label:
        cr.kind === "pre"
          ? `Pré ${formatRateLabel(cr.rate)}%`
          : `IPCA+${formatRateLabel(cr.rate)}%`,
      color: cr.color,
      visible: cr.visible,
      isBenchmark: false,
      customRef: cr,
      monthlyFactor:
        cr.kind === "pre"
          ? () => Math.pow(1 + cr.rate / 100, 1 / 12)
          : (row) => (1 + row.ipca / 100) * Math.pow(1 + cr.rate / 100, 1 / 12),
    }));
    return [...customSeries, ...FIXED_BENCHMARKS];
  }

  const AMOUNT_STORAGE_KEY = "cdi_ipca_initial_amount_v1";

  function loadInitialAmount() {
    try {
      const val = parseFloat(localStorage.getItem(AMOUNT_STORAGE_KEY));
      if (Number.isFinite(val) && val > 0) return val;
    } catch (_) {}
    return 1000;
  }

  const state = {
    metric: "pct", // pct | brl | real | rolling12
    initialAmount: loadInitialAmount(),
    startIdx: 0,
    endIdx: Math.max(0, DATA.length - 1),
    chart: null,
  };

  const MONTH_NAMES = [
    "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
    "Jul", "Ago", "Set", "Out", "Nov", "Dez",
  ];

  function formatMonthLabel(ym) {
    const [y, m] = ym.split("-");
    return `${MONTH_NAMES[parseInt(m, 10) - 1]}/${y}`;
  }

  const formatPct = Core.formatPct;

  const formatBRL = Core.formatBRL;

  function computeTrailing12mIpca(rows) {
    if (!rows || rows.length < 12) return 4.63;
    const last12 = rows.slice(-12);
    let f = 1.0;
    for (const r of last12) f *= 1 + r.ipca / 100;
    return Number(((f - 1) * 100).toFixed(2));
  }

  window.LIVE_RATES = {
    cdi: 13.65,
    ipca12m: computeTrailing12mIpca(DATA),
    source: "local",
  };

  let fullIndex = {};
  function rebuildFullIndex() {
    fullIndex = {};
    for (const s of getSeriesConfig()) {
      const arr = [1.0];
      for (let i = 0; i < DATA.length; i++) {
        arr.push(arr[i] * s.monthlyFactor(DATA[i]));
      }
      fullIndex[s.id] = arr;
    }
  }
  rebuildFullIndex();

  // DOM refs
  const datePickerEl = document.getElementById("datePicker");
  const dateTriggerEl = document.getElementById("dateTrigger");
  const dateTriggerTextEl = document.getElementById("dateTriggerText");
  const datePopoverEl = document.getElementById("datePopover");
  const dpStartYearEl = document.getElementById("dpStartYear");
  const dpEndYearEl = document.getElementById("dpEndYear");
  const dpStartMonthsEl = document.getElementById("dpStartMonths");
  const dpEndMonthsEl = document.getElementById("dpEndMonths");
  const dpSummaryEl = document.getElementById("dpSummary");
  const dpDoneBtn = document.getElementById("dpDoneBtn");
  const seriesPillsEl = document.getElementById("seriesPills");
  const kpiGridEl = document.getElementById("kpiGrid");
  const chartTitleEl = document.getElementById("chartTitle");
  const chartSubtitleEl = document.getElementById("chartSubtitle");
  const mainChartLegendEl = document.getElementById("mainChartLegend");
  const headerSubtitleEl = document.getElementById("headerSubtitle");
  const syncStatusEl = document.getElementById("syncStatus");
  const syncTextEl = document.getElementById("syncText");
  const refreshBtn = document.getElementById("refreshBtn");
  const exportPdfBtn = document.getElementById("exportPdfBtn");
  const downloadMainPngBtn = document.getElementById("downloadMainPngBtn");
  const themeToggle = document.getElementById("themeToggle");
  const themeIcon = document.getElementById("themeIcon");
  const themeLabel = document.getElementById("themeLabel");

  const ratesInputsEl = document.getElementById("ratesInputs");
  const addIpcaBtn = document.getElementById("addIpcaBtn");
  const addPreBtn = document.getElementById("addPreBtn");
  const resetRatesBtn = document.getElementById("resetRatesBtn");
  const initialAmountEl = document.getElementById("initialAmount");

  const dpView = {
    startYear: DATA.length ? parseInt(DATA[0].m.slice(0, 4), 10) : 2000,
    endYear: DATA.length ? parseInt(DATA[DATA.length - 1].m.slice(0, 4), 10) : 2026,
  };

  function getMinMaxYears() {
    if (!DATA.length) return { minY: 2000, maxY: 2026 };
    return {
      minY: parseInt(DATA[0].m.slice(0, 4), 10),
      maxY: parseInt(DATA[DATA.length - 1].m.slice(0, 4), 10),
    };
  }

  function updateDateTriggerLabel() {
    if (!DATA.length) return;
    const startLabel = formatMonthLabel(DATA[state.startIdx].m);
    const endLabel = formatMonthLabel(DATA[state.endIdx].m);
    dateTriggerTextEl.textContent = `${startLabel} – ${endLabel}`;
    const count = state.endIdx - state.startIdx + 1;
    dpSummaryEl.textContent = `${count} ${count === 1 ? "mês selecionado" : "meses selecionados"}`;
  }

  function renderDatePopoverGrid(side) {
    const isStart = side === "start";
    const year = isStart ? dpView.startYear : dpView.endYear;
    const yearEl = isStart ? dpStartYearEl : dpEndYearEl;
    const gridEl = isStart ? dpStartMonthsEl : dpEndMonthsEl;
    const { minY, maxY } = getMinMaxYears();

    yearEl.textContent = year;

    const prevBtn = datePopoverEl.querySelector(`.dp-nav-btn[data-side="${side}"][data-dir="-1"]`);
    const nextBtn = datePopoverEl.querySelector(`.dp-nav-btn[data-side="${side}"][data-dir="1"]`);
    if (prevBtn) prevBtn.disabled = year <= minY;
    if (nextBtn) nextBtn.disabled = year >= maxY;

    const ymIndexMap = new Map(DATA.map((r, i) => [r.m, i]));
    gridEl.innerHTML = "";

    MONTH_NAMES.forEach((mName, mIdx) => {
      const ym = `${year}-${String(mIdx + 1).padStart(2, "0")}`;
      const idx = ymIndexMap.get(ym);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dp-month-btn";
      btn.textContent = mName;

      if (idx === undefined) {
        btn.disabled = true;
      } else {
        if ((isStart && idx === state.startIdx) || (!isStart && idx === state.endIdx)) {
          btn.classList.add("selected");
        } else if (idx >= state.startIdx && idx <= state.endIdx) {
          btn.classList.add("in-range");
        }

        btn.addEventListener("click", () => {
          if (isStart) {
            state.startIdx = idx;
            if (state.startIdx > state.endIdx) state.endIdx = state.startIdx;
          } else {
            state.endIdx = idx;
            if (state.endIdx < state.startIdx) state.startIdx = state.endIdx;
          }
          clearPeriodButtons();
          updateDateTriggerLabel();
          renderDatePopover();
          render();
        });
      }

      gridEl.appendChild(btn);
    });
  }

  function renderDatePopover() {
    renderDatePopoverGrid("start");
    renderDatePopoverGrid("end");
  }

  function syncPopoverYearsToSelection() {
    if (!DATA.length) return;
    dpView.startYear = parseInt(DATA[state.startIdx].m.slice(0, 4), 10);
    dpView.endYear = parseInt(DATA[state.endIdx].m.slice(0, 4), 10);
  }

  function populateDateSelectors(keepEndAtLatest = false) {
    const prevStartYm = DATA[state.startIdx]?.m;
    const prevEndYm = DATA[state.endIdx]?.m;
    const wasAtEnd = state.endIdx >= DATA.length - 1;

    if (keepEndAtLatest || wasAtEnd) {
      const activePeriodBtn = document.querySelector("#periodSelector .seg-btn.active");
      if (activePeriodBtn) {
        const months = parseInt(activePeriodBtn.dataset.months, 10);
        state.endIdx = DATA.length - 1;
        state.startIdx = Math.max(0, DATA.length - months);
      } else {
        state.endIdx = DATA.length - 1;
        const foundStart = DATA.findIndex((r) => r.m === prevStartYm);
        state.startIdx = foundStart >= 0 ? foundStart : 0;
      }
    } else {
      const foundStart = DATA.findIndex((r) => r.m === prevStartYm);
      const foundEnd = DATA.findIndex((r) => r.m === prevEndYm);
      state.startIdx = foundStart >= 0 ? foundStart : 0;
      state.endIdx = foundEnd >= 0 ? foundEnd : DATA.length - 1;
    }

    syncPopoverYearsToSelection();
    updateDateTriggerLabel();
    renderDatePopover();
    updateHeaderSubtitle();
  }

  function updateHeaderSubtitle() {
    if (!DATA.length || !headerSubtitleEl) return;
    const first = formatMonthLabel(DATA[0].m);
    const last = formatMonthLabel(DATA[DATA.length - 1].m);
    headerSubtitleEl.innerHTML = `Série histórica mensal de <strong>CDI</strong>, <strong>IPCA+</strong> e <strong>Prefixado</strong> (${first} – ${last} • ${DATA.length} meses)`;
  }

  function closeDatePopover() {
    datePopoverEl.classList.remove("open");
    dateTriggerEl.setAttribute("aria-expanded", "false");
  }

  function initSelectors() {
    populateDateSelectors(true);

    dateTriggerEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!datePopoverEl.classList.contains("open")) {
        syncPopoverYearsToSelection();
        renderDatePopover();
        datePopoverEl.classList.add("open");
        dateTriggerEl.setAttribute("aria-expanded", "true");
      }
    });

    datePopoverEl.querySelectorAll(".dp-nav-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const side = btn.dataset.side;
        const dir = parseInt(btn.dataset.dir, 10);
        const { minY, maxY } = getMinMaxYears();
        if (side === "start") {
          dpView.startYear = Math.min(maxY, Math.max(minY, dpView.startYear + dir));
        } else {
          dpView.endYear = Math.min(maxY, Math.max(minY, dpView.endYear + dir));
        }
        renderDatePopover();
      });
    });

    dpDoneBtn.addEventListener("click", () => closeDatePopover());

    const metricSelectEl = document.getElementById("metricSelect");

    document.querySelectorAll("#metricSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#metricSelector .seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.metric = btn.dataset.metric;
        if (metricSelectEl) metricSelectEl.value = state.metric;
        render();
      });
    });

    if (metricSelectEl) {
      metricSelectEl.value = state.metric;
      metricSelectEl.addEventListener("change", () => {
        state.metric = metricSelectEl.value;
        document.querySelectorAll("#metricSelector .seg-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.metric === state.metric);
        });
        render();
      });
    }

    document.querySelectorAll("#periodSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#periodSelector .seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const months = parseInt(btn.dataset.months, 10);
        state.endIdx = DATA.length - 1;
        state.startIdx = Math.max(0, DATA.length - months);
        syncPopoverYearsToSelection();
        updateDateTriggerLabel();
        renderDatePopover();
        render();
      });
    });

    themeToggle.addEventListener("click", () => {
      const root = document.documentElement;
      const isDark = root.getAttribute("data-theme") === "dark";
      const next = isDark ? "light" : "dark";
      root.setAttribute("data-theme", next);
      themeLabel.textContent = next === "dark" ? "Modo Claro" : "Modo Escuro";
      renderChart();
    });

    if (refreshBtn) refreshBtn.addEventListener("click", () => syncFromBCB());
    exportPdfBtn.addEventListener("click", () => window.print());
    downloadMainPngBtn.addEventListener("click", () => {
      const legendItems = state.chart ? getMainChartLegendItems(state.chart.data.datasets) : [];
      window.exportChartAsPng(
        "mainChart",
        chartTitleEl.textContent,
        chartSubtitleEl.textContent,
        "comparativo-renda-fixa.png",
        legendItems
      );
    });
  }

  window.exportChartAsPng = function exportChartAsPng(canvasId, title, subtitle, filename, legendItems = []) {
    const src = document.getElementById(canvasId);
    if (!src) return;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const bg = isDark ? "#111927" : "#ffffff";
    const titleColor = isDark ? "#f1f5f9" : "#0a2540";
    const subColor = isDark ? "#8b9bb4" : "#697386";
    const chipBg = isDark ? "#172133" : "#f7fafc";
    const chipBorder = isDark ? "#232f45" : "#e3e8ee";

    const dpr = window.devicePixelRatio || 1;
    const padX = 28;
    const padBottom = 20;
    const logicalPadX = padX / dpr;
    const srcLogicalW = src.width / dpr;
    const maxRowW = srcLogicalW;

    const measureCanvas = document.createElement("canvas");
    const mCtx = measureCanvas.getContext("2d");
    mCtx.font = "600 11.5px Inter, -apple-system, sans-serif";

    const wrappedChips = [];
    let rowX = 0;
    let rowIdx = 0;
    const chipGapX = 8;
    const chipGapY = 6;
    const chipH = 24;

    for (const item of legendItems) {
      const text = `${item.label}: ${item.vStr}`;
      const w = Math.ceil(26 + mCtx.measureText(text).width);
      if (rowX > 0 && rowX + w > maxRowW) {
        rowIdx++;
        rowX = 0;
      }
      wrappedChips.push({ item, text, x: rowX, row: rowIdx, w });
      rowX += w + chipGapX;
    }

    const legendRows = legendItems.length ? rowIdx + 1 : 0;
    const legendBlockH = legendRows ? legendRows * chipH + (legendRows - 1) * chipGapY + 12 : 0;
    const headerH = Math.round((64 + legendBlockH) * dpr);
    const out = document.createElement("canvas");
    out.width = src.width + padX * 2;
    out.height = src.height + headerH + padBottom;

    const ctx = out.getContext("2d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, out.width, out.height);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = titleColor;
    ctx.font = "600 17px Inter, -apple-system, sans-serif";
    ctx.fillText(title, logicalPadX, 28);
    ctx.fillStyle = subColor;
    ctx.font = "400 13px Inter, -apple-system, sans-serif";
    ctx.fillText(subtitle, logicalPadX, 48);

    if (wrappedChips.length) {
      const baseY = 60;
      ctx.font = "600 11.5px Inter, -apple-system, sans-serif";
      for (const chip of wrappedChips) {
        const cx = logicalPadX + chip.x;
        const cy = baseY + chip.row * (chipH + chipGapY);
        ctx.fillStyle = chipBg;
        ctx.strokeStyle = chipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(cx, cy, chip.w, chipH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = chip.item.color;
        ctx.beginPath();
        ctx.roundRect(cx + 8, cy + 7.5, 9, 9, 2);
        ctx.fill();

        ctx.fillStyle = titleColor;
        ctx.fillText(chip.text, cx + 22, cy + 16);
      }
    }
    ctx.restore();

    ctx.drawImage(src, padX, headerH);

    const link = document.createElement("a");
    link.download = filename;
    link.href = out.toDataURL("image/png", 1.0);
    link.click();
  };

  function renderRateInputs() {
    ratesInputsEl.innerHTML = "";
    customRates.forEach((cr) => {
      const wrapper = document.createElement("div");
      wrapper.className = "rate-field";
      wrapper.style.setProperty("--rate-color", cr.color);
      wrapper.innerHTML = `
        <span>${cr.kind === "pre" ? "Pré" : "IPCA +"}</span>
        <input type="number" step="0.01" min="-50" max="200" value="${Number(cr.rate).toFixed(2)}" aria-label="${cr.kind === "pre" ? "Taxa Pré" : "Taxa IPCA+"}" />
        <span class="unit">%</span>
        <button type="button" class="rate-remove-btn" title="Remover taxa" aria-label="Remover taxa">×</button>
      `;

      const input = wrapper.querySelector("input");
      input.addEventListener("input", () => {
        const parsed = parseFloat(input.value);
        if (!Number.isFinite(parsed) || parsed <= -100) return;
        cr.rate = parsed;
        saveCustomRates();
        rebuildFullIndex();
        initSeriesPills();
        renderAnnualTable();
        render();
      });

      input.addEventListener("blur", () => {
        input.value = Number(cr.rate).toFixed(2);
      });

      const removeBtn = wrapper.querySelector(".rate-remove-btn");
      removeBtn.addEventListener("click", () => {
        customRates = customRates.filter((item) => item.id !== cr.id);
        saveCustomRates();
        rebuildFullIndex();
        renderRateInputs();
        initSeriesPills();
        renderAnnualTable();
        render();
      });

      ratesInputsEl.appendChild(wrapper);
    });
  }

  function addCustomRate(kind) {
    const usedColors = new Set(customRates.map((r) => r.color));
    const nextColor =
      RATE_PALETTE.find((c) => !usedColors.has(c)) ||
      RATE_PALETTE[customRates.length % RATE_PALETTE.length];
    const defaultVal = kind === "pre" ? 13.5 : 6.0;
    customRates.push({
      id: `r_${Date.now()}_${nextRateSeq++}`,
      kind,
      rate: defaultVal,
      color: nextColor,
      visible: true,
    });
    saveCustomRates();
    rebuildFullIndex();
    renderRateInputs();
    initSeriesPills();
    renderAnnualTable();
    render();
  }

  function initRateInputs() {
    renderRateInputs();

    addIpcaBtn.addEventListener("click", () => addCustomRate("ipca"));
    addPreBtn.addEventListener("click", () => addCustomRate("pre"));

    resetRatesBtn.addEventListener("click", () => {
      customRates = DEFAULT_CUSTOM_RATES.map((r) => ({ ...r }));
      saveCustomRates();
      rebuildFullIndex();
      renderRateInputs();
      initSeriesPills();
      renderAnnualTable();
      render();
    });

    initialAmountEl.value = state.initialAmount;
    initialAmountEl.addEventListener("input", () => {
      const parsed = parseFloat(initialAmountEl.value);
      if (!Number.isFinite(parsed) || parsed <= 0) return;
      state.initialAmount = parsed;
      try {
        localStorage.setItem(AMOUNT_STORAGE_KEY, String(parsed));
      } catch (_) {}
      render();
    });
  }

  function clearPeriodButtons() {
    document.querySelectorAll("#periodSelector .seg-btn").forEach((b) => b.classList.remove("active"));
  }

  function initSeriesPills() {
    seriesPillsEl.innerHTML = "";
    getSeriesConfig().forEach((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `series-pill ${s.visible ? "active" : ""}`;
      btn.style.setProperty("--pill-color", s.color);
      btn.innerHTML = `<span class="pill-dot"></span><span>${s.label}</span>`;
      btn.addEventListener("click", () => {
        if (s.customRef) {
          s.customRef.visible = !s.customRef.visible;
          saveCustomRates();
          btn.classList.toggle("active", s.customRef.visible);
        } else {
          const fixed = FIXED_BENCHMARKS.find((b) => b.id === s.id);
          if (fixed) {
            fixed.visible = !fixed.visible;
            btn.classList.toggle("active", fixed.visible);
          }
        }
        render();
      });
      seriesPillsEl.appendChild(btn);
    });
  }

  function computeSliceMetrics() {
    const sIdx = state.startIdx;
    const eIdx = state.endIdx;
    const monthsCount = eIdx - sIdx + 1;
    const yearsCount = monthsCount / 12;

    const ipcaBase = fullIndex["ipca"][sIdx];
    const ipcaEnd = fullIndex["ipca"][eIdx + 1];
    const ipcaFactor = ipcaEnd / ipcaBase;

    const results = getSeriesConfig().map((s) => {
      const base = fullIndex[s.id][sIdx];
      const end = fullIndex[s.id][eIdx + 1];
      const factor = end / base;
      const cumPct = (factor - 1) * 100;
      const cagr = (Math.pow(factor, 1 / yearsCount) - 1) * 100;
      const realFactor = factor / ipcaFactor;
      const realPct = (realFactor - 1) * 100;
      const realCagr = (Math.pow(realFactor, 1 / yearsCount) - 1) * 100;
      const finalAmount = state.initialAmount * factor;

      return {
        ...s,
        label: s.label,
        factor,
        cumPct,
        cagr,
        realPct,
        realCagr,
        finalAmount,
      };
    });

    return { monthsCount, yearsCount, results };
  }

  function renderKPIs() {
    const { monthsCount, results } = computeSliceMetrics();
    const mainActive = results.filter((r) => r.visible && !r.isBenchmark);
    const bestFactor = mainActive.length
      ? Math.max(...mainActive.map((r) => r.factor))
      : null;

    kpiGridEl.innerHTML = "";
    results
      .filter((r) => r.visible)
      .forEach((r) => {
        const isLeader = !r.isBenchmark && bestFactor !== null && Math.abs(r.factor - bestFactor) < 1e-9;
        let mainValue = "";
        if (state.metric === "brl") {
          mainValue = formatBRL(r.finalAmount);
        } else if (state.metric === "real") {
          mainValue = `${r.realPct >= 0 ? "+" : ""}${formatPct(r.realPct)}`;
        } else {
          mainValue = `${r.cumPct >= 0 ? "+" : ""}${formatPct(r.cumPct)}`;
        }

        const card = document.createElement("div");
        card.className = "kpi-card";
        card.style.setProperty("--kpi-color", r.color);
        card.innerHTML = `
          <div class="kpi-top">
            <span class="kpi-name">${r.label}</span>
            ${isLeader ? '<span class="kpi-leader">Líder</span>' : ""}
          </div>
          <div class="kpi-main">${mainValue}</div>
          <div class="kpi-sub">
            <span>CAGR: <strong>${formatPct(r.cagr)} a.a.</strong> (${monthsCount}m)</span>
            <span>Real (IPCA): <strong>${r.realCagr >= 0 ? "+" : ""}${formatPct(r.realCagr)} a.a.</strong></span>
            <span>${formatBRL(state.initialAmount)} → <strong>${formatBRL(r.finalAmount)}</strong></span>
          </div>
        `;
        kpiGridEl.appendChild(card);
      });
  }

  function buildChartData() {
    const sIdx = state.startIdx;
    const eIdx = state.endIdx;
    const labels = [];

    if (state.metric === "rolling12") {
      for (let i = sIdx; i <= eIdx; i++) {
        labels.push(formatMonthLabel(DATA[i].m));
      }
    } else {
      labels.push("Início");
      for (let i = sIdx; i <= eIdx; i++) {
        labels.push(formatMonthLabel(DATA[i].m));
      }
    }

    const datasets = getSeriesConfig().filter((s) => s.visible).map((s) => {
      const idxArr = fullIndex[s.id];
      const ipcaArr = fullIndex["ipca"];
      const points = [];

      if (state.metric === "rolling12") {
        for (let i = sIdx; i <= eIdx; i++) {
          if (i < 11) {
            points.push(null);
          } else {
            const ret12 = (idxArr[i + 1] / idxArr[i + 1 - 12] - 1) * 100;
            points.push(Number(ret12.toFixed(4)));
          }
        }
      } else {
        const base = idxArr[sIdx];
        const ipcaBase = ipcaArr[sIdx];
        for (let i = sIdx; i <= eIdx + 1; i++) {
          const factor = idxArr[i] / base;
          if (state.metric === "brl") {
            points.push(Number((state.initialAmount * factor).toFixed(2)));
          } else if (state.metric === "real") {
            const realFactor = factor / (ipcaArr[i] / ipcaBase);
            points.push(Number(((realFactor - 1) * 100).toFixed(2)));
          } else {
            points.push(Number(((factor - 1) * 100).toFixed(2)));
          }
        }
      }

      return {
        label: s.label,
        data: points,
        borderColor: s.color,
        backgroundColor: s.color,
        borderWidth: s.isBenchmark ? 2 : 2.5,
        borderDash: s.dashed ? [6, 4] : [],
        pointRadius: 0,
        pointHoverRadius: 5,
        tension: 0.15,
        spanGaps: false,
      };
    });

    return { labels, datasets };
  }

  function getMainChartLegendItems(datasets) {
    return datasets
      .map((ds) => {
        const vals = ds.data.filter((v) => v !== null && v !== undefined);
        const lastVal = vals.length ? vals[vals.length - 1] : null;
        let vStr = "—";
        if (lastVal !== null) {
          vStr =
            state.metric === "brl"
              ? formatBRL(lastVal)
              : `${lastVal >= 0 ? "+" : ""}${formatPct(lastVal)}`;
        }
        return { label: ds.label, color: ds.borderColor, lastVal, vStr };
      })
      .sort((a, b) => (b.lastVal ?? -Infinity) - (a.lastVal ?? -Infinity));
  }

  function renderMainChartLegend(datasets) {
    if (!mainChartLegendEl) return;
    const items = getMainChartLegendItems(datasets);
    mainChartLegendEl.innerHTML = items
      .map(
        (it) => `
        <span class="legend-chip">
          <span class="legend-swatch" style="background:${it.color}"></span>
          <span>${it.label}:</span>
          <strong>${it.vStr}</strong>
        </span>
      `
      )
      .join("");
  }

  function renderChart() {
    const styles = getComputedStyle(document.documentElement);
    const textColor = styles.getPropertyValue("--text-muted").trim();
    const gridColor = styles.getPropertyValue("--grid").trim();

    const titles = {
      pct: "Rentabilidade Acumulada (%)",
      brl: `Evolução de ${formatBRL(state.initialAmount)}`,
      real: "Ganho Real Acumulado (acima do IPCA %)",
      rolling12: "Rentabilidade Móvel em 12 Meses (% a.a.)",
    };
    chartTitleEl.textContent = titles[state.metric];
    chartSubtitleEl.textContent = `${formatMonthLabel(DATA[state.startIdx].m)} até ${formatMonthLabel(
      DATA[state.endIdx].m
    )} (${state.endIdx - state.startIdx + 1} meses)`;

    const { labels, datasets } = buildChartData();
    renderMainChartLegend(datasets);
    const ctx = document.getElementById("mainChart").getContext("2d");

    if (state.chart) {
      state.chart.destroy();
    }

    state.chart = new Chart(ctx, {
      type: "line",
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: "index",
          intersect: false,
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            backgroundColor: "#0a2540",
            titleColor: "#ffffff",
            bodyColor: "#e2e8f0",
            borderColor: "#1e3a5f",
            borderWidth: 1,
            padding: 12,
            cornerRadius: 8,
            itemSort: (a, b) => (b.parsed.y ?? -Infinity) - (a.parsed.y ?? -Infinity),
            callbacks: {
              label: (ctx) => {
                const v = ctx.parsed.y;
                if (v === null || v === undefined) return `${ctx.dataset.label}: —`;
                if (state.metric === "brl") {
                  return ` ${ctx.dataset.label}: ${formatBRL(v)}`;
                }
                return ` ${ctx.dataset.label}: ${v >= 0 ? "+" : ""}${formatPct(v)}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              maxTicksLimit: 12,
              font: { size: 11 },
            },
          },
          y: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { family: "JetBrains Mono, monospace", size: 11 },
              callback: (val) => {
                if (state.metric === "brl") {
                  return "R$ " + Number(val).toLocaleString("pt-BR");
                }
                return Number(val).toLocaleString("pt-BR") + "%";
              },
            },
          },
        },
      },
    });
  }

  function updateAnnualTableSubtitle(yearsMap) {
    const subEl = document.getElementById("annualTableSub");
    if (!subEl || !yearsMap.size) return;
    const entries = Array.from(yearsMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const firstYear = entries[0][0];
    const [lastYear, lastRows] = entries[entries.length - 1];
    if (lastRows.length >= 12) {
      subEl.textContent = `Rentabilidade anual composta em cada ano-calendário (${firstYear} a ${lastYear} completos)`;
    } else {
      const lastComplete = entries.length > 1 ? entries[entries.length - 2][0] : firstYear;
      const lastMonthIdx = parseInt(lastRows[lastRows.length - 1].m.slice(5, 7), 10) - 1;
      const lastMonthName = MONTH_NAMES[lastMonthIdx] || "";
      subEl.textContent = `Rentabilidade anual composta em cada ano-calendário (${firstYear} a ${lastComplete} completos; ${lastYear}* até ${lastMonthName})`;
    }
  }

  function renderAnnualTable() {
    const table = document.getElementById("annualTable");
    const thead = table.querySelector("thead");
    const tbody = table.querySelector("tbody");

    const yearsMap = new Map();
    DATA.forEach((row) => {
      const y = row.m.slice(0, 4);
      if (!yearsMap.has(y)) yearsMap.set(y, []);
      yearsMap.get(y).push(row);
    });
    updateAnnualTableSubtitle(yearsMap);

    const seriesList = getSeriesConfig();
    thead.innerHTML = `
      <tr>
        <th>Ano</th>
        ${seriesList.map((s) => `<th>${s.label}</th>`).join("")}
      </tr>
    `;

    tbody.innerHTML = "";
    for (const [year, rows] of yearsMap.entries()) {
      const returns = seriesList.map((s) => {
        let f = 1.0;
        for (const r of rows) {
          f *= s.monthlyFactor(r);
        }
        return { id: s.id, isBenchmark: s.isBenchmark, pct: (f - 1) * 100 };
      });

      const bestMain = Math.max(
        ...returns.filter((r) => !r.isBenchmark).map((r) => r.pct)
      );

      const yearLabel =
        rows.length < 12 ? `${year}* (${rows.length}m)` : year;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${yearLabel}</td>
        ${returns
          .map((r) => {
            const isBest = !r.isBenchmark && Math.abs(r.pct - bestMain) < 1e-9;
            return `<td class="${isBest ? "best-cell" : ""}">${formatPct(r.pct)}</td>`;
          })
          .join("")}
      `;
      tbody.appendChild(tr);
    }
  }

  function setSyncStatus(mode, text, title = "") {
    if (syncStatusEl) {
      syncStatusEl.className = `sync-status ${mode}`;
      syncStatusEl.title = title;
    }
    if (syncTextEl) syncTextEl.textContent = text;
  }

  function formatBcbDate(date) {
    return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
  }

  async function fetchBcbSeries(seriesCode, startParam, endParam, signal) {
    const rangedUrl = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${seriesCode}/dados?formato=json&dataInicial=${startParam}&dataFinal=${endParam}`;
    const res = await fetch(rangedUrl, { signal });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json) && json.length > 0) return json;
    }
    // Fallback to ultimos/20 if ranged query fails (e.g. HTTP 400/406 or empty range)
    const fallbackUrl = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${seriesCode}/dados/ultimos/20?formato=json`;
    const fbRes = await fetch(fallbackUrl, { signal });
    if (!fbRes.ok) {
      throw new Error(`SGS ${seriesCode}: HTTP ${fbRes.status}`);
    }
    return fbRes.json();
  }

  async function syncFromBCB() {
    setSyncStatus("loading", "Sincronizando com BCB...");
    if (refreshBtn) refreshBtn.disabled = true;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    let ipcaJson;
    let cdiJson;
    try {
      // Go back 2 months from the latest local entry so revisions are caught and no gaps occur (capped to 9 years per BCB rules)
      const now = new Date();
      let startDate = new Date(now.getFullYear() - 2, now.getMonth(), 1);
      if (DATA.length) {
        const lastYm = DATA[DATA.length - 1].m;
        const [ly, lm] = lastYm.split("-").map((n) => parseInt(n, 10));
        startDate = new Date(ly, lm - 1 - 2, 1);
      }
      const minStart = new Date(now.getFullYear() - 9, now.getMonth(), 1);
      if (startDate < minStart) startDate = minStart;

      const startParam = formatBcbDate(startDate);
      const endParam = formatBcbDate(now);
      const urlCdiLive = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json";

      const [ipcaData, cdiData, resCdiLive] = await Promise.all([
        fetchBcbSeries(433, startParam, endParam, controller.signal),
        fetchBcbSeries(4391, startParam, endParam, controller.signal),
        fetch(urlCdiLive, { signal: controller.signal }).catch(() => null),
      ]);

      if (resCdiLive && resCdiLive.ok) {
        try {
          const cdiLiveJson = await resCdiLive.json();
          if (Array.isArray(cdiLiveJson) && cdiLiveJson.length) {
            const liveVal = parseFloat(cdiLiveJson[0].valor);
            if (Number.isFinite(liveVal) && liveVal > 0) {
              window.LIVE_RATES.cdi = liveVal;
            }
          }
        } catch (_) {}
      }

      if (!Array.isArray(ipcaData) || !Array.isArray(cdiData)) {
        throw new Error("Resposta inválida do BCB");
      }

      ipcaJson = ipcaData;
      cdiJson = cdiData;
    } catch (err) {
      console.error("[BCB Sync]", err);
      window.LIVE_RATES.source = "offline";
      try {
        window.dispatchEvent(new CustomEvent("live-rates-updated", { detail: { ...window.LIVE_RATES } }));
      } catch (uiErr) {
        console.error("[BCB Sync UI]", uiErr);
      }
      const latestLabel = DATA.length ? formatMonthLabel(DATA[DATA.length - 1].m) : "—";
      const reason = err && err.name === "AbortError" ? "tempo esgotado (15s)" : (err && err.message) || "erro de rede";
      setSyncStatus("offline", `Base local até ${latestLabel} (offline)`, `Falha na sincronização: ${reason}`);
      clearTimeout(timer);
      if (refreshBtn) refreshBtn.disabled = false;
      return;
    } finally {
      clearTimeout(timer);
      if (refreshBtn) refreshBtn.disabled = false;
    }

    // Parse and merge fetched data outside the network catch so UI errors never look like offline failures
    const ipcaMap = new Map();
    const cdiMap = new Map();

    for (const item of ipcaJson) {
      if (!item || typeof item.data !== "string") continue;
      const ym = `${item.data.slice(6, 10)}-${item.data.slice(3, 5)}`;
      ipcaMap.set(ym, parseFloat(item.valor));
    }
    for (const item of cdiJson) {
      if (!item || typeof item.data !== "string") continue;
      const ym = `${item.data.slice(6, 10)}-${item.data.slice(3, 5)}`;
      cdiMap.set(ym, parseFloat(item.valor));
    }

    const existingMap = new Map(DATA.map((r) => [r.m, r]));
    let addedCount = 0;

    for (const [ym, ipcaVal] of ipcaMap.entries()) {
      if (!cdiMap.has(ym)) continue; // Only closed months with both IPCA and CDI
      const cdiVal = cdiMap.get(ym);
      if (!Number.isFinite(ipcaVal) || !Number.isFinite(cdiVal)) continue;

      if (!existingMap.has(ym)) addedCount++;
      existingMap.set(ym, { m: ym, ipca: ipcaVal, cdi: cdiVal });
    }

    DATA = Array.from(existingMap.values()).sort((a, b) => a.m.localeCompare(b.m));
    window.LIVE_RATES.ipca12m = computeTrailing12mIpca(DATA);
    window.LIVE_RATES.source = "live";

    const latestLabel = DATA.length ? formatMonthLabel(DATA[DATA.length - 1].m) : "—";
    const suffix = addedCount > 0 ? ` (+${addedCount} novo${addedCount > 1 ? "s" : ""})` : "";
    setSyncStatus("live", `BCB ao vivo até ${latestLabel}${suffix}`, `Atualizado com sucesso via API SGS do Banco Central`);

    rebuildFullIndex();
    populateDateSelectors(addedCount > 0);
    renderAnnualTable();
    render();

    try {
      window.dispatchEvent(new CustomEvent("live-rates-updated", { detail: { ...window.LIVE_RATES } }));
    } catch (uiErr) {
      console.error("[BCB Sync UI]", uiErr);
    }
  }

  function renderAnswer() {
    const el = document.getElementById("ansHistory");
    if (!el || !DATA.length || !fullIndex.cdi || !fullIndex.ipca) return;
    const a = state.startIdx;
    const b = state.endIdx + 1;
    const cdiGrowth = fullIndex.cdi[b] / fullIndex.cdi[a];
    const ipcaGrowth = fullIndex.ipca[b] / fullIndex.ipca[a];
    const amount = state.initialAmount;
    el.textContent =
      `De ${formatMonthLabel(DATA[state.startIdx].m)} a ${formatMonthLabel(DATA[state.endIdx].m)}, ` +
      `${formatBRL(amount)} aplicados no CDI viram ${formatBRL(amount * cdiGrowth)}. ` +
      `A inflação (IPCA) no período foi de ${formatPct((ipcaGrowth - 1) * 100)}.`;
  }

  function render() {
    renderKPIs();
    renderChart();
    renderAnswer();
  }

  initRateInputs();
  initSelectors();
  initSeriesPills();
  renderAnnualTable();
  render();
  syncFromBCB();
})();
