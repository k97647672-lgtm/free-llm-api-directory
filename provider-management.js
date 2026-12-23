(() => {
  const root = document.getElementById("providerManagementList");
  const summary = document.getElementById("providerManagementSummary");
  const search = document.getElementById("providerManagementSearch");
  const endpointFilter = document.getElementById("providerEndpointFilter");
  const freeFilter = document.getElementById("providerFreeFilter");
  if (!root || !summary || !search || !endpointFilter || !freeFilter) return;

  const workflowUrl = "https://github.com/k97647672-lgtm/free-llm-api-directory/actions/workflows/manual-provider-endpoint-test.yml";
  let providers = [];
  let verification = [];
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
  const label = value => String(value || "not_tested").replaceAll("_", " ");
  const statusClass = value => value === "passed" || value === "verified" || value === "reviewed"
    ? "provider-status-passed" : value === "failed" || value === "stale" ? "provider-status-failed" : "";
  function recordFor(id) {
    return verification.find(item => item.providerId === id) || {
      documentationStatus:"listed_not_reviewed", endpointStatus:"not_tested",
      freeAccessStatus:"not_tested", verification:{}
    };
  }
  function renderSummary() {
    summary.innerHTML = [
      [providers.length, "Providers tracked"],
      [verification.filter(item => item.endpointStatus === "passed").length, "Endpoints passed"],
      [verification.filter(item => item.documentationStatus === "reviewed").length, "Docs reviewed"],
      [verification.filter(item => item.freeAccessStatus === "verified").length, "Free access verified"]
    ].map(([value, caption]) => '<div><strong>' + value + '</strong><span>' + caption + '</span></div>').join("");
  }
  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const endpoint = endpointFilter.value;
    const free = freeFilter.value;
    const visible = providers.filter(provider => {
      const record = recordFor(provider.id);
      const models = provider.models || [];
      const haystack = [provider.id, provider.name, ...models.flatMap(model => [model.id, model.model, model.name])].join(" ").toLocaleLowerCase();
      return (!query || haystack.includes(query)) &&
        (endpoint === "all" || record.endpointStatus === endpoint) &&
        (free === "all" || record.freeAccessStatus === free);
    });
    if (!visible.length) {
      root.innerHTML = '<p class="empty">No providers match these filters.</p>';
      return;
    }
    root.innerHTML = visible.map(provider => {
      const record = recordFor(provider.id);
      const audit = record.verification || {};
      const result = audit.lastEndpointTestResult;
      const models = (provider.models || []).filter(model => ["openai", "google"].includes(model.apiStyle));
      const modelOptions = models.map(model => '<option value="' + escapeHtml(model.id) + '">' +
        escapeHtml(model.name || model.id) + ' · ' + escapeHtml(model.id) + '</option>').join("");
      const evidence = (audit.evidenceUrls || provider.sources || [provider.docsUrl]).filter(Boolean).slice(0, 3)
        .map(url => '<a href="' + escapeHtml(url) + '" target="_blank" rel="noreferrer">Evidence ↗</a>').join("");
      const resultText = result
        ? escapeHtml(result.status) + ' · HTTP ' + escapeHtml(result.httpStatus ?? "—") +
          ' · ' + escapeHtml(result.latencyMs ?? "—") + ' ms · ' +
          escapeHtml(result.requestCount || 1) + ' request · ' +
          escapeHtml(result.regionSource || "region unknown")
        : "No endpoint test recorded yet.";
      return '<article class="provider-management-card"><h3>' + escapeHtml(provider.name) +
        '</h3><code>' + escapeHtml(provider.id) + '</code><div class="provider-management-statuses">' +
        '<div class="provider-management-status"><small>DOCUMENTATION</small><b class="' +
        statusClass(record.documentationStatus) + '">' + escapeHtml(label(record.documentationStatus)) + '</b></div>' +
        '<div class="provider-management-status"><small>ENDPOINT</small><b class="' +
        statusClass(record.endpointStatus) + '">' + escapeHtml(label(record.endpointStatus)) + '</b></div>' +
        '<div class="provider-management-status"><small>FREE ACCESS</small><b class="' +
        statusClass(record.freeAccessStatus) + '">' + escapeHtml(label(record.freeAccessStatus)) + '</b></div></div>' +
        '<div class="provider-test-result">' + resultText +
        (audit.lastEndpointTestAt ? '<br>Last tested: ' + escapeHtml(audit.lastEndpointTestAt) : '') + '</div>' +
        '<div class="provider-evidence">' + (evidence || '<span>No evidence links recorded.</span>') + '</div>' +
        '<p><a href="https://github.com/k97647672-lgtm/free-llm-api-directory/blob/main/provider-verification.json" target="_blank" rel="noreferrer">View verification registry on GitHub ↗</a></p>' +
        '<div class="provider-model-row"><select class="provider-model-select" data-provider-model="' +
        escapeHtml(provider.id) + '" aria-label="Choose model to test for ' + escapeHtml(provider.name) + '">' +
        (modelOptions || '<option value="">No supported model protocol</option>') + '</select>' +
        '<button class="provider-copy-inputs" type="button" data-copy-provider="' + escapeHtml(provider.id) +
        '" ' + (models.length ? '' : 'disabled') + '>Copy test inputs</button></div>' +
        '<p class="hint">One request · 32 output-token cap · 15-second timeout · no retries.</p>' +
        '<a href="' + workflowUrl + '" target="_blank" rel="noreferrer">Open manual test workflow ↗</a></article>';
    }).join("");
  }
  root.addEventListener("click", async event => {
    const button = event.target.closest("[data-copy-provider]");
    if (!button) return;
    const providerId = button.dataset.copyProvider;
    const select = root.querySelector('[data-provider-model="' + CSS.escape(providerId) + '"]');
    if (!select?.value) return;
    const text = "provider_id=" + providerId + "\nmodel_id=" + select.value;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied ✓";
      setTimeout(() => { button.textContent = "Copy test inputs"; }, 1300);
    } catch {
      button.textContent = text;
    }
  });
  search.addEventListener("input", render);
  endpointFilter.addEventListener("change", render);
  freeFilter.addEventListener("change", render);
  Promise.all([fetch("providers.json"), fetch("provider-verification.json")])
    .then(async ([catalogueResponse, verificationResponse]) => {
      if (!catalogueResponse.ok || !verificationResponse.ok) throw new Error("Could not load provider verification data.");
      const [catalogue, data] = await Promise.all([catalogueResponse.json(), verificationResponse.json()]);
      providers = catalogue.providers || [];
      verification = data.providers || [];
      renderSummary();
      render();
    })
    .catch(error => { root.innerHTML = '<p class="empty">' + escapeHtml(error.message) + '</p>'; });
})();
