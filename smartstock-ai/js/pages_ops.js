/* Pages 7-13: Promotions, Suppliers, Replenishment, Budget, Storage, Reports, Settings */
window.PagesOps = (() => {
  const { esc, fmtMoney, fmtNum, getStatus, getStatusBadge } = SmartStore;
  const icon = Icons.get;

  let repFilter = "all";
  let promoSim = { productId: "SKU-1005", discount: 15, days: 7 };
  let reportPreviewKey = "valuation";

  /* ================= 7. PROMOTION IMPACT ================= */
  function renderPromotions(root) {
    const state = SmartStore.getState();
    const totalInc = state.promotions.reduce((s, x) => s + x.incrementalRev, 0);
    const avgLift = state.promotions.reduce((s, x) => s + x.upliftPct, 0) / Math.max(1, state.promotions.length);
    const avgRoi = state.promotions.reduce((s, x) => s + x.roi, 0) / Math.max(1, state.promotions.length);
    const simProd = state.products.find((p) => p.id === promoSim.productId) || state.products[0];
    const estLiftPct = Math.round(promoSim.discount * 2.15);
    const baseUnits = simProd.avgDaily * promoSim.days;
    const extraUnits = Math.round(baseUnits * (estLiftPct / 100));
    const promoPrice = simProd.price * (1 - promoSim.discount / 100);
    const incMargin = (baseUnits + extraUnits) * (promoPrice - simProd.unitCost) - baseUnits * (simProd.price - simProd.unitCost);
    const stockRisk = simProd.stock < baseUnits + extraUnits;

    root.innerHTML = `
      <section class="kpi-grid mb-20">
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Active Campaigns</span><span class="kpi-icon purple">${icon("tag")}</span></div><div class="kpi-value">${state.promotions.filter((x) => x.status === "Active").length}</div><div class="kpi-foot"><span>${state.promotions.length} total tracked</span><span class="trend info">Live</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Avg Demand Uplift</span><span class="kpi-icon blue">${icon("trending")}</span></div><div class="kpi-value">+${avgLift.toFixed(1)}%</div><div class="kpi-foot"><span>Promo vs baseline</span><span class="trend up">Verified</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Average Campaign ROI</span><span class="kpi-icon emerald">${icon("sparkles")}</span></div><div class="kpi-value">${avgRoi.toFixed(1)}×</div><div class="kpi-foot"><span>Revenue / discount spend</span><span class="trend up">Strong</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Incremental Revenue</span><span class="kpi-icon amber">${icon("wallet")}</span></div><div class="kpi-value">${fmtMoney(totalInc, true)}</div><div class="kpi-foot"><span>Across recorded promos</span><span class="trend up">AI attributed</span></div></div>
      </section>

      <section class="grid-7-5 mb-20">
        <div class="card">
          <div class="card-header"><div><h3 class="card-title">${icon("barChart")} Campaign Spend vs Incremental Revenue</h3></div></div>
          <div class="chart-box"><canvas id="promoChart"></canvas></div>
        </div>

        <div class="card">
          <div class="card-header"><div><h3 class="card-title" style="color:#7c3aed">${icon("sparkles")} Interactive Promotion Simulator</h3><p class="card-sub">Test discount elasticity &amp; stockout impact before launching</p></div></div>
          <div class="form-grid">
            <div class="form-field full">
              <label>Target Product</label>
              <select id="simProd" class="select">
                ${state.products.map((p) => `<option value="${esc(p.id)}" ${promoSim.productId === p.id ? "selected" : ""}>${esc(p.name)} (Stock: ${p.stock})</option>`).join("")}
              </select>
            </div>
            <div class="form-field">
              <label>Discount % <span class="text-purple">${promoSim.discount}%</span></label>
              <input type="range" id="simDisc" min="5" max="40" step="5" value="${promoSim.discount}" />
            </div>
            <div class="form-field">
              <label>Duration <span class="text-blue">${promoSim.days} days</span></label>
              <input type="range" id="simDays" min="3" max="21" step="1" value="${promoSim.days}" />
            </div>
          </div>
          <div class="mt-16" style="background:#f8fafc; border:1px solid #e5e9f2; border-radius:10px; padding:14px; font-size:13px; line-height:1.8;">
            <div>Projected Demand Lift: <strong class="text-purple">+${estLiftPct}% (+${fmtNum(extraUnits)} extra units)</strong></div>
            <div>Incremental Net Margin: <strong class="${incMargin >= 0 ? "text-emerald" : "text-rose"}">${incMargin >= 0 ? "+" : ""}${fmtMoney(incMargin)}</strong></div>
            <div>Stock Coverage: ${stockRisk ? `<span class="badge badge-red">Stockout Risk — need ${fmtNum(Math.ceil(baseUnits + extraUnits - simProd.stock))} more</span>` : `<span class="badge badge-green">Covered (${simProd.stock} on hand)</span>`}</div>
          </div>
        </div>
      </section>

      <div class="card">
        <div class="card-header"><h3 class="card-title">${icon("tag")} Promotion History &amp; Performance</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Campaign</th><th>Category</th><th>Window</th><th class="num">Discount</th><th class="num">Uplift</th><th class="num">Spend</th><th class="num">Incr. Revenue</th><th class="num">ROI</th><th>Status</th></tr></thead>
            <tbody>
              ${state.promotions.map((pr) => `
                <tr>
                  <td class="fw-600">${esc(pr.name)}</td>
                  <td>${esc(pr.category)}</td>
                  <td>${esc(pr.dates)}</td>
                  <td class="num">${pr.discountPct}%</td>
                  <td class="num text-purple fw-600">+${pr.upliftPct}%</td>
                  <td class="num">${fmtMoney(pr.spend)}</td>
                  <td class="num text-emerald fw-600">${fmtMoney(pr.incrementalRev)}</td>
                  <td class="num fw-700">${pr.roi}×</td>
                  <td><span class="badge ${pr.status === "Active" ? "badge-green" : pr.status === "Planned" ? "badge-blue" : "badge-slate"}">${esc(pr.status)}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("simProd").addEventListener("change", (e) => { promoSim.productId = e.target.value; renderPromotions(root); });
    document.getElementById("simDisc").addEventListener("change", (e) => { promoSim.discount = Number(e.target.value); renderPromotions(root); });
    document.getElementById("simDays").addEventListener("change", (e) => { promoSim.days = Number(e.target.value); renderPromotions(root); });

    Charts.render("promoChart", {
      type: "bar",
      data: {
        labels: state.promotions.map((p) => p.name.split(" ").slice(0, 2).join(" ")),
        datasets: [
          { label: "Promo Spend", data: state.promotions.map((p) => p.spend), backgroundColor: Charts.PALETTE.purple, borderRadius: 6 },
          { label: "Incremental Revenue", data: state.promotions.map((p) => p.incrementalRev), backgroundColor: Charts.PALETTE.blue, borderRadius: 6 },
        ],
      },
    });
  }

  /* ================= 8. SUPPLIER MANAGEMENT ================= */
  function renderSuppliers(root) {
    const state = SmartStore.getState();

    root.innerHTML = `
      <div class="toolbar mb-16">
        <div>
          <h3 class="card-title">${icon("truck")} Supplier Network &amp; Performance</h3>
          <p class="card-sub">${state.suppliers.length} verified vendors managing ${state.products.length} SKUs</p>
        </div>
        <button class="btn btn-primary" id="addSupBtn">${icon("plus")} Add Supplier</button>
      </div>

      <section class="grid-3 mb-20">
        ${state.suppliers.map((s) => `
          <div class="card">
            <div class="supplier-card-top">
              <div>
                <h4 style="margin:0; font-size:15px;">${esc(s.name)}</h4>
                <span class="text-muted" style="font-size:12px;">${esc(s.category)} · ${esc(s.contact)}</span>
              </div>
              <span class="badge ${s.status === "Preferred" ? "badge-green" : s.status === "Watchlist" ? "badge-amber" : "badge-blue"}">${esc(s.status)}</span>
            </div>
            <div class="supplier-stats">
              <div><strong>${s.reliability}%</strong><span>Reliability</span></div>
              <div><strong>${s.onTimePct}%</strong><span>On-Time</span></div>
              <div><strong>${s.leadTime}d</strong><span>Lead Time</span></div>
            </div>
            <div class="progress-track mb-12"><div class="progress-fill ${s.reliability >= 95 ? "emerald" : s.reliability >= 90 ? "blue" : "amber"}" style="width:${s.reliability}%"></div></div>
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;">
              <span class="text-muted">YTD: <strong style="color:#0f172a">${fmtMoney(s.spendYtd, true)}</strong></span>
              <button class="btn btn-xs btn-soft-blue" data-issue-po="${esc(s.id)}">Issue PO</button>
            </div>
          </div>
        `).join("")}
      </section>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Supplier Directory</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Supplier</th><th>Category</th><th>Contact</th><th>Email</th><th class="num">Lead Time</th><th class="num">Reliability</th><th class="num">YTD Spend</th><th>Status</th></tr></thead>
            <tbody>
              ${state.suppliers.map((s) => `
                <tr>
                  <td class="fw-600">${esc(s.name)}</td>
                  <td>${esc(s.category)}</td>
                  <td>${esc(s.contact)}</td>
                  <td class="text-muted">${esc(s.email)}</td>
                  <td class="num">${s.leadTime} days</td>
                  <td class="num fw-600">${s.reliability}%</td>
                  <td class="num">${fmtMoney(s.spendYtd)}</td>
                  <td><span class="badge ${s.status === "Preferred" ? "badge-green" : s.status === "Watchlist" ? "badge-amber" : "badge-blue"}">${esc(s.status)}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("addSupBtn").addEventListener("click", () => {
      App.openModal(
        "Add New Supplier",
        `<div class="form-grid">
          <div class="form-field full"><label>Supplier Name</label><input id="supName" class="input" placeholder="e.g. Horizon Logistics Ltd." /></div>
          <div class="form-field"><label>Category</label><input id="supCat" class="input" value="Electronics" /></div>
          <div class="form-field"><label>Contact Person</label><input id="supContact" class="input" placeholder="Full name" /></div>
          <div class="form-field"><label>Email</label><input id="supEmail" class="input" placeholder="orders@vendor.com" /></div>
          <div class="form-field"><label>Lead Time (days)</label><input id="supLead" class="input" type="number" value="6" /></div>
        </div>`,
        `<button class="btn" onclick="App.closeModal()">Cancel</button><button class="btn btn-primary" id="saveSupBtn">Save Supplier</button>`
      );
      document.getElementById("saveSupBtn").addEventListener("click", () => {
        const name = document.getElementById("supName").value.trim();
        if (!name) return App.toast("Enter a supplier name.", "warn");
        state.suppliers.push({
          id: "SUP-0" + (state.suppliers.length + 1),
          name,
          category: document.getElementById("supCat").value.trim() || "General",
          contact: document.getElementById("supContact").value.trim() || "Account Mgr",
          email: document.getElementById("supEmail").value.trim() || "contact@supplier.com",
          leadTime: Math.max(1, Number(document.getElementById("supLead").value) || 6),
          reliability: 94,
          onTimePct: 92,
          spendYtd: 0,
          status: "Active",
        });
        SmartStore.addActivity("po", `Onboarded new supplier: ${name}`);
        SmartStore.save();
        App.closeModal();
        App.toast("Supplier added!", "success");
        renderSuppliers(root);
      });
    });

    root.querySelectorAll("[data-issue-po]").forEach((btn) => btn.addEventListener("click", () => {
      const s = state.suppliers.find((x) => x.id === btn.dataset.issuePo);
      if (!s) return;
      SmartStore.addActivity("po", `Draft PO created for ${s.name} (est. lead ${s.leadTime}d)`);
      App.toast(`Purchase Order drafted for ${s.name}!`, "success");
    }));
  }

  /* ================= 9. SMART REPLENISHMENT ================= */
  function renderReplenishment(root) {
    const state = SmartStore.getState();
    const plan = Optimizer.runMultiConstraintPlan(state);
    const items = plan.items.filter((c) => {
      if (repFilter === "action") return c.recommendedQty > 0 && !c.approved && !c.rejected;
      if (repFilter === "approved") return c.approved;
      if (repFilter === "rejected") return c.rejected;
      return true;
    });

    root.innerHTML = `
      <section class="kpi-grid mb-20">
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Recommended Units</span><span class="kpi-icon blue">${icon("refresh")}</span></div><div class="kpi-value">${fmtNum(plan.summary.totalRecommendedUnits)}</div><div class="kpi-foot"><span>${plan.summary.skusToOrder} SKUs selected</span><span class="trend info">AI Queue</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Allocated PO Spend</span><span class="kpi-icon purple">${icon("wallet")}</span></div><div class="kpi-value">${fmtMoney(plan.summary.totalAllocatedCost, true)}</div><div class="kpi-foot"><span>${plan.summary.budgetUtilPct.toFixed(1)}% of budget</span><span class="trend info">${fmtMoney(plan.summary.remainingBudget, true)} left</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Expected Fill Rate</span><span class="kpi-icon emerald">${icon("checkCircle")}</span></div><div class="kpi-value">${plan.summary.avgFillRate}%</div><div class="kpi-foot"><span>Service target ${(plan.summary.serviceLevel * 100).toFixed(0)}%</span><span class="trend up">Protected</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Gross Margin Protected</span><span class="kpi-icon amber">${icon("sparkles")}</span></div><div class="kpi-value">${fmtMoney(plan.summary.protectedProfit, true)}</div><div class="kpi-foot"><span>Stockouts prevented</span><span class="trend up">Optimized</span></div></div>
      </section>

      <div class="card">
        <div class="toolbar">
          <div class="seg-tabs">
            ${[["all", "All SKUs"], ["action", "Needs Action"], ["approved", "Approved"], ["rejected", "Rejected"]].map(([k, lbl]) => `
              <button class="seg-tab ${repFilter === k ? "active" : ""}" data-rf="${k}">${lbl}</button>
            `).join("")}
          </div>
          <div class="toolbar-group">
            <button class="btn btn-sm btn-success" id="approveAllCritBtn">${icon("check")} Approve All Critical</button>
            <button class="btn btn-sm btn-soft-purple" data-nav="budget">${icon("wallet")} Tune Budget</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Product</th><th>Status</th><th class="num">On Hand</th><th class="num">30d Demand</th><th class="num">Unconst.</th><th class="num">AI Order</th><th class="num">Cost</th><th>Constraint</th><th>Action</th></tr></thead>
            <tbody>
              ${items.map((c) => {
                const p = c.product;
                return `
                  <tr>
                    <td><div class="product-cell"><strong>${esc(p.name)}</strong><span>${esc(p.id)} · Priority ${c.priorityScore}</span></div></td>
                    <td>${getStatusBadge(c.status)}</td>
                    <td class="num">${p.stock}${p.onOrder > 0 ? `<span class="text-muted"> +${p.onOrder}</span>` : ""}</td>
                    <td class="num">${fmtNum(c.horizonDemand)}</td>
                    <td class="num text-muted">${fmtNum(c.unconstrainedQty)}</td>
                    <td class="num fw-700 text-blue">${fmtNum(c.recommendedQty)}</td>
                    <td class="num">${fmtMoney(c.orderCost)}</td>
                    <td><span class="badge ${c.reason.includes("Capped") ? "badge-amber" : c.reason === "Optimal Target" ? "badge-green" : "badge-slate"}">${esc(c.reason)}</span></td>
                    <td>
                      ${c.recommendedQty === 0
                        ? `<span class="text-muted" style="font-size:12px;">Hold</span>`
                        : c.approved
                          ? `<span class="badge badge-green">Approved</span>`
                          : c.rejected
                            ? `<button class="btn btn-xs" data-undo="${esc(p.id)}">Undo</button>`
                            : `<div class="toolbar-group">
                                <button class="btn btn-xs btn-success" data-app="${esc(p.id)}">Approve</button>
                                <button class="btn btn-xs btn-danger" data-rej="${esc(p.id)}">Skip</button>
                               </div>`
                      }
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-rf]").forEach((b) => b.addEventListener("click", () => { repFilter = b.dataset.rf; renderReplenishment(root); }));
    root.querySelectorAll("[data-app]").forEach((b) => b.addEventListener("click", () => {
      const c = plan.items.find((x) => x.product.id === b.dataset.app);
      if (!c) return;
      c.product.onOrder += c.recommendedQty;
      state.approvedOrders[c.product.id] = true;
      delete state.rejectedOrders[c.product.id];
      SmartStore.addActivity("po", `Approved replenishment PO: ${c.product.name} (+${c.recommendedQty} units)`);
      SmartStore.save();
      App.refreshBadges();
      App.toast(`Approved +${c.recommendedQty}u for ${c.product.name}`, "success");
      renderReplenishment(root);
    }));
    root.querySelectorAll("[data-rej]").forEach((b) => b.addEventListener("click", () => {
      state.rejectedOrders[b.dataset.rej] = true;
      SmartStore.save();
      App.toast("Recommendation skipped.");
      renderReplenishment(root);
    }));
    root.querySelectorAll("[data-undo]").forEach((b) => b.addEventListener("click", () => {
      delete state.rejectedOrders[b.dataset.undo];
      SmartStore.save();
      renderReplenishment(root);
    }));
    document.getElementById("approveAllCritBtn").addEventListener("click", () => {
      let count = 0;
      plan.items.forEach((c) => {
        if ((c.status === "Out of Stock" || c.status === "Low Stock") && c.recommendedQty > 0 && !c.approved && !c.rejected) {
          c.product.onOrder += c.recommendedQty;
          state.approvedOrders[c.product.id] = true;
          count++;
        }
      });
      if (count > 0) {
        SmartStore.addActivity("po", `Bulk-approved ${count} critical replenishment POs`);
        SmartStore.save();
        App.refreshBadges();
        App.toast(`Approved ${count} critical POs!`, "success");
        renderReplenishment(root);
      } else {
        App.toast("All critical POs are already approved.");
      }
    });
  }

  /* ================= 10. BUDGET OPTIMIZATION ================= */
  function renderBudget(root) {
    const state = SmartStore.getState();
    const plan = Optimizer.runMultiConstraintPlan(state);
    const s = plan.summary;

    root.innerHTML = `
      <div class="card mb-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">${icon("wallet")} Multi-Constraint Budget Allocation Engine</h3>
            <p class="card-sub">Adjust budget cap, service level, and objective function to watch SKU allocation re-solve live.</p>
          </div>
        </div>
        <div class="form-grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));">
          <div class="form-field">
            <label>Procurement Budget <span class="text-blue fw-700">${fmtMoney(state.settings.budgetLimit)}</span></label>
            <input type="range" id="budSlider" min="300000" max="4500000" step="50000" value="${state.settings.budgetLimit}" />
          </div>
          <div class="form-field">
            <label>Service Level Target</label>
            <select id="budSL" class="select">
              ${[[0.90, "90% (Lean)"], [0.92, "92% (Standard)"], [0.95, "95% (Balanced)"], [0.98, "98% (High)"], [0.99, "99% (Critical)"]].map(([v, l]) => `<option value="${v}" ${Number(state.settings.serviceLevel) === v ? "selected" : ""}>${l}</option>`).join("")}
            </select>
          </div>
          <div class="form-field">
            <label>Optimization Objective</label>
            <select id="budStrat" class="select">
              <option value="balanced" ${state.settings.allocationStrategy === "balanced" ? "selected" : ""}>Balanced AI (Profit + Risk)</option>
              <option value="max_profit" ${state.settings.allocationStrategy === "max_profit" ? "selected" : ""}>Maximize Gross Profit</option>
              <option value="max_fill" ${state.settings.allocationStrategy === "max_fill" ? "selected" : ""}>Maximize Unit Fill Rate</option>
              <option value="min_waste" ${state.settings.allocationStrategy === "min_waste" ? "selected" : ""}>Minimize Expiry / Waste</option>
            </select>
          </div>
        </div>
      </div>

      <section class="kpi-grid mb-20">
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Unconstrained Need</span><span class="kpi-icon amber">${icon("alert")}</span></div><div class="kpi-value">${fmtMoney(s.totalUnconstrainedCost, true)}</div><div class="kpi-foot"><span>Without caps</span><span class="trend warn">Baseline</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">AI Allocated Spend</span><span class="kpi-icon blue">${icon("wallet")}</span></div><div class="kpi-value">${fmtMoney(s.totalAllocatedCost, true)}</div><div class="kpi-foot"><span>${s.budgetUtilPct.toFixed(1)}% utilized</span><span class="trend info">Within cap</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Remaining Budget</span><span class="kpi-icon emerald">${icon("checkCircle")}</span></div><div class="kpi-value">${fmtMoney(s.remainingBudget, true)}</div><div class="kpi-foot"><span>Reserve buffer</span><span class="trend up">Safe</span></div></div>
        <div class="kpi-card"><div class="kpi-top"><span class="kpi-label">Margin Protected</span><span class="kpi-icon purple">${icon("sparkles")}</span></div><div class="kpi-value">${fmtMoney(s.protectedProfit, true)}</div><div class="kpi-foot"><span>Fill rate ${s.avgFillRate}%</span><span class="trend up">Optimal</span></div></div>
      </section>

      <div class="card mb-20">
        <div class="card-header"><h3 class="card-title">Unconstrained Need vs AI-Allocated Budget (Top 10 SKUs)</h3></div>
        <div class="chart-box lg"><canvas id="budgetChart"></canvas></div>
      </div>
    `;

    document.getElementById("budSlider").addEventListener("change", (e) => { state.settings.budgetLimit = Number(e.target.value); SmartStore.save(); renderBudget(root); });
    document.getElementById("budSL").addEventListener("change", (e) => { state.settings.serviceLevel = Number(e.target.value); SmartStore.save(); renderBudget(root); });
    document.getElementById("budStrat").addEventListener("change", (e) => { state.settings.allocationStrategy = e.target.value; SmartStore.save(); renderBudget(root); });

    const top10 = [...plan.items].sort((a, b) => b.unconstrainedCost - a.unconstrainedCost).slice(0, 10);
    Charts.render("budgetChart", {
      type: "bar",
      data: {
        labels: top10.map((c) => c.product.name.split(" ").slice(0, 2).join(" ")),
        datasets: [
          { label: "Unconstrained Cost", data: top10.map((c) => c.unconstrainedCost), backgroundColor: "#cbd5e1", borderRadius: 6 },
          { label: "AI Allocated Spend", data: top10.map((c) => c.orderCost), backgroundColor: Charts.PALETTE.blue, borderRadius: 6 },
        ],
      },
    });
  }

  /* ================= 11. STORAGE CONSTRAINTS ================= */
  function renderStorage(root) {
    const state = SmartStore.getState();
    const plan = Optimizer.runMultiConstraintPlan(state);
    const bulky = [...state.products].sort((a, b) => (b.stock * b.volumeM3) - (a.stock * a.volumeM3)).slice(0, 8);

    root.innerHTML = `
      <section class="grid-2 mb-20">
        ${plan.zones.map((z, idx) => {
          const barClass = z.pct >= 92 ? "rose" : z.pct >= 78 ? "amber" : "emerald";
          return `
            <div class="card">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
                <div>
                  <h4 style="margin:0; font-size:15.5px;">${esc(z.name)}</h4>
                  <span class="text-muted" style="font-size:12px;">${esc(z.type)} · ${esc(z.temp)} · ${z.skuCount} SKUs</span>
                </div>
                <span class="badge ${z.pct >= 92 ? "badge-red" : z.pct >= 78 ? "badge-amber" : "badge-green"}">${z.pct}% Used</span>
              </div>
              <div class="progress-track lg mb-12"><div class="progress-fill ${barClass}" style="width:${Math.min(100, z.pct)}%"></div></div>
              <div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:10px;">
                <span>Current: <b>${z.currentM3} m³</b> (+${z.addedM3} m³ planned)</span>
                <span>Cap: <b>${z.capacityM3} m³</b></span>
              </div>
              <div class="form-field">
                <label style="font-size:11.5px;">Adjust Zone Capacity (m³)</label>
                <input type="range" min="2" max="24" step="0.5" value="${z.capacityM3}" data-zone-idx="${idx}" />
              </div>
            </div>
          `;
        }).join("")}
      </section>

      <div class="card mb-20">
        <div class="card-header"><h3 class="card-title">${icon("warehouse")} Warehouse Zone Utilization (m³)</h3></div>
        <div class="chart-box"><canvas id="storageChart"></canvas></div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Highest Cube Footprint SKUs</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Product</th><th>Zone</th><th class="num">Unit Vol (m³)</th><th class="num">Stock</th><th class="num">Footprint (m³)</th><th class="num">Days Supply</th><th>Status</th></tr></thead>
            <tbody>
              ${bulky.map((p) => `
                <tr>
                  <td class="fw-600">${esc(p.name)}</td>
                  <td>${esc(p.zone)}</td>
                  <td class="num">${p.volumeM3}</td>
                  <td class="num">${fmtNum(p.stock)}</td>
                  <td class="num fw-700">${(p.stock * p.volumeM3).toFixed(2)} m³</td>
                  <td class="num">${Math.round(p.stock / Math.max(0.1, p.avgDaily))}d</td>
                  <td>${getStatusBadge(getStatus(p))}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-zone-idx]").forEach((inp) => inp.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.zoneIdx);
      state.zones[idx].capacityM3 = Number(e.target.value);
      SmartStore.save();
      App.toast(`Updated ${state.zones[idx].name} capacity to ${e.target.value} m³`, "success");
      renderStorage(root);
    }));

    Charts.render("storageChart", {
      type: "bar",
      data: {
        labels: plan.zones.map((z) => z.name),
        datasets: [
          { label: "Current Stock (m³)", data: plan.zones.map((z) => z.currentM3), backgroundColor: Charts.PALETTE.blue, borderRadius: 4 },
          { label: "Planned POs (m³)", data: plan.zones.map((z) => z.addedM3), backgroundColor: Charts.PALETTE.purple, borderRadius: 4 },
          { label: "Total Capacity (m³)", data: plan.zones.map((z) => z.capacityM3), backgroundColor: "#cbd5e1", borderRadius: 4 },
        ],
      },
    });
  }

  /* ================= 12. REPORTS ================= */
  function renderReports(root) {
    const state = SmartStore.getState();
    const plan = Optimizer.runMultiConstraintPlan(state);

    const reports = [
      { key: "valuation", title: "Inventory Valuation Report", desc: "Complete SKU-level stock, cost basis, retail value & status snapshot." },
      { key: "replenishment", title: "Optimized Replenishment Plan", desc: "AI-recommended order quantities, MOQ compliance & budget allocations." },
      { key: "lowstock", title: "Low-Stock & Stockout Alert Sheet", desc: "Immediate action report for SKUs below reorder point." },
      { key: "suppliers", title: "Supplier Performance Scorecard", desc: "Reliability, lead-time adherence, and YTD spend breakdown." },
    ];

    function buildRows(key) {
      if (key === "valuation") {
        return { headers: ["SKU", "Product", "Category", "Stock", "Unit Cost", "Stock Value", "Status"], rows: state.products.map((p) => [p.id, p.name, p.category, p.stock, p.unitCost, p.stock * p.unitCost, getStatus(p)]) };
      }
      if (key === "replenishment") {
        return { headers: ["SKU", "Product", "On Hand", "Demand (30d)", "AI Order", "Cost", "Constraint"], rows: plan.items.map((c) => [c.product.id, c.product.name, c.product.stock, c.horizonDemand, c.recommendedQty, c.orderCost, c.reason]) };
      }
      if (key === "lowstock") {
        return { headers: ["SKU", "Product", "Stock", "ROP", "Lead Time", "Status"], rows: state.products.filter((p) => p.stock <= p.reorderPoint).map((p) => [p.id, p.name, p.stock, p.reorderPoint, p.leadTime, getStatus(p)]) };
      }
      return { headers: ["ID", "Supplier", "Category", "Lead Time", "Reliability %", "On-Time %", "YTD Spend"], rows: state.suppliers.map((s) => [s.id, s.name, s.category, s.leadTime, s.reliability, s.onTimePct, s.spendYtd]) };
    }

    const preview = buildRows(reportPreviewKey);

    root.innerHTML = `
      <div class="toolbar mb-16">
        <div>
          <h3 class="card-title">${icon("fileText")} Executive Reports &amp; Exports</h3>
          <p class="card-sub">Generate CSV exports or print-ready PDF views for hackathon judging &amp; stakeholder decks.</p>
        </div>
        <button class="btn btn-primary" onclick="window.print()">${icon("printer")} Print / Save PDF</button>
      </div>

      <section class="grid-2 mb-20">
        ${reports.map((r) => `
          <div class="card report-card">
            <div>
              <h4 style="margin:0 0 4px; font-size:15px;">${esc(r.title)}</h4>
              <p class="card-sub">${esc(r.desc)}</p>
            </div>
            <div class="toolbar-group">
              <button class="btn btn-sm btn-soft-blue" data-prev="${r.key}">Preview</button>
              <button class="btn btn-sm btn-primary" data-dl="${r.key}">${icon("download", 14)} Download CSV</button>
            </div>
          </div>
        `).join("")}
      </section>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Live Preview: ${esc(reports.find((x) => x.key === reportPreviewKey).title)}</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr>${preview.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
            <tbody>
              ${preview.rows.slice(0, 12).map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-prev]").forEach((b) => b.addEventListener("click", () => { reportPreviewKey = b.dataset.prev; renderReports(root); }));
    root.querySelectorAll("[data-dl]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.dl;
      const d = buildRows(k);
      SmartStore.downloadCSV(`smartstock_${k}_report.csv`, d.headers, d.rows);
      App.toast(`Downloaded ${k} CSV report!`, "success");
    }));
  }

  /* ================= 13. SETTINGS ================= */
  function renderSettings(root) {
    const st = SmartStore.getState().settings;
    root.innerHTML = `
      <div class="grid-7-5">
        <div class="card">
          <div class="card-header"><div><h3 class="card-title">${icon("settings")} Workspace &amp; AI Solver Settings</h3><p class="card-sub">Changes save locally and immediately recalculate all dashboards.</p></div></div>
          <div class="form-grid">
            <div class="form-field"><label>Organization Name</label><input id="setOrg" class="input" value="${esc(st.orgName)}" /></div>
            <div class="form-field"><label>Manager Name</label><input id="setUser" class="input" value="${esc(st.userName)}" /></div>
            <div class="form-field"><label>Currency Symbol</label><select id="setCur" class="select">${["₹", "$", "€", "£"].map((c) => `<option value="${c}" ${st.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
            <div class="form-field"><label>Default Budget Limit</label><input id="setBud" class="input" type="number" value="${st.budgetLimit}" /></div>
            <div class="form-field"><label>Target Service Level</label><select id="setSL" class="select">${[0.90, 0.92, 0.95, 0.98, 0.99].map((v) => `<option value="${v}" ${Number(st.serviceLevel) === v ? "selected" : ""}>${Math.round(v * 100)}%</option>`).join("")}</select></div>
            <div class="form-field"><label>Lead-Time Safety Buffer (days)</label><input id="setLeadBuf" class="input" type="number" min="0" max="7" value="${st.defaultLeadBuffer}" /></div>
          </div>
          <div class="mt-20 toolbar-group">
            <button class="btn btn-primary" id="saveSettingsBtn">${icon("check")} Save Settings</button>
            <button class="btn btn-danger" id="resetDemoBtn">${icon("refresh")} Reset Demo Data</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">${icon("bell")} Notification Preferences</h3></div>
          <div class="stack-list">
            <label style="display:flex; justify-content:space-between; align-items:center; padding:10px; background:#f8fafc; border-radius:8px; cursor:pointer;">
              <span>Low-Stock &amp; Stockout Alerts</span>
              <input type="checkbox" id="chkLow" ${st.notifyLowStock ? "checked" : ""} />
            </label>
            <label style="display:flex; justify-content:space-between; align-items:center; padding:10px; background:#f8fafc; border-radius:8px; cursor:pointer;">
              <span>Shelf-Life &amp; Expiry Warnings</span>
              <input type="checkbox" id="chkExp" ${st.notifyExpiry ? "checked" : ""} />
            </label>
            <label style="display:flex; justify-content:space-between; align-items:center; padding:10px; background:#f8fafc; border-radius:8px; cursor:pointer;">
              <span>Budget Cap Exceeded Alerts</span>
              <input type="checkbox" id="chkBud" ${st.notifyBudget ? "checked" : ""} />
            </label>
          </div>
        </div>
      </div>
    `;

    document.getElementById("saveSettingsBtn").addEventListener("click", () => {
      st.orgName = document.getElementById("setOrg").value.trim() || st.orgName;
      st.userName = document.getElementById("setUser").value.trim() || st.userName;
      st.currency = document.getElementById("setCur").value;
      st.budgetLimit = Math.max(100000, Number(document.getElementById("setBud").value) || st.budgetLimit);
      st.serviceLevel = Number(document.getElementById("setSL").value);
      st.defaultLeadBuffer = Math.max(0, Number(document.getElementById("setLeadBuf").value) || 0);
      st.notifyLowStock = document.getElementById("chkLow").checked;
      st.notifyExpiry = document.getElementById("chkExp").checked;
      st.notifyBudget = document.getElementById("chkBud").checked;
      SmartStore.save();
      document.getElementById("userNameLabel").textContent = st.userName;
      App.toast("Settings saved successfully!", "success");
    });

    document.getElementById("resetDemoBtn").addEventListener("click", () => {
      SmartStore.reset();
      document.getElementById("userNameLabel").textContent = SmartStore.getState().settings.userName;
      App.refreshBadges();
      App.toast("Demo dataset reset to defaults.", "warn");
      App.navigate("dashboard");
    });
  }

  return {
    renderPromotions,
    renderSuppliers,
    renderReplenishment,
    renderBudget,
    renderStorage,
    renderReports,
    renderSettings,
  };
})();
