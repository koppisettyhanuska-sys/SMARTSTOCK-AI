/* Client-side Demand Forecasting & Multi-Constraint Optimization Engine */
window.Optimizer = (() => {
  function zScoreForService(sl) {
    if (sl >= 0.99) return 2.33;
    if (sl >= 0.98) return 2.05;
    if (sl >= 0.97) return 1.88;
    if (sl >= 0.95) return 1.65;
    if (sl >= 0.92) return 1.41;
    if (sl >= 0.90) return 1.28;
    return 1.04;
  }

  function roundUpLot(qty, lot) {
    if (qty <= 0) return 0;
    const step = Math.max(1, lot || 1);
    return Math.ceil(qty / step) * step;
  }

  function computeDashboardMetrics(state) {
    const products = state.products;
    let totalValue = 0;
    let totalStockUnits = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let overstockCount = 0;
    let predictedDemand30 = 0;

    products.forEach((p) => {
      totalValue += p.stock * p.unitCost;
      totalStockUnits += p.stock;
      const st = SmartStore.getStatus(p);
      if (st === "Low Stock") lowStockCount++;
      if (st === "Out of Stock") outOfStockCount++;
      if (st === "Overstock") overstockCount++;
      const trendFactor = 1 + (p.trendPct / 100) * 0.5;
      predictedDemand30 += Math.round(p.avgDaily * 30 * trendFactor);
    });

    const total = Math.max(1, products.length);
    const healthyPct = Math.round(((total - outOfStockCount * 1.4 - lowStockCount * 0.65 - overstockCount * 0.35) / total) * 100);
    const healthScore = Math.max(25, Math.min(99, healthyPct));

    return {
      totalProducts: products.length,
      totalValue,
      totalStockUnits,
      lowStockCount,
      outOfStockCount,
      overstockCount,
      predictedDemand30,
      healthScore,
    };
  }

  function computeZoneUtilization(state, extraAddedByZone = {}) {
    return state.zones.map((z) => {
      const items = state.products.filter((p) => p.zone === z.name);
      const currentM3 = items.reduce((s, p) => s + (p.stock + p.onOrder) * p.volumeM3, 0);
      const addedM3 = extraAddedByZone[z.name] || 0;
      const totalM3 = currentM3 + addedM3;
      const pct = z.capacityM3 > 0 ? (totalM3 / z.capacityM3) * 100 : 0;
      return {
        ...z,
        skuCount: items.length,
        currentM3: Number(currentM3.toFixed(2)),
        addedM3: Number(addedM3.toFixed(2)),
        totalM3: Number(totalM3.toFixed(2)),
        pct: Number(pct.toFixed(1)),
      };
    });
  }

  function runMultiConstraintPlan(state, overrides = {}) {
    const budget = overrides.budget != null ? Number(overrides.budget) : Number(state.settings.budgetLimit);
    const serviceLevel = overrides.serviceLevel != null ? Number(overrides.serviceLevel) : Number(state.settings.serviceLevel);
    const strategy = overrides.strategy || state.settings.allocationStrategy || "balanced";
    const horizon = overrides.horizonDays != null ? Number(overrides.horizonDays) : Number(state.settings.horizonDays || 30);
    const promoUplift = overrides.promoUpliftPct != null ? Number(overrides.promoUpliftPct) : Number(state.settings.promoUpliftPct || 0);
    const leadBuffer = Number(state.settings.defaultLeadBuffer || 0);

    const z = zScoreForService(serviceLevel);
    const zoneCaps = {};
    state.zones.forEach((zn) => {
      zoneCaps[zn.name] = Math.max(0, zn.capacityM3 - state.products.filter((p) => p.zone === zn.name).reduce((s, p) => s + (p.stock + p.onOrder) * p.volumeM3, 0));
    });

    const candidates = state.products.map((p) => {
      const demandMult = (1 + (p.trendPct / 100) * 0.4) * (1 + promoUplift / 100);
      const dailyForecast = p.avgDaily * demandMult;
      const horizonDemand = dailyForecast * horizon;
      const effLead = p.leadTime + leadBuffer;
      const sigma = dailyForecast * 0.24 * Math.sqrt(Math.max(1, effLead));
      const safetyStock = Math.round(z * sigma);
      const targetLevel = Math.round(horizonDemand + safetyStock);
      const invPos = p.stock + p.onOrder;
      const shelfCap = Math.max(0, Math.floor(dailyForecast * p.shelfLife - invPos));
      const rawNeed = Math.max(0, targetLevel - invPos);
      let unconstrainedQty = rawNeed > 0 ? roundUpLot(Math.max(rawNeed, p.moq), p.lotSize) : 0;
      if (unconstrainedQty > shelfCap) {
        unconstrainedQty = Math.floor(shelfCap / Math.max(1, p.lotSize)) * Math.max(1, p.lotSize);
      }

      const margin = Math.max(1, p.price - p.unitCost);
      const urgency = invPos <= 0 ? 3.2 : (invPos < p.reorderPoint ? 2.1 : (invPos < targetLevel * 0.75 ? 1.2 : 0.6));
      let priorityScore = 0;
      if (strategy === "max_profit") {
        priorityScore = (margin / p.unitCost) * urgency * (horizonDemand / 100 + 1);
      } else if (strategy === "max_fill") {
        priorityScore = urgency * (dailyForecast + 2) / Math.max(100, p.unitCost * 0.05);
      } else if (strategy === "min_waste") {
        const shelfBonus = p.shelfLife > 180 ? 1.5 : 0.65;
        priorityScore = urgency * shelfBonus * (margin / p.unitCost);
      } else {
        // Balanced AI score
        priorityScore = (0.45 * (margin / p.unitCost) + 0.55 * urgency) * Math.sqrt(Math.max(1, dailyForecast));
      }

      return {
        product: p,
        dailyForecast: Number(dailyForecast.toFixed(1)),
        horizonDemand: Math.round(horizonDemand),
        safetyStock,
        targetLevel,
        invPos,
        shelfCap,
        unconstrainedQty,
        unconstrainedCost: unconstrainedQty * p.unitCost,
        margin,
        urgency,
        priorityScore: Number(priorityScore.toFixed(2)),
        status: SmartStore.getStatus(p),
        recommendedQty: 0,
        orderCost: 0,
        orderVol: 0,
        reason: "Sufficient Stock",
        approved: !!state.approvedOrders[p.id],
        rejected: !!state.rejectedOrders[p.id],
      };
    });

    // Priority-ranked greedy allocation respecting Budget, Zone Storage, MOQ & Shelf-Life
    const ordered = [...candidates].sort((a, b) => b.priorityScore - a.priorityScore);
    let remBudget = budget;
    const remZone = { ...zoneCaps };
    const addedByZone = {};

    ordered.forEach((c) => {
      if (c.unconstrainedQty <= 0) {
        c.reason = c.status === "Overstock" ? "Overstocked (Hold)" : "Sufficient Stock";
        return;
      }
      const p = c.product;
      const step = Math.max(1, p.lotSize || 1);
      const maxByBudget = Math.floor(remBudget / Math.max(1, p.unitCost) / step) * step;
      const availSpace = remZone[p.zone] ?? 999;
      const maxBySpace = Math.floor(availSpace / Math.max(0.0001, p.volumeM3) / step) * step;

      let alloc = Math.min(c.unconstrainedQty, maxByBudget, maxBySpace, c.shelfCap);
      if (alloc > 0 && alloc < p.moq) {
        alloc = 0;
        c.reason = maxByBudget < p.moq ? "Budget Capped (MOQ)" : "Storage Capped (MOQ)";
      } else if (alloc < c.unconstrainedQty) {
        if (maxByBudget <= maxBySpace && maxByBudget < c.unconstrainedQty) {
          c.reason = "Budget Capped";
        } else if (maxBySpace < c.unconstrainedQty) {
          c.reason = "Storage Capped";
        } else {
          c.reason = "Shelf-Life Capped";
        }
      } else {
        c.reason = "Optimal Target";
      }

      if (alloc > 0) {
        c.recommendedQty = alloc;
        c.orderCost = alloc * p.unitCost;
        c.orderVol = Number((alloc * p.volumeM3).toFixed(2));
        remBudget -= c.orderCost;
        remZone[p.zone] = Math.max(0, (remZone[p.zone] || 0) - c.orderVol);
        addedByZone[p.zone] = (addedByZone[p.zone] || 0) + c.orderVol;
      }
    });

    const totalUnconstrainedCost = candidates.reduce((s, c) => s + c.unconstrainedCost, 0);
    const totalAllocatedCost = candidates.reduce((s, c) => s + c.orderCost, 0);
    const totalRecommendedUnits = candidates.reduce((s, c) => s + c.recommendedQty, 0);
    const protectedProfit = candidates.reduce((s, c) => s + Math.min(c.recommendedQty, Math.max(0, c.horizonDemand - c.invPos + c.safetyStock * 0.5)) * c.margin, 0);
    const avgFillRate = candidates.reduce((s, c) => {
      const covered = Math.min(c.horizonDemand, c.invPos + c.recommendedQty);
      return s + (c.horizonDemand > 0 ? covered / c.horizonDemand : 1);
    }, 0) / Math.max(1, candidates.length) * 100;

    return {
      items: ordered,
      zones: computeZoneUtilization(state, addedByZone),
      summary: {
        budget,
        strategy,
        serviceLevel,
        horizon,
        promoUplift,
        totalUnconstrainedCost,
        totalAllocatedCost,
        remainingBudget: Math.max(0, budget - totalAllocatedCost),
        budgetUtilPct: budget > 0 ? Math.min(100, (totalAllocatedCost / budget) * 100) : 0,
        totalRecommendedUnits,
        skusToOrder: candidates.filter((c) => c.recommendedQty > 0).length,
        protectedProfit,
        avgFillRate: Number(avgFillRate.toFixed(1)),
      },
    };
  }

  function generateProductForecast(product, horizonDays = 30, promoUpliftPct = 0, modelName = "Ensemble AI") {
    const mult = modelName === "Random Forest" ? 0.99 : (modelName === "Gradient Boosting" ? 1.02 : (modelName === "Seasonal ARIMA" ? 0.97 : 1.0));
    const labels = [];
    const actual = [];
    const forecast = [];
    const upper = [];
    const lower = [];

    const base = product ? product.avgDaily : 250;
    const trend = product ? product.trendPct / 100 : 0.12;
    const seed = product ? product.id.charCodeAt(product.id.length - 1) : 7;

    const histLen = Math.min(20, Math.max(10, Math.floor(horizonDays / 2)));
    for (let i = histLen; i >= 1; i--) {
      labels.push(`-${i}d`);
      const wave = 1 + 0.1 * Math.sin((i + seed) * 0.9);
      actual.push(Math.round(base * wave));
      forecast.push(null);
      upper.push(null);
      lower.push(null);
    }

    for (let d = 1; d <= horizonDays; d++) {
      labels.push(`+${d}d`);
      actual.push(null);
      const promoSpike = (d >= 10 && d <= 13) ? (1 + promoUpliftPct / 100 + 0.12) : (1 + promoUpliftPct / 100 * 0.5);
      const wave = 1 + 0.1 * Math.sin((d + seed) * 0.85) + (trend * d) / 180;
      const val = Math.max(1, Math.round(base * mult * promoSpike * wave));
      const band = Math.max(2, Math.round(val * (0.12 + 0.008 * Math.sqrt(d))));
      forecast.push(val);
      upper.push(val + band);
      lower.push(Math.max(0, val - band));
    }

    const metricsByModel = {
      "Ensemble AI": { wmape: 5.8, mae: 1.9, rmse: 2.6, r2: 0.942 },
      "Gradient Boosting": { wmape: 6.4, mae: 2.2, rmse: 2.9, r2: 0.928 },
      "Random Forest": { wmape: 7.1, mae: 2.4, rmse: 3.2, r2: 0.916 },
      "Seasonal ARIMA": { wmape: 8.5, mae: 2.9, rmse: 3.9, r2: 0.884 },
    };

    return {
      labels,
      actual,
      forecast,
      upper,
      lower,
      metrics: metricsByModel[modelName] || metricsByModel["Ensemble AI"],
    };
  }

  return {
    computeDashboardMetrics,
    computeZoneUtilization,
    runMultiConstraintPlan,
    generateProductForecast,
  };
})();
