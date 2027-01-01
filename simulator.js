(() => {
  const DEFAULTS = {
    mode: "invest", // invest | goal
    bondType: "ipca", // ipca | pre | selic
    bondRate: 7.0,
    custody: 0.2,
    cdbPct: 100,
    lciPct: 90,
    fundPct: 98,
    fundFee: 0.5,
    initial: 10000,
    monthly: 0,
    targetNet: 100000,
    goalMonthly: 0,
  };

  const simState = { ...DEFAULTS, expIpca: 0, expSelic: 0, chart: null };

  const getIrByDays = Core.getIrByDays;

  const formatBRL = Core.formatBRL;

  const formatPct = Core.formatPct;

  function formatDateBR(date) {
    return date.toLocaleDateString("pt-BR");
  }

  function toInputDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  // DOM refs
  const startDateEl = document.getElementById("simStartDate");
  const endDateEl = document.getElementById("simEndDate");
  const dateHintEl = document.getElementById("simDateHint");
  const investInputsEl = document.getElementById("simInvestInputs");
  const goalInputsEl = document.getElementById("simGoalInputs");
  const initialEl = document.getElementById("simInitial");
  const monthlyEl = document.getElementById("simMonthly");
  const targetNetEl = document.getElementById("simTargetNet");
  const goalMonthlyEl = document.getElementById("simGoalMonthly");
  const bondTypeEl = document.getElementById("simBondType");
  const bondHintEl = document.getElementById("simBondHint");
  const bondRateEl = document.getElementById("simBondRate");
  const bondRateLabelEl = document.getElementById("simBondRateLabel");
  const custodyEl = document.getElementById("simCustody");
  const cdbPctEl = document.getElementById("simCdbPct");
  const lciPctEl = document.getElementById("simLciPct");
  const fundPctEl = document.getElementById("simFundPct");
  const fundFeeEl = document.getElementById("simFundFee");
  const resetBtn = document.getElementById("simResetBtn");
  const kpiGridEl = document.getElementById("simKpiGrid");
  const chartSubEl = document.getElementById("simChartSub");
  const tableSubEl = document.getElementById("simTableSub");

  function getDates() {
    const s = new Date(startDateEl.value + "T00:00:00");
    const e = new Date(endDateEl.value + "T00:00:00");
    const validS = Number.isNaN(s.getTime()) ? new Date() : s;
    const validE = Number.isNaN(e.getTime()) || e <= validS ? new Date(validS.getTime() + 86400000 * 365) : e;
    const totalDays = Math.max(1, Math.round((validE - validS) / 86400000));
    return { startDate: validS, endDate: validE, totalDays };
  }

  function getBondAnnualGross() {
    const ipca = simState.expIpca / 100;
    const selic = simState.expSelic / 100;
    const r = simState.bondRate / 100;
    if (simState.bondType === "ipca" || simState.bondType === "educa" || simState.bondType === "renda") {
      return (1 + ipca) * (1 + r) - 1;
    }
    if (simState.bondType === "pre") return r;
    return selic + r; // Tesouro Selic + spread
  }

  function getBondTitle() {
    const rStr = Number(simState.bondRate).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    if (simState.bondType === "ipca") return `Tesouro IPCA+ ${rStr}%`;
    if (simState.bondType === "educa") return `Tesouro Educa+ ${rStr}%`;
    if (simState.bondType === "renda") return `Tesouro Renda+ ${rStr}%`;
    if (simState.bondType === "pre") return `Tesouro Prefixado ${rStr}%`;
    return `Tesouro Selic + ${rStr}%`;
  }

  function getPoupancaAnnual() {
    const selic = simState.expSelic / 100;
    return selic > 0.085 ? Math.pow(1.005, 12) - 1 : 0.7 * selic;
  }

  function countComeCotasEvents(prevDate, curDate) {
    // Returns list of Date timestamps for end-of-May / end-of-November strictly after prevDate and <= curDate
    const events = [];
    const startYear = prevDate.getFullYear();
    const endYear = curDate.getFullYear();
    for (let y = startYear; y <= endYear; y++) {
      for (const m of [4, 10]) { // May (4) and November (10)
        const lastDay = new Date(y, m + 1, 0);
        if (lastDay > prevDate && lastDay <= curDate) {
          events.push(lastDay);
        }
      }
    }
    return events;
  }

  function simulateInstrumentAndTimeline(startDate, totalDays, initial, monthly, annualGross, annualFee, isExempt, options = {}) {
    const { selicExemption = false, comeCotas = false, buildPoints = false } = options;
    const stepCount = Math.max(1, Math.min(240, Math.round(totalDays / 30.4375)));
    const depositDays = new Set();
    const monthsCount = Math.floor(totalDays / 30.4375);
    for (let m = 1; m <= monthsCount; m++) {
      const d = Math.round(m * 30.4375);
      if (d > 0 && d < totalDays) depositDays.add(d);
    }

    // Build sorted boundary days: chart steps, monthly deposits, and come-cotas dates
    const boundarySet = new Set([0, totalDays]);
    for (const d of depositDays) boundarySet.add(d);
    if (buildPoints) {
      for (let s = 1; s < stepCount; s++) {
        boundarySet.add(Math.round((s / stepCount) * totalDays));
      }
    }

    const comeCotasDaySet = new Set();
    if (comeCotas && !isExempt) {
      const endDate = new Date(startDate.getTime() + totalDays * 86400000);
      for (const ccDate of countComeCotasEvents(startDate, endDate)) {
        const ccDay = Math.round((ccDate - startDate) / 86400000);
        if (ccDay > 0 && ccDay <= totalDays) {
          boundarySet.add(ccDay);
          comeCotasDaySet.add(ccDay);
        }
      }
    }

    const sampleDays = buildPoints
      ? Array.from({ length: stepCount + 1 }, (_, s) => (s === stepCount ? totalDays : Math.round((s / stepCount) * totalDays)))
      : [];
    const sampleDaySet = new Set(sampleDays);

    const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
    const tranches = [];
    if (initial > 0) {
      tranches.push({ startDay: 0, invested: initial, bal: initial, grossBal: initial, costBasis: initial, gainTaxed15: 0 });
    }

    let totalInvested = initial;
    let totalComeCotasTax = 0;
    const points = [];

    function snapshotTotals(day) {
      let totalGross = 0;
      let totalNet = 0;
      for (const tr of tranches) {
        totalGross += tr.grossBal;
        const heldDays = Math.max(1, day - tr.startDay);
        const irRate = isExempt ? 0 : getIrByDays(heldDays);
        const gain = Math.max(0, tr.bal - tr.costBasis);
        let irDue = gain * irRate;
        if (comeCotas && !isExempt && tr.gainTaxed15 > 0 && irRate > 0.15) {
          irDue += tr.gainTaxed15 * (irRate - 0.15);
        }
        totalNet += tr.bal - irDue;
      }
      return { totalGross, totalNet };
    }

    if (buildPoints && sampleDaySet.has(0)) {
      points.push({ day: 0, invested: totalInvested, net: totalInvested });
    }

    for (let i = 1; i < boundaries.length; i++) {
      const prevDay = boundaries[i - 1];
      const day = boundaries[i];
      const dt = day - prevDay;

      if (dt > 0 && tranches.length > 0) {
        const grossGrowth = Math.pow(1 + annualGross, dt / 365);
        let totalBal = 0;
        for (const tr of tranches) {
          tr.grossBal *= grossGrowth;
          tr.bal *= grossGrowth;
          totalBal += tr.bal;
        }

        if (annualFee > 0 && totalBal > 0) {
          const feeFactor = 1 - Math.pow(1 + annualFee, -dt / 365);
          if (selicExemption) {
            // B3 rule: Tesouro Selic custody only charges on the portion of balance above R$ 10,000
            const taxableBal = Math.max(0, totalBal - 10000);
            const totalFee = taxableBal * feeFactor;
            if (totalFee > 0) {
              const ratio = totalFee / totalBal;
              for (const tr of tranches) {
                tr.bal *= 1 - ratio;
              }
            }
          } else {
            for (const tr of tranches) {
              tr.bal *= 1 - feeFactor;
            }
          }
        }
      }

      if (comeCotasDaySet.has(day)) {
        for (const tr of tranches) {
          const gain = Math.max(0, tr.bal - tr.costBasis);
          if (gain > 0) {
            const ccTax = gain * 0.15;
            tr.bal -= ccTax;
            tr.costBasis = tr.bal;
            tr.gainTaxed15 += gain;
            totalComeCotasTax += ccTax;
          }
        }
      }

      if (depositDays.has(day) && monthly > 0) {
        tranches.push({ startDay: day, invested: monthly, bal: monthly, grossBal: monthly, costBasis: monthly, gainTaxed15: 0 });
        totalInvested += monthly;
      }

      if (buildPoints && sampleDaySet.has(day)) {
        const snap = snapshotTotals(day);
        points.push({ day, invested: totalInvested, net: snap.totalNet });
      }
    }

    const finalSnap = snapshotTotals(totalDays);
    const totalCost = Math.max(0, finalSnap.totalGross - finalSnap.totalNet);
    const netReturnPct = totalInvested > 0 ? ((finalSnap.totalNet - totalInvested) / totalInvested) * 100 : 0;

    return {
      totalInvested,
      totalGross: finalSnap.totalGross,
      totalCost,
      totalComeCotasTax,
      totalNet: finalSnap.totalNet,
      netReturnPct,
      points,
    };
  }

  function solveInitialForGoal(startDate, totalDays, targetNet, monthly, bondGross, bondFee, isSelic) {
    const opts = { selicExemption: isSelic, comeCotas: false, buildPoints: false };
    const fromMonthly = simulateInstrumentAndTimeline(startDate, totalDays, 0, monthly, bondGross, bondFee, false, opts).totalNet;
    if (fromMonthly >= targetNet) return 0;

    const unitNoFee = simulateInstrumentAndTimeline(startDate, totalDays, 1, 0, bondGross, 0, false, { selicExemption: false }).totalNet;
    if (!isSelic || bondFee <= 0) {
      const unitWithFee = simulateInstrumentAndTimeline(startDate, totalDays, 1, 0, bondGross, bondFee, false, { selicExemption: false }).totalNet;
      return Math.max(0, (targetNet - fromMonthly) / unitWithFee);
    }

    // Binary search for Tesouro Selic due to non-linear R$ 10,000 B3 exemption threshold
    let lo = 0;
    let hi = Math.max(targetNet, (targetNet - fromMonthly) / Math.max(0.01, unitNoFee)) * 1.25;
    while (simulateInstrumentAndTimeline(startDate, totalDays, hi, monthly, bondGross, bondFee, false, opts).totalNet < targetNet) {
      hi *= 1.5;
      if (hi > 1e12) break;
    }
    for (let iter = 0; iter < 42; iter++) {
      const mid = (lo + hi) / 2;
      const net = simulateInstrumentAndTimeline(startDate, totalDays, mid, monthly, bondGross, bondFee, false, opts).totalNet;
      if (net < targetNet) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function renderSimulator() {
    // CDI e IPCA vêm do painel de premissas
    const P = Core.getPremises();
    simState.expIpca = P.ipca;
    simState.expSelic = P.cdi;
    const { startDate, endDate, totalDays } = getDates();
    const rawS = new Date(startDateEl.value + "T00:00:00");
    const rawE = new Date(endDateEl.value + "T00:00:00");
    const isFallbackDate = !Number.isNaN(rawS.getTime()) && (Number.isNaN(rawE.getTime()) || rawE <= rawS);
    if (dateHintEl) {
      if (isFallbackDate) {
        dateHintEl.textContent =
          "Data de resgate igual ou anterior à aplicação — simulando 1 ano (365 dias) como fallback.";
        dateHintEl.classList.add("warn");
        endDateEl.setAttribute("aria-invalid", "true");
      } else {
        dateHintEl.textContent = "";
        dateHintEl.classList.remove("warn");
        endDateEl.removeAttribute("aria-invalid");
      }
    }
    const bondGross = getBondAnnualGross();
    const bondFee = simState.custody / 100;
    const cdi = simState.expSelic / 100;

    let effInitial = simState.initial;
    let effMonthly = simState.monthly;

    const isSelic = simState.bondType === "selic";

    if (simState.mode === "goal") {
      effMonthly = simState.goalMonthly;
      effInitial = solveInitialForGoal(startDate, totalDays, simState.targetNet, effMonthly, bondGross, bondFee, isSelic);
    }

    const instruments = [
      {
        name: getBondTitle(),
        color: "#635bff",
        gross: bondGross,
        fee: bondFee,
        exempt: false,
        selicExemption: isSelic,
        comeCotas: false,
        isMain: true,
      },
      {
        name: `CDB (${simState.cdbPct}% CDI)`,
        color: "#0284c7",
        gross: cdi * (simState.cdbPct / 100),
        fee: 0,
        exempt: false,
        comeCotas: false,
      },
      {
        name: `LCI/LCA (${simState.lciPct}% CDI)`,
        color: "#09825d",
        gross: cdi * (simState.lciPct / 100),
        fee: 0,
        exempt: true,
        comeCotas: false,
      },
      {
        name: `Fundo DI (${simState.fundPct}% CDI)`,
        color: "#d97706",
        gross: cdi * (simState.fundPct / 100),
        fee: simState.fundFee / 100,
        exempt: false,
        comeCotas: true,
      },
      {
        name: "Poupança",
        color: "#94a3b8",
        gross: getPoupancaAnnual(),
        fee: 0,
        exempt: true,
        comeCotas: false,
      },
    ];

    const results = instruments.map((inst) => ({
      ...inst,
      ...simulateInstrumentAndTimeline(
        startDate,
        totalDays,
        effInitial,
        effMonthly,
        inst.gross,
        inst.fee,
        inst.exempt,
        {
          selicExemption: Boolean(inst.selicExemption),
          comeCotas: Boolean(inst.comeCotas),
          buildPoints: true,
        }
      ),
    }));

    const mainRes = results[0];
    const irMain = getIrByDays(totalDays);
    const yearsStr = (totalDays / 365).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

    // KPIs
    kpiGridEl.innerHTML = "";
    const kpiItems =
      simState.mode === "goal"
        ? [
            {
              title: "Aporte Inicial Necessário",
              color: "#635bff",
              main: formatBRL(effInitial),
              sub: `Para atingir ${formatBRL(simState.targetNet)} líquidos em ${formatDateBR(endDate)}`,
              badge: "Meta",
            },
            {
              title: "Total Investido",
              color: "#0284c7",
              main: formatBRL(mainRes.totalInvested),
              sub: `Inicial + aportes mensais de ${formatBRL(effMonthly)}`,
            },
            {
              title: "Rendimento Bruto",
              color: "#09825d",
              main: formatBRL(mainRes.totalGross - mainRes.totalInvested),
              sub: `Valor bruto: ${formatBRL(mainRes.totalGross)}`,
            },
            {
              title: "IR + Taxa B3 Estimados",
              color: "#d97706",
              main: formatBRL(mainRes.totalCost),
              sub: `Aporte inicial: ${formatPct(irMain * 100, 1)} (${totalDays}d)${effMonthly > 0 ? " • mensais regressivos" : ""}`,
            },
          ]
        : [
            {
              title: `Líquido (${getBondTitle()})`,
              color: "#635bff",
              main: formatBRL(mainRes.totalNet),
              sub: `Rentabilidade líquida: ${mainRes.netReturnPct >= 0 ? "+" : ""}${formatPct(mainRes.netReturnPct)}`,
              badge: `${yearsStr} anos`,
            },
            {
              title: "Total Investido",
              color: "#0284c7",
              main: formatBRL(mainRes.totalInvested),
              sub: `Inicial ${formatBRL(effInitial)} + ${formatBRL(effMonthly)}/mês`,
            },
            {
              title: "Valor Bruto no Resgate",
              color: "#09825d",
              main: formatBRL(mainRes.totalGross),
              sub: `Ganho bruto: ${formatBRL(mainRes.totalGross - mainRes.totalInvested)}`,
            },
            {
              title: "IR + Taxa B3 Estimados",
              color: "#d97706",
              main: formatBRL(mainRes.totalCost),
              sub: `IR ${formatPct(irMain * 100, 1)} aporte inicial (${totalDays}d)${effMonthly > 0 ? " • mensais regressivos" : ""}`,
            },
          ];

    kpiItems.forEach((k) => {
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

    // Chart
    chartSubEl.textContent = `${formatDateBR(startDate)} até ${formatDateBR(endDate)} (${totalDays} dias corridos • ${yearsStr} anos)`;
    {
      const best = [...results].sort((x, y) => y.totalNet - x.totalNet)[0];
      const answerEl = document.getElementById("ansSimulator");
      if (answerEl && best) {
        answerEl.textContent =
          `Até ${formatDateBR(endDate)}, a alternativa com melhor resultado líquido é ${best.name}: ` +
          `${formatBRL(best.totalNet)}.`;
      }
    }
    tableSubEl.textContent = `Comparação líquida na data de resgate ${formatDateBR(endDate)} (${totalDays} dias)`;

    const timelines = results;

    const labels = timelines[0].points.map((p) => {
      const d = new Date(startDate.getTime() + p.day * 86400000);
      return d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
    });

    const datasets = [
      ...timelines.map((tl) => ({
        label: tl.name,
        data: tl.points.map((p) => Number(p.net.toFixed(2))),
        borderColor: tl.color,
        backgroundColor: tl.color,
        borderWidth: tl.isMain ? 2.8 : 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        tension: 0.15,
      })),
      {
        label: "Total Investido",
        data: timelines[0].points.map((p) => Number(p.invested.toFixed(2))),
        borderColor: "#64748b",
        borderDash: [5, 4],
        borderWidth: 1.6,
        pointRadius: 0,
        tension: 0,
      },
    ];

    const styles = getComputedStyle(document.documentElement);
    const textColor = styles.getPropertyValue("--text-muted").trim();
    const gridColor = styles.getPropertyValue("--grid").trim();
    const tooltipBg = styles.getPropertyValue("--tooltip-bg").trim() || "#0a2540";
    const tooltipBorder = styles.getPropertyValue("--tooltip-border").trim() || "#1e3a5f";
    const tooltipTitle = styles.getPropertyValue("--tooltip-title").trim() || "#ffffff";
    const tooltipBody = styles.getPropertyValue("--tooltip-body").trim() || "#e2e8f0";

    const ctx = document.getElementById("simChart").getContext("2d");
    if (simState.chart) simState.chart.destroy();

    simState.chart = new Chart(ctx, {
      type: "line",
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
            itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${formatBRL(ctx.parsed.y)}`,
            },
          },
        },
        scales: {
          x: {
            grid: { color: gridColor },
            ticks: { color: textColor, maxTicksLimit: 10, font: { size: 11 } },
          },
          y: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { family: "JetBrains Mono, monospace", size: 11 },
              callback: (v) => "R$ " + Number(v).toLocaleString("pt-BR"),
            },
          },
        },
      },
    });

    // Table sorted by net value
    const sorted = [...results].sort((a, b) => b.totalNet - a.totalNet);
    const tbody = document.querySelector("#simTable tbody");
    tbody.innerHTML = sorted
      .map((r, i) => {
        const isBest = i === 0;
        return `
          <tr>
            <td>${r.name}${isBest ? '<span class="winner-badge">Melhor</span>' : ""}</td>
            <td>${formatBRL(r.totalInvested)}</td>
            <td>${formatBRL(r.totalGross)}</td>
            <td>${formatBRL(r.totalCost)}</td>
            <td class="${isBest ? "best-cell" : ""}">${formatBRL(r.totalNet)}</td>
            <td>${r.netReturnPct >= 0 ? "+" : ""}${formatPct(r.netReturnPct)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function updateBondRateLabel() {
    if (simState.bondType === "ipca" || simState.bondType === "educa" || simState.bondType === "renda") {
      bondRateLabelEl.textContent = "Taxa Real IPCA+ (% a.a.)";
    } else if (simState.bondType === "pre") {
      bondRateLabelEl.textContent = "Taxa Prefixada (% a.a.)";
    } else {
      bondRateLabelEl.textContent = "Spread Selic+ (% a.a.)";
    }
  }

  function updateBondHint() {
    if (!bondHintEl) return;
    if (simState.bondType === "educa" || simState.bondType === "renda") {
      bondHintEl.textContent = "Simulado como resgate único equivalente na data de resgate.";
    } else if (simState.bondType === "selic") {
      bondHintEl.textContent = "Taxa B3 isenta até R$ 10.000,00.";
    } else {
      bondHintEl.textContent = "";
    }
  }

  function initSimulator() {
    const today = new Date();
    startDateEl.value = toInputDate(today);
    initialEl.value = simState.initial;
    monthlyEl.value = simState.monthly;
    targetNetEl.value = simState.targetNet;
    goalMonthlyEl.value = simState.goalMonthly;
    window.addEventListener("premises-changed", () => {
      const panel = document.getElementById("tab-simulator");
      if (panel && panel.classList.contains("active")) renderSimulator();
    });

    document.querySelectorAll("#simModeSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#simModeSelector .seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        simState.mode = btn.dataset.mode;
        investInputsEl.classList.toggle("hidden", simState.mode !== "invest");
        goalInputsEl.classList.toggle("hidden", simState.mode !== "goal");
        renderSimulator();
      });
    });

    bondTypeEl.addEventListener("change", () => {
      simState.bondType = bondTypeEl.value;
      if (simState.bondType === "ipca" || simState.bondType === "educa" || simState.bondType === "renda") {
        simState.bondRate = 7.0;
      } else if (simState.bondType === "pre") {
        simState.bondRate = 13.5;
      } else {
        simState.bondRate = 0.1;
      }
      simState.custody = simState.bondType === "educa" || simState.bondType === "renda" ? 0.0 : 0.2;
      bondRateEl.value = simState.bondRate;
      custodyEl.value = simState.custody;
      bondRateEl.removeAttribute("aria-invalid");
      custodyEl.removeAttribute("aria-invalid");
      updateBondRateLabel();
      updateBondHint();
      renderSimulator();
    });

    const bindNum = (el, key, minVal = -99) => {
      el.addEventListener("input", () => {
        const v = parseFloat(el.value);
        if (!Number.isFinite(v) || v < minVal) {
          el.setAttribute("aria-invalid", "true");
          return;
        }
        el.removeAttribute("aria-invalid");
        simState[key] = v;
        renderSimulator();
      });
      el.addEventListener("blur", () => {
        el.removeAttribute("aria-invalid");
        const val = simState[key];
        el.value =
          key === "bondRate" || key === "custody" || key === "fundFee"
            ? Number(val).toFixed(2)
            : val;
      });
    };

    bindNum(initialEl, "initial", 0);
    bindNum(monthlyEl, "monthly", 0);
    bindNum(targetNetEl, "targetNet", 1);
    bindNum(goalMonthlyEl, "goalMonthly", 0);
    bindNum(bondRateEl, "bondRate", -50);
    bindNum(custodyEl, "custody", 0);
    bindNum(cdbPctEl, "cdbPct", 0);
    bindNum(lciPctEl, "lciPct", 0);
    bindNum(fundPctEl, "fundPct", 0);
    bindNum(fundFeeEl, "fundFee", 0);

    startDateEl.addEventListener("change", renderSimulator);
    endDateEl.addEventListener("change", renderSimulator);

    resetBtn.addEventListener("click", () => {
      Object.assign(simState, DEFAULTS);
      document.querySelectorAll("#simModeSelector .seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.mode === simState.mode);
      });
      investInputsEl.classList.toggle("hidden", simState.mode !== "invest");
      goalInputsEl.classList.toggle("hidden", simState.mode !== "goal");
      startDateEl.value = toInputDate(new Date());
      endDateEl.value = "2031-03-01";
      bondTypeEl.value = simState.bondType;
      bondRateEl.value = simState.bondRate.toFixed(2);
      custodyEl.value = simState.custody.toFixed(2);
      cdbPctEl.value = simState.cdbPct;
      lciPctEl.value = simState.lciPct;
      fundPctEl.value = simState.fundPct;
      fundFeeEl.value = simState.fundFee.toFixed(2);
      initialEl.value = simState.initial;
      monthlyEl.value = simState.monthly;
      targetNetEl.value = simState.targetNet;
      goalMonthlyEl.value = simState.goalMonthly;
      [
        startDateEl,
        endDateEl,
        initialEl,
        monthlyEl,
        targetNetEl,
        goalMonthlyEl,
        bondRateEl,
        custodyEl,
        cdbPctEl,
        lciPctEl,
        fundPctEl,
        fundFeeEl,
      ].forEach((el) => {
        if (el) el.removeAttribute("aria-invalid");
      });
      updateBondRateLabel();
      updateBondHint();
      renderSimulator();
    });

    window.addEventListener("tabchanged", (e) => {
      if (e.detail === "simulator") renderSimulator();
    });

    document.getElementById("themeToggle").addEventListener("click", () => {
      const panel = document.getElementById("tab-simulator");
      if (panel && panel.classList.contains("active")) {
        setTimeout(() => renderSimulator(), 10);
      }
    });

    const downloadSimPngBtn = document.getElementById("downloadSimPngBtn");
    if (downloadSimPngBtn) {
      downloadSimPngBtn.addEventListener("click", () => {
        if (typeof window.exportChartAsPng === "function") {
          window.exportChartAsPng(
            "simChart",
            document.getElementById("simChartTitle").textContent,
            chartSubEl.textContent,
            "simulacao-resgate.png"
          );
        }
      });
    }

    updateBondRateLabel();
    updateBondHint();
    const panel = document.getElementById("tab-simulator");
    if (panel && panel.classList.contains("active")) renderSimulator();
  }

  initSimulator();
})();
