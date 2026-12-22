/* Reusable Chart.js wrapper with clean lifecycle cleanup & SaaS styling */
window.Charts = (() => {
  const instances = {};

  const PALETTE = {
    blue: "#2563eb",
    blueSoft: "rgba(37, 99, 235, 0.12)",
    purple: "#7c3aed",
    purpleSoft: "rgba(124, 58, 237, 0.12)",
    emerald: "#059669",
    emeraldSoft: "rgba(5, 150, 105, 0.14)",
    amber: "#d97706",
    rose: "#e11d48",
    slate: "#64748b",
  };

  function destroyAll() {
    Object.keys(instances).forEach((k) => {
      try { instances[k].destroy(); } catch (_) {}
      delete instances[k];
    });
  }

  function render(canvasId, config) {
    const el = document.getElementById(canvasId);
    if (!el) return null;

    if (typeof window.Chart === "undefined") {
      const parent = el.parentElement;
      if (parent) {
        parent.innerHTML = `<div class="chart-fallback">Interactive Chart.js visualization requires an internet connection to load the Chart.js CDN. All KPIs, tables, filters, and optimizers continue to work offline.</div>`;
      }
      return null;
    }

    if (instances[canvasId]) {
      instances[canvasId].destroy();
      delete instances[canvasId];
    }

    const baseOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            color: "#334155",
            font: { family: "Inter, sans-serif", size: 12, weight: "600" },
            boxWidth: 12,
            usePointStyle: true,
          },
        },
        tooltip: {
          backgroundColor: "#0f1b33",
          titleColor: "#f8fafc",
          bodyColor: "#e2e8f0",
          padding: 10,
          cornerRadius: 8,
          borderColor: "rgba(148,163,184,0.2)",
          borderWidth: 1,
        },
      },
      scales: config.type === "doughnut" || config.type === "pie" || config.type === "radar"
        ? undefined
        : {
            x: {
              grid: { display: false },
              ticks: { color: "#64748b", font: { family: "Inter, sans-serif", size: 11.5 } },
            },
            y: {
              grid: { color: "#edf1f7" },
              ticks: { color: "#64748b", font: { family: "Inter, sans-serif", size: 11.5 } },
            },
          },
    };

    const mergedOptions = {
      ...baseOptions,
      ...(config.options || {}),
      plugins: {
        ...baseOptions.plugins,
        ...((config.options && config.options.plugins) || {}),
      },
      scales: config.options && config.options.scales
        ? config.options.scales
        : baseOptions.scales,
    };

    instances[canvasId] = new Chart(el.getContext("2d"), {
      type: config.type,
      data: config.data,
      options: mergedOptions,
    });
    return instances[canvasId];
  }

  return { PALETTE, destroyAll, render };
})();
