(() => {
  const STORAGE_KEY = "cdi_ipca_runway_v1";

  const DEFAULTS = {
    portfolio: 1000000,
    reserve: 0,
    includeReserve: false,
    startYear: 2027,
    expense: 8000,
    salary: 2000,
    salaryAdj: 5.0,
    nominal: 10.32,
    maxYears: 60,
    view: "real", // real | nominal | flow
    tableBasis: "nominal", // nominal | real
  };

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && typeof saved === "object") {
        return {
          portfolio: Number.isFinite(Number(saved.portfolio)) && Number(saved.portfolio) >= 0 ? Number(saved.portfolio) : DEFAULTS.portfolio,
          reserve: Number.isFinite(Number(saved.reserve)) && Number(saved.reserve) >= 0 ? Number(saved.reserve) : DEFAULTS.reserve,
          includeReserve: Boolean(saved.includeReserve),
          startYear: Number.isFinite(Number(saved.startYear)) ? Math.round(Number(saved.startYear)) : DEFAULTS.startYear,
          expense: Number.isFinite(Number(saved.expense)) && Number(saved.expense) >= 0 ? Number(saved.expense) : DEFAULTS.expense,
          salary: Number.isFinite(Number(saved.salary)) && Number(saved.salary) >= 0 ? Number(saved.salary) : DEFAULTS.salary,
          salaryAdj: Number.isFinite(Number(saved.salaryAdj)) ? Number(saved.salaryAdj) : DEFAULTS.salaryAdj,
          nominal: Number.isFinite(Number(saved.nominal)) ? Number(saved.nominal) : DEFAULTS.nominal,
          maxYears: Number.isFinite(Number(saved.maxYears)) ? Math.min(100, Math.max(10, Math.round(Number(saved.maxYears)))) : DEFAULTS.maxYears,
          view: ["real", "nominal", "flow"].includes(saved.view) ? saved.view : DEFAULTS.view,
          tableBasis: ["nominal", "real"].includes(saved.tableBasis) ? saved.tableBasis : DEFAULTS.tableBasis,
        };
      }
    } catch (_) {}
    return { ...DEFAULTS };
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          portfolio: state.portfolio,
          reserve: state.reserve,
          includeReserve: state.includeReserve,
          startYear: state.startYear,
          expense: state.expense,
          salary: state.salary,
          salaryAdj: state.salaryAdj,
          nominal: state.nominal,
          maxYears: state.maxYears,
          view: state.view,
          tableBasis: state.tableBasis,
        })
      );
    } catch (_) {}
  }

  const state = { ...loadState(), showDepletedRows: false, chart: null };
  const hiddenDatasets = new Set();

  const formatBRL = Core.formatBRL;
  const formatPct = Core.formatPct;

  function formatDuration(months, maxYears, startYear) {
    if (months === null) {
      return {
        short: `> ${maxYears} anos`,
        detail: `Perpétuo / ativo além de ${startYear + maxYears - 1}`,
        isPerpetual: true,
      };
    }
    const years = Math.floor(months / 12);
    const rem = months % 12;
    const endYear = startYear + Math.floor(Math.max(0, months - 1) / 12);
    const yStr = years === 1 ? "1 ano" : `${years} anos`;
    const mStr = rem === 1 ? "1 mês" : `${rem} meses`;
    let short = "";
    if (years > 0 && rem > 0) short = `${yStr} e ${mStr}`;
    else if (years > 0) short = yStr;
    else short = mStr;
    return {
      short,
      detail: `Esgota em ~${endYear}`,
      isPerpetual: false,
    };
  }

  function computeRealRate(nominalPct, ipcaPct) {
    return ((1 + nominalPct / 100) / (1 + ipcaPct / 100) - 1) * 100;
  }

  function simulateRunway({ initialBalance, expense, salary, ipcaPct, salaryAdjPct, nominalPct, maxYears, startYear }) {
    const rNomM = Math.pow(1 + Math.max(-0.99, nominalPct / 100), 1 / 12) - 1;
    const rInfM = Math.pow(1 + Math.max(-0.99, ipcaPct / 100), 1 / 12) - 1;
    const rSalM = Math.pow(1 + Math.max(-0.99, salaryAdjPct / 100), 1 / 12) - 1;

    const realAnnualPct = computeRealRate(nominalPct, ipcaPct);
    const rRealM = Math.pow(1 + Math.max(-0.99, realAnnualPct / 100), 1 / 12) - 1;
    const perpetualMonthly = rRealM > 0 ? initialBalance * rRealM : 0;

    let bal = Math.max(0, initialBalance);
    let curExpense = Math.max(0, expense);
    let curSalary = Math.max(0, salary);
    let inflFactor = 1.0;
    let depletionMonths = bal <= 0 ? 0 : null;
    let totalWithdrawnReal = 0;

    const rows = [];

    for (let y = 0; y < maxYears; y++) {
      const year = startYear + y;
      const startBal = bal;
      let yearWithdraw = 0;
      let yearYield = 0;
      let yearWithdrawReal = 0;
      let yearRealYield = 0;
      let lastExpense = curExpense;
      let lastSalary = curSalary;
      let lastWithdrawal = Math.max(0, curExpense - curSalary);

      for (let m = 1; m <= 12; m++) {
        curExpense *= 1 + rInfM;
        curSalary *= 1 + rSalM;
        inflFactor *= 1 + rInfM;

        const withdrawal = Math.max(0, curExpense - curSalary);
        lastExpense = curExpense;
        lastSalary = curSalary;
        lastWithdrawal = withdrawal;

        if (bal > 0) {
          const prevBalReal = bal / (inflFactor / (1 + rInfM));
          const yieldM = bal * rNomM;
          yearYield += yieldM;
          const available = bal + yieldM;
          const actualWithdraw = Math.min(available, withdrawal);
          bal = available - actualWithdraw;
          yearWithdraw += actualWithdraw;
          yearWithdrawReal += actualWithdraw / inflFactor;
          totalWithdrawnReal += actualWithdraw / inflFactor;

          const endBalReal = bal / inflFactor;
          yearRealYield += endBalReal + actualWithdraw / inflFactor - prevBalReal;

          if (bal <= 0.01) {
            bal = 0;
            if (depletionMonths === null) {
              depletionMonths = y * 12 + m;
            }
          }
        }
      }

      const endBalReal = bal / inflFactor;
      rows.push({
        year,
        startBal,
        expenseMonthly: lastExpense,
        salaryMonthly: lastSalary,
        withdrawMonthly: lastWithdrawal,
        withdrawAnnual: yearWithdraw,
        withdrawAnnualReal: yearWithdrawReal,
        yieldAnnual: yearYield,
        yieldAnnualReal: yearRealYield,
        endBalNominal: bal,
        inflFactor,
        endBalReal,
        active: bal > 0,
      });
    }

    return {
      realAnnualPct,
      perpetualMonthly,
      depletionMonths,
      totalWithdrawnReal,
      rows,
    };
  }

  // DOM refs
  const portfolioEl = document.getElementById("rwPortfolio");
  const reserveEl = document.getElementById("rwReserve");
  const includeReserveEl = document.getElementById("rwIncludeReserve");
  const startYearEl = document.getElementById("rwStartYear");
  const expenseEl = document.getElementById("rwExpense");
  const salaryEl = document.getElementById("rwSalary");
  const salaryAdjEl = document.getElementById("rwSalaryAdj");
  const nominalEl = document.getElementById("rwNominal");
  const maxYearsEl = document.getElementById("rwMaxYears");
  const resetBtn = document.getElementById("rwResetBtn");
  const kpiGridEl = document.getElementById("rwKpiGrid");
  const chartTitleEl = document.getElementById("rwChartTitle");
  const chartSubEl = document.getElementById("rwChartSub");
  const chartLegendEl = document.getElementById("rwChartLegend");
  const downloadPngBtn = document.getElementById("downloadRunwayPngBtn");
  const scenariosSubEl = document.getElementById("rwScenariosSub");
  const tableSubEl = document.getElementById("rwTableSub");
  const tableBodyEl = document.querySelector("#rwTable tbody");
  const scenariosBodyEl = document.querySelector("#rwScenariosTable tbody");

  const ctls = {};

  function getActiveInitialBalance(forceIncludeReserve = null) {
    const inc = forceIncludeReserve === null ? state.includeReserve : forceIncludeReserve;
    return state.portfolio + (inc ? state.reserve : 0);
  }

  function syncInputsFromState() {
    if (!portfolioEl) return;
    Object.keys(ctls).forEach((k) => ctls[k].setValue(state[k]));
    includeReserveEl.checked = state.includeReserve;
    document.querySelectorAll("#rwViewSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === state.view);
    });
    Core.syncSegmentedAria("#rwViewSelector");
    document.querySelectorAll("#rwBasisSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.basis === state.tableBasis);
    });
    Core.syncSegmentedAria("#rwBasisSelector");
  }

  function renderRunwayLegend(datasets) {
    if (!chartLegendEl) return;
    const items = datasets.map((ds, idx) => ({
      datasetIndex: idx,
      label: ds.label,
      color: ds.borderColor || ds.backgroundColor,
      dashed: Boolean(ds.borderDash && ds.borderDash.length),
      hidden: hiddenDatasets.has(ds.label),
    }));
    Core.renderChartLegend(chartLegendEl, items, (it) => {
      if (hiddenDatasets.has(it.label)) hiddenDatasets.delete(it.label);
      else hiddenDatasets.add(it.label);
      if (state.chart) {
        const idx = state.chart.data.datasets.findIndex((d) => d.label === it.label);
        if (idx >= 0) {
          const isHidden = hiddenDatasets.has(it.label);
          state.chart.setDatasetVisibility(idx, !isHidden);
          state.chart.update();
        }
      }
      renderRunwayLegend(datasets);
    });
  }

  function renderRunway() {
    if (!portfolioEl) return;

    state.ipca = Core.getPremises().ipca;
    const refYear = state.startYear - 1;
    const initialBalance = getActiveInitialBalance();
    const initialWithdraw = Math.max(0, state.expense - state.salary);
    const realPct = computeRealRate(state.nominal, state.ipca);

    const baseParams = {
      initialBalance,
      expense: state.expense,
      salary: state.salary,
      ipcaPct: state.ipca,
      salaryAdjPct: state.salaryAdj,
      nominalPct: state.nominal,
      maxYears: state.maxYears,
      startYear: state.startYear,
    };

    const base = simulateRunway(baseParams);
    const low = simulateRunway({ ...baseParams, nominalPct: state.nominal - 1.0 });
    const high = simulateRunway({ ...baseParams, nominalPct: state.nominal + 1.0 });
    const noSalary = state.salary > 0 ? simulateRunway({ ...baseParams, salary: 0 }) : base;
    const withReserve =
      state.reserve > 0 && !state.includeReserve
        ? simulateRunway({ ...baseParams, initialBalance: state.portfolio + state.reserve })
        : null;

    const dur = formatDuration(base.depletionMonths, state.maxYears, state.startYear);
    const lastRow = base.rows[base.rows.length - 1];
    const perpDiff = base.perpetualMonthly - initialWithdraw;
    const sustainableExpense = Math.floor(state.salary + base.perpetualMonthly);

    // Sincroniza rótulo dinâmico do botão Saldo Real (F26)
    document.querySelectorAll("#rwViewSelector .seg-btn").forEach((b) => {
      if (b.dataset.view === "real") {
        b.textContent = `Saldo Real (${refYear})`;
      }
      b.classList.toggle("active", b.dataset.view === state.view);
    });
    Core.syncSegmentedAria("#rwViewSelector");

    // KPIs
    const theme = Core.getThemeColors();
    kpiGridEl.innerHTML = "";
    const kpis = [
      {
        title: "Duração estimada",
        color: dur.isPerpetual ? theme.green : theme.accent,
        main: dur.short,
        badge: dur.isPerpetual ? "Sustentável" : "Finito",
        tone: dur.isPerpetual ? "green" : "neutral",
        sub: `${dur.detail} • Base inicial: ${formatBRL(initialBalance, 0)}`,
      },
      {
        title: "Taxa real anual",
        color: realPct >= 0 ? theme.info : theme.danger,
        main: `${realPct >= 0 ? "+" : ""}${formatPct(realPct)}`,
        sub: `Nominal ${formatPct(state.nominal)} • IPCA ${formatPct(state.ipca)}`,
      },
      {
        title: "Renda perpétua real",
        color: perpDiff >= 0 ? theme.green : theme.amber,
        main: `${formatBRL(base.perpetualMonthly, 0)}/mês`,
        sub:
          perpDiff >= 0
            ? `Folga de ${formatBRL(perpDiff, 0)}/mês sobre o saque`
            : `Déficit de ${formatBRL(Math.abs(perpDiff), 0)}/mês (consome o principal)`,
        action:
          perpDiff < -1 && base.perpetualMonthly > 0
            ? {
                label: `Ajustar gasto p/ ${formatBRL(sustainableExpense, 0)}`,
                onClick: () => {
                  state.expense = sustainableExpense;
                  saveState();
                  if (ctls.expense) ctls.expense.setValue(state.expense);
                  renderRunway();
                },
              }
            : null,
      },
      {
        title: "Saque líquido inicial",
        color: theme.violet,
        main: `${formatBRL(initialWithdraw, 0)}/mês`,
        sub: `Saldo real em ${lastRow ? lastRow.year : state.startYear}: ${formatBRL(lastRow ? lastRow.endBalReal : 0, 0)}`,
      },
    ];

    kpis.forEach((k) => {
      const card = document.createElement("div");
      card.className = "kpi-card";
      card.style.setProperty("--kpi-color", k.color);
      card.innerHTML = `
        <div class="kpi-top">
          <span class="kpi-name">${k.title}</span>
          ${k.badge ? `<span class="kpi-leader${k.tone ? ` tone-${k.tone}` : ""}">${k.badge}</span>` : ""}
        </div>
        <div class="kpi-main">${k.main}</div>
        <div class="kpi-sub"><span>${k.sub}</span></div>
      `;
      if (k.action) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kpi-action-btn";
        btn.textContent = k.action.label;
        btn.addEventListener("click", k.action.onClick);
        card.querySelector(".kpi-sub").appendChild(btn);
      }
      kpiGridEl.appendChild(card);
    });

    // Scenarios table (sem coluna constante de IPCA — F2)
    if (scenariosSubEl) {
      const ipcaLabel = Core.getPremises().ipcaOverridden ? "IPCA Simulado" : "IPCA últimos 12 meses";
      scenariosSubEl.textContent =
        `Sensibilidade de ±1,0 p.p. na rentabilidade nominal • ${ipcaLabel} de ${formatPct(state.ipca)} a.a.`;
    }

    const scenarioRows = [
      { label: "Otimista (+1,0 p.p.)", nom: state.nominal + 1.0, res: high, noSal: state.salary > 0 ? simulateRunway({ ...baseParams, nominalPct: state.nominal + 1.0, salary: 0 }) : high },
      { label: "Base (sua taxa)", nom: state.nominal, res: base, noSal: noSalary, isBase: true },
      { label: "Conservador (−1,0 p.p.)", nom: state.nominal - 1.0, res: low, noSal: state.salary > 0 ? simulateRunway({ ...baseParams, nominalPct: state.nominal - 1.0, salary: 0 }) : low },
    ];
    if (withReserve) {
      const withResNoSal =
        state.salary > 0
          ? simulateRunway({ ...baseParams, initialBalance: state.portfolio + state.reserve, salary: 0 })
          : withReserve;
      scenarioRows.push({
        label: `Base + Reserva (${formatBRL(state.reserve, 0)})`,
        nom: state.nominal,
        res: withReserve,
        noSal: withResNoSal,
        isReserve: true,
      });
    }

    scenariosBodyEl.innerHTML = scenarioRows
      .map((s) => {
        const d1 = formatDuration(s.res.depletionMonths, state.maxYears, state.startYear);
        const d2 = formatDuration(s.noSal.depletionMonths, state.maxYears, state.startYear);
        return `
          <tr class="${s.isBase ? "rw-base-row" : ""}">
            <td>${s.label}</td>
            <td>${formatPct(s.nom)}</td>
            <td>${s.res.realAnnualPct >= 0 ? "+" : ""}${formatPct(s.res.realAnnualPct)}</td>
            <td>${formatBRL(s.res.perpetualMonthly, 0)}</td>
            <td class="${d1.isPerpetual ? "best-cell" : ""}">${d1.short}</td>
            <td>${d2.short}</td>
          </tr>
        `;
      })
      .join("");

    // Chart
    const labels = base.rows.map((r) => String(r.year));
    const textColor = theme.textMuted;
    const gridColor = theme.grid;
    const tooltipBg = theme.tooltipBg;
    const tooltipBorder = theme.tooltipBorder;
    const tooltipTitle = theme.tooltipTitle;
    const tooltipBody = theme.tooltipBody;

    let datasets = [];
    let chartType = "line";

    if (state.view === "flow") {
      chartType = "bar";
      chartTitleEl.textContent = `Fluxo Anual Real (R$ de ${refYear})`;
      chartSubEl.textContent = "Comparação entre saque líquido necessário e rendimento real anual da carteira";
      datasets = [
        {
          label: "Saque Líquido Anual (Real)",
          data: base.rows.map((r) => Number(r.withdrawAnnualReal.toFixed(0))),
          backgroundColor: theme.dangerBar,
          borderRadius: 4,
          hidden: hiddenDatasets.has("Saque Líquido Anual (Real)"),
        },
        {
          label: "Rendimento Real Anual",
          data: base.rows.map((r) => Number(r.yieldAnnualReal.toFixed(0))),
          backgroundColor: theme.greenBar,
          borderRadius: 4,
          hidden: hiddenDatasets.has("Rendimento Real Anual"),
        },
      ];
    } else {
      const isReal = state.view === "real";
      const pick = (r) => Number((isReal ? r.endBalReal : r.endBalNominal).toFixed(0));
      chartTitleEl.textContent = isReal
        ? `Evolução do Saldo Final Real (R$ de ${refYear})`
        : "Evolução do Saldo Final Nominal (R$ correntes)";
      chartSubEl.textContent = `Projeção de ${state.startYear} a ${state.startYear + state.maxYears - 1} • Capitalização mensal composta`;

      datasets = [
        {
          label: "Cenário Base",
          data: base.rows.map(pick),
          borderColor: theme.accent,
          backgroundColor: theme.accent,
          borderWidth: 2.8,
          pointRadius: 0,
          pointHoverRadius: 5,
          tension: 0.15,
          hidden: hiddenDatasets.has("Cenário Base"),
        },
        {
          label: "Otimista (+1,0 p.p.)",
          data: high.rows.map(pick),
          borderColor: theme.green,
          borderWidth: 1.8,
          borderDash: [5, 4],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
          hidden: hiddenDatasets.has("Otimista (+1,0 p.p.)"),
        },
        {
          label: "Conservador (−1,0 p.p.)",
          data: low.rows.map(pick),
          borderColor: theme.danger,
          borderWidth: 1.8,
          borderDash: [5, 4],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
          hidden: hiddenDatasets.has("Conservador (−1,0 p.p.)"),
        },
      ];

      if (state.salary > 0) {
        datasets.push({
          label: "Sem renda/salário",
          data: noSalary.rows.map(pick),
          borderColor: theme.amber,
          borderWidth: 1.8,
          borderDash: [3, 3],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
          hidden: hiddenDatasets.has("Sem renda/salário"),
        });
      }

      if (withReserve) {
        datasets.push({
          label: "Base + Reserva adicional",
          data: withReserve.rows.map(pick),
          borderColor: theme.info,
          borderWidth: 2,
          borderDash: [7, 4],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
          hidden: hiddenDatasets.has("Base + Reserva adicional"),
        });
      }
    }

    renderRunwayLegend(datasets);

    const ctx = document.getElementById("rwChart").getContext("2d");
    if (state.chart) state.chart.destroy();

    state.chart = new Chart(ctx, {
      type: chartType,
      data: { labels, datasets },
      options: {
        animation: { duration: 180 },
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            titleColor: tooltipTitle,
            bodyColor: tooltipBody,
            padding: 12,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${formatBRL(ctx.parsed.y, 0)}`,
            },
          },
        },
        scales: {
          x: {
            grid: { color: gridColor },
            ticks: { color: textColor, maxTicksLimit: 12, font: { size: 11 } },
          },
          y: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { family: theme.fontFamily, size: 11 },
              callback: (v) => {
                const n = Number(v);
                if (Math.abs(n) >= 1e6) return `R$ ${(n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}M`;
                if (Math.abs(n) >= 1e3) return `R$ ${(n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}k`;
                return `R$ ${n.toLocaleString("pt-BR")}`;
              },
            },
          },
        },
      },
    });

    // Tabela anual com colapso de anos consecutivos esgotados (F5)
    const real = state.tableBasis === "real";
    const rows = base.rows;
    tableSubEl.textContent =
      `Projeção anual (${state.startYear}–${state.startYear + state.maxYears - 1}) • ` +
      (real ? `valores em reais de ${refYear}` : "valores nominais de cada ano");
    document.querySelectorAll("#rwBasisSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.basis === state.tableBasis);
      if (b.dataset.basis === "real") b.textContent = `Reais de ${refYear}`;
    });
    Core.syncSegmentedAria("#rwBasisSelector");

    const firstDepletedIdx = rows.findIndex((r) => !r.active);
    const hasTrailingDepleted = firstDepletedIdx >= 0 && firstDepletedIdx < rows.length - 1;
    const rowsToShow =
      !state.showDepletedRows && hasTrailingDepleted
        ? rows.slice(0, firstDepletedIdx + 1)
        : rows;

    const renderRowHtml = (r, i) => {
      const prevFactor = i === 0 ? 1 : rows[i - 1].inflFactor;
      const v = real
        ? {
            startBal: r.startBal / prevFactor,
            exp: r.expenseMonthly / r.inflFactor,
            sal: r.salaryMonthly / r.inflFactor,
            wm: r.withdrawMonthly / r.inflFactor,
            wa: r.withdrawAnnualReal,
            ya: r.yieldAnnualReal,
            end: r.endBalReal,
          }
        : {
            startBal: r.startBal,
            exp: r.expenseMonthly,
            sal: r.salaryMonthly,
            wm: r.withdrawMonthly,
            wa: r.withdrawAnnual,
            ya: r.yieldAnnual,
            end: r.endBalNominal,
          };
      const statusCls = r.active ? "rw-status-active" : "rw-status-depleted";
      const statusTxt = r.active ? "Ativo" : "Esgotado";
      return `
        <tr class="${r.active ? "" : "rw-depleted-row"}">
          <td>${r.year}</td>
          <td>${formatBRL(v.startBal, 0)}</td>
          <td>${formatBRL(v.exp, 0)}</td>
          <td>${formatBRL(v.sal, 0)}</td>
          <td>${!r.active && r.withdrawAnnual === 0 ? "—" : formatBRL(v.wm, 0)}</td>
          <td>${formatBRL(v.wa, 0)}</td>
          <td>${formatBRL(v.ya, 0)}</td>
          <td class="${r.active ? "" : "rw-muted-cell"}">${formatBRL(v.end, 0)}</td>
          <td>${r.inflFactor.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</td>
          <td><span class="rw-status-badge ${statusCls}">${statusTxt}</span></td>
        </tr>
      `;
    };

    let bodyHtml = rowsToShow.map((r, i) => renderRowHtml(r, i)).join("");

    if (hasTrailingDepleted) {
      const hiddenCount = rows.length - (firstDepletedIdx + 1);
      const fromY = rows[firstDepletedIdx + 1].year;
      const toY = rows[rows.length - 1].year;
      bodyHtml += `
        <tr class="rw-collapse-row">
          <td colspan="10">
            <div class="rw-collapse-inner">
              <span>${
                state.showDepletedRows
                  ? `Exibindo todos os ${rows.length} anos (${hiddenCount} anos pós-esgotamento)`
                  : `${fromY}–${toY} (${hiddenCount} ${hiddenCount === 1 ? "ano" : "anos"} com patrimônio esgotado — R$ 0)`
              }</span>
              <button type="button" id="rwToggleDepletedBtn" class="mini-btn">
                ${state.showDepletedRows ? "Ocultar anos esgotados" : `Mostrar todos os ${rows.length} anos`}
              </button>
            </div>
          </td>
        </tr>
      `;
    }

    tableBodyEl.innerHTML = bodyHtml;

    const toggleBtn = document.getElementById("rwToggleDepletedBtn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        state.showDepletedRows = !state.showDepletedRows;
        renderRunway();
      });
    }

    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
  }

  function initRunway() {
    if (!portfolioEl) return;

    const bind = (el, key, kind, min, max, decimals, step) => {
      ctls[key] = Core.bindFormattedInput(el, {
        get: () => state[key],
        set: (v) => {
          state[key] = v;
          saveState();
          renderRunway();
        },
        kind,
        decimals,
        min,
        max,
        step,
        clampOnBlur: kind !== "money",
      });
    };

    bind(portfolioEl, "portfolio", "money", 0, 1e12, 0, 10000);
    bind(reserveEl, "reserve", "money", 0, 1e12, 0, 5000);
    bind(expenseEl, "expense", "money", 0, 1e12, 0, 100);
    bind(salaryEl, "salary", "money", 0, 1e12, 0, 100);
    bind(salaryAdjEl, "salaryAdj", "rate", -50, 200, 2, 0.1);
    bind(nominalEl, "nominal", "rate", -50, 200, 2, 0.1);
    bind(startYearEl, "startYear", "int", 2000, 2200, 0, 1);
    bind(maxYearsEl, "maxYears", "int", 10, 100, 0, 5);

    includeReserveEl.checked = state.includeReserve;
    includeReserveEl.addEventListener("change", () => {
      state.includeReserve = includeReserveEl.checked;
      saveState();
      renderRunway();
    });

    document.querySelectorAll("#rwViewSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.view = btn.dataset.view;
        saveState();
        renderRunway();
      });
    });

    document.querySelectorAll("#rwBasisSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tableBasis = btn.dataset.basis;
        saveState();
        renderRunway();
      });
    });

    resetBtn.addEventListener("click", () => {
      Object.assign(state, DEFAULTS);
      state.showDepletedRows = false;
      hiddenDatasets.clear();
      saveState();
      syncInputsFromState();
      renderRunway();
    });

    if (downloadPngBtn) {
      downloadPngBtn.addEventListener("click", () => {
        if (typeof window.exportChartAsPng === "function") {
          const legendItems = state.chart
            ? state.chart.data.datasets
                .filter((_, idx) => state.chart.isDatasetVisible(idx))
                .map((ds) => {
                  const last = ds.data[ds.data.length - 1];
                  return {
                    label: ds.label,
                    color: ds.borderColor || ds.backgroundColor,
                    vStr: formatBRL(last, 0),
                  };
                })
            : [];
          window.exportChartAsPng(
            "rwChart",
            chartTitleEl.textContent,
            chartSubEl.textContent,
            "duracao-renda.png",
            legendItems
          );
        }
      });
    }

    window.addEventListener("premises-changed", () => {
      const panel = document.getElementById("tab-runway");
      if (panel && panel.classList.contains("active")) renderRunway();
    });

    window.addEventListener("tabchanged", (e) => {
      if (e.detail === "runway") renderRunway();
    });

    document.getElementById("themeToggle").addEventListener("click", () => {
      const panel = document.getElementById("tab-runway");
      if (panel && panel.classList.contains("active")) {
        setTimeout(() => renderRunway(), 10);
      }
    });

    const panel = document.getElementById("tab-runway");
    if (panel && panel.classList.contains("active")) renderRunway();
  }

  initRunway();
})();
