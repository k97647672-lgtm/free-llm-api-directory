(() => {
  const root = document.getElementById("providerManagementList");
  const summary = document.getElementById("providerManagementSummary");
  const search = document.getElementById("providerManagementSearch");
  const endpointFilter = document.getElementById("providerEndpointFilter");
  const freeFilter = document.getElementById("providerFreeFilter");
  const language = document.getElementById("language");
  if (!root || !summary || !search || !endpointFilter || !freeFilter) return;

  const workflowUrl = "https://github.com/k97647672-lgtm/free-llm-api-directory/actions/workflows/manual-provider-endpoint-test.yml";
  const registryUrl = "https://github.com/k97647672-lgtm/free-llm-api-directory/blob/main/provider-verification.json";
  const words = {
    en: {\n      navProviders:"Providers", documentation:"DOCUMENTATION", endpoint:"ENDPOINT", freeAccess:"FREE ACCESS",
      eyebrow:"04 / PROVIDER OPERATIONS", title:"Provider management & access verification",
      intro:"Review documentation, one-request endpoint evidence and free-access eligibility independently. API credentials never enter this page.",
      openTester:"Open manual endpoint tester ↗", tracked:"Providers tracked", passed:"Endpoints passed",
      reviewed:"Docs reviewed", freeVerified:"Free access verified", searchPlaceholder:"Search providers or model IDs…",
      searchAria:"Search providers or model IDs", endpointAria:"Filter endpoint status", freeAria:"Filter free access status",
      allEndpoint:"All endpoint states", allFree:"All free-access states", notTested:"Not tested",
      passedState:"Passed", failed:"Failed", stale:"Stale", verified:"Verified", notEligible:"Not eligible",
      loading:"Loading provider verification records…", note:"A successful endpoint test proves only that one small request worked at that time. It does not establish a free tier, remaining quota, production suitability or uptime. Free-access status changes only after separate evidence review.",
      noMatches:"No providers match these filters.", noTest:"No endpoint test recorded yet.",
      http:"HTTP", request:"request", regionUnverified:"runner region unverified", lastTested:"Last tested:",
      evidence:"Evidence ↗", noEvidence:"No evidence links recorded.", viewRegistry:"View verification registry on GitHub ↗",
      chooseModel:"Choose model to test for", noSupported:"No supported model protocol",
      copyInputs:"Copy test inputs", copied:"Copied ✓", copyFailed:"Copy inputs manually",
      testLimits:"One request · 32 output-token cap · 15-second timeout · no retries.",
      openWorkflow:"Open manual test workflow ↗", loadError:"Could not load provider verification data.",
      status_listed_not_reviewed:"Listed, not reviewed", status_reviewed:"Reviewed", status_not_tested:"Not tested",
      status_passed:"Passed", status_failed:"Failed", status_stale:"Stale",
      status_verified:"Verified", status_not_eligible:"Not eligible"
    },
    zh: {\n      navProviders:"提供商", documentation:"文档", endpoint:"端点", freeAccess:"免费访问",
      eyebrow:"04 / 提供商管理", title:"提供商管理与访问验证",
      intro:"分别查看文档审核、单次端点测试证据和免费访问资格。本页面不会接收 API 凭据。",
      openTester:"打开手动端点测试 ↗", tracked:"已跟踪提供商", passed:"端点测试通过",
      reviewed:"已审核文档", freeVerified:"已验证免费访问", searchPlaceholder:"搜索提供商或模型 ID…",
      searchAria:"搜索提供商或模型 ID", endpointAria:"筛选端点状态", freeAria:"筛选免费访问状态",
      allEndpoint:"所有端点状态", allFree:"所有免费访问状态", notTested:"尚未测试",
      passedState:"通过", failed:"失败", stale:"已过期", verified:"已验证", notEligible:"不符合资格",
      loading:"正在加载提供商验证记录…", note:"端点测试成功仅表示当时的一次小请求成功，不代表免费套餐、剩余配额、生产适用性或正常运行时间。免费访问状态必须经过单独的证据审核。",
      noMatches:"没有符合筛选条件的提供商。", noTest:"尚无端点测试记录。",
      http:"HTTP", request:"次请求", regionUnverified:"运行区域未经验证", lastTested:"上次测试：",
      evidence:"证据 ↗", noEvidence:"尚未记录证据链接。", viewRegistry:"在 GitHub 查看验证登记表 ↗",
      chooseModel:"选择要测试的模型：", noSupported:"没有受支持的协议",
      copyInputs:"复制测试输入", copied:"已复制 ✓", copyFailed:"请手动复制测试输入",
      testLimits:"单次请求 · 最多生成 32 个 token · 超时 15 秒 · 不重试。",
      openWorkflow:"打开手动测试工作流 ↗", loadError:"无法加载提供商验证数据。",
      status_listed_not_reviewed:"已列出，未审核", status_reviewed:"已审核", status_not_tested:"尚未测试",
      status_passed:"通过", status_failed:"失败", status_stale:"已过期",
      status_verified:"已验证", status_not_eligible:"不符合资格"
    },
    ja: {\n      navProviders:"プロバイダー", documentation:"ドキュメント", endpoint:"エンドポイント", freeAccess:"無料アクセス",
      eyebrow:"04 / プロバイダー管理", title:"プロバイダー管理とアクセス検証",
      intro:"ドキュメント確認、単一リクエストのエンドポイント証拠、無料アクセス資格を個別に確認できます。このページに API 認証情報は入力しません。",
      openTester:"手動エンドポイントテストを開く ↗", tracked:"追跡中のプロバイダー", passed:"エンドポイント合格",
      reviewed:"確認済みドキュメント", freeVerified:"無料アクセス確認済み", searchPlaceholder:"プロバイダーまたはモデル ID を検索…",
      searchAria:"プロバイダーまたはモデル ID を検索", endpointAria:"エンドポイント状態で絞り込む", freeAria:"無料アクセス状態で絞り込む",
      allEndpoint:"すべてのエンドポイント状態", allFree:"すべての無料アクセス状態", notTested:"未テスト",
      passedState:"合格", failed:"失敗", stale:"期限切れ", verified:"確認済み", notEligible:"対象外",
      loading:"プロバイダー検証記録を読み込み中…", note:"エンドポイントテストの成功は、その時点で小さなリクエストが 1 回成功したことだけを示します。無料枠、残りのクォータ、本番適性、稼働率を保証しません。無料アクセス状態は別途証拠を確認した場合のみ変更されます。",
      noMatches:"条件に一致するプロバイダーはありません。", noTest:"エンドポイントテストの記録はありません。",
      http:"HTTP", request:"リクエスト", regionUnverified:"実行リージョン未検証", lastTested:"最終テスト：",
      evidence:"証拠 ↗", noEvidence:"証拠リンクはまだありません。", viewRegistry:"GitHub で検証レジストリを表示 ↗",
      chooseModel:"テストするモデルを選択：", noSupported:"未対応のプロトコルです",
      copyInputs:"テスト入力をコピー", copied:"コピーしました ✓", copyFailed:"テスト入力を手動でコピーしてください",
      testLimits:"1 リクエスト · 出力上限 32 トークン · タイムアウト 15 秒 · 再試行なし。",
      openWorkflow:"手動テストワークフローを開く ↗", loadError:"プロバイダー検証データを読み込めません。",
      status_listed_not_reviewed:"掲載済み・未確認", status_reviewed:"確認済み", status_not_tested:"未テスト",
      status_passed:"合格", status_failed:"失敗", status_stale:"期限切れ",
      status_verified:"確認済み", status_not_eligible:"対象外"
    },
    ko: {\n      navProviders:"공급자", documentation:"문서", endpoint:"엔드포인트", freeAccess:"무료 액세스",
      eyebrow:"04 / 공급자 관리", title:"공급자 관리 및 액세스 검증",
      intro:"문서 검토, 단일 요청 엔드포인트 증거, 무료 액세스 자격을 각각 확인합니다. 이 페이지에는 API 인증 정보를 입력하지 않습니다.",
      openTester:"수동 엔드포인트 테스터 열기 ↗", tracked:"추적 중인 공급자", passed:"엔드포인트 통과",
      reviewed:"문서 검토 완료", freeVerified:"무료 액세스 검증 완료", searchPlaceholder:"공급자 또는 모델 ID 검색…",
      searchAria:"공급자 또는 모델 ID 검색", endpointAria:"엔드포인트 상태 필터", freeAria:"무료 액세스 상태 필터",
      allEndpoint:"모든 엔드포인트 상태", allFree:"모든 무료 액세스 상태", notTested:"테스트 안 됨",
      passedState:"통과", failed:"실패", stale:"오래됨", verified:"검증됨", notEligible:"대상 아님",
      loading:"공급자 검증 기록을 불러오는 중…", note:"엔드포인트 테스트 성공은 해당 시점에 작은 요청 한 번이 성공했다는 뜻일 뿐입니다. 무료 요금제, 잔여 할당량, 프로덕션 적합성 또는 가동 시간을 보장하지 않습니다. 무료 액세스 상태는 별도 증거 검토 후에만 변경됩니다.",
      noMatches:"필터와 일치하는 공급자가 없습니다.", noTest:"기록된 엔드포인트 테스트가 없습니다.",
      http:"HTTP", request:"회 요청", regionUnverified:"실행 지역 미검증", lastTested:"마지막 테스트:",
      evidence:"증거 ↗", noEvidence:"기록된 증거 링크가 없습니다.", viewRegistry:"GitHub에서 검증 레지스트리 보기 ↗",
      chooseModel:"테스트할 모델 선택:", noSupported:"지원되는 프로토콜이 없습니다",
      copyInputs:"테스트 입력 복사", copied:"복사됨 ✓", copyFailed:"테스트 입력을 직접 복사하세요",
      testLimits:"요청 1회 · 출력 최대 32 토큰 · 시간 제한 15초 · 재시도 없음.",
      openWorkflow:"수동 테스트 워크플로 열기 ↗", loadError:"공급자 검증 데이터를 불러올 수 없습니다.",
      status_listed_not_reviewed:"등록됨, 미검토", status_reviewed:"검토 완료", status_not_tested:"테스트 안 됨",
      status_passed:"통과", status_failed:"실패", status_stale:"오래됨",
      status_verified:"검증됨", status_not_eligible:"대상 아님"
    }
  };

  let currentLang = language?.value || "en";
  let providers = [];
  let verification = [];
  const t = key => (words[currentLang] || words.en)[key] || words.en[key] || key;
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
  const label = value => t("status_" + (value || "not_tested"));
  const statusClass = value => value === "passed" || value === "verified" || value === "reviewed"
    ? "provider-status-passed" : value === "failed" || value === "stale" ? "provider-status-failed" : "";

  function applyLanguage() {
    document.querySelectorAll("[data-pm-i18n]").forEach(el => { el.textContent = t(el.dataset.pmI18n); });
    document.querySelectorAll("[data-pm-placeholder]").forEach(el => { el.placeholder = t(el.dataset.pmPlaceholder); });
    document.querySelectorAll("[data-pm-aria]").forEach(el => { el.setAttribute("aria-label", t(el.dataset.pmAria)); });
    if (providers.length) { renderSummary(); render(); }
  }
  function recordFor(id) {
    return verification.find(item => item.providerId === id) || {
      documentationStatus:"listed_not_reviewed", endpointStatus:"not_tested",
      freeAccessStatus:"not_tested", verification:{}
    };
  }
  function renderSummary() {
    summary.innerHTML = [
      [providers.length, t("tracked")],
      [verification.filter(item => item.endpointStatus === "passed").length, t("passed")],
      [verification.filter(item => item.documentationStatus === "reviewed").length, t("reviewed")],
      [verification.filter(item => item.freeAccessStatus === "verified").length, t("freeVerified")]
    ].map(([value, caption]) => '<div><strong>' + value + '</strong><span>' + escapeHtml(caption) + '</span></div>').join("");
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
      root.innerHTML = '<p class="empty">' + escapeHtml(t("noMatches")) + '</p>';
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
        .map(url => '<a href="' + escapeHtml(url) + '" target="_blank" rel="noreferrer">' + escapeHtml(t("evidence")) + '</a>').join("");
      const resultText = result
        ? escapeHtml(label(result.status)) + ' · ' + t("http") + ' ' + escapeHtml(result.httpStatus ?? "—") +
          ' · ' + escapeHtml(result.latencyMs ?? "—") + ' ms · ' +
          escapeHtml(result.requestCount || 1) + ' ' + escapeHtml(t("request")) + ' · ' +
          escapeHtml(t("regionUnverified"))
        : escapeHtml(t("noTest"));
      return '<article class="provider-management-card"><h3>' + escapeHtml(provider.name) +
        '</h3><code>' + escapeHtml(provider.id) + '</code><div class="provider-management-statuses">' +
        '<div class="provider-management-status"><small>' + escapeHtml(t("documentation")) + '</small><b class="' +
        statusClass(record.documentationStatus) + '">' + escapeHtml(label(record.documentationStatus)) + '</b></div>' +
        '<div class="provider-management-status"><small>' + escapeHtml(t("endpoint")) + '</small><b class="' +
        statusClass(record.endpointStatus) + '">' + escapeHtml(label(record.endpointStatus)) + '</b></div>' +
        '<div class="provider-management-status"><small>' + escapeHtml(t("freeAccess")) + '</small><b class="' +
        statusClass(record.freeAccessStatus) + '">' + escapeHtml(label(record.freeAccessStatus)) + '</b></div></div>' +
        '<div class="provider-test-result">' + resultText +
        (audit.lastEndpointTestAt ? '<br>' + escapeHtml(t("lastTested")) + ' ' + escapeHtml(audit.lastEndpointTestAt) : '') + '</div>' +
        '<div class="provider-evidence">' + (evidence || '<span>' + escapeHtml(t("noEvidence")) + '</span>') + '</div>' +
        '<p><a href="' + registryUrl + '" target="_blank" rel="noreferrer">' + escapeHtml(t("viewRegistry")) + '</a></p>' +
        '<div class="provider-model-row"><select class="provider-model-select" data-provider-model="' +
        escapeHtml(provider.id) + '" aria-label="' + escapeHtml(t("chooseModel")) + ' ' + escapeHtml(provider.name) + '">' +
        (modelOptions || '<option value="">' + escapeHtml(t("noSupported")) + '</option>') + '</select>' +
        '<button class="provider-copy-inputs" type="button" data-copy-provider="' + escapeHtml(provider.id) +
        '" ' + (models.length ? '' : 'disabled') + '>' + escapeHtml(t("copyInputs")) + '</button></div>' +
        '<p class="hint">' + escapeHtml(t("testLimits")) + '</p>' +
        '<a href="' + workflowUrl + '" target="_blank" rel="noreferrer">' + escapeHtml(t("openWorkflow")) + '</a></article>';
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
      button.textContent = t("copied");
      setTimeout(() => { button.textContent = t("copyInputs"); }, 1300);
    } catch {
      button.textContent = t("copyFailed");
    }
  });
  search.addEventListener("input", render);
  endpointFilter.addEventListener("change", render);
  freeFilter.addEventListener("change", render);
  language?.addEventListener("change", () => { currentLang = language.value; applyLanguage(); });
  applyLanguage();

  Promise.all([fetch("providers.json"), fetch("provider-verification.json")])
    .then(async ([catalogueResponse, verificationResponse]) => {
      if (!catalogueResponse.ok || !verificationResponse.ok) throw new Error("verification-data");
      const [catalogue, data] = await Promise.all([catalogueResponse.json(), verificationResponse.json()]);
      providers = catalogue.providers || [];
      verification = data.providers || [];
      renderSummary();
      render();
    })
    .catch(() => { root.innerHTML = '<p class="empty">' + escapeHtml(t("loadError")) + '</p>'; });
})();
