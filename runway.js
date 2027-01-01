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
    tableBasis: "nominal", // nominal | real (tabela Ano a Ano)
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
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
      }));
    } catch (_) {}
  }

  const state = { ...loadState(), chart: null };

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
        // Apply monthly inflation/salary adjustment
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
  const netWithdrawDisplayEl = document.getElementById("rwNetWithdrawDisplay");
  const ipcaDisplayEl = document.getElementById("rwIpcaDisplay");
  const salaryAdjEl = document.getElementById("rwSalaryAdj");
  const nominalEl = document.getElementById("rwNominal");
  const maxYearsEl = document.getElementById("rwMaxYears");
  const realRateBadgeEl = document.getElementById("rwRealRateBadge");
  const resetBtn = document.getElementById("rwResetBtn");
  const kpiGridEl = document.getElementById("rwKpiGrid");
  const chartTitleEl = document.getElementById("rwChartTitle");
  const chartSubEl = document.getElementById("rwChartSub");
  const downloadPngBtn = document.getElementById("downloadRunwayPngBtn");
  const tableSubEl = document.getElementById("rwTableSub");
  const tableBodyEl = document.querySelector("#rwTable tbody");
  const scenariosBodyEl = document.querySelector("#rwScenariosTable tbody");

  function getActiveInitialBalance(forceIncludeReserve = null) {
    const inc = forceIncludeReserve === null ? state.includeReserve : forceIncludeReserve;
    return state.portfolio + (inc ? state.reserve : 0);
  }

  function syncInputsFromState() {
    if (!portfolioEl) return;
    [portfolioEl, reserveEl, startYearEl, expenseEl, salaryEl, salaryAdjEl, nominalEl, maxYearsEl].forEach((el) => {
      if (el) el.removeAttribute("aria-invalid");
    });
    portfolioEl.value = state.portfolio;
    reserveEl.value = state.reserve;
    includeReserveEl.checked = state.includeReserve;
    startYearEl.value = state.startYear;
    expenseEl.value = state.expense;
    salaryEl.value = state.salary;
    salaryAdjEl.value = state.salaryAdj.toFixed(2);
    nominalEl.value = state.nominal.toFixed(2);
    maxYearsEl.value = state.maxYears;
    document.querySelectorAll("#rwViewSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === state.view);
    });
    document.querySelectorAll("#rwBasisSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.basis === state.tableBasis);
    });
  }

  function renderRunway() {
    if (!portfolioEl) return;

    // IPCA vem do painel de premissas
    state.ipca = Core.getPremises().ipca;
    const initialBalance = getActiveInitialBalance();
    const initialWithdraw = Math.max(0, state.expense - state.salary);
    const realPct = computeRealRate(state.nominal, state.ipca);

    netWithdrawDisplayEl.textContent = formatBRL(initialWithdraw);
    if (ipcaDisplayEl) {
      ipcaDisplayEl.textContent = "Gasto corrigido pelo IPCA (" + formatPct(state.ipca) + " a.a.)";
    }
    realRateBadgeEl.textContent = `Taxa real: ${realPct >= 0 ? "+" : ""}${formatPct(realPct)} a.a.`;
    realRateBadgeEl.classList.toggle("negative", realPct < 0);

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
    {
      const answerEl = document.getElementById("ansRunway");
      if (answerEl) {
        const durText = base.depletionMonths === null
          ? `sustenta a renda por mais de ${state.maxYears} anos`
          : `dura ${dur.short} (${dur.detail.toLowerCase()})`;
        answerEl.textContent =
          `Com ${formatBRL(initialBalance, 0)} e retirada líquida de ${formatBRL(initialWithdraw, 0)} por mês, ` +
          `o patrimônio ${durText}.`;
      }
    }
    const lastRow = base.rows[base.rows.length - 1];
    const perpDiff = base.perpetualMonthly - initialWithdraw;

    // KPIs
    kpiGridEl.innerHTML = "";
    const kpis = [
      {
        title: "Duração Estimada",
        color: dur.isPerpetual ? "#09825d" : "#635bff",
        main: dur.short,
        badge: dur.isPerpetual ? "Sustentável" : "Finito",
        sub: `${dur.detail} • Base inicial: ${formatBRL(initialBalance, 0)}`,
      },
      {
        title: "Taxa Real Anual",
        color: realPct >= 0 ? "#0284c7" : "#e11d48",
        main: `${realPct >= 0 ? "+" : ""}${formatPct(realPct)}`,
        sub: `Nominal ${formatPct(state.nominal)} • IPCA ${formatPct(state.ipca)}`,
      },
      {
        title: "Renda Perpétua Real",
        color: perpDiff >= 0 ? "#09825d" : "#d97706",
        main: `${formatBRL(base.perpetualMonthly, 0)}/mês`,
        sub:
          perpDiff >= 0
            ? `Folga de +${formatBRL(perpDiff, 0)}/mês vs saque`
            : `Déficit de ${formatBRL(perpDiff, 0)}/mês (consome principal)`,
      },
      {
        title: "Saque Líquido Inicial",
        color: "#7c3aed",
        main: `${formatBRL(initialWithdraw, 0)}/mês`,
        sub: `Final real (${lastRow ? lastRow.year : state.startYear}): ${formatBRL(lastRow ? lastRow.endBalReal : 0, 0)}`,
      },
    ];

    kpis.forEach((k) => {
      const card = document.createElement("div");
      card.className = "kpi-card";
      card.style.setProperty("--kpi-color", k.color);
      card.innerHTML = `
        <div class="kpi-top">
          <span class="kpi-name">${k.title}</span>
          ${k.badge ? `<span class="kpi-leader">${k.badge}</span>` : ""}
        </div>
        <div class="kpi-main">${k.main}</div>
        <div class="kpi-sub"><span>${k.sub}</span></div>
      `;
      kpiGridEl.appendChild(card);
    });

    // Scenarios table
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
            <td>${formatPct(state.ipca)}</td>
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
    const styles = getComputedStyle(document.documentElement);
    const textColor = styles.getPropertyValue("--text-muted").trim();
    const gridColor = styles.getPropertyValue("--grid").trim();
    const tooltipBg = styles.getPropertyValue("--tooltip-bg").trim() || "#0a2540";
    const tooltipBorder = styles.getPropertyValue("--tooltip-border").trim() || "#1e3a5f";
    const tooltipTitle = styles.getPropertyValue("--tooltip-title").trim() || "#ffffff";
    const tooltipBody = styles.getPropertyValue("--tooltip-body").trim() || "#e2e8f0";

    let datasets = [];
    let chartType = "line";

    if (state.view === "flow") {
      chartType = "bar";
      chartTitleEl.textContent = "Fluxo Anual Real (R$ de hoje)";
      chartSubEl.textContent = "Comparação entre saque líquido necessário e rendimento real anual da carteira";
      datasets = [
        {
          label: "Saque Líquido Anual (Real)",
          data: base.rows.map((r) => Number(r.withdrawAnnualReal.toFixed(0))),
          backgroundColor: "rgba(225, 29, 72, 0.72)",
          borderRadius: 4,
        },
        {
          label: "Rendimento Real Anual",
          data: base.rows.map((r) => Number(r.yieldAnnualReal.toFixed(0))),
          backgroundColor: "rgba(9, 130, 93, 0.72)",
          borderRadius: 4,
        },
      ];
    } else {
      const isReal = state.view === "real";
      const pick = (r) => Number((isReal ? r.endBalReal : r.endBalNominal).toFixed(0));
      chartTitleEl.textContent = isReal
        ? `Evolução do Saldo Final Real (R$ de ${state.startYear - 1})`
        : "Evolução do Saldo Final Nominal (R$ correntes)";
      chartSubEl.textContent = `Projeção de ${state.startYear} a ${state.startYear + state.maxYears - 1} • Capitalização mensal composta`;

      datasets = [
        {
          label: "Cenário Base",
          data: base.rows.map(pick),
          borderColor: "#635bff",
          backgroundColor: "#635bff",
          borderWidth: 2.8,
          pointRadius: 0,
          pointHoverRadius: 5,
          tension: 0.15,
        },
        {
          label: "Otimista (+1,0 p.p.)",
          data: high.rows.map(pick),
          borderColor: "#09825d",
          borderWidth: 1.8,
          borderDash: [5, 4],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
        },
        {
          label: "Conservador (−1,0 p.p.)",
          data: low.rows.map(pick),
          borderColor: "#e11d48",
          borderWidth: 1.8,
          borderDash: [5, 4],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
        },
      ];

      if (state.salary > 0) {
        datasets.push({
          label: "Sem renda/salário",
          data: noSalary.rows.map(pick),
          borderColor: "#d97706",
          borderWidth: 1.8,
          borderDash: [3, 3],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
        });
      }

      if (withReserve) {
        datasets.push({
          label: "Base + Reserva adicional",
          data: withReserve.rows.map(pick),
          borderColor: "#0284c7",
          borderWidth: 2,
          borderDash: [7, 4],
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.15,
        });
      }
    }

    const ctx = document.getElementById("rwChart").getContext("2d");
    if (state.chart) state.chart.destroy();

    state.chart = new Chart(ctx, {
      type: chartType,
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "top",
            labels: {
              color: textColor,
              usePointStyle: true,
              boxWidth: 8,
              font: { size: 12 },
            },
          },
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
              font: { family: "JetBrains Mono, monospace", size: 11 },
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

    // Tabela anual: valores nominais do ano ou em reais de um ano-base (ano anterior ao início)
    const refYear = state.startYear - 1;
    const real = state.tableBasis === "real";
    const rows = base.rows;
    tableSubEl.textContent =
      `Projeção anual (${state.startYear}–${state.startYear + state.maxYears - 1}) • ` +
      (real ? `valores em reais de ${refYear}` : "valores nominais de cada ano");
    document.querySelectorAll("#rwBasisSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.basis === state.tableBasis);
      if (b.dataset.basis === "real") b.textContent = `Reais de ${refYear}`;
    });

    const headers = ["Ano", "Saldo inicial", "Gasto/mês", "Renda/mês", "Saque/mês", "Saque anual", "Rendimento", "Saldo final", "Inflação acumulada", "Status"];
    document.querySelector("#rwTable thead tr").innerHTML = headers.map((h) => `<th>${h}</th>`).join("");

    tableBodyEl.innerHTML = rows
      .map((r, i) => {
        // Saldo inicial do ano = saldo final do ano anterior, com a inflação do fim do ano anterior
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
      })
      .join("");
  }

  function initRunway() {
    if (!portfolioEl) return;
    syncInputsFromState();

    const bindNum = (el, key, minVal, maxVal = Infinity, isInt = false) => {
      el.addEventListener("input", () => {
        const v = isInt ? parseInt(el.value, 10) : parseFloat(el.value);
        if (!Number.isFinite(v) || v < minVal || v > maxVal) {
          el.setAttribute("aria-invalid", "true");
          return;
        }
        el.removeAttribute("aria-invalid");
        state[key] = v;
        saveState();
        renderRunway();
      });
      el.addEventListener("blur", () => {
        el.removeAttribute("aria-invalid");
        el.value =
          key === "salaryAdj" || key === "nominal"
            ? Number(state[key]).toFixed(2)
            : state[key];
      });
    };

    bindNum(portfolioEl, "portfolio", 0);
    bindNum(reserveEl, "reserve", 0);
    bindNum(startYearEl, "startYear", 2000, 2200, true);
    bindNum(expenseEl, "expense", 0);
    bindNum(salaryEl, "salary", 0);
    bindNum(salaryAdjEl, "salaryAdj", -50, 200);
    bindNum(nominalEl, "nominal", -50, 200);
    bindNum(maxYearsEl, "maxYears", 10, 100, true);

    includeReserveEl.addEventListener("change", () => {
      state.includeReserve = includeReserveEl.checked;
      saveState();
      renderRunway();
    });

    document.querySelectorAll("#rwViewSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#rwViewSelector .seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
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
      saveState();
      syncInputsFromState();
      renderRunway();
    });

    if (downloadPngBtn) {
      downloadPngBtn.addEventListener("click", () => {
        if (typeof window.exportChartAsPng === "function") {
          window.exportChartAsPng(
            "rwChart",
            chartTitleEl.textContent,
            chartSubEl.textContent,
            "duracao-patrimonio.png"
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

    renderRunway();
  }

  initRunway();
})();
