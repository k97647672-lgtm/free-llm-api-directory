(() => {
  const input = document.getElementById("discoveredSearch");
  const filter = document.getElementById("discoveredPricingFilter");
  const modality = document.getElementById("discoveredModalityFilter");
  const sort = document.getElementById("discoveredSort");
  const list = document.getElementById("discoveredModelList");
  const count = document.getElementById("discoveredModelCount");
  const updated = document.getElementById("discoveredUpdated");
  const status = document.getElementById("discoveredStatus");
  const comparison = document.getElementById("discoveredComparison");
  if (!input || !filter || !modality || !sort || !list || !count || !updated || !status || !comparison) return;

  let models = [];
  const selected = new Set();
  const money = value => {
    if (typeof value !== "number" || !Number.isFinite(value)) return "Not published";
    return "$" + (value * 1000000).toLocaleString(undefined, {maximumFractionDigits: 4}) + " / 1M tokens";
  };
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
  const priceTotal = model => {
    const p = model.pricing || {};
    return typeof p.promptPerTokenUsd === "number" && typeof p.completionPerTokenUsd === "number"
      ? p.promptPerTokenUsd + p.completionPerTokenUsd : Infinity;
  };
  function renderComparison() {
    const chosen = models.filter(model => selected.has(model.id));
    if (!chosen.length) { comparison.hidden = true; comparison.innerHTML = ""; return; }
    comparison.hidden = false;
    comparison.innerHTML = '<h3>Side-by-side comparison (' + chosen.length + '/3)</h3><table><thead><tr><th>Model</th><th>Context</th><th>Input / 1M</th><th>Output / 1M</th><th>Modalities</th></tr></thead><tbody>' +
      chosen.map(model => '<tr><td><strong>' + escapeHtml(model.name) + '</strong><br><code>' + escapeHtml(model.id) + '</code></td><td>' +
      (model.contextLength ? Number(model.contextLength).toLocaleString() : "Not published") + '</td><td>' +
      money(model.pricing?.promptPerTokenUsd) + '</td><td>' + money(model.pricing?.completionPerTokenUsd) +
      '</td><td>' + escapeHtml((model.modalities || []).join(", ") || "Not published") + '</td></tr>').join("") +
      '</tbody></table>';
  }
  function render() {
    const query = input.value.trim().toLocaleLowerCase();
    const mode = filter.value;
    const media = modality.value;
    const visible = models.filter(model => {
      const haystack = [model.name, model.id, model.publisher, ...(model.modalities || [])].join(" ").toLocaleLowerCase();
      const pricing = model.pricing?.status || "pricing_unknown";
      return (!query || haystack.includes(query)) &&
        (mode === "all" || (mode === "zero" && pricing === "zero_price_candidate") ||
         (mode === "priced" && pricing === "priced") || (mode === "unknown" && pricing === "pricing_unknown")) &&
        (media === "all" || (model.modalities || []).includes(media));
    });
    if (sort.value === "context") visible.sort((a,b) => (b.contextLength || 0) - (a.contextLength || 0) || a.name.localeCompare(b.name));
    else if (sort.value === "price") visible.sort((a,b) => priceTotal(a) - priceTotal(b) || a.name.localeCompare(b.name));
    else visible.sort((a,b) => a.name.localeCompare(b.name));
    count.textContent = visible.length.toLocaleString() + " of " + models.length.toLocaleString() + " discovered models · compare up to 3";
    if (!visible.length) {
      list.innerHTML = '<p class="discovered-empty">No discovered models match these filters.</p>';
      renderComparison();
      return;
    }
    list.innerHTML = visible.slice(0, 100).map(model => {
      const pricing = model.pricing || {};
      const priceLabel = pricing.status === "zero_price_candidate" ? "Zero token-price candidate · verify access" :
        pricing.status === "priced" ? "Published token pricing" : "Pricing not published";
      const checked = selected.has(model.id) ? " checked" : "";
      const disabled = !selected.has(model.id) && selected.size >= 3 ? " disabled" : "";
      return '<article class="discovered-model"><div class="discovered-model-head"><div><h3>' +
        escapeHtml(model.name) + '</h3><code>' + escapeHtml(model.id) + '</code></div><span class="discovered-model-state">' +
        escapeHtml(priceLabel) + '</span></div><div class="discovered-model-meta"><span>Publisher: ' +
        escapeHtml(model.publisher) + '</span><span>Context: ' +
        (model.contextLength ? Number(model.contextLength).toLocaleString() + " tokens" : "Not published") +
        '</span><span>Input: ' + money(pricing.promptPerTokenUsd) +
        '</span><span>Output: ' + money(pricing.completionPerTokenUsd) +
        '</span><span>Modalities: ' + escapeHtml((model.modalities || []).join(", ") || "Not published") +
        '</span></div><p class="discovered-warning">' + escapeHtml(model.warning) +
        '</p><a href="' + escapeHtml(model.source) + '" target="_blank" rel="noreferrer">Source listing ↗</a>' +
        '<div class="discovered-model-actions"><label><input type="checkbox" data-compare-id="' + escapeHtml(model.id) + '"' + checked + disabled + '> Compare</label></div></article>';
    }).join("");
    if (visible.length > 100) list.insertAdjacentHTML("beforeend", '<p class="discovered-empty">Showing the first 100 matches. Refine your search to narrow the results.</p>');
    renderComparison();
  }

  input.addEventListener("input", render);
  filter.addEventListener("change", render);
  modality.addEventListener("change", render);
  sort.addEventListener("change", render);
  list.addEventListener("change", event => {
    const checkbox = event.target.closest("[data-compare-id]");
    if (!checkbox) return;
    const id = checkbox.getAttribute("data-compare-id");
    if (checkbox.checked && selected.size < 3) selected.add(id);
    else selected.delete(id);
    render();
  });
  fetch("discovered-models.json", {cache:"no-cache"})
    .then(response => { if (!response.ok) throw new Error("HTTP " + response.status); return response.json(); })
    .then(data => {
      if (!data || data.schemaVersion !== 1 || !Array.isArray(data.models)) throw new Error("Invalid catalogue format");
      models = data.models;
      const generated = data.generatedAt ? new Date(data.generatedAt) : null;
      updated.textContent = generated && !Number.isNaN(generated.getTime()) ? generated.toLocaleString() : "Not provided";
      const ageHours = generated ? (Date.now() - generated.getTime()) / 3600000 : Infinity;
      const freshness = ageHours <= 48 ? "Fresh snapshot" : "Snapshot may be stale";
      status.textContent = (data.notice || "Discovery data; verify provider terms.") + " " + freshness +
        (generated ? " · generated " + updated.textContent : "");
      if (ageHours > 48) status.classList.add("discovered-status-stale");
      render();
    })
    .catch(() => {
      count.textContent = "Catalogue unavailable";
      status.textContent = "The discovered catalogue has not been generated yet. The verified directory remains available.";
      list.innerHTML = '<p class="discovered-empty">Live discovery data is temporarily unavailable. Try again after the next successful refresh.</p>';
    });
})();