/* Pages 1-6: Dashboard, Demand Forecasting, Inventory, Products, Sales Analytics, Seasonal Analysis */
window.PagesCore = (() => {
  const { esc, fmtMoney, fmtNum, getStatus, getStatusBadge, getSupplierName, MONTHS } = SmartStore;
  const icon = Icons.get;

  let salesRange = "12m";
  let forecastFilter = { productId: "ALL", horizon: 30, model: "Ensemble AI", promoUplift: 0 };
  let invFilter = { q: "", category: "", status: "", zone: "", sort: "status" };
  let prodFilter = { q: "", category: "" };
  let seasonFilter = { category: "ALL" };

  /* ================= 1. DASHBOARD ================= */
  function renderDashboard(root) {
    const state = SmartStore.getState();
    const m = Optimizer.computeDashboardMetrics(state);
    const plan = Optimizer.runMultiConstraintPlan(state);
    const alerts = state.products
      .filter((p) => {
        const st = getStatus(p);
        return st === "Out of Stock" || st === "Low Stock";
      })
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 6);

    const topSellers = [...state.products].sort((a, b) => b.sold30d - a.sold30d).slice(0, 6);
    const recs = plan.items.filter((c) => c.recommendedQty > 0 && !c.rejected).slice(0, 5);
    const acts = state.activities.slice(0, 6);

    root.innerHTML = `
      <div class="hero-banner">
        <div>
          <h2>Welcome back, ${esc(state.settings.userName)}</h2>
          <p>SmartStock AI monitors ${m.totalProducts} active SKUs across ${state.zones.length} warehouse zones. Multi-constraint solver recommends ordering ${fmtNum(plan.summary.totalRecommendedUnits)} units to protect ${fmtMoney(plan.summary.protectedProfit, true)} in margin.</p>
        </div>
        <div class="hero-actions">
          <button class="btn btn-white" data-nav="forecasting">${icon("trending", 15)} Demand Forecast</button>
          <button class="btn btn-glass" data-nav="replenishment">${icon("refresh", 15)} Smart Replenishment</button>
        </div>
      </div>

      <section class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Total Products</span><span class="kpi-icon blue">${icon("package")}</span></div>
          <div class="kpi-value">${fmtNum(m.totalProducts)}</div>
          <div class="kpi-foot"><span>Active catalog SKUs</span><span class="trend info">5 categories</span></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Total Inventory Value</span><span class="kpi-icon purple">${icon("wallet")}</span></div>
          <div class="kpi-value">${fmtMoney(m.totalValue, true)}</div>
          <div class="kpi-foot"><span>At unit cost basis</span><span class="trend up">+6.4% MoM</span></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Available Stock</span><span class="kpi-icon emerald">${icon("boxes")}</span></div>
          <div class="kpi-value">${fmtNum(m.totalStockUnits)}</div>
          <div class="kpi-foot"><span>Units on hand now</span><span class="trend info">${state.zones.length} zones</span></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Low Stock Products</span><span class="kpi-icon amber">${icon("alert")}</span></div>
          <div class="kpi-value">${fmtNum(m.lowStockCount)}</div>
          <div class="kpi-foot"><span>Below reorder point</span><span class="trend warn">Needs PO</span></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Out of Stock Products</span><span class="kpi-icon rose">${icon("xCircle")}</span></div>
          <div class="kpi-value">${fmtNum(m.outOfStockCount)}</div>
          <div class="kpi-foot"><span>Zero available units</span><span class="trend ${m.outOfStockCount > 0 ? "down" : "up"}">${m.outOfStockCount > 0 ? "Critical" : "Clear"}</span></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Predicted Demand (30d)</span><span class="kpi-icon blue">${icon("trending")}</span></div>
          <div class="kpi-value">${fmtNum(m.predictedDemand30)}</div>
          <div class="kpi-foot"><span>AI Ensemble projection</span><span class="trend up">+11.8% vs avg</span></div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Inventory Health</span><span class="kpi-icon emerald">${icon("heart")}</span></div>
          <div class="health-row">
            <div class="health-ring" style="--pct:${m.healthScore}; background: conic-gradient(${m.healthScore >= 75 ? '#059669' : m.healthScore >= 55 ? '#d97706' : '#e11d48'} ${m.healthScore}%, #e2e8f0 0);">
              <div class="health-ring-inner"><strong>${m.healthScore}</strong><span>/100</span></div>
            </div>
            <div style="font-size:12px; color:#64748b; line-height:1.5;">
              <div><strong style="color:#0f172a;">${m.healthScore >= 75 ? "Healthy" : m.healthScore >= 55 ? "Moderate" : "At Risk"}</strong></div>
              <div>Fill Rate: <strong>${plan.summary.avgFillRate}%</strong></div>
              <div>Budget Used: <strong>${plan.summary.budgetUtilPct.toFixed(0)}%</strong></div>
            </div>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">AI Forecast Accuracy</span><span class="kpi-icon purple">${icon("sparkles")}</span></div>
          <div class="kpi-value">94.2%</div>
          <div class="kpi-foot"><span>WMAPE: 5.8% · R² 0.94</span><span class="trend up">Optimal</span></div>
        </div>
      </section>

      <section class="grid-8-4 mb-20">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon("trending")} Sales Overview &amp; AI Forecast</h3>
              <p class="card-sub">Actual revenue vs SmartStock AI predicted trend</p>
            </div>
            <div class="seg-tabs" id="salesRangeTabs">
              <button class="seg-tab ${salesRange === "7d" ? "active" : ""}" data-range="7d">7D</button>
              <button class="seg-tab ${salesRange === "30d" ? "active" : ""}" data-range="30d">30D</button>
              <button class="seg-tab ${salesRange === "12m" ? "active" : ""}" data-range="12m">12M</button>
            </div>
          </div>
          <div class="chart-box"><canvas id="dashSalesChart"></canvas></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon("boxes")} Inventory Distribution</h3>
              <p class="card-sub">Stock value share by category</p>
            </div>
          </div>
          <div class="chart-box"><canvas id="dashDistChart"></canvas></div>
        </div>
      </section>

      <section class="grid-7-5 mb-20">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon("barChart")} Top-Selling Products</h3>
              <p class="card-sub">Highest 30-day sales velocity SKUs</p>
            </div>
            <button class="btn btn-sm btn-soft-blue" data-nav="sales">View Analytics</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Product</th><th class="num">Sold (30d)</th><th class="num">Revenue</th><th class="num">Stock</th><th>Status</th></tr>
              </thead>
              <tbody>
                ${topSellers.map((p) => `
                  <tr style="cursor:pointer" data-edit-sku="${esc(p.id)}">
                    <td><div class="product-cell"><strong>${esc(p.name)}</strong><span>${esc(p.id)} · ${esc(p.category)}</span></div></td>
                    <td class="num fw-600">${fmtNum(p.sold30d)}</td>
                    <td class="num">${fmtMoney(p.sold30d * p.price, true)}</td>
                    <td class="num">${fmtNum(p.stock)}</td>
                    <td>${getStatusBadge(getStatus(p))}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title" style="color:#e11d48">${icon("alert")} Low-Stock Alerts</h3>
              <p class="card-sub">SKUs below reorder point or stocked out</p>
            </div>
            <button class="btn btn-sm btn-danger" data-nav="inventory">Manage</button>
          </div>
          <div class="stack-list">
            ${alerts.length === 0 ? `<p class="text-muted">All products are comfortably stocked.</p>` : alerts.map((p) => {
              const isOut = p.stock <= 0;
              return `
                <div class="alert-row ${isOut ? "critical" : "warning"}">
                  <div class="alert-meta">
                    <strong>${esc(p.name)}</strong>
                    <span>${esc(p.id)} · Stock: <b>${p.stock}</b> / ROP: ${p.reorderPoint} · Lead: ${p.leadTime}d</span>
                  </div>
                  <button class="btn btn-xs ${isOut ? "btn-danger" : "btn-soft-blue"}" data-quick-restock="${esc(p.id)}">Restock</button>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      </section>

      <section class="grid-7-5">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title" style="color:#7c3aed">${icon("sparkles")} Upcoming Replenishment Recommendations</h3>
              <p class="card-sub">AI multi-constraint optimized PO suggestions</p>
            </div>
            <button class="btn btn-sm btn-soft-purple" data-nav="replenishment">All Recommendations</button>
          </div>
          <div class="stack-list">
            ${recs.length === 0 ? `<p class="text-muted">No pending replenishment orders right now.</p>` : recs.map((r) => `
              <div class="alert-row info">
                <div class="alert-meta">
                  <strong>${esc(r.product.name)} · Order +${fmtNum(r.recommendedQty)} units</strong>
                  <span>${fmtMoney(r.orderCost)} · ${esc(r.reason)} · Lead ${r.product.leadTime}d</span>
                </div>
                ${r.approved
                  ? `<span class="badge badge-green">${icon("check", 12)} Approved</span>`
                  : `<button class="btn btn-xs btn-success" data-approve-po="${esc(r.product.id)}">Approve PO</button>`
                }
              </div>
            `).join("")}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon("activity")} Recent Activities</h3>
              <p class="card-sub">Live system &amp; planner audit trail</p>
            </div>
          </div>
          <div class="stack-list">
            ${acts.map((a) => {
              const colorMap = {
                alert: ["rose-light", "#e11d48", "alert"],
                ai: ["purple-light", "#7c3aed", "sparkles"],
                po: ["emerald-light", "#059669", "truck"],
                promo: ["blue-light", "#2563eb", "tag"],
                storage: ["amber-light", "#d97706", "warehouse"],
              };
              const [bg, col, ic] = colorMap[a.type] || ["blue-light", "#2563eb", "activity"];
              return `
                <div class="activity-item">
                  <div class="activity-dot" style="background:var(--${bg}); color:${col};">${icon(ic, 14)}</div>
                  <div>
                    <div class="activity-text">${esc(a.title)}</div>
                    <div class="activity-time">${esc(a.time)}</div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      </section>
    `;

    // Bind timeframe toggle
    root.querySelectorAll("#salesRangeTabs .seg-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        salesRange = btn.dataset.range;
        renderDashboard(root);
      });
    });

    // Quick approve PO
    root.querySelectorAll("[data-approve-po]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.approvePo;
        const match = plan.items.find((x) => x.product.id === pid);
        if (!match) return;
        match.product.onOrder += match.recommendedQty;
        state.approvedOrders[pid] = true;
        delete state.rejectedOrders[pid];
        SmartStore.addActivity("po", `Approved PO for ${match.product.name} (+${match.recommendedQty} units, ${fmtMoney(match.orderCost)})`);
        SmartStore.save();
        App.toast(`PO approved for ${match.product.name}!`, "success");
        App.refreshBadges();
        renderDashboard(root);
      });
    });

    // Quick restock jump
    root.querySelectorAll("[data-quick-restock]").forEach((btn) => {
      btn.addEventListener("click", () => {
        App.navigate("replenishment");
        App.toast("Opened Smart Replenishment queue.");
      });
    });

    root.querySelectorAll("[data-edit-sku]").forEach((tr) => {
      tr.addEventListener("click", () => App.openProductModal(tr.dataset.editSku));
    });

    // Render Chart.js visualizations
    const ss = state.salesSeries;
    const labels = salesRange === "7d" ? ss.days7Labels : salesRange === "30d" ? ss.days30Labels : ss.monthlyLabels;
    const actual = salesRange === "7d" ? ss.days7Actual : salesRange === "30d" ? ss.days30Actual : ss.monthlyActual;
    const pred = salesRange === "7d" ? ss.days7Forecast : salesRange === "30d" ? ss.days30Forecast : ss.monthlyForecast;

    Charts.render("dashSalesChart", {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Actual Sales",
            data: actual,
            borderColor: Charts.PALETTE.blue,
            backgroundColor: Charts.PALETTE.blueSoft,
            fill: true,
            tension: 0.36,
            borderWidth: 2.5,
            pointRadius: 3,
          },
          {
            label: "AI Predicted",
            data: pred,
            borderColor: Charts.PALETTE.purple,
            borderDash: [5, 5],
            tension: 0.36,
            borderWidth: 2.2,
            pointRadius: 2.5,
          },
        ],
      },
      options: {
        plugins: { legend: { position: "top" } },
      },
    });

    const catVals = {};
    state.products.forEach((p) => {
      catVals[p.category] = (catVals[p.category] || 0) + p.stock * p.unitCost;
    });
    Charts.render("dashDistChart", {
      type: "doughnut",
      data: {
        labels: Object.keys(catVals),
        datasets: [{
          data: Object.values(catVals),
          backgroundColor: ["#2563eb", "#7c3aed", "#059669", "#d97706", "#e11d48"],
          borderWidth: 2,
          borderColor: "#fff",
        }],
      },
      options: {
        cutout: "66%",
        plugins: { legend: { position: "bottom" } },
      },
    });
  }

  /* ================= 2. DEMAND FORECASTING ================= */
  function renderForecasting(root) {
    const state = SmartStore.getState();
    const selProd = forecastFilter.productId === "ALL" ? null : state.products.find((p) => p.id === forecastFilter.productId);
    const fc = Optimizer.generateProductForecast(selProd, forecastFilter.horizon, forecastFilter.promoUplift, forecastFilter.model);
    const totalPred = fc.forecast.filter((v) => v != null).reduce((s, v) => s + v, 0);

    root.innerHTML = `
      <div class="card mb-20">
        <div class="toolbar mb-0">
          <div class="toolbar-group">
            <select id="fcProduct" class="select">
              <option value="ALL">All Portfolio (Aggregate)</option>
              ${state.products.map((p) => `<option value="${esc(p.id)}" ${forecastFilter.productId === p.id ? "selected" : ""}>${esc(p.name)} (${esc(p.id)})</option>`).join("")}
            </select>
            <select id="fcModel" class="select">
              ${["Ensemble AI", "Gradient Boosting", "Random Forest", "Seasonal ARIMA"].map((m) => `<option value="${m}" ${forecastFilter.model === m ? "selected" : ""}>${m}</option>`).join("")}
            </select>
            <select id="fcHorizon" class="select">
              ${[7, 14, 30, 60].map((d) => `<option value="${d}" ${forecastFilter.horizon === d ? "selected" : ""}>${d}-Day Horizon</option>`).join("")}
            </select>
          </div>
          <div class="toolbar-group" style="min-width:240px;">
            <label style="font-size:12px; font-weight:600; color:#475569; white-space:nowrap;">Promo Uplift: <span class="text-purple">${forecastFilter.promoUplift >= 0 ? "+" : ""}${forecastFilter.promoUplift}%</span></label>
            <input type="range" id="fcPromo" min="-20" max="50" step="5" value="${forecastFilter.promoUplift}" />
          </div>
        </div>
      </div>

      <section class="kpi-grid mb-20">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Predicted Demand (${forecastFilter.horizon}d)</span><span class="kpi-icon blue">${icon("trending")}</span></div>
          <div class="kpi-value">${fmtNum(totalPred)}</div>
          <div class="kpi-foot"><span>${esc(forecastFilter.model)}</span><span class="trend info">units</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">WMAPE Error</span><span class="kpi-icon emerald">${icon("checkCircle")}</span></div>
          <div class="kpi-value">${fc.metrics.wmape}%</div>
          <div class="kpi-foot"><span>Lower is better</span><span class="trend up">${(100 - fc.metrics.wmape).toFixed(1)}% acc.</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">MAE / RMSE</span><span class="kpi-icon purple">${icon("activity")}</span></div>
          <div class="kpi-value">${fc.metrics.mae} / ${fc.metrics.rmse}</div>
          <div class="kpi-foot"><span>Units per day</span><span class="trend info">28d holdout</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">R² Confidence</span><span class="kpi-icon blue">${icon("sparkles")}</span></div>
          <div class="kpi-value">${fc.metrics.r2.toFixed(3)}</div>
          <div class="kpi-foot"><span>P10–P90 band enabled</span><span class="trend up">High fit</span></div>
        </div>
      </section>

      <div class="card mb-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">${icon("trending")} ${selProd ? esc(selProd.name) : "Portfolio"} Forecast with P10–P90 Uncertainty Band</h3>
            <p class="card-sub">Historical actuals merged into forward ML projection (days +10 to +13 highlight promo campaign impact).</p>
          </div>
        </div>
        <div class="chart-box lg"><canvas id="forecastMainChart"></canvas></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${icon("package")} SKU-Level ${forecastFilter.horizon}-Day Forecast Breakdown</h3>
            <p class="card-sub">Click any row to isolate its curve above</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>SKU / Product</th><th>Category</th><th class="num">Daily Avg</th><th class="num">Trend</th><th class="num">Forecast (${forecastFilter.horizon}d)</th><th class="num">Stock</th><th class="num">Gap</th></tr>
            </thead>
            <tbody>
              ${state.products.map((p) => {
                const mult = (1 + (p.trendPct / 100) * 0.4) * (1 + forecastFilter.promoUplift / 100);
                const fTotal = Math.round(p.avgDaily * mult * forecastFilter.horizon);
                const gap = fTotal - (p.stock + p.onOrder);
                return `
                  <tr style="cursor:pointer" data-fc-sku="${esc(p.id)}">
                    <td><div class="product-cell"><strong>${esc(p.name)}</strong><span>${esc(p.id)}</span></div></td>
                    <td>${esc(p.category)}</td>
                    <td class="num">${p.avgDaily.toFixed(1)}</td>
                    <td class="num ${p.trendPct >= 0 ? "text-emerald" : "text-rose"}">${p.trendPct >= 0 ? "+" : ""}${p.trendPct}%</td>
                    <td class="num fw-700">${fmtNum(fTotal)}</td>
                    <td class="num">${fmtNum(p.stock)}</td>
                    <td class="num fw-600 ${gap > 0 ? "text-rose" : "text-emerald"}">${gap > 0 ? `+${fmtNum(gap)} need` : `${fmtNum(Math.abs(gap))} surplus`}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("fcProduct").addEventListener("change", (e) => { forecastFilter.productId = e.target.value; renderForecasting(root); });
    document.getElementById("fcModel").addEventListener("change", (e) => { forecastFilter.model = e.target.value; renderForecasting(root); });
    document.getElementById("fcHorizon").addEventListener("change", (e) => { forecastFilter.horizon = Number(e.target.value); renderForecasting(root); });
    document.getElementById("fcPromo").addEventListener("change", (e) => { forecastFilter.promoUplift = Number(e.target.value); renderForecasting(root); });
    root.querySelectorAll("[data-fc-sku]").forEach((tr) => tr.addEventListener("click", () => {
      forecastFilter.productId = tr.dataset.fcSku;
      renderForecasting(root);
    }));

    Charts.render("forecastMainChart", {
      type: "line",
      data: {
        labels: fc.labels,
        datasets: [
          { label: "Actual Sales", data: fc.actual, borderColor: "#0f1b33", backgroundColor: "rgba(15,27,51,0.06)", tension: 0.3, borderWidth: 2.2, pointRadius: 2.5 },
          { label: "P90 Upper", data: fc.upper, borderColor: "rgba(124,58,237,0.3)", borderDash: [3, 3], pointRadius: 0, fill: false, tension: 0.35 },
          { label: "P10 Lower", data: fc.lower, borderColor: "rgba(124,58,237,0.3)", backgroundColor: "rgba(124,58,237,0.12)", borderDash: [3, 3], pointRadius: 0, fill: "-1", tension: 0.35 },
          { label: "ML Forecast", data: fc.forecast, borderColor: Charts.PALETTE.blue, borderWidth: 2.6, pointRadius: 2.5, tension: 0.35 },
        ],
      },
      options: { plugins: { legend: { position: "top" } } },
    });
  }

  /* ================= 3. INVENTORY MANAGEMENT ================= */
  function renderInventory(root) {
    const state = SmartStore.getState();
    const cats = [...new Set(state.products.map((p) => p.category))];
    const zones = [...new Set(state.zones.map((z) => z.name))];

    const filtered = state.products
      .filter((p) => {
        const st = getStatus(p);
        const matchQ = !invFilter.q || p.name.toLowerCase().includes(invFilter.q) || p.id.toLowerCase().includes(invFilter.q);
        const matchC = !invFilter.category || p.category === invFilter.category;
        const matchS = !invFilter.status || st === invFilter.status;
        const matchZ = !invFilter.zone || p.zone === invFilter.zone;
        return matchQ && matchC && matchS && matchZ;
      })
      .sort((a, b) => {
        if (invFilter.sort === "stock_asc") return a.stock - b.stock;
        if (invFilter.sort === "value_desc") return b.stock * b.unitCost - a.stock * a.unitCost;
        const rank = { "Out of Stock": 0, "Low Stock": 1, "Overstock": 2, "In Stock": 3 };
        return (rank[getStatus(a)] ?? 4) - (rank[getStatus(b)] ?? 4);
      });

    root.innerHTML = `
      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="invSearch" class="input" placeholder="Search SKU or name…" value="${esc(invFilter.q)}" />
            <select id="invCat" class="select">
              <option value="">All Categories</option>
              ${cats.map((c) => `<option value="${esc(c)}" ${invFilter.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
            <select id="invStatus" class="select">
              <option value="">All Statuses</option>
              ${["In Stock", "Low Stock", "Out of Stock", "Overstock"].map((s) => `<option value="${s}" ${invFilter.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
            <select id="invZone" class="select">
              <option value="">All Zones</option>
              ${zones.map((z) => `<option value="${esc(z)}" ${invFilter.zone === z ? "selected" : ""}>${esc(z)}</option>`).join("")}
            </select>
          </div>
          <div class="toolbar-group">
            <select id="invSort" class="select">
              <option value="status" ${invFilter.sort === "status" ? "selected" : ""}>Sort: Urgency</option>
              <option value="stock_asc" ${invFilter.sort === "stock_asc" ? "selected" : ""}>Sort: Lowest Stock</option>
              <option value="value_desc" ${invFilter.sort === "value_desc" ? "selected" : ""}>Sort: Highest Value</option>
            </select>
            <button class="btn btn-soft-blue" id="invExportBtn">${icon("download")} Export CSV</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>SKU / Product</th><th>Warehouse Zone</th><th class="num">On Hand</th><th class="num">On Order</th><th class="num">ROP</th><th class="num">Days Supply</th><th class="num">Stock Value</th><th>Status</th><th>Quick Adjust</th></tr>
            </thead>
            <tbody>
              ${filtered.map((p) => {
                const dos = p.avgDaily > 0 ? (p.stock / p.avgDaily).toFixed(0) : "—";
                return `
                  <tr>
                    <td><div class="product-cell"><strong>${esc(p.name)}</strong><span>${esc(p.id)} · ${esc(p.category)}</span></div></td>
                    <td>${esc(p.zone)}</td>
                    <td class="num fw-700">${fmtNum(p.stock)}</td>
                    <td class="num text-muted">${fmtNum(p.onOrder)}</td>
                    <td class="num">${fmtNum(p.reorderPoint)}</td>
                    <td class="num">${dos}d</td>
                    <td class="num">${fmtMoney(p.stock * p.unitCost)}</td>
                    <td>${getStatusBadge(getStatus(p))}</td>
                    <td>
                      <div class="toolbar-group">
                        <button class="btn btn-xs" data-adj-delta="-5" data-id="${esc(p.id)}">−5</button>
                        <button class="btn btn-xs btn-soft-blue" data-adj-delta="20" data-id="${esc(p.id)}">+20</button>
                        <button class="btn btn-xs btn-soft-purple" data-adj-custom="${esc(p.id)}">Set</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("invSearch").addEventListener("input", (e) => {
      invFilter.q = e.target.value.trim().toLowerCase();
      const pos = e.target.selectionStart;
      renderInventory(root);
      const next = document.getElementById("invSearch");
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    document.getElementById("invCat").addEventListener("change", (e) => { invFilter.category = e.target.value; renderInventory(root); });
    document.getElementById("invStatus").addEventListener("change", (e) => { invFilter.status = e.target.value; renderInventory(root); });
    document.getElementById("invZone").addEventListener("change", (e) => { invFilter.zone = e.target.value; renderInventory(root); });
    document.getElementById("invSort").addEventListener("change", (e) => { invFilter.sort = e.target.value; renderInventory(root); });
    document.getElementById("invExportBtn").addEventListener("click", () => {
      SmartStore.downloadCSV("smartstock_inventory.csv",
        ["SKU", "Name", "Category", "Zone", "Stock", "OnOrder", "ROP", "UnitCost", "Status"],
        filtered.map((p) => [p.id, p.name, p.category, p.zone, p.stock, p.onOrder, p.reorderPoint, p.unitCost, getStatus(p)])
      );
      App.toast("Inventory CSV downloaded.", "success");
    });

    root.querySelectorAll("[data-adj-delta]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = state.products.find((x) => x.id === btn.dataset.id);
        if (!p) return;
        const delta = Number(btn.dataset.adjDelta);
        p.stock = Math.max(0, p.stock + delta);
        SmartStore.addActivity("po", `Adjusted stock for ${p.name} by ${delta >= 0 ? "+" : ""}${delta} (now ${p.stock})`);
        SmartStore.save();
        App.refreshBadges();
        App.toast(`${p.name}: stock updated to ${p.stock}`, "success");
        renderInventory(root);
      });
    });

    root.querySelectorAll("[data-adj-custom]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = state.products.find((x) => x.id === btn.dataset.adjCustom);
        if (!p) return;
        App.openModal(
          `Set Stock — ${p.name}`,
          `<div class="form-field"><label>New On-Hand Quantity (${esc(p.id)})</label><input id="modalStockQty" class="input" type="number" min="0" value="${p.stock}" /></div>`,
          `<button class="btn" onclick="App.closeModal()">Cancel</button><button class="btn btn-primary" id="saveStockBtn">Update Stock</button>`
        );
        document.getElementById("saveStockBtn").addEventListener("click", () => {
          p.stock = Math.max(0, Number(document.getElementById("modalStockQty").value) || 0);
          SmartStore.addActivity("po", `Set exact stock count for ${p.name} to ${p.stock} units`);
          SmartStore.save();
          App.closeModal();
          App.refreshBadges();
          App.toast("Stock count updated!", "success");
          renderInventory(root);
        });
      });
    });
  }

  /* ================= 4. PRODUCT MANAGEMENT ================= */
  function renderProducts(root) {
    const state = SmartStore.getState();
    const cats = [...new Set(state.products.map((p) => p.category))];
    const rows = state.products.filter((p) => {
      const mQ = !prodFilter.q || p.name.toLowerCase().includes(prodFilter.q) || p.id.toLowerCase().includes(prodFilter.q);
      const mC = !prodFilter.category || p.category === prodFilter.category;
      return mQ && mC;
    });

    root.innerHTML = `
      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input id="prodSearch" class="input" placeholder="Search products…" value="${esc(prodFilter.q)}" />
            <select id="prodCat" class="select">
              <option value="">All Categories</option>
              ${cats.map((c) => `<option value="${esc(c)}" ${prodFilter.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-primary" id="addProdBtn">${icon("plus")} Add Product</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>SKU / Product</th><th>Category</th><th>Supplier</th><th class="num">Cost</th><th class="num">Price</th><th class="num">Margin</th><th class="num">MOQ / Lead</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${rows.map((p) => {
                const marginPct = p.price > 0 ? (((p.price - p.unitCost) / p.price) * 100).toFixed(0) : 0;
                return `
                  <tr>
                    <td><div class="product-cell"><strong>${esc(p.name)}</strong><span>${esc(p.id)} · ${esc(p.zone)}</span></div></td>
                    <td><span class="badge badge-blue">${esc(p.category)}</span></td>
                    <td>${esc(getSupplierName(p.supplierId))}</td>
                    <td class="num">${fmtMoney(p.unitCost)}</td>
                    <td class="num fw-600">${fmtMoney(p.price)}</td>
                    <td class="num text-emerald fw-600">${marginPct}%</td>
                    <td class="num">${p.moq}u / ${p.leadTime}d</td>
                    <td>${getStatusBadge(getStatus(p))}</td>
                    <td>
                      <div class="toolbar-group">
                        <button class="btn btn-xs btn-soft-blue" data-edit="${esc(p.id)}">${icon("edit", 13)} Edit</button>
                        <button class="btn btn-xs btn-danger" data-del="${esc(p.id)}">${icon("trash", 13)}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("prodSearch").addEventListener("input", (e) => {
      prodFilter.q = e.target.value.trim().toLowerCase();
      const pos = e.target.selectionStart;
      renderProducts(root);
      const next = document.getElementById("prodSearch");
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    document.getElementById("prodCat").addEventListener("change", (e) => { prodFilter.category = e.target.value; renderProducts(root); });
    document.getElementById("addProdBtn").addEventListener("click", () => App.openProductModal(null));
    root.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => App.openProductModal(b.dataset.edit)));
    root.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
      const pid = b.dataset.del;
      const p = state.products.find((x) => x.id === pid);
      if (!p) return;
      state.products = state.products.filter((x) => x.id !== pid);
      SmartStore.addActivity("alert", `Removed product ${p.name} (${pid}) from catalog`);
      SmartStore.save();
      App.refreshBadges();
      App.toast(`Deleted ${p.name}`, "warn");
      renderProducts(root);
    }));
  }

  /* ================= 5. SALES ANALYTICS ================= */
  function renderSales(root) {
    const state = SmartStore.getState();
    const totalRev = state.products.reduce((s, p) => s + p.sold30d * p.price, 0);
    const totalProfit = state.products.reduce((s, p) => s + p.sold30d * (p.price - p.unitCost), 0);
    const totalUnits = state.products.reduce((s, p) => s + p.sold30d, 0);
    const marginPct = totalRev > 0 ? (totalProfit / totalRev) * 100 : 0;

    const catRev = {};
    const catProf = {};
    state.products.forEach((p) => {
      catRev[p.category] = (catRev[p.category] || 0) + p.sold30d * p.price;
      catProf[p.category] = (catProf[p.category] || 0) + p.sold30d * (p.price - p.unitCost);
    });

    const sorted = [...state.products].sort((a, b) => b.sold30d * b.price - a.sold30d * a.price);
    let cum = 0;
    const abcCounts = { A: 0, B: 0, C: 0 };
    const enriched = sorted.map((p) => {
      const rev = p.sold30d * p.price;
      cum += rev / Math.max(1, totalRev);
      const cls = cum <= 0.7 ? "A" : cum <= 0.9 ? "B" : "C";
      abcCounts[cls]++;
      return { ...p, rev, profit: p.sold30d * (p.price - p.unitCost), abc: cls };
    });

    root.innerHTML = `
      <section class="kpi-grid mb-20">
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">30-Day Revenue</span><span class="kpi-icon blue">${icon("wallet")}</span></div><div class="kpi-value">${fmtMoney(totalRev, true)}</div><div class="kpi-foot"><span>Across all channels</span><span class="trend up">+12.4%</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Gross Profit</span><span class="kpi-icon emerald">${icon("trending")}</span></div><div class="kpi-value">${fmtMoney(totalProfit, true)}</div><div class="kpi-foot"><span>Avg margin ${marginPct.toFixed(1)}%</span><span class="trend up">Healthy</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Units Sold (30d)</span><span class="kpi-icon purple">${icon("package")}</span></div><div class="kpi-value">${fmtNum(totalUnits)}</div><div class="kpi-foot"><span>Avg ${Math.round(totalUnits / 30)}/day</span><span class="trend info">Steady</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Class A SKUs</span><span class="kpi-icon amber">${icon("sparkles")}</span></div><div class="kpi-value">${abcCounts.A} SKUs</div><div class="kpi-foot"><span>Drive ~70% revenue</span><span class="trend warn">Priority</span></div></div>
      </section>

      <section class="grid-7-5 mb-20">
        <div class="card">
          <div class="card-header"><div><h3 class="card-title">${icon("barChart")} Category Revenue vs Gross Profit</h3><p class="card-sub">30-day performance comparison</p></div></div>
          <div class="chart-box"><canvas id="salesCatChart"></canvas></div>
        </div>
        <div class="card">
          <div class="card-header"><div><h3 class="card-title">${icon("boxes")} ABC Revenue Classification</h3><p class="card-sub">SKU count by Pareto revenue tier</p></div></div>
          <div class="chart-box"><canvas id="salesAbcChart"></canvas></div>
        </div>
      </section>

      <div class="card">
        <div class="card-header"><div><h3 class="card-title">${icon("fileText")} SKU Sales &amp; Margin Leaderboard</h3></div></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Product</th><th>ABC</th><th class="num">Units Sold</th><th class="num">Revenue</th><th class="num">Gross Profit</th><th class="num">Margin %</th><th class="num">Growth</th></tr></thead>
            <tbody>
              ${enriched.map((p) => `
                <tr>
                  <td><div class="product-cell"><strong>${esc(p.name)}</strong><span>${esc(p.id)} · ${esc(p.category)}</span></div></td>
                  <td><span class="badge ${p.abc === "A" ? "badge-blue" : p.abc === "B" ? "badge-purple" : "badge-slate"}">Class ${p.abc}</span></td>
                  <td class="num">${fmtNum(p.sold30d)}</td>
                  <td class="num fw-600">${fmtMoney(p.rev)}</td>
                  <td class="num text-emerald fw-600">${fmtMoney(p.profit)}</td>
                  <td class="num">${((p.profit / Math.max(1, p.rev)) * 100).toFixed(1)}%</td>
                  <td class="num ${p.trendPct >= 0 ? "text-emerald" : "text-rose"}">${p.trendPct >= 0 ? "+" : ""}${p.trendPct}%</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    Charts.render("salesCatChart", {
      type: "bar",
      data: {
        labels: Object.keys(catRev),
        datasets: [
          { label: "Revenue", data: Object.values(catRev), backgroundColor: Charts.PALETTE.blue, borderRadius: 6 },
          { label: "Gross Profit", data: Object.values(catProf), backgroundColor: Charts.PALETTE.purple, borderRadius: 6 },
        ],
      },
    });
    Charts.render("salesAbcChart", {
      type: "doughnut",
      data: {
        labels: ["Class A (Top 70% Rev)", "Class B (Next 20%)", "Class C (Bottom 10%)"],
        datasets: [{ data: [abcCounts.A, abcCounts.B, abcCounts.C], backgroundColor: ["#2563eb", "#7c3aed", "#94a3b8"], borderColor: "#fff", borderWidth: 2 }],
      },
      options: { cutout: "62%", plugins: { legend: { position: "bottom" } } },
    });
  }

  /* ================= 6. SEASONAL ANALYSIS ================= */
  function renderSeasonality(root) {
    const state = SmartStore.getState();
    const cats = [...new Set(state.products.map((p) => p.category))];
    const subset = seasonFilter.category === "ALL" ? state.products : state.products.filter((p) => p.category === seasonFilter.category);

    const avgCurve = MONTHS.map((_, i) => {
      const avg = subset.reduce((s, p) => s + (p.seasonalIndex[i] || 1), 0) / Math.max(1, subset.length);
      return Number(avg.toFixed(2));
    });

    const peakIdx = avgCurve.indexOf(Math.max(...avgCurve));
    const lowIdx = avgCurve.indexOf(Math.min(...avgCurve));

    root.innerHTML = `
      <div class="card mb-20">
        <div class="toolbar mb-0">
          <div>
            <h3 class="card-title">${icon("calendar")} 12-Month Seasonal Demand Intelligence</h3>
            <p class="card-sub">Index &gt; 1.15 signals High Demand peak; &lt; 0.85 signals Low Demand off-season.</p>
          </div>
          <select id="seasonCat" class="select">
            <option value="ALL">All Categories</option>
            ${cats.map((c) => `<option value="${esc(c)}" ${seasonFilter.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
        </div>
      </div>

      <section class="kpi-grid kpi-grid-3 mb-20">
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Peak Demand Month</span><span class="kpi-icon amber">${icon("trending")}</span></div><div class="kpi-value">${MONTHS[peakIdx]} (${avgCurve[peakIdx].toFixed(2)}×)</div><div class="kpi-foot"><span>Pre-build safety stock 3 wks ahead</span><span class="trend warn">High</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Off-Peak Month</span><span class="kpi-icon blue">${icon("clock")}</span></div><div class="kpi-value">${MONTHS[lowIdx]} (${avgCurve[lowIdx].toFixed(2)}×)</div><div class="kpi-foot"><span>Ideal for promos &amp; clearance</span><span class="trend info">Low</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Seasonality Swing</span><span class="kpi-icon purple">${icon("activity")}</span></div><div class="kpi-value">${Math.round(((avgCurve[peakIdx] - avgCurve[lowIdx]) / avgCurve[lowIdx]) * 100)}%</div><div class="kpi-foot"><span>Peak-to-trough spread</span><span class="trend info">${subset.length} SKUs</span></div></div>
      </section>

      <div class="card mb-20">
        <div class="card-header"><h3 class="card-title">Seasonal Index Curve (1.00 = Annual Average)</h3></div>
        <div class="chart-box"><canvas id="seasonChart"></canvas></div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Monthly Seasonality Matrix</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Month</th><th class="num">Seasonal Index</th><th>Classification</th><th>Recommended Action</th></tr></thead>
            <tbody>
              ${MONTHS.map((mName, i) => {
                const idx = avgCurve[i];
                const cls = idx > 1.15 ? ["High Demand", "badge-amber", "Increase safety stock & lock supplier capacity"]
                          : idx < 0.85 ? ["Low Demand", "badge-blue", "Reduce PO size & run targeted discount campaigns"]
                          : ["Normal Demand", "badge-green", "Maintain standard EOQ & reorder points"];
                return `<tr><td class="fw-600">${mName}</td><td class="num fw-700">${idx.toFixed(2)}×</td><td><span class="badge ${cls[1]}">${cls[0]}</span></td><td class="text-secondary">${cls[2]}</td></tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("seasonCat").addEventListener("change", (e) => { seasonFilter.category = e.target.value; renderSeasonality(root); });

    Charts.render("seasonChart", {
      type: "line",
      data: {
        labels: MONTHS,
        datasets: [
          { label: "Seasonal Index", data: avgCurve, borderColor: Charts.PALETTE.purple, backgroundColor: Charts.PALETTE.purpleSoft, fill: true, tension: 0.38, borderWidth: 2.6, pointRadius: 4 },
          { label: "Annual Baseline (1.00)", data: MONTHS.map(() => 1.0), borderColor: "#94a3b8", borderDash: [5, 5], pointRadius: 0, borderWidth: 1.5 },
        ],
      },
    });
  }

  return {
    renderDashboard,
    renderForecasting,
    renderInventory,
    renderProducts,
    renderSales,
    renderSeasonality,
  };
})();
