/* Realistic SaaS dataset & localStorage state persistence for SmartStock AI */
window.SmartStore = (() => {
  const STORAGE_KEY = "smartstock_ai_state_v1";

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function buildInitialState() {
    const products = [
      { id: "SKU-1001", name: "Ultrabook Laptop X14", category: "Electronics", supplierId: "SUP-01", zone: "Electronics Vault C", stock: 12, onOrder: 10, reorderPoint: 36, avgDaily: 5.2, unitCost: 48500, price: 64990, leadTime: 9, moq: 10, lotSize: 5, volumeM3: 0.018, shelfLife: 730, sold30d: 164, trendPct: 14.2, seasonalIndex: [0.92,0.88,0.95,0.96,0.98,1.02,0.97,1.04,1.08,1.18,1.24,1.16] },
      { id: "SKU-1002", name: "Wireless Ergonomic Mouse", category: "Electronics", supplierId: "SUP-01", zone: "Electronics Vault C", stock: 195, onOrder: 0, reorderPoint: 90, avgDaily: 16.5, unitCost: 480, price: 1199, leadTime: 5, moq: 40, lotSize: 20, volumeM3: 0.0018, shelfLife: 730, sold30d: 512, trendPct: 8.6, seasonalIndex: [0.94,0.92,0.98,0.99,1.01,1.00,0.97,1.03,1.06,1.12,1.14,1.08] },
      { id: "SKU-1003", name: "Mechanical Keyboard K8", category: "Electronics", supplierId: "SUP-02", zone: "Electronics Vault C", stock: 18, onOrder: 0, reorderPoint: 52, avgDaily: 8.4, unitCost: 1650, price: 3299, leadTime: 7, moq: 20, lotSize: 10, volumeM3: 0.0055, shelfLife: 730, sold30d: 268, trendPct: 19.4, seasonalIndex: [0.90,0.88,0.96,0.97,1.00,1.02,1.00,1.06,1.09,1.18,1.22,1.12] },
      { id: "SKU-1004", name: "27\" 4K IPS Monitor", category: "Electronics", supplierId: "SUP-01", zone: "Electronics Vault C", stock: 0, onOrder: 8, reorderPoint: 28, avgDaily: 3.9, unitCost: 13200, price: 21490, leadTime: 10, moq: 8, lotSize: 4, volumeM3: 0.042, shelfLife: 730, sold30d: 119, trendPct: 11.5, seasonalIndex: [0.95,0.91,0.96,0.95,0.98,1.00,0.98,1.02,1.08,1.14,1.19,1.10] },
      { id: "SKU-1005", name: "5G Smartphone Neo", category: "Electronics", supplierId: "SUP-02", zone: "Electronics Vault C", stock: 24, onOrder: 15, reorderPoint: 58, avgDaily: 9.8, unitCost: 17500, price: 25999, leadTime: 8, moq: 15, lotSize: 5, volumeM3: 0.0032, shelfLife: 540, sold30d: 312, trendPct: 22.8, seasonalIndex: [0.89,0.86,0.93,0.95,0.98,1.01,0.99,1.07,1.11,1.26,1.30,1.18] },
      { id: "SKU-1006", name: "ANC Wireless Earbuds", category: "Electronics", supplierId: "SUP-02", zone: "Electronics Vault C", stock: 88, onOrder: 0, reorderPoint: 68, avgDaily: 12.6, unitCost: 1380, price: 2799, leadTime: 6, moq: 30, lotSize: 15, volumeM3: 0.0014, shelfLife: 540, sold30d: 389, trendPct: 15.1, seasonalIndex: [0.92,0.90,0.96,0.97,1.00,1.03,0.98,1.04,1.08,1.19,1.25,1.16] },

      { id: "SKU-2001", name: "Greek Yogurt Tub 400g", category: "Fresh & Dairy", supplierId: "SUP-03", zone: "Cold-Chain Zone B", stock: 64, onOrder: 40, reorderPoint: 155, avgDaily: 48.0, unitCost: 88, price: 165, leadTime: 2, moq: 60, lotSize: 20, volumeM3: 0.0019, shelfLife: 16, sold30d: 1410, trendPct: 12.3, seasonalIndex: [0.90,0.94,1.04,1.12,1.18,1.14,1.02,0.98,0.96,0.94,0.92,0.90] },
      { id: "SKU-2002", name: "Almond Milk Unsweetened", category: "Fresh & Dairy", supplierId: "SUP-03", zone: "Cold-Chain Zone B", stock: 210, onOrder: 0, reorderPoint: 120, avgDaily: 31.0, unitCost: 122, price: 220, leadTime: 3, moq: 48, lotSize: 12, volumeM3: 0.0024, shelfLife: 24, sold30d: 928, trendPct: 9.7, seasonalIndex: [0.92,0.96,1.05,1.10,1.15,1.12,1.00,0.97,0.95,0.94,0.92,0.92] },
      { id: "SKU-2003", name: "Artisan Sourdough Loaf", category: "Fresh & Dairy", supplierId: "SUP-03", zone: "Cold-Chain Zone B", stock: 0, onOrder: 30, reorderPoint: 62, avgDaily: 24.5, unitCost: 68, price: 145, leadTime: 2, moq: 40, lotSize: 10, volumeM3: 0.0038, shelfLife: 9, sold30d: 742, trendPct: 6.4, seasonalIndex: [0.96,0.97,0.98,0.99,1.00,1.01,1.02,1.03,1.02,1.02,1.00,1.00] },
      { id: "SKU-2004", name: "Cold-Pressed Juice Pack", category: "Fresh & Dairy", supplierId: "SUP-03", zone: "Cold-Chain Zone B", stock: 340, onOrder: 0, reorderPoint: 110, avgDaily: 26.0, unitCost: 96, price: 185, leadTime: 3, moq: 36, lotSize: 12, volumeM3: 0.0028, shelfLife: 14, sold30d: 765, trendPct: -3.2, seasonalIndex: [0.82,0.88,1.06,1.18,1.26,1.22,1.08,1.00,0.94,0.90,0.84,0.82] },

      { id: "SKU-3001", name: "Merino Wool Sweater", category: "Apparel", supplierId: "SUP-04", zone: "Ambient Rack A", stock: 26, onOrder: 0, reorderPoint: 64, avgDaily: 7.5, unitCost: 910, price: 1999, leadTime: 11, moq: 24, lotSize: 12, volumeM3: 0.0085, shelfLife: 365, sold30d: 246, trendPct: 24.6, seasonalIndex: [1.38,1.16,0.82,0.62,0.52,0.50,0.55,0.68,0.92,1.18,1.42,1.55] },
      { id: "SKU-3002", name: "Dry-Fit Running Tee", category: "Apparel", supplierId: "SUP-04", zone: "Ambient Rack A", stock: 260, onOrder: 0, reorderPoint: 105, avgDaily: 19.2, unitCost: 290, price: 699, leadTime: 8, moq: 50, lotSize: 25, volumeM3: 0.0036, shelfLife: 540, sold30d: 584, trendPct: 5.8, seasonalIndex: [0.86,0.92,1.08,1.18,1.22,1.16,1.04,1.00,0.94,0.88,0.86,0.86] },
      { id: "SKU-3003", name: "Stretch Everyday Chinos", category: "Apparel", supplierId: "SUP-04", zone: "Ambient Rack A", stock: 34, onOrder: 20, reorderPoint: 78, avgDaily: 10.6, unitCost: 620, price: 1499, leadTime: 9, moq: 30, lotSize: 15, volumeM3: 0.0068, shelfLife: 540, sold30d: 329, trendPct: 10.4, seasonalIndex: [0.94,0.92,0.98,1.00,1.02,0.98,0.96,1.02,1.06,1.12,1.14,1.06] },
      { id: "SKU-3004", name: "Quilted Travel Jacket", category: "Apparel", supplierId: "SUP-04", zone: "Bulk Mezzanine D", stock: 165, onOrder: 0, reorderPoint: 45, avgDaily: 4.8, unitCost: 1380, price: 2999, leadTime: 13, moq: 18, lotSize: 6, volumeM3: 0.019, shelfLife: 365, sold30d: 142, trendPct: 17.0, seasonalIndex: [1.45,1.20,0.78,0.56,0.48,0.46,0.52,0.64,0.86,1.22,1.48,1.62] },

      { id: "SKU-4001", name: "Eco Laundry Liquid 2L", category: "Home & Care", supplierId: "SUP-05", zone: "Bulk Mezzanine D", stock: 94, onOrder: 48, reorderPoint: 112, avgDaily: 21.0, unitCost: 210, price: 399, leadTime: 5, moq: 48, lotSize: 24, volumeM3: 0.0094, shelfLife: 365, sold30d: 642, trendPct: 7.2, seasonalIndex: [0.98,0.96,0.99,1.01,1.02,1.00,1.03,1.02,1.01,1.00,0.99,0.99] },
      { id: "SKU-4002", name: "HEPA Air Filter Cartridge", category: "Home & Care", supplierId: "SUP-05", zone: "Bulk Mezzanine D", stock: 14, onOrder: 0, reorderPoint: 46, avgDaily: 8.8, unitCost: 520, price: 1149, leadTime: 7, moq: 24, lotSize: 12, volumeM3: 0.016, shelfLife: 730, sold30d: 278, trendPct: 21.3, seasonalIndex: [1.22,1.10,0.96,0.88,0.86,0.88,0.84,0.86,0.94,1.14,1.28,1.30] },
      { id: "SKU-4003", name: "Bamboo Kitchen Towels 6pk", category: "Home & Care", supplierId: "SUP-05", zone: "Bulk Mezzanine D", stock: 410, onOrder: 0, reorderPoint: 95, avgDaily: 16.0, unitCost: 162, price: 329, leadTime: 6, moq: 60, lotSize: 20, volumeM3: 0.0128, shelfLife: 730, sold30d: 472, trendPct: 2.1, seasonalIndex: [0.98,0.97,1.00,1.00,1.01,1.00,1.00,1.00,1.01,1.02,1.01,1.00] },
      { id: "SKU-4004", name: "Aroma Diffuser Refill Oil", category: "Home & Care", supplierId: "SUP-05", zone: "Ambient Rack A", stock: 28, onOrder: 20, reorderPoint: 60, avgDaily: 11.4, unitCost: 185, price: 399, leadTime: 5, moq: 40, lotSize: 10, volumeM3: 0.0012, shelfLife: 365, sold30d: 356, trendPct: 13.8, seasonalIndex: [1.04,0.98,0.96,0.94,0.95,0.94,0.96,0.98,1.02,1.10,1.12,1.10] },
    ];

    const suppliers = [
      { id: "SUP-01", name: "Apex Tech Distributors", category: "Electronics", contact: "Vikram Mehta", email: "orders@apextech.in", leadTime: 8, reliability: 96, onTimePct: 94, spendYtd: 1840000, status: "Preferred" },
      { id: "SUP-02", name: "NovaGadget Supply Co.", category: "Electronics", contact: "Riya Sharma", email: "b2b@novagadget.in", leadTime: 7, reliability: 92, onTimePct: 89, spendYtd: 1290000, status: "Active" },
      { id: "SUP-03", name: "FreshChain Organics", category: "Fresh & Dairy", contact: "Karan Nair", email: "logistics@freshchain.in", leadTime: 2, reliability: 98, onTimePct: 97, spendYtd: 760000, status: "Preferred" },
      { id: "SUP-04", name: "LoomCraft Apparel Ltd.", category: "Apparel", contact: "Sneha Verma", email: "dispatch@loomcraft.in", leadTime: 10, reliability: 88, onTimePct: 85, spendYtd: 980000, status: "Watchlist" },
      { id: "SUP-05", name: "GreenHome Essentials", category: "Home & Care", contact: "Aditya Rao", email: "supply@greenhome.in", leadTime: 6, reliability: 95, onTimePct: 93, spendYtd: 640000, status: "Active" },
    ];

    const zones = [
      { id: "ZN-A", name: "Ambient Rack A", capacityM3: 6.5, temp: "18–24°C", type: "General Apparel & Home" },
      { id: "ZN-B", name: "Cold-Chain Zone B", capacityM3: 3.2, temp: "2–6°C", type: "Refrigerated Fresh & Dairy" },
      { id: "ZN-C", name: "Electronics Vault C", capacityM3: 4.5, temp: "20°C (Dry)", type: "High-Value Secured" },
      { id: "ZN-D", name: "Bulk Mezzanine D", capacityM3: 13.5, temp: "Ambient", type: "Bulky & Seasonal Stock" },
    ];

    const promotions = [
      { id: "PRM-01", name: "Year-End Tech Blitz", category: "Electronics", discountPct: 18, upliftPct: 42, roi: 2.8, spend: 185000, incrementalRev: 518000, status: "Active", dates: "Dec 18 – Dec 28" },
      { id: "PRM-02", name: "Winter Warmth Edit", category: "Apparel", discountPct: 15, upliftPct: 36, roi: 2.4, spend: 92000, incrementalRev: 220800, status: "Active", dates: "Dec 10 – Jan 05" },
      { id: "PRM-03", name: "Fresh Morning Bundle", category: "Fresh & Dairy", discountPct: 10, upliftPct: 24, roi: 1.9, spend: 44000, incrementalRev: 83600, status: "Completed", dates: "Nov 15 – Nov 30" },
      { id: "PRM-04", name: "Festive Flash Sale", category: "Electronics", discountPct: 22, upliftPct: 58, roi: 3.2, spend: 260000, incrementalRev: 832000, status: "Completed", dates: "Oct 20 – Oct 31" },
      { id: "PRM-05", name: "Clean Home Weekend", category: "Home & Care", discountPct: 12, upliftPct: 28, roi: 2.1, spend: 38000, incrementalRev: 79800, status: "Planned", dates: "Jan 10 – Jan 14" },
    ];

    const salesSeries = {
      monthlyLabels: MONTHS,
      monthlyActual: [1180000, 1120000, 1290000, 1340000, 1410000, 1380000, 1460000, 1540000, 1620000, 1890000, 2040000, 1980000],
      monthlyForecast: [1200000, 1140000, 1270000, 1360000, 1390000, 1410000, 1480000, 1520000, 1650000, 1860000, 2010000, 2090000],
      days30Labels: Array.from({ length: 15 }, (_, i) => `Dec ${i * 2 + 1}`),
      days30Actual: [54000, 58000, 52000, 61000, 65000, 69000, 63000, 72000, 76000, 71000, 84000, 88000, 82000, 91000, 89000],
      days30Forecast: [56000, 57000, 55000, 60000, 64000, 68000, 65000, 70000, 75000, 73000, 82000, 86000, 85000, 90000, 94000],
      days7Labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      days7Actual: [68400, 64200, 71800, 75400, 89200, 102400, 94600],
      days7Forecast: [67000, 66000, 72500, 76000, 87000, 99500, 96000],
    };

    const activities = [
      { id: "ACT-1", type: "alert", title: "Out of stock alert triggered for 27\" 4K IPS Monitor (SKU-1004)", time: "12 mins ago" },
      { id: "ACT-2", type: "ai", title: "Ensemble Forecast updated 30-day demand predictions (94.2% WMAPE acc.)", time: "48 mins ago" },
      { id: "ACT-3", type: "po", title: "Incoming PO #PO-4821 (+40 units Greek Yogurt) marked in transit", time: "2 hours ago" },
      { id: "ACT-4", type: "promo", title: "Year-End Tech Blitz campaign lifted Electronics demand by +42%", time: "5 hours ago" },
      { id: "ACT-5", type: "storage", title: "Bulk Mezzanine D crossed 78% utilization warning threshold", time: "Yesterday" },
    ];

    const settings = {
      orgName: "SmartStock Retail Corp.",
      userName: "Arjun Patel",
      currency: "₹",
      budgetLimit: 1850000,
      serviceLevel: 0.95,
      allocationStrategy: "balanced",
      lowStockBufferPct: 20,
      defaultLeadBuffer: 1,
      notifyLowStock: true,
      notifyExpiry: true,
      notifyBudget: true,
      modelName: "Ensemble AI",
      horizonDays: 30,
      promoUpliftPct: 0,
    };

    const approvedOrders = {};
    const rejectedOrders = {};

    return { products, suppliers, zones, promotions, salesSeries, activities, settings, approvedOrders, rejectedOrders, unreadAlerts: 4 };
  }

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.products) && parsed.settings) {
          return parsed;
        }
      }
    } catch (_) { /* ignore storage errors */ }
    return buildInitialState();
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) { /* ignore quota errors */ }
  }

  function getState() { return state; }

  function reset() {
    state = buildInitialState();
    save();
    return state;
  }

  function addActivity(type, title) {
    state.activities.unshift({
      id: "ACT-" + Date.now(),
      type,
      title,
      time: "Just now",
    });
    if (state.activities.length > 18) state.activities.length = 18;
    save();
  }

  function fmtMoney(val, compact = false) {
    const cur = state.settings.currency || "₹";
    const n = Number(val || 0);
    if (compact) {
      if (Math.abs(n) >= 1e7) return `${cur}${(n / 1e7).toFixed(2)}Cr`;
      if (Math.abs(n) >= 1e5) return `${cur}${(n / 1e5).toFixed(2)}L`;
      if (Math.abs(n) >= 1e3) return `${cur}${(n / 1e3).toFixed(1)}k`;
    }
    return `${cur}${Math.round(n).toLocaleString("en-IN")}`;
  }

  function fmtNum(val, d = 0) {
    return Number(val || 0).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function getStatus(p) {
    if (p.stock <= 0) return "Out of Stock";
    if (p.stock <= p.reorderPoint) return "Low Stock";
    if (p.stock > p.avgDaily * 45) return "Overstock";
    return "In Stock";
  }

  function getStatusBadge(status) {
    if (status === "Out of Stock") return `<span class="badge badge-red">Out of Stock</span>`;
    if (status === "Low Stock") return `<span class="badge badge-amber">Low Stock</span>`;
    if (status === "Overstock") return `<span class="badge badge-purple">Overstock</span>`;
    return `<span class="badge badge-green">In Stock</span>`;
  }

  function getSupplierName(id) {
    const s = state.suppliers.find((x) => x.id === id);
    return s ? s.name : id;
  }

  function downloadCSV(filename, headers, rows) {
    const escapeCell = (v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [headers.join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return {
    MONTHS,
    getState,
    save,
    reset,
    addActivity,
    fmtMoney,
    fmtNum,
    esc,
    getStatus,
    getStatusBadge,
    getSupplierName,
    downloadCSV,
  };
})();
