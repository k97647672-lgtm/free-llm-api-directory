(() => {
  const input = document.getElementById("discoveredSearch");
  const filter = document.getElementById("discoveredPricingFilter");
  const list = document.getElementById("discoveredModelList");
  const count = document.getElementById("discoveredModelCount");
  const updated = document.getElementById("discoveredUpdated");
  const status = document.getElementById("discoveredStatus");
  if (!input || !filter || !list || !count || !updated || !status) return;

  let models = [];
  const money = value => {
    if (typeof value !== "number" || !Number.isFinite(value)) return "Not published";
    return "$" + (value * 1000000).toLocaleString(undefined, {maximumFractionDigits: 4}) + " / 1M tokens";
  };
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);

  function render() {
    const query = input.value.trim().toLocaleLowerCase();
    const mode = filter.value;
    const visible = models.filter(model => {
      const haystack = [model.name, model.id, model.publisher, ...(model.modalities || [])].join(" ").toLocaleLowerCase();
      const pricing = model.pricing?.status || "pricing_unknown";
      return (!query || haystack.includes(query)) &&
        (mode === "all" || (mode === "zero" && pricing === "zero_price_candidate") ||
         (mode === "priced" && pricing === "priced") ||
         (mode === "unknown" && pricing === "pricing_unknown"));
    });
    count.textContent = visible.length.toLocaleString() + " of " + models.length.toLocaleString() + " discovered models";
    if (!visible.length) {
      list.innerHTML = '<p class="discovered-empty">No discovered models match these filters.</p>';
      return;
    }
    list.innerHTML = visible.slice(0, 100).map(model => {
      const pricing = model.pricing || {};
      const priceLabel = pricing.status === "zero_price_candidate" ? "Zero token-price candidate · verify access" :
        pricing.status === "priced" ? "Published token pricing" : "Pricing not published";
      return '<article class="discovered-model"><div class="discovered-model-head"><div><h3>' +
        escapeHtml(model.name) + '</h3><code>' + escapeHtml(model.id) + '</code></div><span class="discovered-model-state">' +
        escapeHtml(priceLabel) + '</span></div><div class="discovered-model-meta"><span>Publisher: ' +
        escapeHtml(model.publisher) + '</span><span>Context: ' +
        (model.contextLength ? Number(model.contextLength).toLocaleString() + " tokens" : "Not published") +
        '</span><span>Input: ' + money(pricing.promptPerTokenUsd) +
        '</span><span>Output: ' + money(pricing.completionPerTokenUsd) +
        '</span><span>Modalities: ' + escapeHtml((model.modalities || []).join(", ") || "Not published") +
        '</span></div><p class="discovered-warning">' + escapeHtml(model.warning) +
        '</p><a href="' + escapeHtml(model.source) + '" target="_blank" rel="noreferrer">Source listing ↗</a></article>';
    }).join("");
    if (visible.length > 100) list.insertAdjacentHTML("beforeend", '<p class="discovered-empty">Showing the first 100 matches. Refine your search to narrow the results.</p>');
  }

  input.addEventListener("input", render);
  filter.addEventListener("change", render);
  fetch("discovered-models.json", {cache:"no-cache"})
    .then(response => { if (!response.ok) throw new Error("HTTP " + response.status); return response.json(); })
    .then(data => {
      if (!data || data.schemaVersion !== 1 || !Array.isArray(data.models)) throw new Error("Invalid catalogue format");
      models = data.models;
      updated.textContent = data.generatedAt ? new Date(data.generatedAt).toLocaleString() : "Not provided";
      status.textContent = data.notice || "Discovery data; verify provider terms.";
      render();
    })
    .catch(() => {
      count.textContent = "Catalogue unavailable";
      status.textContent = "The discovered catalogue has not been generated yet. The verified directory remains available.";
      list.innerHTML = '<p class="discovered-empty">Live discovery data is temporarily unavailable. Try again after the next successful refresh.</p>';
    });
})();