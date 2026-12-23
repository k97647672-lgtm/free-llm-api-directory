const state={data:null,status:"all",lang:"en",benchmarks:[]};
const $=id=>document.getElementById(id);
const translations={
 en:{navDirectory:"Directory",navCompare:"Compare",navStart:"Quick start",navConfig:"Config generator",navPlay:"Playground",eyebrow:"INDEPENDENT DEVELOPER RESOURCE",heroTitle:"Find a free LLM API.<br><em>Start building today.</em>",heroDesc:"Compare real free tiers, signup friction, model limits and ready-to-use endpoints — without digging through pricing pages.",searchPlaceholder:"Search providers, models, modalities…",modelsListed:"models listed",providersTracked:"providers tracked",updated:"Updated",alwaysFree:"RECURRING FREE ACCESS",alwaysFreeSub:"Free models and free tiers; quotas apply",noCard:"NO CARD REQUIRED",noCardSub:"Based on published signup requirements",formatsSub:"Popular coding tools supported",directoryTitle:"Browse free API providers",directoryDesc:"Filter by access type, cost and capabilities. Always verify live quotas before shipping.",lastRefresh:"Last refreshed",all:"All",freeModels:"Free models",freeTier:"Free tier",trial:"Trials",developerAccess:"Developer access",legacyRestricted:"Legacy / restricted",anyCard:"Any card requirement",noCardOpt:"No card",cardRequired:"Card required",anyModality:"Any modality",strictFree:"Recurring free access only",disclaimer:"Free access is not a promise of uptime or production capacity. Quotas, model IDs and signup checks can change without notice.",compareTitle:"Compare the details",compareDesc:"A quick view of the trade-offs that matter before you integrate.",quickTitle:"Quick start for beginners",quickDesc:"From zero to your first API call in a few minutes.",step1Title:"Choose a provider",step1Text:"Start with a free tier or free model. Check whether the provider requires billing details or identity verification.",step2Title:"Create an API key",step2Text:"Use the direct key link in the provider card. Treat the key like a password — never commit it to Git.",step3Title:"Set your endpoint",step3Text:"Copy the base URL and exact model ID. Most providers here support OpenAI-compatible chat completions.",step4Title:"Make a test call",step4Text:"Use the playground below or the provider's official SDK. Monitor quota and errors in its console.",configTitle:"Generate your tool config",configDesc:"Choose a coding tool and provider, then copy the settings. Replace the key placeholder locally.",toolLabel:"Coding tool",providerLabel:"Provider / model",keyLabel:"API key placeholder",keyHint:"This is only a placeholder in generated text. Do not paste a real secret here.",playTitle:"Private-key playground",playDesc:"Send a test prompt directly from your browser to an OpenAI-compatible endpoint.",browserOnly:"Browser only",privacyHint:"Your key is used only for this request in this tab. It is not sent to this directory's server or saved in local storage. The provider receives your prompt and key. Browser CORS restrictions may prevent some APIs from responding.",response:"RESPONSE",contributeTitle:"Keep the free AI ecosystem transparent.",contributeDesc:"Provider terms change. Update the structured data and submit a review so developers can make informed choices."},
 zh:{navDirectory:"API目录",navCompare:"对比",navStart:"快速入门",navConfig:"配置生成器",navPlay:"在线测试",eyebrow:"独立开发者资源",heroTitle:"寻找免费的 LLM API。<br><em>今天就开始构建。</em>",heroDesc:"比较免费额度、注册要求、模型限制和 API 地址，无需翻阅复杂的价格页面。",searchPlaceholder:"搜索服务商、模型、模态…",modelsListed:"个模型",providersTracked:"个服务商",updated:"更新于",alwaysFree:"持续免费访问",alwaysFreeSub:"免费模型和免费层级；受配额限制",noCard:"无需信用卡",noCardSub:"根据公开注册要求",formatsSub:"支持常用编程工具",directoryTitle:"浏览免费 API 服务商",directoryDesc:"按访问类型、费用和能力筛选。正式使用前请核实实时配额。",lastRefresh:"最近刷新",all:"全部",freeModels:"免费模型",freeTier:"免费层级",trial:"试用",developerAccess:"开发者访问",legacyRestricted:"旧版 / 受限",anyCard:"信用卡要求",noCardOpt:"无需信用卡",cardRequired:"需要信用卡",anyModality:"任意模态",strictFree:"仅限持续免费访问",disclaimer:"免费访问不代表保证正常运行或可用于生产。配额、模型 ID 和注册要求可能随时变化。",compareTitle:"详细对比",compareDesc:"集成前快速了解关键差异。",quickTitle:"新手快速入门",quickDesc:"几分钟内完成首次 API 调用。",step1Title:"选择服务商",step1Text:"从免费层级或免费模型开始，确认是否需要账单信息或身份验证。",step2Title:"创建 API 密钥",step2Text:"使用服务商卡片中的密钥链接。像密码一样保护密钥，切勿提交到 Git。",step3Title:"设置端点",step3Text:"复制基础 URL 和准确模型 ID。",step4Title:"发送测试请求",step4Text:"使用下方 Playground 或官方 SDK，并在控制台监控配额。",configTitle:"生成工具配置",configDesc:"选择编程工具和服务商，复制配置并在本地替换密钥占位符。",toolLabel:"编程工具",providerLabel:"服务商 / 模型",keyLabel:"API 密钥占位符",keyHint:"这里只会生成占位符，请勿粘贴真实密钥。",playTitle:"私密密钥 Playground",playDesc:"从浏览器直接向兼容 OpenAI 的端点发送测试提示。",browserOnly:"仅浏览器",privacyHint:"密钥仅用于当前标签页中的请求，不会发送到本站服务器或保存到本地存储。服务商会收到提示词和密钥。浏览器 CORS 限制可能阻止部分 API 响应。",response:"响应",contributeTitle:"让免费 AI 生态保持透明。",contributeDesc:"服务条款会变化。更新结构化数据并提交审核，帮助开发者做出明智选择。"},
 ja:{navDirectory:"API一覧",navCompare:"比較",navStart:"クイックスタート",navConfig:"設定ジェネレーター",navPlay:"プレイグラウンド",eyebrow:"独立開発者向けリソース",heroTitle:"無料の LLM API を探そう。<br><em>今日から開発を開始。</em>",heroDesc:"無料枠、登録条件、モデル制限、API エンドポイントを簡単に比較できます。",searchPlaceholder:"プロバイダー、モデル、モダリティを検索…",modelsListed:"モデル",providersTracked:"プロバイダー",updated:"更新日",alwaysFree:"継続的な無料アクセス",alwaysFreeSub:"無料モデルと無料プラン。利用上限があります",noCard:"カード不要",noCardSub:"公開されている登録条件に基づく",formatsSub:"主要なコーディングツールに対応",directoryTitle:"無料 API プロバイダー",directoryDesc:"アクセス種別、料金、機能で絞り込み。利用前に最新の上限を確認してください。",lastRefresh:"最終更新",all:"すべて",freeModels:"無料モデル",freeTier:"無料プラン",trial:"トライアル",developerAccess:"開発者アクセス",legacyRestricted:"旧版 / 制限あり",anyCard:"カード要件",noCardOpt:"カード不要",cardRequired:"カード必須",anyModality:"すべてのモダリティ",strictFree:"継続的な無料アクセスのみ",disclaimer:"無料アクセスは稼働率や本番利用を保証しません。上限、モデル ID、登録条件は予告なく変更されます。",compareTitle:"詳細を比較",compareDesc:"統合前に重要な違いを確認できます。",quickTitle:"初心者向けクイックスタート",quickDesc:"数分で最初の API 呼び出しを実行。",step1Title:"プロバイダーを選ぶ",step1Text:"無料プランまたは無料モデルから開始し、請求情報や本人確認の要否を確認します。",step2Title:"API キーを作成",step2Text:"カードのキーリンクを使用。パスワードと同様に保護し、Git に登録しないでください。",step3Title:"エンドポイントを設定",step3Text:"Base URL と正確なモデル ID をコピーします。",step4Title:"テストする",step4Text:"下の Playground または公式 SDK を使い、コンソールで上限を確認します。",configTitle:"ツール設定を生成",configDesc:"ツールとプロバイダーを選択して設定をコピー。キーはローカルで置き換えます。",toolLabel:"コーディングツール",providerLabel:"プロバイダー / モデル",keyLabel:"API キーのプレースホルダー",keyHint:"生成テキスト用の仮文字列です。実際の秘密鍵を入力しないでください。",playTitle:"プライベート Playground",playDesc:"ブラウザーから OpenAI 互換エンドポイントへテストを送信します。",browserOnly:"ブラウザー内のみ",privacyHint:"キーはこのタブのリクエストにのみ使用され、当サイトのサーバーへ送信・保存されません。プロバイダーにはプロンプトとキーが送信されます。CORS により応答できない API もあります。",response:"レスポンス",contributeTitle:"無料 AI エコシステムの透明性を守ろう。",contributeDesc:"条件は変更されます。構造化データを更新してレビューを提出してください。"},
 ko:{navDirectory:"API 디렉터리",navCompare:"비교",navStart:"빠른 시작",navConfig:"설정 생성기",navPlay:"플레이그라운드",eyebrow:"독립 개발자 리소스",heroTitle:"무료 LLM API 찾기.<br><em>오늘 바로 개발을 시작하세요.</em>",heroDesc:"무료 제공량, 가입 조건, 모델 한도와 API 엔드포인트를 한곳에서 비교하세요.",searchPlaceholder:"제공업체, 모델, 모달리티 검색…",modelsListed:"개 모델",providersTracked:"개 제공업체",updated:"업데이트",alwaysFree:"지속적인 무료 액세스",alwaysFreeSub:"무료 모델 및 무료 요금제; 사용량 제한 적용",noCard:"카드 불필요",noCardSub:"공개된 가입 요건 기준",formatsSub:"인기 코딩 도구 지원",directoryTitle:"무료 API 제공업체 둘러보기",directoryDesc:"접근 유형, 비용, 기능으로 필터링하세요. 배포 전 실시간 한도를 확인하세요.",lastRefresh:"마지막 갱신",all:"전체",freeModels:"무료 모델",freeTier:"무료 티어",trial:"체험판",developerAccess:"개발자 액세스",legacyRestricted:"레거시 / 제한됨",anyCard:"카드 요건",noCardOpt:"카드 불필요",cardRequired:"카드 필요",anyModality:"모든 모달리티",strictFree:"지속적인 무료 액세스만",disclaimer:"무료 접근은 가동 시간이나 프로덕션 용량을 보장하지 않습니다. 한도와 모델 ID, 가입 요건은 변경될 수 있습니다.",compareTitle:"세부 정보 비교",compareDesc:"통합 전에 중요한 차이를 빠르게 확인하세요.",quickTitle:"초보자 빠른 시작",quickDesc:"몇 분 만에 첫 API 호출을 실행하세요.",step1Title:"제공업체 선택",step1Text:"무료 티어나 무료 모델로 시작하고 결제 정보 또는 본인 확인이 필요한지 확인하세요.",step2Title:"API 키 생성",step2Text:"제공업체 카드의 키 링크를 사용하세요. 비밀번호처럼 보호하고 Git에 커밋하지 마세요.",step3Title:"엔드포인트 설정",step3Text:"Base URL과 정확한 모델 ID를 복사하세요.",step4Title:"테스트 호출",step4Text:"아래 플레이그라운드나 공식 SDK를 사용하고 콘솔에서 한도를 확인하세요.",configTitle:"도구 설정 생성",configDesc:"코딩 도구와 제공업체를 선택한 뒤 설정을 복사하고 로컬에서 키를 교체하세요.",toolLabel:"코딩 도구",providerLabel:"제공업체 / 모델",keyLabel:"API 키 자리표시자",keyHint:"생성 텍스트의 자리표시자일 뿐입니다. 실제 비밀 키를 입력하지 마세요.",playTitle:"개인 키 플레이그라운드",playDesc:"브라우저에서 OpenAI 호환 엔드포인트로 테스트 프롬프트를 보냅니다.",browserOnly:"브라우저 전용",privacyHint:"키는 현재 탭의 요청에만 사용되며 디렉터리 서버로 전송되거나 로컬 저장소에 저장되지 않습니다. 제공업체는 프롬프트와 키를 받습니다. 브라우저 CORS 제한으로 일부 API가 응답하지 않을 수 있습니다.",response:"응답",contributeTitle:"무료 AI 생태계의 투명성을 지켜주세요.",contributeDesc:"제공 조건은 바뀝니다. 구조화된 데이터를 업데이트하고 검토를 제출해 주세요."}
};
function t(k){return (translations[state.lang]&&translations[state.lang][k])||translations.en[k]||k}
function applyLang(){document.documentElement.lang=state.lang;document.querySelectorAll("[data-i18n]").forEach(el=>{let k=el.dataset.i18n;if(translations[state.lang]?.[k])el.innerHTML=translations[state.lang][k]});document.querySelectorAll("[data-i18n-placeholder]").forEach(el=>el.placeholder=t(el.dataset.i18nPlaceholder))}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function allModels(){return state.data.providers.flatMap(p=>p.models.map(m=>({...m,provider:p})))}
function contextTokens(value){const x=String(value||"").replace(/,/g,"").match(/([0-9]+(?:\.[0-9]+)?)\s*(k|m)?\s*tokens?/i);if(!x)return 0;const n=Number(x[1]);return x[2]?.toLowerCase()==="m"?n*1e6:x[2]?.toLowerCase()==="k"?n*1e3:n}
function recommendationScore(m,profile,access){
 let score=45,reasons=[],p=m.provider,recurring=["free_model","free_tier"].includes(m.accessType);
 if(recurring){score+=18;reasons.push("recurring free access")}else if(m.accessType==="trial"||p.status==="trial"){score-=8;reasons.push("temporary trial access")}else if(m.accessType==="legacy_restricted"){score-=24;reasons.push("legacy or restricted listing")}
 if(access==="recurring"&&!recurring)score-=100;
 if(access==="no_card"&&/required/i.test(p.card))score-=18;
 if(/required/i.test(p.card)){score-=4;reasons.push("payment method may be required")}
 const date=Date.parse(state.data.lastRefreshed+"T00:00:00Z"),age=Number.isFinite(date)?Math.max(0,(Date.now()-date)/86400000):999;
 if(age<=30){score+=10;reasons.push("catalogue reviewed recently")}else if(age<=90){score+=5;reasons.push("catalogue review within 90 days")}else{score-=8;reasons.push("catalogue review may be stale")}
 if(/\d/.test(String(m.limits||""))&&!/varies|unknown|not published/i.test(m.limits)){score+=5;reasons.push("published limit information")}
 const name=(m.name+" "+m.model+" "+m.id).toLowerCase(),mods=(m.modalities||[]).join(" ").toLowerCase();
 if(profile==="coding"&&/code|coder|coding|dev|program/i.test(name)){score+=18;reasons.push("coding-oriented model name")}
 if(profile==="reasoning"&&/reason|think|r1|o[0-9]|deepseek|glm/i.test(name)){score+=15;reasons.push("reasoning-oriented model name")}
 if(profile==="long_context"&&contextTokens(m.context)>=128000){score+=22;reasons.push("published context of at least 128K")}
 if(profile==="multimodal"&&/image|audio|video/i.test(mods)){score+=20;reasons.push("listed multimodal capability")}
 if(profile==="general"&&/flash|instruct|chat|general/i.test(name)){score+=5;reasons.push("general-assistant naming signal")}
 const measured=(state.benchmarks||[]).find(r=>r.providerId===p.id&&r.modelId===m.id)||null;
 const measuredAt=measured?.lastTestedAt?Date.parse(measured.lastTestedAt):NaN;
 const measuredFresh=Number.isFinite(measuredAt)&&(Date.now()-measuredAt)<=14*86400000;
 const measuredComparable=!!measured&&measured.sampleCount>=15&&measuredFresh;
 return {score:Math.max(0,Math.min(100,score)),reasons,measuredReliability:measured,measuredFresh,measuredComparable}
}
function renderRecommendations(){
 if(!state.data)return;const profile=$("recommendationProfile").value,access=$("recommendationAccess").value;
 const ranked=allModels().map(m=>({model:m,...recommendationScore(m,profile,access)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||(b.measuredComparable?(b.measuredReliability?.score??-1):-1)-(a.measuredComparable?(a.measuredReliability?.score??-1):-1)||a.model.provider.name.localeCompare(b.model.provider.name)).slice(0,5);
 $("recommendationResults").innerHTML=ranked.length?ranked.map((x,i)=>{
  const reliability=x.measuredReliability?('Measured reliability '+x.measuredReliability.score+'/100 · '+x.measuredReliability.confidence+' confidence · n='+x.measuredReliability.sampleCount+(x.measuredFresh?' · recent':' · stale')):'Reliability not measured';
  const reliabilityClass=x.measuredComparable?'measured-reliability':'unmeasured-reliability';
  return `<article class="recommendation-card"><div class="recommendation-rank">#${i+1} · WORKLOAD FIT ${x.score}/100</div><h3>${escapeHtml(x.model.name)}</h3><p class="recommendation-provider">${escapeHtml(x.model.provider.name)} · ${escapeHtml(x.model.accessLabel||x.model.accessType||"Access unclassified")}</p><p class="recommendation-model"><code>${escapeHtml(x.model.model)}</code></p><p class="recommendation-reliability ${reliabilityClass}">${escapeHtml(reliability)}</p><p class="recommendation-reasons">${escapeHtml(x.reasons.slice(0,3).join(" · ")||"Limited catalogue evidence; verify before choosing.")}</p><a href="${escapeHtml(x.model.provider.docsUrl)}" target="_blank" rel="noreferrer">Official documentation ↗</a></article>`;
 }).join(""):`<div class="empty">No models match this access preference. Try a broader setting.</div>`;
}

async function loadReliabilityBenchmarks(){
 const summary=$("benchmarkSummary"),results=$("benchmarkResults"),updated=$("benchmarkUpdated"),historyEl=$("benchmarkHistory");
 try{
  const response=await fetch("benchmarks/latest.json",{cache:"no-store"});
  if(!response.ok)throw new Error("Benchmark snapshot unavailable");
  const data=await response.json(),rows=Array.isArray(data.results)?data.results:[];
  state.benchmarks=rows;
  if(state.data)renderRecommendations();
  let history={runs:[]};
  try{const hr=await fetch("benchmarks/history.json",{cache:"no-store"});if(hr.ok)history=await hr.json()}catch(_){}
  const runs=Array.isArray(history.runs)?history.runs:[];
  if(data.generatedAt)updated.textContent="Measured "+new Date(data.generatedAt).toLocaleString();
  if(historyEl){
   historyEl.innerHTML=runs.length?runs.slice(-6).reverse().map(run=>'<div class="benchmark-history-row"><strong>'+escapeHtml(new Date(run.generatedAt).toLocaleString())+'</strong><span>'+escapeHtml(String(run.results?.length||0))+' models · '+escapeHtml(run.runId||"run")+'</span></div>').join(""):'<div class="empty">No historical runs yet. Completed benchmark reports will appear here.</div>';
  }
  if(!rows.length){
   summary.innerHTML='<div><strong>Not measured</strong><span>No authenticated benchmark has been run yet.</span></div>';
   results.innerHTML='<div class="empty">No measured results yet. Models without measurements remain unranked. Scheduled measurements require the repository owner to enable bounded testing and configure provider credentials.</div>';
   return;
  }
  summary.innerHTML='<div><strong>'+escapeHtml(String(data.summary?.testedModels??rows.length))+'</strong><span>models tested</span></div><div><strong>'+escapeHtml(String(data.summary?.callsMade??"—"))+'</strong><span>API calls in this run</span></div><div><strong>'+escapeHtml(String(data.summary?.successfulModels??0))+'</strong><span>models with at least one successful call</span></div><div><strong>'+escapeHtml(String(data.method?.repeatsPerTask??"—"))+'</strong><span>repeats per task</span></div>';
  results.innerHTML=rows.map((r,i)=>{
   let previous=null;
   for(let n=runs.length-1;n>=0;n--){
    const run=runs[n];
    if(run.runId===data.runId||run.suiteVersion!==(data.method?.suiteVersion))continue;
    previous=(run.results||[]).find(x=>x.providerId===r.providerId&&x.modelId===r.modelId)||null;
    if(previous)break;
   }
   const delta=previous&&Number.isFinite(Number(previous.score))?Number((r.score-previous.score).toFixed(1)):null;
   const deltaLabel=delta===null?'No prior comparable run':(delta>0?'+':'')+delta+' points vs previous run';
   const tasks=Object.entries(r.taskResults||{}).map(([key,value])=>key+': '+(value.passPct==null?'—':value.passPct+'%')).join(' · ');
   const breakdown=Object.entries(r.scoreBreakdown||{}).map(([key,value])=>key+' '+value).join(' · ');
   return '<article class="benchmark-card"><div class="recommendation-rank">#'+(i+1)+' · MEASURED SCORE</div><h3>'+escapeHtml(r.modelName||r.modelId)+'</h3><p class="recommendation-provider">'+escapeHtml(r.providerName||r.providerId)+' · '+escapeHtml(r.confidence||"low")+' confidence · n='+escapeHtml(String(r.sampleCount||0))+'</p><div class="benchmark-score">'+escapeHtml(String(r.score))+'<small>/100</small></div><p class="benchmark-delta">'+escapeHtml(deltaLabel)+'</p><dl><div><dt>Availability</dt><dd>'+escapeHtml(String(r.availabilityPct))+'%</dd></div><div><dt>Median latency</dt><dd>'+(r.medianLatencyMs==null?'—':escapeHtml(String(r.medianLatencyMs))+' ms')+'</dd></div><div><dt>p95 latency</dt><dd>'+(r.p95LatencyMs==null?'—':escapeHtml(String(r.p95LatencyMs))+' ms')+'</dd></div><div><dt>Protocol integrity</dt><dd>'+escapeHtml(String(r.protocolIntegrityPct))+'%</dd></div><div><dt>Task pass rate</dt><dd>'+escapeHtml(String(r.taskPassPct))+'%</dd></div></dl><p class="recommendation-reasons">Tasks: '+escapeHtml(tasks||"No task breakdown")+'</p><p class="recommendation-reasons">Score: '+escapeHtml(breakdown)+'</p><p class="recommendation-reasons">Last tested: '+escapeHtml(r.lastTestedAt||"unknown")+' · '+escapeHtml((r.errorClasses||[]).join(", ")||"No recorded errors")+'</p></article>';
  }).join("");
 }catch(error){
  summary.innerHTML='<div><strong>Unavailable</strong><span>Could not load benchmark data.</span></div>';
  results.innerHTML='<div class="empty">Benchmark results are currently unavailable. The provider directory and workload-fit recommendations remain available.</div>';
 }
}
let searchSuggestions=[],activeSearchSuggestion=-1;
function hideSearchSuggestions(){
 const box=$("searchSuggestions"),input=$("search");
 if(!box)return;box.hidden=true;box.innerHTML="";input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");activeSearchSuggestion=-1;searchSuggestions=[];
}
function updateSearchSuggestions(){
 const input=$("search"),box=$("searchSuggestions"),q=input.value.trim().toLocaleLowerCase();
 activeSearchSuggestion=-1;input.removeAttribute("aria-activedescendant");
 if(!q||!state.data){hideSearchSuggestions();return}
 const items=[],modalities=new Set();
 state.data.providers.forEach(p=>{
  const providerName=String(p.name||"");
  if([providerName,p.id].filter(Boolean).some(v=>String(v).toLocaleLowerCase().includes(q)))items.push({label:providerName,detail:"Provider",query:providerName});
  (Array.isArray(p.models)?p.models:[]).forEach(m=>{
   const label=String(m.name||m.model||m.id||"");
   if([label,m.model,m.id].filter(Boolean).some(v=>String(v).toLocaleLowerCase().includes(q)))
    items.push({label,detail:providerName+(m.id?" · "+m.id:""),query:label});
   (Array.isArray(m.modalities)?m.modalities:[]).forEach(value=>{
    const modality=String(value||"");
    if(modality.toLocaleLowerCase().includes(q))modalities.add(modality);
   });
  });
 });
 modalities.forEach(value=>items.push({label:value,detail:"Modality",query:value}));
 const seen=new Set();
 searchSuggestions=items.filter(x=>{const k=x.label.toLocaleLowerCase()+"|"+x.detail.toLocaleLowerCase();if(seen.has(k))return false;seen.add(k);return true})
  .sort((a,b)=>a.label.localeCompare(b.label,undefined,{sensitivity:"base"})||a.detail.localeCompare(b.detail,undefined,{sensitivity:"base"})).slice(0,10);
 box.innerHTML=searchSuggestions.length?searchSuggestions.map((x,i)=>'<button type="button" class="search-suggestion" role="option" id="searchSuggestion-'+i+'" aria-selected="false" data-suggestion-index="'+i+'"><span class="search-suggestion-main">'+escapeHtml(x.label)+'</span><span class="search-suggestion-type">'+escapeHtml(x.detail)+'</span></button>').join(""):'<div class="search-suggestion-empty">No matching providers, models or modalities. Try another name or model ID.</div>';
 box.hidden=false;input.setAttribute("aria-expanded","true");
}
function chooseSearchSuggestion(index){
 const item=searchSuggestions[index];if(!item)return;
 $("search").value=item.query;hideSearchSuggestions();render();
 $("directory").scrollIntoView({behavior:"smooth",block:"start"});
}
function moveSearchSelection(delta){
 if(!searchSuggestions.length)return;
 activeSearchSuggestion=activeSearchSuggestion<0?(delta>0?0:searchSuggestions.length-1):(activeSearchSuggestion+delta+searchSuggestions.length)%searchSuggestions.length;
 document.querySelectorAll(".search-suggestion").forEach((el,i)=>{el.setAttribute("aria-selected",String(i===activeSearchSuggestion));if(i===activeSearchSuggestion){$("search").setAttribute("aria-activedescendant",el.id);el.scrollIntoView({block:"nearest"})}});
}
function render(){
 const q=$("search").value.trim().toLowerCase(),card=$("cardFilter").value,mod=$("modalityFilter").value,strict=$("strictFree").checked;
 const accessByStatus={free_models:"free_model",free_tier:"free_tier",developer_access:"developer_access",trial:"trial",legacy_restricted:"legacy_restricted"};
 const accessLabels={free_model:t("freeModels"),free_tier:t("freeTier"),developer_access:t("developerAccess"),trial:t("trial"),legacy_restricted:t("legacyRestricted")};
 const visibleGroups=[];
 state.data.providers.forEach(provider=>{
  const models=(Array.isArray(provider.models)?provider.models:[]).filter(m=>(!q||[provider.name,m.name,m.model,m.id,...(Array.isArray(m.modalities)?m.modalities:[])].join(" ").toLowerCase().includes(q))&&(!mod||mod==="all"||(Array.isArray(m.modalities)?m.modalities:[]).some(x=>String(x).toLowerCase().includes(mod)))&&(!strict||["free_model","free_tier"].includes(m.accessType))&&(state.status==="all"||m.accessType===accessByStatus[state.status]));
  const cardOk=card==="all"||(card==="no"&&!/required/i.test(provider.card))||(card==="yes"&&/required/i.test(provider.card));
  if(!models.length||!cardOk)return;
  const byAccess=new Map();
  models.forEach(model=>{
   const category=model.accessType||"unclassified";
   if(!byAccess.has(category))byAccess.set(category,[]);
   byAccess.get(category).push(model);
  });
  byAccess.forEach((groupModels,accessType)=>visibleGroups.push({provider,accessType,models:groupModels}));
 });
 const visibleProviderCount=new Set(visibleGroups.map(group=>group.provider.id)).size;
 const visibleModelCount=visibleGroups.reduce((n,group)=>n+group.models.length,0);
 $("directoryResultCount").textContent=`Showing ${visibleProviderCount} providers · ${visibleModelCount} models · ${visibleGroups.length} access groups`;
 $("providerGrid").innerHTML=visibleGroups.length?visibleGroups.map(group=>{
  const p=group.provider,models=group.models,category=accessLabels[group.accessType]||"Access unclassified";
  return `<article class="provider-card"><div class="card-top"><div><h3 class="provider-name">${escapeHtml(p.name)}</h3><div class="provider-sub">${escapeHtml(p.signup)}</div></div><span class="status ${group.accessType==="trial"?"trial":""}">${escapeHtml(category)}</span></div><div class="model-list">${models.map(m=>`<div class="model-row"><div><strong>${escapeHtml(m.name)}</strong><code>${escapeHtml(m.model)}</code></div><span class="model-free">${escapeHtml(m.accessLabel||(m.free?"$0 / token":"Access not verified"))}</span></div>`).join("")}</div><div class="detail-grid"><div><small>Card</small><b>${escapeHtml(p.card)}</b></div><div><small>Phone</small><b>${escapeHtml(p.phone)}</b></div><div><small>Context by model</small><b>${models.map(m=>`${escapeHtml(m.name)}: ${escapeHtml(m.context||"Not published")}`).join("<br>")}</b></div><div><small>Rate limits by model</small><b>${models.map(m=>`${escapeHtml(m.name)}: ${escapeHtml(m.limits||"Not published")}`).join("<br>")}</b></div><div><small>Base URL</small><b>${escapeHtml(p.baseUrl)}</b></div><div><small>Signup</small><b>${escapeHtml(p.signup)}</b></div></div><div class="card-bottom"><div class="modalities">${[...new Set(models.flatMap(m=>Array.isArray(m.modalities)?m.modalities:[]))].map(x=>`<span class="tag">${escapeHtml(x)}</span>`).join("")}</div><a class="key-link" href="${escapeHtml(p.keyUrl)}" target="_blank" rel="noreferrer">Get API key ↗</a></div></article>`;
 }).join(""):`<div class="empty">No matching providers. Adjust your search or filters, or use Clear filters to show the full catalogue.</div>`;
 const models=allModels();$("modelCount").textContent=models.length;$("providerCount").textContent=state.data.providers.length;
 $("alwaysFreeCount").textContent=models.filter(m=>["free_model","free_tier"].includes(m.accessType)).length;$("noCardCount").textContent=state.data.providers.filter(p=>/\bno\b.*\b(card|payment method|billing account)\b/i.test(p.card)).length;
 $("updatedAt").textContent=state.data.lastRefreshed;$("refreshDate").textContent=state.data.lastRefreshed;$("footerRefresh").textContent="Data refreshed "+state.data.lastRefreshed;
 $("compareTable").querySelector("tbody").innerHTML=models.map(m=>`<tr><td>${escapeHtml(m.provider.name)}<br><small>${escapeHtml(m.model)}</small></td><td>${escapeHtml(m.accessLabel||(m.free?"$0/token":"Trial / temporary"))}</td><td>${escapeHtml(m.provider.card)}</td><td>${escapeHtml(m.provider.phone)}</td><td>${escapeHtml(m.context)}</td><td>${escapeHtml(m.limits)}</td><td>${escapeHtml(m.modalities.join(", "))}</td></tr>`).join("");
 renderRecommendations();
 populateSelects();
}
function populateSelects(){
 let opts=allModels().map(m=>({label:m.provider.name+" — "+m.name,model:m}));
 $("configModel").innerHTML=opts.map((o,i)=>`<option value="${i}">${escapeHtml(o.label)}</option>`).join("");
 $("playProvider").innerHTML=state.data.providers.filter(p=>p.models.some(m=>m.apiStyle==="openai")).map(p=>`<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");
 $("playProvider").value="groq";$("playProvider").dispatchEvent(new Event("change"));generateConfig();
}
function selectedModel(){return allModels()[Number($("configModel").value)||0]}
function generateConfig(){
 const item=selectedModel();if(!item)return;const p=item.provider,m=item,key=$("keyPlaceholder").value||"YOUR_API_KEY",tool=$("tool").value;let out="",note="";
 const env=`${p.id.toUpperCase().replace(/-/g,"_")}_API_KEY`;
 if(m.apiStyle==="google" && tool==="Cline"){
 out=`Cline → Settings → API Provider → Google Gemini

API Provider: Google Gemini
Gemini API Key: ${key}
Model: ${m.model}

Open Cline settings, select Google Gemini, enter your Google AI Studio API key, and select the model from the Model dropdown.`;
 note="Native Cline Google Gemini setup. No custom base URL is required. If this model is not available in your Cline model dropdown, choose a model currently supported by Cline. Official guide: https://docs.cline.bot/provider-config/google-gemini";
}else if(m.apiStyle==="google"){
 out=`# Google Gemini REST API (not OpenAI-compatible)
curl "https://generativelanguage.googleapis.com/v1beta/models/${m.model}:generateContent" \\
  -H "x-goog-api-key: ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"contents":[{"parts":[{"text":"Hello!"}]}]}'`;
 note="Direct Google Gemini REST API test. This is not an importable configuration for the selected coding tool. Choose Cline to see its native Google Gemini setup.";
}else if(tool==="Cursor"){out=`// Cursor → Settings → Models → OpenAI API key / Override OpenAI Base URL\n{\n  "provider": "openai",\n  "baseURL": "${p.baseUrl}",\n  "apiKey": "${key}",\n  "model": "${m.model}"\n}`;note="Cursor UI labels and custom-provider support vary by release. Enter these values in the model settings; this is a reference snippet, not a guaranteed import file."}
 else if(tool==="Claude Code"){out=`# Anthropic-compatible providers only. This endpoint is OpenAI-style;\n# use a compatible gateway/adapter or choose a provider with Anthropic Messages API.\nexport ANTHROPIC_BASE_URL="${p.baseUrl}"\nexport ANTHROPIC_API_KEY="${key}"\n# Model: ${m.model}`;note="Claude Code expects Anthropic Messages API semantics. Do not assume an OpenAI-compatible endpoint works by changing the URL."}
 else if(tool==="Codex"){out=`# Codex config.toml (custom provider support depends on installed Codex version)\n[model_providers.custom]\nname = "${p.name}"\nbase_url = "${p.baseUrl}"\nenv_key = "${env}"\nwire_api = "chat"\n\n[model]\nmodel = "${m.model}"\nmodel_provider = "custom"\n\n# Set ${env} in your shell to: ${key}`;note="Codex provider schema evolves; verify the current Codex config reference before using."}
 else if(tool==="Aider"){out=`# Shell environment\nexport OPENAI_API_BASE="${p.baseUrl}"\nexport OPENAI_API_KEY="${key}"\n\n# Run\n a ider --model openai/${m.model}`.replace(" a ider","aider");note="Aider uses its OpenAI-compatible model naming convention for compatible endpoints."}
 else if(tool==="Cline"){out=`// Cline → Settings → API Provider → OpenAI Compatible\nAPI Provider: OpenAI Compatible\nBase URL: ${p.baseUrl}\nAPI Key: ${key}\nModel ID: ${m.model}`;note="Enter the values in Cline's OpenAI-compatible provider settings. UI fields may vary by version."}
 else if(tool==="Open WebUI"){out=`# Admin Settings → Connections → OpenAI API\nAPI Base URL: ${p.baseUrl}\nAPI Key: ${key}\nModel ID: ${m.model}`;note="Configure an OpenAI-compatible connection in Open WebUI. Some providers require a trailing /chat/completions path; use the base URL shown by provider docs."}
 else if(tool==="OpenCode"){out=`// opencode.json\n{\n  "$schema": "https://opencode.ai/config.json",\n  "provider": {\n    "custom": {\n      "npm": "@ai-sdk/openai-compatible",\n      "name": "${p.name}",\n      "options": {\n        "baseURL": "${p.baseUrl}",\n        "apiKey": "${key}"\n      },\n      "models": {\n        "${m.model}": { "name": "${m.name}" }\n      }\n    }\n  },\n  "model": "custom/${m.model}"\n}`;note="OpenCode uses provider plugins/adapters. Confirm the provider ID and schema for your installed version."}
 else {out=`# OpenHuman adapter configuration (generic OpenAI-compatible connection)\nprovider: "${p.name}"\nbase_url: "${p.baseUrl}"\napi_key: "${key}"\nmodel: "${m.model}"\nprotocol: "openai-chat-completions"`;note="OpenHuman integrations can differ by distribution. Treat this as a generic adapter template and map fields to your installed build."}
 if(p.accountIdRequired)note+=" Replace {account_id} in the base URL with your Cloudflare Account ID. The API token also needs permission to use Workers AI.";$("outputName").textContent=tool+" · settings";$("configOutput").textContent=out;$("configNote").textContent=note;
}
$("generate").addEventListener("click",generateConfig);$("tool").addEventListener("change",generateConfig);$("configModel").addEventListener("change",generateConfig);$("keyPlaceholder").addEventListener("input",generateConfig);
$("playProvider").addEventListener("change",()=>{let p=state.data.providers.find(x=>x.id===$("playProvider").value);let m=p?.models.find(x=>x.apiStyle==="openai");$("playModel").value=m?.model||"";const needsAccount=!!p?.accountIdRequired;$("playAccountIdLabel").hidden=!needsAccount;$("playAccountId").hidden=!needsAccount;$("playKey").placeholder=p?.apiKeyRequired===false?"Optional API key (free models work anonymously)":"Paste your API key";});
$("runPrompt").addEventListener("click",async()=>{
 const p=state.data.providers.find(x=>x.id===$("playProvider").value),key=$("playKey").value.trim(),model=$("playModel").value.trim(),prompt=$("prompt").value,accountId=$("playAccountId").value.trim();
 if((p.apiKeyRequired!==false&&!key)||!model||!prompt||(p.accountIdRequired&&!accountId)){$("playStatus").textContent=p.accountIdRequired&&!accountId?"Add your Cloudflare Account ID, API token, model and prompt":(p.apiKeyRequired===false?"Add model and prompt":"Add key, model and prompt");return}
 $("runPrompt").disabled=true;$("playStatus").textContent="Sending…";$("responseText").textContent="";
 try{const baseUrl=p.baseUrl.replace("{account_id}",encodeURIComponent(accountId)).replace(/\/$/,"");const r=await fetch(baseUrl+"/chat/completions",{method:"POST",headers:{...(key?{"Authorization":"Bearer "+key}:{}),"Content-Type":"application/json"},body:JSON.stringify({model,messages:[{role:"user",content:prompt}],temperature:.7})});
 const body=await r.json();if(!r.ok)throw new Error(body.error?.message||JSON.stringify(body));$("responseText").textContent=body.choices?.[0]?.message?.content||JSON.stringify(body,null,2);$("playStatus").textContent="HTTP "+r.status}
 catch(e){$("responseText").textContent="Request failed: "+e.message+"\n\nPossible causes: invalid key/model, quota exhausted, endpoint mismatch, or browser CORS policy. Try the provider's official playground or SDK.";$("playStatus").textContent="Error"}
 finally{$("runPrompt").disabled=false}
});
document.querySelectorAll("[data-copy]").forEach(b=>b.addEventListener("click",()=>copyText($("curlCode").textContent,b)));
$("copyConfig").addEventListener("click",()=>copyText($("configOutput").textContent,$("copyConfig")));
function copyText(txt,btn){navigator.clipboard?.writeText(txt).then(()=>{let old=btn.textContent;btn.textContent="Copied ✓";setTimeout(()=>btn.textContent=old,1400)}).catch(()=>{btn.textContent="Select and copy"})}
$("recommendationProfile").addEventListener("change",renderRecommendations);$("recommendationAccess").addEventListener("change",renderRecommendations);
$("search").addEventListener("input",()=>{render();updateSearchSuggestions()});
$("search").addEventListener("focus",updateSearchSuggestions);
$("search").addEventListener("keydown",e=>{if(e.key==="ArrowDown"&& !$("searchSuggestions").hidden){e.preventDefault();moveSearchSelection(1)}else if(e.key==="ArrowUp"&& !$("searchSuggestions").hidden){e.preventDefault();moveSearchSelection(-1)}else if(e.key==="Enter"&&activeSearchSuggestion>=0){e.preventDefault();chooseSearchSuggestion(activeSearchSuggestion)}else if(e.key==="Escape")hideSearchSuggestions()});
$("searchSuggestions").addEventListener("mousedown",e=>e.preventDefault());
$("searchSuggestions").addEventListener("click",e=>{const option=e.target.closest("[data-suggestion-index]");if(option)chooseSearchSuggestion(Number(option.dataset.suggestionIndex))});
document.addEventListener("click",e=>{if(!e.target.closest(".search-wrap"))hideSearchSuggestions()});
$("cardFilter").addEventListener("change",render);$("modalityFilter").addEventListener("change",render);$("strictFree").addEventListener("change",render);
$("clearFilters").addEventListener("click",()=>{$("search").value="";$("cardFilter").value="all";$("modalityFilter").value="all";$("strictFree").checked=false;state.status="all";document.querySelectorAll("#statusFilters button").forEach(x=>x.classList.toggle("active",x.dataset.status==="all"));hideSearchSuggestions();render()});
$("statusFilters").addEventListener("click",e=>{let b=e.target.closest("button[data-status]");if(!b)return;state.status=b.dataset.status;document.querySelectorAll("#statusFilters button").forEach(x=>x.classList.toggle("active",x===b));render()});
$("language").addEventListener("change",e=>{state.lang=e.target.value;applyLang()});$("menu").addEventListener("click",()=>$("nav").classList.toggle("open"));
document.addEventListener("keydown",e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("search").focus()}});
loadReliabilityBenchmarks();
fetch("providers.json").then(r=>{if(!r.ok)throw Error("Could not load providers.json");return r.json()}).then(d=>{state.data=d;render();applyLang()}).catch(e=>{$("providerGrid").innerHTML=`<div class="empty">${escapeHtml(e.message)}. Run this site through a local web server (not file://) so providers.json can load.</div>`});
