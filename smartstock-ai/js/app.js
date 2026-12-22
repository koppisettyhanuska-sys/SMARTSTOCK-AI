/* SmartStock AI Application Router, Navigation, Modals & Global Search */
window.App = (() => {
  const { esc, getStatus, getStatusBadge } = SmartStore;
  const icon = Icons.get;

  const ROUTES = [
    { group: "Overview", id: "dashboard", label: "Dashboard", subtitle: "Real-time predictive inventory overview", icon: "dashboard", render: (r) => PagesCore.renderDashboard(r) },
    { group: "Overview", id: "forecasting", label: "Demand Forecasting", subtitle: "ML predictions & P10–P90 uncertainty bands", icon: "trending", render: (r) => PagesCore.renderForecasting(r) },
    { group: "Operations", id: "inventory", label: "Inventory Management", subtitle: "Warehouse stock control & quick adjustments", icon: "boxes", render: (r) => PagesCore.renderInventory(r), badgeKey: "alerts" },
    { group: "Operations", id: "products", label: "Product Management", subtitle: "SKU catalog CRUD, margins & supplier mapping", icon: "package", render: (r) => PagesCore.renderProducts(r) },
    { group: "Operations", id: "suppliers", label: "Supplier Management", subtitle: "Vendor reliability, lead times & purchase orders", icon: "truck", render: (r) => PagesOps.renderSuppliers(r) },
    { group: "Intelligence", id: "sales", label: "Sales Analytics", subtitle: "Revenue, profit margin & ABC Pareto insights", icon: "barChart", render: (r) => PagesCore.renderSales(r) },
    { group: "Intelligence", id: "seasonal", label: "Seasonal Analysis", subtitle: "12-month cyclical demand indices & peak planning", icon: "calendar", render: (r) => PagesCore.renderSeasonality(r) },
    { group: "Intelligence", id: "promotions", label: "Promotion Impact", subtitle: "Campaign ROI & interactive discount simulator", icon: "tag", render: (r) => PagesOps.renderPromotions(r) },
    { group: "Optimization", id: "replenishment", label: "Smart Replenishment", subtitle: "AI-prioritized PO approvals under constraints", icon: "refresh", render: (r) => PagesOps.renderReplenishment(r), badgeKey: "recs" },
    { group: "Optimization", id: "budget", label: "Budget Optimization", subtitle: "Multi-constraint capital allocation solver", icon: "wallet", render: (r) => PagesOps.renderBudget(r) },
    { group: "Optimization", id: "storage", label: "Storage Constraints", subtitle: "Zone cube utilization & capacity stress-testing", icon: "warehouse", render: (r) => PagesOps.renderStorage(r) },
    { group: "System", id: "reports", label: "Reports", subtitle: "Downloadable CSV exports & printable summaries", icon: "fileText", render: (r) => PagesOps.renderReports(r) },
    { group: "System", id: "settings", label: "Settings", subtitle: "Workspace, solver defaults & notification rules", icon: "settings", render: (r) => PagesOps.renderSettings(r) },
  ];

  let currentRoute = "dashboard";

  function buildSidebar() {
    const nav = document.getElementById("sidebarNav");
    const groups = [];
    ROUTES.forEach((rt) => { if (!groups.includes(rt.group)) groups.push(rt.group); });

    nav.innerHTML = groups.map((g) => `
      <div class="nav-group-label">${esc(g)}</div>
      ${ROUTES.filter((r) => r.group === g).map((r) => `
        <button class="nav-item ${r.id === currentRoute ? "active" : ""}" data-route="${r.id}">
          ${icon(r.icon)}
          <span>${esc(r.label)}</span>
          ${r.badgeKey ? `<span class="nav-pill ${r.badgeKey === "recs" ? "blue" : ""}" id="pill-${r.badgeKey}">0</span>` : ""}
        </button>
      `).join("")}
    `).join("");

    nav.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigate(btn.dataset.route);
        closeMobileSidebar();
      });
    });
    refreshBadges();
  }

  function refreshBadges() {
    const state = SmartStore.getState();
    const alertCount = state.products.filter((p) => {
      const st = getStatus(p);
      return st === "Out of Stock" || st === "Low Stock";
    }).length;
    const plan = Optimizer.runMultiConstraintPlan(state);
    const recCount = plan.items.filter((c) => c.recommendedQty > 0 && !c.approved && !c.rejected).length;

    const pillA = document.getElementById("pill-alerts");
    const pillR = document.getElementById("pill-recs");
    if (pillA) { pillA.textContent = alertCount; pillA.style.display = alertCount > 0 ? "inline-flex" : "none"; }
    if (pillR) { pillR.textContent = recCount; pillR.style.display = recCount > 0 ? "inline-flex" : "none"; }

    const nb = document.getElementById("notifBadge");
    if (nb) {
      nb.textContent = alertCount;
      nb.style.display = alertCount > 0 ? "flex" : "none";
    }
    renderNotifPopover(state);
  }

  function renderNotifPopover(state) {
    const list = document.getElementById("notifList");
    if (!list) return;
    const alerts = state.products.filter((p) => p.stock <= p.reorderPoint).sort((a, b) => a.stock - b.stock).slice(0, 6);
    if (alerts.length === 0) {
      list.innerHTML = `<div class="notif-item"><strong>All clear!</strong><span>No stockout alerts at the moment.</span></div>`;
      return;
    }
    list.innerHTML = alerts.map((p) => `
      <div class="notif-item" data-notif-nav="inventory">
        <strong>${p.stock <= 0 ? "Out of Stock" : "Low Stock"}: ${esc(p.name)}</strong>
        <span>${esc(p.id)} · ${p.stock} on hand (ROP ${p.reorderPoint})</span>
      </div>
    `).join("");
    list.querySelectorAll("[data-notif-nav]").forEach((el) => {
      el.addEventListener("click", () => {
        document.getElementById("notifPopover").classList.add("hidden");
        navigate(el.dataset.notifNav);
      });
    });
  }

  function navigate(routeId) {
    const route = ROUTES.find((r) => r.id === routeId) || ROUTES[0];
    currentRoute = route.id;
    window.location.hash = route.id;

    Charts.destroyAll();
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.route === route.id));
    document.getElementById("topbarTitle").textContent = route.label;
    document.getElementById("topbarSubtitle").textContent = `SmartStock AI · ${route.subtitle}`;

    const container = document.getElementById("viewContainer");
    route.render(container);

    // Wire inline [data-nav] buttons inside newly rendered view
    container.querySelectorAll("[data-nav]").forEach((el) => {
      el.addEventListener("click", () => navigate(el.dataset.nav));
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function toast(message, kind = "info") {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function openModal(title, bodyHtml, footerHtml) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = bodyHtml;
    document.getElementById("modalFooter").innerHTML = footerHtml;
    document.getElementById("modalOverlay").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modalOverlay").classList.add("hidden");
  }

  function openProductModal(skuId) {
    const state = SmartStore.getState();
    const existing = skuId ? state.products.find((p) => p.id === skuId) : null;
    const isEdit = !!existing;
    const p = existing || {
      id: `SKU-${Math.floor(5000 + Math.random() * 4000)}`,
      name: "", category: "Electronics", supplierId: state.suppliers[0]?.id || "SUP-01",
      zone: state.zones[0]?.name || "Ambient Rack A", stock: 25, onOrder: 0,
      reorderPoint: 40, avgDaily: 8, unitCost: 500, price: 999,
      leadTime: 6, moq: 20, lotSize: 10, volumeM3: 0.005, shelfLife: 365,
      sold30d: 210, trendPct: 8.0, seasonalIndex: Array(12).fill(1.0),
    };

    openModal(
      isEdit ? `Edit Product — ${p.id}` : "Add New Product",
      `<div class="form-grid">
        <div class="form-field"><label>SKU ID</label><input id="mpId" class="input" value="${esc(p.id)}" ${isEdit ? "readonly" : ""} /></div>
        <div class="form-field"><label>Category</label><select id="mpCat" class="select">${["Electronics", "Fresh & Dairy", "Apparel", "Home & Care"].map((c) => `<option ${p.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
        <div class="form-field full"><label>Product Name</label><input id="mpName" class="input" value="${esc(p.name)}" placeholder="Enter product name" /></div>
        <div class="form-field"><label>Supplier</label><select id="mpSup" class="select">${state.suppliers.map((s) => `<option value="${esc(s.id)}" ${p.supplierId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        <div class="form-field"><label>Warehouse Zone</label><select id="mpZone" class="select">${state.zones.map((z) => `<option value="${esc(z.name)}" ${p.zone === z.name ? "selected" : ""}>${esc(z.name)}</option>`).join("")}</select></div>
        <div class="form-field"><label>Current Stock</label><input id="mpStock" class="input" type="number" min="0" value="${p.stock}" /></div>
        <div class="form-field"><label>Reorder Point (ROP)</label><input id="mpRop" class="input" type="number" min="0" value="${p.reorderPoint}" /></div>
        <div class="form-field"><label>Unit Cost (${esc(state.settings.currency)})</label><input id="mpCost" class="input" type="number" min="1" value="${p.unitCost}" /></div>
        <div class="form-field"><label>Selling Price (${esc(state.settings.currency)})</label><input id="mpPrice" class="input" type="number" min="1" value="${p.price}" /></div>
        <div class="form-field"><label>Avg Daily Sales</label><input id="mpDaily" class="input" type="number" min="0.5" step="0.5" value="${p.avgDaily}" /></div>
        <div class="form-field"><label>Lead Time (days)</label><input id="mpLead" class="input" type="number" min="1" value="${p.leadTime}" /></div>
      </div>`,
      `<button class="btn" onclick="App.closeModal()">Cancel</button><button class="btn btn-primary" id="mpSaveBtn">${isEdit ? "Save Changes" : "Create Product"}</button>`
    );

    document.getElementById("mpSaveBtn").addEventListener("click", () => {
      const name = document.getElementById("mpName").value.trim();
      if (!name) return toast("Please enter a product name.", "warn");
      const updated = {
        ...p,
        id: document.getElementById("mpId").value.trim() || p.id,
        name,
        category: document.getElementById("mpCat").value,
        supplierId: document.getElementById("mpSup").value,
        zone: document.getElementById("mpZone").value,
        stock: Math.max(0, Number(document.getElementById("mpStock").value) || 0),
        reorderPoint: Math.max(0, Number(document.getElementById("mpRop").value) || 0),
        unitCost: Math.max(1, Number(document.getElementById("mpCost").value) || 1),
        price: Math.max(1, Number(document.getElementById("mpPrice").value) || 1),
        avgDaily: Math.max(0.5, Number(document.getElementById("mpDaily").value) || 1),
        leadTime: Math.max(1, Number(document.getElementById("mpLead").value) || 1),
      };
      if (isEdit) {
        Object.assign(existing, updated);
        SmartStore.addActivity("po", `Updated product details for ${updated.name}`);
        toast("Product updated!", "success");
      } else {
        state.products.unshift(updated);
        SmartStore.addActivity("po", `Added new SKU ${updated.name} (${updated.id})`);
        toast("Product added to catalog!", "success");
      }
      SmartStore.save();
      closeModal();
      refreshBadges();
      navigate(currentRoute);
    });
  }

  function closeMobileSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop").classList.remove("show");
  }

  function initGlobalSearch() {
    const inp = document.getElementById("globalSearchInput");
    const drop = document.getElementById("globalSearchResults");
    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      if (!q) { drop.classList.add("hidden"); return; }
      const state = SmartStore.getState();
      const hits = state.products.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)).slice(0, 6);
      if (hits.length === 0) {
        drop.innerHTML = `<div class="search-result-item text-muted">No matching products found.</div>`;
      } else {
        drop.innerHTML = hits.map((p) => `
          <button class="search-result-item" data-hit="${esc(p.id)}">
            <div><strong>${esc(p.name)}</strong><div class="text-muted" style="font-size:11.5px;">${esc(p.id)} · ${p.stock} units</div></div>
            ${getStatusBadge(getStatus(p))}
          </button>
        `).join("");
        drop.querySelectorAll("[data-hit]").forEach((btn) => {
          btn.addEventListener("click", () => {
            drop.classList.add("hidden");
            inp.value = "";
            openProductModal(btn.dataset.hit);
          });
        });
      }
      drop.classList.remove("hidden");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".global-search-wrap")) drop.classList.add("hidden");
      if (!e.target.closest(".notif-wrap")) document.getElementById("notifPopover").classList.add("hidden");
    });
  }

  function init() {
    // Hydrate header & logo icons
    document.getElementById("brandLogoIcon").innerHTML = icon("logo", 20);
    document.getElementById("sidebarCloseBtn").innerHTML = icon("close", 18);
    document.getElementById("mobileMenuBtn").innerHTML = icon("menu", 20);
    document.getElementById("globalSearchIcon").innerHTML = icon("search", 15);
    document.getElementById("quickOptIcon").innerHTML = icon("sparkles", 14);
    document.getElementById("notifIcon").innerHTML = icon("bell", 18);
    document.getElementById("modalCloseBtn").innerHTML = icon("close", 18);
    document.getElementById("userNameLabel").textContent = SmartStore.getState().settings.userName;

    // Bind chrome events
    document.getElementById("mobileMenuBtn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.add("open");
      document.getElementById("sidebarBackdrop").classList.add("show");
    });
    document.getElementById("sidebarCloseBtn").addEventListener("click", closeMobileSidebar);
    document.getElementById("sidebarBackdrop").addEventListener("click", closeMobileSidebar);
    document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
    document.getElementById("modalOverlay").addEventListener("click", (e) => { if (e.target.id === "modalOverlay") closeModal(); });
    document.getElementById("notifBtn").addEventListener("click", () => {
      document.getElementById("notifPopover").classList.toggle("hidden");
    });
    document.getElementById("markAllReadBtn").addEventListener("click", () => {
      document.getElementById("notifBadge").style.display = "none";
      document.getElementById("notifPopover").classList.add("hidden");
      toast("All alerts marked read.");
    });
    document.getElementById("quickOptimizeBtn").addEventListener("click", () => {
      const plan = Optimizer.runMultiConstraintPlan(SmartStore.getState());
      SmartStore.addActivity("ai", `AI Solver re-optimized ${plan.summary.skusToOrder} SKU POs (${plan.summary.avgFillRate}% fill rate)`);
      toast(`AI Optimize complete! ${plan.summary.skusToOrder} SKUs queued.`, "success");
      navigate("replenishment");
    });

    initGlobalSearch();
    buildSidebar();

    const hashRoute = window.location.hash.replace("#", "").trim();
    const initial = ROUTES.some((r) => r.id === hashRoute) ? hashRoute : "dashboard";
    navigate(initial);

    window.addEventListener("hashchange", () => {
      const r = window.location.hash.replace("#", "").trim();
      if (r && r !== currentRoute && ROUTES.some((x) => x.id === r)) navigate(r);
    });
  }

  document.addEventListener("DOMContentLoaded", init);

  return { navigate, toast, openModal, closeModal, openProductModal, refreshBadges };
})();
