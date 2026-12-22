/* SMARTSTOCK AI — Shared frontend utilities (API, Toasts, Modals, Formatting, Chart.js) */
window.SS = (() => {
  const charts = {};

  function esc(val) {
    return String(val ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }

  function money(val) {
    return "₹" + Number(val || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function moneyCompact(val) {
    const n = Number(val || 0);
    if (Math.abs(n) >= 1e7) return "₹" + (n / 1e7).toFixed(2) + "Cr";
    if (Math.abs(n) >= 1e5) return "₹" + (n / 1e5).toFixed(2) + "L";
    if (Math.abs(n) >= 1e3) return "₹" + (n / 1e3).toFixed(1) + "k";
    return money(n);
  }

  function num(val) {
    return Number(val || 0).toLocaleString("en-IN");
  }

  function tr(key, fallback) {
    return window.I18N ? window.I18N.t(key, fallback) : (fallback || key);
  }

  function statusBadge(status) {
    if (status === "Out of Stock") return `<span class="badge badge-red">${esc(tr("status_out_stock", "Out of Stock"))}</span>`;
    if (status === "Low Stock") return `<span class="badge badge-amber">${esc(tr("status_low_stock", "Low Stock"))}</span>`;
    return `<span class="badge badge-green">${esc(tr("status_in_stock", "In Stock"))}</span>`;
  }

  function urgencyBadge(urgency) {
    if (urgency === "Immediate") return `<span class="badge badge-red">${esc(tr("urgency_immediate", "Immediate"))}</span>`;
    if (urgency === "Urgent") return `<span class="badge badge-amber">${esc(tr("urgency_urgent", "Urgent"))}</span>`;
    if (urgency === "Soon") return `<span class="badge badge-blue">${esc(tr("urgency_soon", "Soon"))}</span>`;
    return `<span class="badge badge-green">${esc(tr("urgency_healthy", "Healthy"))}</span>`;
  }

  function toast(message, kind = "info") {
    if (window.APP_SETTINGS && window.APP_SETTINGS.enable_toast_notifications === false) return;
    const stack = document.getElementById("toastContainer");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  async function api(url, options = {}) {
    const cfg = {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    };
    const resp = await fetch(url, cfg);
    let data = {};
    try { data = await resp.json(); } catch (_) {}
    if (!resp.ok) {
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  }

  function setAlertBadge(count) {
    const el = document.getElementById("sidebarAlertBadge");
    if (!el) return;
    el.textContent = count;
    el.style.display = count > 0 ? "inline-block" : "none";
  }

  function openModal(title, bodyHtml, footerHtml) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = bodyHtml;
    document.getElementById("modalFooter").innerHTML = footerHtml;
    document.getElementById("modalOverlay").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modalOverlay")?.classList.add("hidden");
  }

  function drawChart(canvasId, config) {
    const el = document.getElementById(canvasId);
    if (!el || typeof window.Chart === "undefined") return null;
    if (charts[canvasId]) {
      charts[canvasId].destroy();
    }
    const userOpts = config.options || {};
    const defaultPlugins = {
      legend: {
        labels: {
          color: "#334155",
          font: { family: "Inter, Segoe UI, sans-serif", size: 12, weight: "600" },
          usePointStyle: true,
        },
      },
      tooltip: {
        backgroundColor: "#0f1e3a",
        padding: 10,
        cornerRadius: 8,
      },
    };
    const mergedOptions = {
      responsive: true,
      maintainAspectRatio: false,
      ...userOpts,
      plugins: {
        ...defaultPlugins,
        ...(userOpts.plugins || {}),
      },
    };
    charts[canvasId] = new Chart(el.getContext("2d"), {
      type: config.type,
      data: config.data,
      options: mergedOptions,
    });
    return charts[canvasId];
  }

  function initShell() {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    document.getElementById("mobileMenuBtn")?.addEventListener("click", () => {
      sidebar?.classList.add("open");
      backdrop?.classList.add("show");
    });
    backdrop?.addEventListener("click", () => {
      sidebar?.classList.remove("open");
      backdrop?.classList.remove("show");
    });
    document.getElementById("modalCloseBtn")?.addEventListener("click", closeModal);
    document.getElementById("modalOverlay")?.addEventListener("click", (e) => {
      if (e.target.id === "modalOverlay") closeModal();
    });
  }

  document.addEventListener("DOMContentLoaded", initShell);

  return { esc, money, moneyCompact, num, statusBadge, urgencyBadge, toast, api, setAlertBadge, openModal, closeModal, drawChart };
})();
