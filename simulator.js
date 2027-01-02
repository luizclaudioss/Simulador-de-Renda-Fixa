(() => {
  const STORAGE_KEY = "cdi_ipca_simulator_v1";

  const DEFAULTS = {
    mode: "invest", // invest | goal
    bondType: "ipca", // ipca | pre | selic | educa | renda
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
    endDate: "2031-03-01",
  };

  function loadSimState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && typeof saved === "object") {
        return {
          mode: saved.mode === "goal" ? "goal" : "invest",
          bondType: ["ipca", "pre", "selic", "educa", "renda"].includes(saved.bondType) ? saved.bondType : DEFAULTS.bondType,
          bondRate: Number.isFinite(Number(saved.bondRate)) ? Number(saved.bondRate) : DEFAULTS.bondRate,
          custody: Number.isFinite(Number(saved.custody)) && Number(saved.custody) >= 0 ? Number(saved.custody) : DEFAULTS.custody,
          cdbPct: Number.isFinite(Number(saved.cdbPct)) && Number(saved.cdbPct) >= 0 ? Number(saved.cdbPct) : DEFAULTS.cdbPct,
          lciPct: Number.isFinite(Number(saved.lciPct)) && Number(saved.lciPct) >= 0 ? Number(saved.lciPct) : DEFAULTS.lciPct,
          fundPct: Number.isFinite(Number(saved.fundPct)) && Number(saved.fundPct) >= 0 ? Number(saved.fundPct) : DEFAULTS.fundPct,
          fundFee: Number.isFinite(Number(saved.fundFee)) && Number(saved.fundFee) >= 0 ? Number(saved.fundFee) : DEFAULTS.fundFee,
          initial: Number.isFinite(Number(saved.initial)) && Number(saved.initial) >= 0 ? Number(saved.initial) : DEFAULTS.initial,
          monthly: Number.isFinite(Number(saved.monthly)) && Number(saved.monthly) >= 0 ? Number(saved.monthly) : DEFAULTS.monthly,
          targetNet: Number.isFinite(Number(saved.targetNet)) && Number(saved.targetNet) >= 1 ? Number(saved.targetNet) : DEFAULTS.targetNet,
          goalMonthly: Number.isFinite(Number(saved.goalMonthly)) && Number(saved.goalMonthly) >= 0 ? Number(saved.goalMonthly) : DEFAULTS.goalMonthly,
          endDate: typeof saved.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.endDate) ? saved.endDate : DEFAULTS.endDate,
        };
      }
    } catch (_) {}
    return { ...DEFAULTS };
  }

  function saveSimState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          mode: simState.mode,
          bondType: simState.bondType,
          bondRate: simState.bondRate,
          custody: simState.custody,
          cdbPct: simState.cdbPct,
          lciPct: simState.lciPct,
          fundPct: simState.fundPct,
          fundFee: simState.fundFee,
          initial: simState.initial,
          monthly: simState.monthly,
          targetNet: simState.targetNet,
          goalMonthly: simState.goalMonthly,
          endDate: endDateEl ? endDateEl.value : simState.endDate,
        })
      );
    } catch (_) {}
  }

  const simState = { ...loadSimState(), expIpca: 0, expSelic: 0, chart: null };
  const hiddenDatasets = new Set();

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
  const primaryAmountLabelEl = document.getElementById("simPrimaryAmountLabel");
  const monthlyLabelEl = document.getElementById("simMonthlyLabel");
  const initialBoxEl = document.getElementById("simInitialBox");
  const targetBoxEl = document.getElementById("simTargetBox");
  const monthlyBoxEl = document.getElementById("simMonthlyBox");
  const goalMonthlyBoxEl = document.getElementById("simGoalMonthlyBox");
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
  const benchSummaryEl = document.getElementById("simBenchSummary");
  const resetBtn = document.getElementById("simResetBtn");
  const kpiGridEl = document.getElementById("simKpiGrid");
  const chartTitleEl = document.getElementById("simChartTitle");
  const chartSubEl = document.getElementById("simChartSub");
  const chartLegendEl = document.getElementById("simChartLegend");
  const tableTitleEl = document.getElementById("simTableTitle");
  const tableSubEl = document.getElementById("simTableSub");

  const ctls = {};

  function updateEndDateMin() {
    if (!startDateEl || !endDateEl) return;
    const s = new Date(startDateEl.value + "T00:00:00");
    if (!Number.isNaN(s.getTime())) {
      const nextDay = new Date(s.getTime() + 86400000);
      endDateEl.min = toInputDate(nextDay);
    }
  }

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
    return selic + r;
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

  function updateBenchSummary() {
    if (!benchSummaryEl) return;
    const cdb = Core.formatBRRateInput(simState.cdbPct, "auto");
    const lci = Core.formatBRRateInput(simState.lciPct, "auto");
    const fPct = Core.formatBRRateInput(simState.fundPct, "auto");
    const fFee = Core.formatBRRateInput(simState.fundFee, 2);
    benchSummaryEl.textContent =
      `Alternativas comparadas: CDB ${cdb}% CDI • LCI/LCA ${lci}% CDI • Fundo DI ${fPct}% CDI (${fFee}% adm) • Poupança`;
  }

  function countComeCotasEvents(prevDate, curDate) {
    const events = [];
    const startYear = prevDate.getFullYear();
    const endYear = curDate.getFullYear();
    for (let y = startYear; y <= endYear; y++) {
      for (const m of [4, 10]) {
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

  function solveInitialForGoal(startDate, totalDays, targetNet, monthly, inst) {
    const opts = {
      selicExemption: Boolean(inst.selicExemption),
      comeCotas: Boolean(inst.comeCotas),
      buildPoints: false,
    };
    const fromMonthly = simulateInstrumentAndTimeline(
      startDate,
      totalDays,
      0,
      monthly,
      inst.gross,
      inst.fee,
      inst.exempt,
      opts
    ).totalNet;
    if (fromMonthly >= targetNet) return 0;

    // Linear shortcut for simple instruments without Selic exemption threshold or come-cotas
    if (!inst.selicExemption && !inst.comeCotas) {
      const unit = simulateInstrumentAndTimeline(
        startDate,
        totalDays,
        1,
        0,
        inst.gross,
        inst.fee,
        inst.exempt,
        { selicExemption: false, comeCotas: false, buildPoints: false }
      ).totalNet;
      return Math.max(0, (targetNet - fromMonthly) / Math.max(1e-6, unit));
    }

    // Binary search for non-linear Tesouro Selic R$ 10k exemption or come-cotas tranches
    let lo = 0;
    let hi = Math.max(targetNet, targetNet - fromMonthly) * 1.1;
    while (
      simulateInstrumentAndTimeline(startDate, totalDays, hi, monthly, inst.gross, inst.fee, inst.exempt, opts).totalNet <
      targetNet
    ) {
      hi *= 1.5;
      if (hi > 1e12) break;
    }
    for (let iter = 0; iter < 42; iter++) {
      const mid = (lo + hi) / 2;
      const net = simulateInstrumentAndTimeline(
        startDate,
        totalDays,
        mid,
        monthly,
        inst.gross,
        inst.fee,
        inst.exempt,
        opts
      ).totalNet;
      if (net < targetNet) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function applySimModeUI() {
    const isGoal = simState.mode === "goal";
    document.querySelectorAll("#simModeSelector .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === simState.mode);
    });
    Core.syncSegmentedAria("#simModeSelector");

    if (primaryAmountLabelEl) {
      primaryAmountLabelEl.textContent = isGoal ? "Meta líquida no resgate" : "Aporte inicial";
      primaryAmountLabelEl.setAttribute("for", isGoal ? "simTargetNet" : "simInitial");
    }
    if (monthlyLabelEl) {
      monthlyLabelEl.textContent = isGoal ? "Aporte mensal opcional" : "Aporte mensal";
      monthlyLabelEl.setAttribute("for", isGoal ? "simGoalMonthly" : "simMonthly");
    }
    if (initialBoxEl) initialBoxEl.classList.toggle("hidden", isGoal);
    if (targetBoxEl) targetBoxEl.classList.toggle("hidden", !isGoal);
    if (monthlyBoxEl) monthlyBoxEl.classList.toggle("hidden", isGoal);
    if (goalMonthlyBoxEl) goalMonthlyBoxEl.classList.toggle("hidden", !isGoal);
  }

  function renderSimLegend(datasets) {
    if (!chartLegendEl) return;
    const items = datasets.map((ds, idx) => ({
      datasetIndex: idx,
      label: ds.label,
      color: ds.borderColor,
      dashed: Boolean(ds.borderDash && ds.borderDash.length),
      hidden: hiddenDatasets.has(ds.label),
    }));
    Core.renderChartLegend(chartLegendEl, items, (it) => {
      if (hiddenDatasets.has(it.label)) hiddenDatasets.delete(it.label);
      else hiddenDatasets.add(it.label);
      if (simState.chart) {
        const idx = simState.chart.data.datasets.findIndex((d) => d.label === it.label);
        if (idx >= 0) {
          const isHidden = hiddenDatasets.has(it.label);
          simState.chart.setDatasetVisibility(idx, !isHidden);
          simState.chart.update();
        }
      }
      renderSimLegend(datasets);
    });
  }

  function renderSimulator() {
    const P = Core.getPremises();
    simState.expIpca = P.ipca;
    simState.expSelic = P.cdi;
    updateBenchSummary();
    updateEndDateMin();

    const { startDate, endDate, totalDays } = getDates();
    const rawS = new Date(startDateEl.value + "T00:00:00");
    const rawE = new Date(endDateEl.value + "T00:00:00");
    const isFallbackDate = !Number.isNaN(rawS.getTime()) && (Number.isNaN(rawE.getTime()) || rawE <= rawS);
    if (dateHintEl) {
      if (isFallbackDate) {
        dateHintEl.textContent =
          "Data de resgate igual ou anterior à aplicação — simulando 1 ano (365 dias) como referência.";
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
    const isSelic = simState.bondType === "selic";
    const isGoal = simState.mode === "goal";
    const effMonthly = isGoal ? simState.goalMonthly : simState.monthly;
    const theme = Core.getThemeColors();

    const instruments = [
      {
        name: getBondTitle(),
        color: theme.accent,
        gross: bondGross,
        fee: bondFee,
        exempt: false,
        selicExemption: isSelic,
        comeCotas: false,
        isMain: true,
      },
      {
        name: `CDB (${Core.formatBRRateInput(simState.cdbPct, "auto")}% CDI)`,
        color: theme.info,
        gross: cdi * (simState.cdbPct / 100),
        fee: 0,
        exempt: false,
        comeCotas: false,
      },
      {
        name: `LCI/LCA (${Core.formatBRRateInput(simState.lciPct, "auto")}% CDI)`,
        color: theme.green,
        gross: cdi * (simState.lciPct / 100),
        fee: 0,
        exempt: true,
        comeCotas: false,
      },
      {
        name: `Fundo DI (${Core.formatBRRateInput(simState.fundPct, "auto")}% CDI)`,
        color: theme.amber,
        gross: cdi * (simState.fundPct / 100),
        fee: simState.fundFee / 100,
        exempt: false,
        comeCotas: true,
      },
      {
        name: "Poupança",
        color: theme.neutralLine,
        gross: getPoupancaAnnual(),
        fee: 0,
        exempt: true,
        comeCotas: false,
      },
    ];

    const results = instruments.map((inst) => {
      const requiredInitial = isGoal
        ? solveInitialForGoal(startDate, totalDays, simState.targetNet, effMonthly, inst)
        : simState.initial;
      return {
        ...inst,
        requiredInitial,
        ...simulateInstrumentAndTimeline(
          startDate,
          totalDays,
          requiredInitial,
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
      };
    });

    const mainRes = results[0];
    const sorted = isGoal
      ? [...results].sort((a, b) => a.requiredInitial - b.requiredInitial)
      : [...results].sort((a, b) => b.totalNet - a.totalNet);
    const bestRes = sorted[0];
    const secondRes = sorted[1];
    const irMain = getIrByDays(totalDays);
    const yearsStr = (totalDays / 365).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

    // KPIs — coerentes com o modo e distinguindo claramente Melhor Alternativa vs Título Principal
    kpiGridEl.innerHTML = "";
    const kpiItems = isGoal
      ? [
          {
            title: `Menor aporte (${bestRes.name})`,
            color: bestRes.color,
            main: formatBRL(bestRes.requiredInitial),
            sub: secondRes
              ? `Economiza ${formatBRL(secondRes.requiredInitial - bestRes.requiredInitial)} vs ${secondRes.name}`
              : `Para atingir ${formatBRL(simState.targetNet)} líquidos`,
            badge: "Melhor",
            tone: "green",
          },
          {
            title: `Aporte (${getBondTitle()})`,
            color: theme.accent,
            main: formatBRL(mainRes.requiredInitial),
            sub:
              bestRes === mainRes
                ? `Melhor opção para sua meta`
                : `+${formatBRL(mainRes.requiredInitial - bestRes.requiredInitial)} acima de ${bestRes.name}`,
          },
          {
            title: "Meta líquida no resgate",
            color: theme.info,
            main: formatBRL(simState.targetNet),
            sub: `${formatDateBR(endDate)} • ${yearsStr} anos • ${formatBRL(effMonthly)}/mês`,
          },
          {
            title: `IR + Custódia (${getBondTitle()})`,
            color: theme.amber,
            main: formatBRL(mainRes.totalCost),
            sub: `IR ${formatPct(irMain * 100, 1)} (${totalDays}d)${effMonthly > 0 ? " • mensais regressivos" : ""}`,
          },
        ]
      : [
          {
            title: `Melhor líquido (${bestRes.name})`,
            color: bestRes.color,
            main: formatBRL(bestRes.totalNet),
            sub: secondRes
              ? `+${formatBRL(bestRes.totalNet - secondRes.totalNet)} acima de ${secondRes.name} (${formatPct(bestRes.netReturnPct)})`
              : `Rentabilidade líquida: ${formatPct(bestRes.netReturnPct)}`,
            badge: "Melhor",
            tone: "green",
          },
          {
            title: `Líquido (${getBondTitle()})`,
            color: theme.accent,
            main: formatBRL(mainRes.totalNet),
            sub: `Rentabilidade líquida: ${mainRes.netReturnPct >= 0 ? "+" : ""}${formatPct(mainRes.netReturnPct)} (${yearsStr} anos)`,
          },
          {
            title: "Total investido",
            color: theme.info,
            main: formatBRL(mainRes.totalInvested),
            sub: `Inicial ${formatBRL(simState.initial)} + ${formatBRL(effMonthly)}/mês`,
          },
          {
            title: `IR + Custódia (${getBondTitle()})`,
            color: theme.amber,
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
          ${k.badge ? `<span class="kpi-leader${k.tone ? ` tone-${k.tone}` : ""}">${k.badge}</span>` : ""}
        </div>
        <div class="kpi-main">${k.main}</div>
        <div class="kpi-sub"><span>${k.sub}</span></div>
      `;
      kpiGridEl.appendChild(card);
    });

    // Titles
    if (isGoal) {
      chartTitleEl.textContent = `Caminho até ${formatBRL(simState.targetNet)} líquidos`;
      chartSubEl.textContent =
        `Cada curva parte do aporte inicial necessário naquela alternativa • ${formatDateBR(startDate)} a ${formatDateBR(endDate)} (${totalDays} dias • ${yearsStr} anos)`;
      tableTitleEl.textContent = "Aporte Necessário por Alternativa";
      tableSubEl.textContent = `Ordenado do menor aporte inicial para atingir ${formatBRL(simState.targetNet)} líquidos em ${formatDateBR(endDate)}`;
    } else {
      chartTitleEl.textContent = "Projeção de Evolução até o Resgate";
      chartSubEl.textContent = `${formatDateBR(startDate)} até ${formatDateBR(endDate)} (${totalDays} dias corridos • ${yearsStr} anos)`;
      tableTitleEl.textContent = "Comparativo Líquido na Data de Resgate";
      tableSubEl.textContent = `Comparação líquida na data de resgate ${formatDateBR(endDate)} (${totalDays} dias)`;
    }

    const labels = results[0].points.map((p) => {
      const d = new Date(startDate.getTime() + p.day * 86400000);
      return d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
    });

    const datasets = results.map((tl) => ({
      label: tl.name,
      data: tl.points.map((p) => Number(p.net.toFixed(2))),
      borderColor: tl.color,
      backgroundColor: tl.color,
      borderWidth: tl.isMain ? 2.8 : 2,
      pointRadius: 0,
      pointHoverRadius: 5,
      tension: 0.15,
      hidden: hiddenDatasets.has(tl.name),
    }));

    if (!isGoal) {
      datasets.push({
        label: "Total Investido",
        data: results[0].points.map((p) => Number(p.invested.toFixed(2))),
        borderColor: theme.neutralLine,
        borderDash: [5, 4],
        borderWidth: 1.6,
        pointRadius: 0,
        tension: 0,
        hidden: hiddenDatasets.has("Total Investido"),
      });
    } else {
      datasets.push({
        label: "Meta Líquida",
        data: results[0].points.map(() => Number(simState.targetNet.toFixed(2))),
        borderColor: theme.neutralLine,
        borderDash: [5, 4],
        borderWidth: 1.6,
        pointRadius: 0,
        tension: 0,
        hidden: hiddenDatasets.has("Meta Líquida"),
      });
    }

    renderSimLegend(datasets);

    const textColor = theme.textMuted;
    const gridColor = theme.grid;
    const tooltipBg = theme.tooltipBg;
    const tooltipBorder = theme.tooltipBorder;
    const tooltipTitle = theme.tooltipTitle;
    const tooltipBody = theme.tooltipBody;

    const ctx = document.getElementById("simChart").getContext("2d");
    if (simState.chart) simState.chart.destroy();

    simState.chart = new Chart(ctx, {
      type: "line",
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
              font: { family: theme.fontFamily, size: 11 },
              callback: (v) => "R$ " + Number(v).toLocaleString("pt-BR"),
            },
          },
        },
      },
    });

    // Table
    const thead = document.querySelector("#simTable thead");
    const tbody = document.querySelector("#simTable tbody");
    if (isGoal) {
      thead.innerHTML = `
        <tr>
          <th>Alternativa</th>
          <th>Aporte inicial necessário</th>
          <th>Total investido</th>
          <th>Valor bruto</th>
          <th>IR + Taxas</th>
          <th>Resgate líquido</th>
        </tr>
      `;
      tbody.innerHTML = sorted
        .map((r, i) => {
          const isBest = i === 0;
          return `
            <tr>
              <td>${r.name}${isBest ? '<span class="winner-badge">Melhor</span>' : ""}</td>
              <td class="${isBest ? "best-cell" : ""}">${formatBRL(r.requiredInitial)}</td>
              <td>${formatBRL(r.totalInvested)}</td>
              <td>${formatBRL(r.totalGross)}</td>
              <td>${formatBRL(r.totalCost)}</td>
              <td>${formatBRL(r.totalNet)}</td>
            </tr>
          `;
        })
        .join("");
    } else {
      thead.innerHTML = `
        <tr>
          <th>Alternativa</th>
          <th>Total investido</th>
          <th>Valor bruto</th>
          <th>IR + Taxas</th>
          <th>Valor líquido</th>
          <th>Rentab. líq. (total)</th>
        </tr>
      `;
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

    if (typeof window.updatePrintSummary === "function") {
      window.updatePrintSummary();
    }
  }

  function updateBondRateLabel() {
    if (simState.bondType === "ipca" || simState.bondType === "educa" || simState.bondType === "renda") {
      bondRateLabelEl.textContent = "Taxa real IPCA+";
    } else if (simState.bondType === "pre") {
      bondRateLabelEl.textContent = "Taxa prefixada";
    } else {
      bondRateLabelEl.textContent = "Spread Selic+";
    }
  }

  function updateBondHint() {
    if (!bondHintEl) return;
    if (simState.bondType === "educa" || simState.bondType === "renda") {
      bondHintEl.textContent = "Simulado como resgate único equivalente na data de resgate (taxa B3 zerada no vencimento).";
    } else if (simState.bondType === "selic") {
      bondHintEl.textContent = "Taxa B3 isenta para saldos de até R$ 10.000,00.";
    } else {
      bondHintEl.textContent = "";
    }
  }

  function initSimulator() {
    const today = new Date();
    startDateEl.value = toInputDate(today);
    endDateEl.value = simState.endDate;
    bondTypeEl.value = simState.bondType;
    updateEndDateMin();

    const bind = (id, el, key, kind, min, max, decimals, step, strictMin = false) => {
      ctls[id] = Core.bindFormattedInput(el, {
        get: () => simState[key],
        set: (v) => {
          simState[key] = v;
          saveSimState();
          renderSimulator();
        },
        kind,
        decimals,
        min,
        max,
        strictMin,
        step,
        clampOnBlur: kind !== "money",
      });
    };

    bind("initial", initialEl, "initial", "money", 0, 1e12, 0, 500);
    bind("monthly", monthlyEl, "monthly", "money", 0, 1e12, 0, 50);
    bind("targetNet", targetNetEl, "targetNet", "money", 0, 1e12, 0, 1000, true);
    bind("goalMonthly", goalMonthlyEl, "goalMonthly", "money", 0, 1e12, 0, 50);
    bind("bondRate", bondRateEl, "bondRate", "rate", -50, 200, 2, 0.05);
    bind("custody", custodyEl, "custody", "rate", 0, 10, 2, 0.05);
    bind("cdbPct", cdbPctEl, "cdbPct", "rate", 0, 500, "auto", 1);
    bind("lciPct", lciPctEl, "lciPct", "rate", 0, 500, "auto", 1);
    bind("fundPct", fundPctEl, "fundPct", "rate", 0, 500, "auto", 1);
    bind("fundFee", fundFeeEl, "fundFee", "rate", 0, 10, 2, 0.1);

    document.querySelectorAll("#simModeSelector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        simState.mode = btn.dataset.mode;
        saveSimState();
        applySimModeUI();
        renderSimulator();
      });
    });

    document.querySelectorAll("#simDatePresets .preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const yrs = parseFloat(chip.dataset.years);
        if (!Number.isFinite(yrs)) return;
        const s = new Date(startDateEl.value + "T00:00:00");
        const base = Number.isNaN(s.getTime()) ? new Date() : s;
        const target = new Date(base);
        if (yrs === 0.5) target.setMonth(target.getMonth() + 6);
        else target.setFullYear(target.getFullYear() + Math.round(yrs));
        endDateEl.value = toInputDate(target);
        simState.endDate = endDateEl.value;
        saveSimState();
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
      ctls.bondRate.setValue(simState.bondRate);
      ctls.custody.setValue(simState.custody);
      updateBondRateLabel();
      updateBondHint();
      saveSimState();
      renderSimulator();
    });

    startDateEl.addEventListener("change", () => {
      updateEndDateMin();
      renderSimulator();
    });
    endDateEl.addEventListener("change", () => {
      simState.endDate = endDateEl.value;
      saveSimState();
      renderSimulator();
    });

    resetBtn.addEventListener("click", () => {
      Object.assign(simState, DEFAULTS);
      hiddenDatasets.clear();
      startDateEl.value = toInputDate(new Date());
      endDateEl.value = DEFAULTS.endDate;
      bondTypeEl.value = simState.bondType;
      Object.keys(ctls).forEach((k) => ctls[k].setValue(simState[k]));
      saveSimState();
      applySimModeUI();
      updateBondRateLabel();
      updateBondHint();
      renderSimulator();
    });

    window.addEventListener("premises-changed", () => {
      const panel = document.getElementById("tab-simulator");
      if (panel && panel.classList.contains("active")) renderSimulator();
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
          const legendItems = simState.chart
            ? simState.chart.data.datasets
                .filter((_, idx) => simState.chart.isDatasetVisible(idx))
                .map((ds) => {
                  const last = ds.data[ds.data.length - 1];
                  return {
                    label: ds.label,
                    color: ds.borderColor,
                    vStr: formatBRL(last),
                  };
                })
            : [];
          window.exportChartAsPng(
            "simChart",
            chartTitleEl.textContent,
            chartSubEl.textContent,
            "simulacao-resgate.png",
            legendItems
          );
        }
      });
    }

    applySimModeUI();
    updateBondRateLabel();
    updateBondHint();
    updateBenchSummary();
    const panel = document.getElementById("tab-simulator");
    if (panel && panel.classList.contains("active")) renderSimulator();
  }

  initSimulator();
})();
