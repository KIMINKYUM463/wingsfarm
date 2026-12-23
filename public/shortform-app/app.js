/* 숏폼 스튜디오 화면 (프레임워크 없이 바닐라 JS) */
const S = {
  boot: null,
  filter: { tpl: "all", cat: "all", hook: "all", src: "all", q: "", limit: 60 },
  analysis: {},
  make: freshMake(),
  jobs: [],
  poll: null,
  previewTimer: null,
  lintTimer: null,
};
const CATS = ["과일", "채소", "수산", "축산", "가공"];
const INFO_TPLS = ["고르는법", "보관경고", "손질법", "물량리빌"];
const ROLE_KO = { HOOK: "훅", TIP: "팁", STEP: "단계", WRONG: "X 잘못", RIGHT: "O 정답", COMPARE: "비교", REVEAL: "공개", SHOW: "보여주기", CTA: "마무리" };
const SHOT_KO = { hook: "대표 컷", detail: "클로즈업", crave: "먹는 장면", hero: "진열·상자", hold: "손에 들기", pack: "포장", store: "보관", prep: "손질", origin: "산지 풍경", photo: "상품 사진" };
const VOICE_KO = { narration: "내레이션", talking_head: "사람이 직접 말함", text_only: "자막 + 음악", asmr: "현장 소리(ASMR)" };
const LAYOUT_KO = { letterbox: "위아래 검은 제목형", full: "꽉 찬 화면" };

function freshMake() {
  return {
    tpl: null, ref: null,
    product: { name: "", category: "", origin: "", price: "", unit: "", memo: "", photoData: null },
    info: null,            // 서버에 저장된 상품 정보
    fields: {}, drafted: false, via: null,
    opts: { music: "밝은", voice: "Gemini 여성 · 또렷한", ai_label: true, motion: true, motion_style: "clean", look: "", ucc_who: "man", ucc_role: "auto" },
    mode: "smart", job: null, scene: 0, sceneLocked: false,
    chat: [], lint: [],
  };
}

/* ---------- 도우미 ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hl = (s) => esc(s).replace(/\*([^*]+)\*/g, "<em>$1</em>");
function views(n) {
  n = n || 0;
  if (n >= 1e8) return (n / 1e8).toFixed(1).replace(/\.0$/, "") + "억";
  if (n >= 1e4) return Math.round(n / 1e4).toLocaleString() + "만";
  return n.toLocaleString();
}
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), err ? 5000 : 2600);
}
/* 윙스팜 Next 앱에 이식: /api/shortform 으로 호출 (별도 스튜디오 서버 없음) */
const API = "/api/shortform";
function rewriteMedia(x) {
  if (typeof x === "string") return x.startsWith("/media/") ? API + x : x;
  if (Array.isArray(x)) return x.map(rewriteMedia);
  if (x && typeof x === "object") {
    const o = {};
    for (const [k, v] of Object.entries(x)) o[k] = rewriteMedia(v);
    return o;
  }
  return x;
}
async function api(path, body) {
  // 원본 호출은 /api/bootstrap 형태. 베이스가 이미 /api/shortform 이라 /api 를 한 번 벗긴다
  // → /api/shortform/bootstrap (이중 /api/shortform/api/bootstrap 방지)
  const p = path.startsWith("/api/") ? path.slice(4) : path;
  const r = await fetch(API + p, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `요청 실패 (${r.status})`);
  return rewriteMedia(d);
}
function thumb(id) { return `https://i.ytimg.com/vi/${id}/oar2.jpg`; }
function thumbFallback(img, id) { img.onerror = null; img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`; }
function tplOf(id) { return S.boot.templates[id]; }
function refOf(id) { return S.boot.references.find((r) => r.id === id); }
function hookOf(k) { return S.boot.hooks[k] || { label: k || "기타", formula: "" }; }
function isShoot(t) { return t && t.kind === "촬영"; }
function isClone() { return S.make.tpl === "clone"; }
async function getAnalysis(id) {
  if (S.analysis[id]) return S.analysis[id];
  try { S.analysis[id] = await api("/api/analysis/" + encodeURIComponent(id)); } catch (e) { return null; }
  return S.analysis[id];
}

/* 템플릿 {key|기본값} 채우기 (make_template.py 의 fill 과 같은 규칙) */
function fill(s, ctx) {
  if (typeof s !== "string") return s;
  const re = /\{(\w+)(?:\|([^{}]*))?\}/g;
  for (let i = 0; i < 6; i++) {
    const n = s.replace(re, (_, k, d) => (ctx[k] !== undefined && ctx[k] !== null && ctx[k] !== "" ? String(ctx[k]) : d || ""));
    if (n === s) break;
    s = n;
  }
  return s;
}

/* ---------- 라우팅 ---------- */
function parseHash() {
  const [path, qs] = (location.hash.slice(1) || "/").split("?");
  return { path, q: Object.fromEntries(new URLSearchParams(qs || "")) };
}
function route() {
  const { path, q } = parseHash();
  clearInterval(S.previewTimer);
  const modal = $("#modal");
  if (!modal.hidden) { modal.hidden = true; modal.innerHTML = ""; }
  const nav = path.startsWith("/make") ? "make" : path.startsWith("/templates") ? "templates" : path.startsWith("/jobs") ? "jobs" : path.startsWith("/publish") ? "publish" : path.startsWith("/refs") ? "refs" : "home";
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === nav));
  if (nav === "make") {
    const M = S.make;
    if (q.tpl && q.tpl !== M.tpl) { M.tpl = q.tpl; M.fields = {}; M.drafted = false; M.scene = 0; M.chat = []; M.job = null; }
    if (q.ref !== undefined && q.ref !== (M.ref || "")) {
      M.ref = q.ref || null;
      M.job = null; M.chat = [];
      if (isClone()) { M.fields = {}; M.drafted = false; }
    }
    renderMake();
  } else if (nav === "templates") renderTemplates();
  else if (nav === "jobs") renderJobs();
  else if (nav === "publish") renderPublishPage(q.job);
  else if (nav === "refs") renderRefs();
  else renderHome();
  window.scrollTo(0, 0);
}

/* ---------- 첫 화면: 새 프로젝트 · 저장한 프로젝트 ---------- */
function projectCard(p) {
  const s = p.state || {}, f = s.fields || {};
  const kind = s.tpl === "clone" ? "레퍼런스 복제" : (tplOf(s.tpl) || {}).name || "템플릿 선택 전";
  const prod = S.boot.products.find((x) => x.folder === s.folder);
  const cover = prod && prod.photo ? `url('${esc(prod.photo)}')`
    : s.ref ? `url('${thumb(esc(s.ref))}'),url('https://i.ytimg.com/vi/${esc(s.ref)}/hqdefault.jpg')` : "";
  const steps = [["상품", !!s.folder], ["문구", !!s.drafted || !!f.title1], ["영상", !!s.job]];
  const next = steps.find(([, done]) => !done);
  const left = daysLeft(p);
  const when = new Date(p.updated_at).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `<button type="button" class="proj" data-proj="${esc(p.id)}">
    <span class="proj-cover" ${cover ? `style="background-image:${cover}"` : ""}>${cover ? "" : esc(p.name.trim().slice(0, 1))}</span>
    <span class="proj-body">
      <span class="proj-meta"><b class="proj-name">${esc(p.name)}</b><span class="proj-left ${left <= 2 ? "soon" : ""}">${left}일 남음</span></span>
      <span class="proj-kind">${esc(kind)} · ${when}</span>
      <span class="proj-steps">${steps.map(([label, done]) => `<span class="${done ? "on" : ""}">${label}</span>`).join("")}</span>
      <span class="proj-next">${next ? `${next[0]} 이어서` : "완성본 고치기"} →</span>
    </span>
  </button>`;
}

async function renderHome() {
  $("#app").innerHTML = `
    <h1>숏폼 프로젝트</h1>
    <button type="button" class="proj-new" id="proj-new">
      <span class="plus">＋</span>
      <span class="txt"><b>새 프로젝트 만들기</b><span>상품명만 있으면 시작할 수 있어요</span></span>
      <span class="go">시작하기 →</span>
    </button>
    ${S.boot.keys && !S.boot.keys.openai ? `<p class="key-note">AI 문구와 특징 추천을 쓰려면 OpenAI 키가 필요해요. <a href="/keys?for=shortform" target="_top">키 넣으러 가기</a></p>` : ""}
    <div class="projs-head">
      <h2>저장된 프로젝트 <span id="proj-count"></span></h2>
      <input type="search" id="proj-q" placeholder="프로젝트 이름 찾기" aria-label="프로젝트 이름 찾기" hidden>
    </div>
    <p class="muted projs-note">작업은 자동으로 저장돼요. 마지막 저장 후 7일이 지나면 지워져요.</p>
    <div class="projs" id="proj-list"><span class="muted">불러오는 중…</span></div>`;
  const box = $("#proj-list"), q = $("#proj-q");
  $("#proj-new").onclick = async () => {
    await saveProject(); // 하던 작업을 저장하고 새로 시작
    S.make = freshMake();
    location.hash = "#/make";
  };
  try {
    await projectQueue;
    S.projects = await api("/api/projects");
  } catch (e) {
    box.innerHTML = `<div class="projs-empty">저장한 프로젝트를 불러오지 못했어요. 새로고침해 주세요.</div>`;
    return;
  }
  if (!box.isConnected) return;
  $("#proj-count").textContent = S.projects.length || "";
  q.hidden = S.projects.length < 7; // 몇 개 없을 때는 찾기가 필요 없다
  const draw = () => {
    const list = S.projects.filter((p) => p.name.includes(q.value.trim()));
    box.innerHTML = list.length ? list.map(projectCard).join("")
      : `<div class="projs-empty">${S.projects.length ? "그 이름의 프로젝트가 없어요." : "아직 저장된 프로젝트가 없어요. 위에서 첫 프로젝트를 만들어 보세요."}</div>`;
    box.querySelectorAll("[data-proj]").forEach((b) => b.onclick = () => openProject(S.projects.find((p) => p.id === b.dataset.proj)));
  };
  q.oninput = draw;
  draw();
}

/* ---------- 레퍼런스 ---------- */
function filteredRefs() {
  const f = S.filter, q = f.q.trim();
  return S.boot.references
    .filter((r) => (f.tpl === "all" || r.template === f.tpl) && (f.cat === "all" || r.category === f.cat) &&
      (f.hook === "all" || r.hook === f.hook) && (f.src === "all" || (f.src === "analyzed" ? r.analyzed : r.source === f.src)) &&
      (!q || (r.title + " " + r.item).includes(q)))
    .sort((a, b) => b.views - a.views);
}

function renderRefs() {
  const { references: refs, templates } = S.boot;
  const f = S.filter;
  const list = filteredRefs();
  const count = (key, val) => refs.filter((r) => r[key] === val).length;
  const infoMed = median(refs.filter((r) => INFO_TPLS.includes(r.template)).map((r) => r.views));
  const saleMed = median(refs.filter((r) => r.template === "판매형").map((r) => r.views));
  const nAnalyzed = refs.filter((r) => r.analyzed).length;
  const tplIds = Object.keys(templates).filter((k) => count("template", k));
  const hookIds = Object.keys(S.boot.hooks).filter((k) => count("hook", k));
  const chip = (key, val, label, n) => `<button class="chip ${f[key] === val ? "on" : ""}" data-f="${key}" data-v="${esc(val)}">${esc(label)}${n !== undefined ? `<span class="n">${n}</span>` : ""}</button>`;

  $("#app").innerHTML = `
    <div class="hero">
      <div>
        <p class="kicker">REFERENCE LIBRARY</p>
        <h1>잘 된 숏폼을 분석해서,<br>내 상품으로 다시 만든다</h1>
        <p class="lead">조회수 높은 농수산물 쇼츠 ${refs.length}개를 모았습니다. 영상을 누르면 장면·자막·훅을 분석하고, <b>“이 구조 그대로 내 상품으로”</b>로 같은 흐름의 영상을 만듭니다.</p>
      </div>
      <form class="url-box panel" id="url-form">
        <b>찾은 영상이 있나요?</b>
        <span class="muted">유튜브 쇼츠 주소를 붙여 넣으면 바로 분석해요.</span>
        <div class="url-row"><input type="text" id="url-in" placeholder="https://youtube.com/shorts/..."><button class="btn primary" id="url-go">분석하기</button></div>
      </form>
    </div>
    <div class="insight">
      <div class="panel"><small>라이브러리</small><b>${refs.length}</b><span>직접 고른 ${count("source", "curated")} · 자동 ${count("source", "auto")} · 내가 추가 ${count("source", "user")}</span></div>
      <div class="panel"><small>조회수 중간값</small><b>${views(infoMed)} <em>vs</em> ${views(saleMed)}</b><span>정보형 vs 판매형 · 자동 수집은 1.5만 회 이상</span></div>
    </div>
    <div class="filters">
      <div class="filter-row"><b>찾기</b><input type="text" id="ref-q" value="${esc(f.q)}" placeholder="품목이나 제목 (예: 귤, 손질)" style="max-width:280px">
        <div class="chips">${chip("src", "all", "전체")}${chip("src", "analyzed", "분석 완료", nAnalyzed)}${chip("src", "curated", "직접 고른")}${chip("src", "auto", "자동 수집")}${count("source", "user") ? chip("src", "user", "내가 추가") : ""}</div></div>
      <div class="filter-row"><b>형식</b><div class="chips">${chip("tpl", "all", "전체", refs.length)}${tplIds.map((k) => chip("tpl", k, shortName(k), count("template", k))).join("")}</div></div>
      <div class="filter-row"><b>품목</b><div class="chips">${chip("cat", "all", "전체")}${CATS.filter((c) => count("category", c)).map((c) => chip("cat", c, c, count("category", c))).join("")}</div></div>
      <div class="filter-row"><b>훅</b><div class="chips">${chip("hook", "all", "전체")}${hookIds.map((k) => chip("hook", k, hookOf(k).label, count("hook", k))).join("")}</div></div>
    </div>
    <div class="muted" style="margin-bottom:10px">${list.length}개 · 조회수 순</div>
    <div class="ref-grid">${list.slice(0, f.limit).map(refCard).join("") || `<div class="empty">조건에 맞는 레퍼런스가 없어요.</div>`}</div>
    ${list.length > f.limit ? `<div style="text-align:center;margin-top:20px"><button class="btn" id="more">더 보기 (${list.length - f.limit}개 남음)</button></div>` : ""}`;
  document.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { S.filter[b.dataset.f] = b.dataset.v; S.filter.limit = 60; renderRefs(); }));
  document.querySelectorAll(".ref").forEach((el) => el.addEventListener("click", () => openRef(el.dataset.id)));
  const more = $("#more"); if (more) more.onclick = () => { S.filter.limit += 60; renderRefs(); };
  const qi = $("#ref-q");
  qi.oninput = () => { clearTimeout(qi._t); qi._t = setTimeout(() => { S.filter.q = qi.value; S.filter.limit = 60; renderRefs(); const n = $("#ref-q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 350); };
  $("#url-form").onsubmit = async (e) => {
    e.preventDefault();
    const url = $("#url-in").value.trim(); if (!url) return;
    const b = $("#url-go"); b.disabled = true; b.innerHTML = `<span class="spin"></span> 분석 중…`;
    try {
      const d = await api("/api/analyze", { url });
      S.analysis[d.analysis.meta.id] = d.analysis;
      S.boot.references = (await api("/api/bootstrap")).references;
      openRef(d.analysis.meta.id);
    } catch (err) { toast(err.message, true); }
    b.disabled = false; b.textContent = "분석하기";
  };
}

function shortName(tplId) {
  return { 고르는법: "고르는 법", 보관경고: "보관 경고", 손질법: "손질법", 물량리빌: "개수 공개", 비교: "VS 비교", 짧은루프: "짧은 상품컷", 카드: "사진 카드", 판매형: "판매형", 깎기ASMR: "깎기 ASMR", 현장리포트: "현장 리포트", clone: "레퍼런스 복제" }[tplId] || tplId;
}

function refCard(r) {
  const t = tplOf(r.template);
  return `<div class="ref" data-id="${esc(r.id)}">
    <div class="thumb">
      <img src="${thumb(r.id)}" onerror="thumbFallback(this,'${esc(r.id)}')" alt="" loading="lazy">
      <span class="views ${r.views >= 1e6 ? "big" : ""}">▶ ${views(r.views)}</span>
      ${r.analyzed ? `<span class="tag ana shoot-flag">분석 완료</span>` : isShoot(t) ? `<span class="tag shoot shoot-flag">직접 촬영</span>` : ""}
    </div>
    <div class="body">
      <div class="title">${esc(r.title)}</div>
      <div class="meta"><span class="tag tname">${esc(shortName(r.template))}</span><span class="tag hook">${esc(hookOf(r.hook).label)}</span>${r.item ? `<span class="tag">${esc(r.item)}</span>` : ""}</div>
    </div>
  </div>`;
}

function structure(t) {
  if (t.engine === "short") return ["훅", "산지", "특징 1~3", "먹는 장면", "가격 카드", "주문"];
  if (t.output === "cards") return ["표지", "항목 카드", "마무리 카드"];
  return (t.segments || []).map((s) => {
    if (s.each) return { items: "항목 반복", steps: "단계 반복", wrong: "X 잘못된 방법", right: "O 맞는 방법" }[s.each] || s.each;
    return { HOOK: "훅", CTA: "마무리", REVEAL: "숫자 공개", TIP: s.label ? fill(s.label, { a_name: "A", b_name: "B" }) : "장면" }[s.kind] || s.kind;
  });
}
const structureHtml = (t) => `<div class="structure">${structure(t).map((s) => `<span>${esc(s)}</span>`).join("<i>→</i>")}</div>`;

/* 프레임 묶음(가로로 붙인 장)에서 i번째 칸 / 또는 장면별 키프레임 */
function frameTile(id, i, n = 5, cls = "ftile", keyframe) {
  if (keyframe) {
    return `<div class="${cls}" style="background-image:url('${API}/media/frames/${esc(keyframe)}');background-size:cover;background-position:center"></div>`;
  }
  return `<div class="${cls}" style="background-image:url('${API}/media/frames/${esc(id)}.jpg');background-size:${n * 100}% 100%;background-position:${n > 1 ? (i / (n - 1)) * 100 : 0}% 0"></div>`;
}

function sceneFrame(id, scene, i, n, cls) {
  return frameTile(id, i, n, cls, scene && scene.keyframe);
}

function anatomyHtml(a, id) {
  const sc = a.scenes || [];
  const measured = !!(a.capture && a.capture.mode === "scene_detect") || sc.some((s) => s.measured);
  const labels = a.frames && a.frames.length ? a.frames : (measured ? sc.map((s, i) => `${s.seconds}초`) : ["시작", "25%", "50%", "75%", "표지"]);
  const nFrames = measured && sc.length ? sc.length : labels.length;
  const cap = a.caption || {};
  const chips = [
    measured ? `장면 전환 캡처 ${a.capture ? a.capture.count : sc.length}컷 · 총 ${a.capture ? a.capture.total : sc.reduce((t, s) => t + Number(s.seconds || 0), 0)}초` : null,
    LAYOUT_KO[a.layout] || a.layout, VOICE_KO[a.voice] || a.voice,
    cap.style === "keyword_highlight" ? `핵심어 강조 자막(${{ yellow: "노랑", green: "초록", red: "빨강" }[cap.color] || cap.color})` : cap.style === "none" ? "자막 없음" : "기본 자막",
    a.presenter === "face" ? "얼굴 출연" : a.presenter === "hands" ? "손만 등장" : "사람 없음",
    `${a.setting || ""}`, `템포 ${a.pacing || ""}`, `음악 ${a.music || ""}`,
  ].filter((x) => x && String(x).trim());
  return `<div class="anatomy">
    <h3>${measured ? "장면 전환 캡처 · 구조 분석" : "장면 분석"} <span class="muted">· ${measured ? "컷마다 캡처·초수 실측 후 역할 분석" : "장면 사진과 제목으로 추정"}</span></h3>
    <p style="margin:0 0 8px">${esc(a.summary || "")}</p>
    <div class="chips" style="margin-bottom:10px">${chips.map((c) => `<span class="tag">${esc(c)}</span>`).join("")}</div>
    <div class="frames" style="grid-template-columns:repeat(${nFrames},1fr)">${(measured ? sc : labels).map((l, i) => {
      const scene = measured ? l : sc[i];
      const capLabel = measured ? `${Number(l.seconds).toFixed(1)}초` : labels[i];
      return `<figure>${sceneFrame(id, scene, i, nFrames)}<figcaption>${esc(capLabel)}</figcaption></figure>`;
    }).join("")}</div>
    <ol class="timeline">${sc.map((s) => `<li><span class="role r-${esc(s.role)}">${esc(s.label || ROLE_KO[s.role] || s.role)}</span>
      <div><b>${esc(s.purpose || s.text || "—")}</b>${s.text && s.purpose ? ` <span class="muted">“${esc(s.text)}”</span>` : ""}
      <div class="muted">${esc(SHOT_KO[s.shot] || s.shot)} · <b>${esc(s.seconds)}초</b>${s.measured ? " (실측)" : ""} · ${esc(s.note || "")}</div></div></li>`).join("")}</ol>
    ${(a.why || []).length ? `<h3 style="margin-top:12px">잘 된 이유</h3><ul class="why">${a.why.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
    ${a.copy_style ? `<div class="muted">말투: ${esc(a.copy_style)}</div>` : ""}
  </div>`;
}

async function openRef(id) {
  const r = refOf(id) || { id, title: id, views: 0, template: "고르는법", hook: "", item: "", category: "" };
  const t = tplOf(r.template) || tplOf("고르는법"), h = hookOf(r.hook);
  const m = $("#modal");
  m.innerHTML = `<div class="modal-box">
    <button class="modal-close" aria-label="닫기">×</button>
    <div class="modal-video"><iframe src="https://www.youtube.com/embed/${esc(r.id)}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>
    <div class="modal-info">
      <div><span class="tag tname">${esc(shortName(r.template))}</span> ${r.item ? `<span class="tag">${esc(r.item)} · ${esc(r.category)}</span>` : ""}</div>
      <h2 style="margin:0">${esc(r.title)}</h2>
      <div class="muted">조회수 ${(r.views || 0).toLocaleString()}회 · <a href="https://www.youtube.com/shorts/${esc(r.id)}" target="_blank" rel="noopener">유튜브에서 보기 ↗</a></div>
      <div class="formula"><b>훅 공식 · ${esc(h.label)}</b><p>${esc(h.formula)}</p>${r.why ? `<div class="muted" style="margin-top:4px">${esc(r.why)}</div>` : ""}</div>
      <div id="anatomy"><div class="anatomy"><span class="spin"></span> 분석 결과 불러오는 중…</div></div>
      <div class="cta-row">
        <a class="btn primary big" href="#/make?tpl=clone&ref=${encodeURIComponent(r.id)}">이 구조 그대로 내 상품으로 →</a>
        ${isShoot(t) ? "" : `<a class="btn" href="#/make?tpl=${encodeURIComponent(r.template)}&ref=${encodeURIComponent(r.id)}">‘${esc(shortName(r.template))}’ 템플릿으로</a>`}
      </div>
      ${isShoot(t) ? shootGuide(t) : ""}
    </div>
  </div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ""; };
  $(".modal-close", m).onclick = close;
  m.onclick = (e) => { if (e.target === m) close(); };
  m.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", close));

  const box = $("#anatomy", m);
  const a = await getAnalysis(id);
  if (!box.isConnected) return;
  if (a) { box.innerHTML = anatomyHtml(a, id); return; }
  box.innerHTML = `<div class="anatomy"><b>아직 분석하지 않은 영상이에요.</b>
    <p class="muted" style="margin:4px 0 10px">영상을 받아 <b>장면이 바뀔 때마다 캡처</b>하고 구간 초수를 잰 뒤, 역할·말투를 분석해요. 처음이면 30~90초 걸릴 수 있어요.</p>
    <button class="btn yellow" id="do-ana">장면 캡처 · 분석하기</button></div>`;
  $("#do-ana", m).onclick = async (e) => {
    e.target.disabled = true; e.target.innerHTML = `<span class="spin"></span> 캡처·분석 중…`;
    try {
      const d = await api("/api/analyze", { id });
      S.analysis[id] = d.analysis;
      const rr = refOf(id); if (rr) rr.analyzed = true;
      if (box.isConnected) box.innerHTML = anatomyHtml(d.analysis, id);
    } catch (err) { toast(err.message, true); e.target.disabled = false; e.target.textContent = "다시 시도"; }
  };
}

function shootGuide(t) {
  const guides = {
    깎기ASMR: ["휴대폰을 세로로 고정하고 칼과 손이 화면 가운데 오게 둡니다.", "음악 없이 칼질 소리를 살립니다. 마이크를 칼 가까이.", "통째로 든 모습 2초 → 깎는 장면 10~30초(끊지 않기) → 완성 접시 3초."],
    현장리포트: ["현장 전경 + 질문 자막 (예: 새벽 4시 가락시장 참외 경매)", "경매·선별·포장 손 장면 3~5초씩", "생산자·경매사 한마디. 얼굴이 나오면 신뢰가 크게 올라요."],
  }[t.id] || [];
  return `<div class="formula" style="background:var(--blue-soft)"><b style="color:#2d4f9a">직접 촬영을 추천하는 형식</b>
    <p style="font-weight:500">${guides.map((g, i) => `${i + 1}. ${esc(g)}`).join("<br>")}</p>
    <div class="muted">“이 구조 그대로”를 누르면 AI 장면으로 비슷하게 만들 수 있지만, 실제 촬영본이 훨씬 강해요.</div></div>`;
}

/* ---------- 템플릿 ---------- */
/** output 샘플 mp4는 배포에 없어서, 그 형식 조회수 1위 레퍼런스 썸네일로 대체 */
function tplSample(t) {
  if (t.sample) return t.sample;
  const best = S.boot.references
    .filter((r) => r.template === t.id)
    .sort((a, b) => (b.views || 0) - (a.views || 0))[0];
  return best ? thumb(best.id) : "";
}
function renderTemplates() {
  const ts = Object.values(S.boot.templates);
  const nRef = (id) => S.boot.references.filter((r) => r.template === id).length;
  $("#app").innerHTML = `
    <h1>템플릿</h1>
    <p class="lead">레퍼런스를 형식별로 묶어 만든 영상 틀입니다. 특정 영상의 구조를 그대로 따르고 싶으면 레퍼런스에서 “이 구조 그대로”를 쓰세요.</p>
    <div class="tpl-grid">
      ${ts.map((t) => {
        const sample = tplSample(t);
        return `<div class="panel tpl">
        ${sample && sample.endsWith(".mp4") ? `<video class="sample" src="${sample}" muted loop playsinline preload="metadata" onmouseenter="this.play()" onmouseleave="this.pause()"></video>`
          : sample ? `<img class="sample" src="${sample}" alt="" onerror="thumbFallback(this,'${esc((S.boot.references.find((r)=>r.template===t.id)||{}).id||'')}')">` : `<div class="sample">${isShoot(t) ? "직접 촬영" : "샘플 없음"}</div>`}
        <div>
          <h3>${esc(t.name)}</h3>
          ${isShoot(t) ? `<span class="tag shoot">직접 촬영</span>` : `<span class="tag tname">자동</span>`}
          <p style="margin-top:8px">${esc(t.when || "")}</p>
          ${structureHtml(t)}
          <div class="ev" style="margin-top:8px">근거: ${esc(t.evidence || "")}</div>
          <div class="actions">
            ${nRef(t.id) ? `<button class="btn small" data-reftpl="${esc(t.id)}">레퍼런스 ${nRef(t.id)}개</button>` : ""}
            ${isShoot(t) ? "" : `<a class="btn small primary" href="#/make?tpl=${encodeURIComponent(t.id)}&ref=">만들기</a>`}
          </div>
        </div>
      </div>`;
      }).join("")}
    </div>`;
  document.querySelectorAll("[data-reftpl]").forEach((b) => b.addEventListener("click", () => {
    S.filter = { ...S.filter, tpl: b.dataset.reftpl, cat: "all", hook: "all", src: "all", q: "", limit: 60 }; location.hash = "#/refs";
  }));
}

/* ---------- 만들기 ---------- */
function autoTemplates() { return Object.values(S.boot.templates).filter((t) => !isShoot(t)); }

/* 복제 모드의 가상 템플릿 (화면 칸 정의) */
function cloneTpl() {
  const a = S.make.ref && S.analysis[S.make.ref];
  return {
    id: "clone", name: "레퍼런스 복제", layout: a ? a.layout : "full", title: ["{title1}", "{title2}"], info: "{info}",
    fields: [
      { key: "title1", label: "제목 1줄", type: "text", max: 13, hint: "레퍼런스에 고정 제목이 없으면 비워 두세요" },
      { key: "title2", label: "제목 2줄", type: "text", max: 13 },
      { key: "info", label: "아래 안내 바", type: "text", max: 22 },
    ],
  };
}
function curTpl() { return isClone() ? cloneTpl() : tplOf(S.make.tpl); }

async function renderMake() {
  const M = S.make;
  if (isClone()) {
    if (!M.ref) { M.tpl = "고르는법"; }
    else {
      const prev = S.analysis[M.ref];
      const needCapture = !prev || (!(prev.capture && prev.capture.count) && !(prev.scenes || []).some((s) => s.measured || s.keyframe));
      if (needCapture) {
        $("#app").innerHTML = `<div class="loading"><span class="spin"></span> 레퍼런스 장면을 캡처하고 초수를 재는 중… (처음이면 30~90초)</div>`;
        try {
          const d = await api("/api/analyze", { id: M.ref, force: !S.analysis[M.ref] });
          S.analysis[M.ref] = d.analysis;
          const rr = refOf(M.ref); if (rr) rr.analyzed = true;
        } catch (e) {
          if (!S.analysis[M.ref]) {
            toast(e.message, true); M.tpl = "고르는법";
          } else {
            toast("장면 캡처는 못 했지만, 기존 분석으로 진행해요. " + e.message, true);
          }
        }
      }
    }
  }
  if (!isClone() && (!M.tpl || !tplOf(M.tpl) || isShoot(tplOf(M.tpl)))) M.tpl = "고르는법";
  const t = curTpl();
  if (M.mode === "ai" && !aiAvailable()) M.mode = "smart";
  const a = isClone() ? S.analysis[M.ref] : null;
  if (a && !M.drafted && !M.fields.lines) {
    // 판매 숏폼은 기본 내레이션(TTS). 레퍼런스가 ASMR/자막만이어도 사용자가 직접 '자막+음악만'으로 바꿀 수 있다.
    M.fields = { title1: "", title2: "", info: "", voice_mode: "narration",
      lines: a.scenes.map((s) => ({
        say: "", label: s.label, role: s.role,
        source: s.shot === "origin" ? "stock:origin" : s.shot === "photo" ? "photo:1" : "ai:" + s.shot,
        seconds: s.seconds,
        keyframe: s.keyframe || "",
      })) };
    M.opts.music = a.music && a.music !== "없음" ? a.music : M.opts.music;
    if (M.mode === "ai" && !aiAvailable()) M.mode = "smart";
  }
  const refs = isClone() ? S.boot.references.filter((r) => r.id === M.ref) : S.boot.references.filter((r) => r.template === M.tpl).slice(0, 40);
  if (!isClone() && M.ref && !refs.some((r) => r.id === M.ref)) { const rr = refOf(M.ref); if (rr) refs.unshift(rr); else M.ref = null; }
  const ref = M.ref && refOf(M.ref);
  const products = S.boot.products;

  $("#app").innerHTML = `
    <h1>${isClone() ? "레퍼런스 구조 그대로 만들기" : "영상 제작"}</h1>
    <p class="lead">${isClone() ? "레퍼런스에서 장면이 바뀔 때마다 캡처·초수를 재 둔 구조를 그대로 씁니다. 상품명만 넣으면 그 초수·순서에 맞춰 내 상품 영상이 나와요." : "템플릿 고르기 → 상품명 입력 → AI 문구 초안 확인 → 영상 만들기."} 문구는 초안이니 사실과 다른 부분은 꼭 고쳐 주세요.</p>
    <div class="panel" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;padding:12px 16px">
      <b>프로젝트</b>
      <select id="proj-sel" style="width:auto;max-width:240px"><option value="">저장한 프로젝트 불러오기…</option></select>
      <input type="text" id="proj-name" value="${esc(M.projectName || "")}" placeholder="프로젝트 이름" maxlength="60" style="width:220px">
      <span class="muted" id="proj-msg" style="flex-basis:100%">입력하면 자동 저장돼요. 마지막 저장 후 7일이 지나면 지워져요.</span>
    </div>
    <div class="make">
      <div class="steps">
        <section class="panel step">
          <div class="step-head"><span class="step-num">1</span><h2>${isClone() ? "따라 할 레퍼런스" : "템플릿과 레퍼런스"}</h2></div>
          ${isClone() ? "" : `<div class="pick-row">
            <select id="tpl-sel">${autoTemplates().map((x) => `<option value="${esc(x.id)}" ${x.id === M.tpl ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
            <select id="ref-sel">
              <option value="">레퍼런스 없이 (템플릿 기본 말투)</option>
              ${refs.map((r) => `<option value="${esc(r.id)}" ${r.id === M.ref ? "selected" : ""}>${esc(r.title.slice(0, 34))} · ${views(r.views)}</option>`).join("")}
            </select>
          </div>`}
          ${ref ? `<div class="ref-pick">
              <div class="mini" style="background-image:url('${thumb(ref.id)}'),url('https://i.ytimg.com/vi/${esc(ref.id)}/hqdefault.jpg')"></div>
              <div><b>${esc(ref.title)}</b><span class="muted">${views(ref.views)}회 · ${esc(hookOf(ref.hook).label)} · ${esc(hookOf(ref.hook).formula)}</span></div>
              <button class="btn small" id="ref-view">영상·분석 보기</button>
            </div>` : `<div class="muted">레퍼런스를 고르면 그 영상의 훅 공식으로 문구 초안을 씁니다. 특정 영상의 구조를 그대로 따르려면 <a href="#/refs">레퍼런스</a>에서 “이 구조 그대로”를 누르세요.</div>`}
          ${isClone() && a ? `<div class="clone-sum">${anatomyMini(a)}</div>
            <div style="margin-top:8px"><a class="btn small ghost" href="#/make?tpl=${encodeURIComponent(ref ? ref.template : "고르는법")}&ref=${encodeURIComponent(M.ref)}">대신 일반 템플릿으로 만들기</a></div>`
          : `<div style="margin-top:12px">${structureHtml(t)}</div>
             ${ref ? `<div style="margin-top:8px"><a class="btn small ghost" href="#/make?tpl=clone&ref=${encodeURIComponent(ref.id)}">이 레퍼런스 구조 그대로 만들기로 바꾸기</a></div>` : ""}`}
        </section>

        <section class="panel step">
          <div class="step-head"><span class="step-num">2</span><h2>상품</h2>
            <div class="right">${products.length ? `<select id="prod-sel" style="width:auto">
              <option value="">새 상품</option>
              ${products.map((p) => `<option value="${esc(p.folder)}" ${M.info && M.info.folder === p.folder ? "selected" : ""}>${esc(p.name)} (${esc(p.category || "")}${p.cached.length ? ` · AI 장면 ${p.cached.length}개` : ""})</option>`).join("")}
            </select>` : ""}</div>
          </div>
          <div class="grid2">
            <div class="field"><label>상품명 *</label><input type="text" id="p-name" value="${esc(M.product.name)}" placeholder="예: 제주 노지감귤"></div>
            <div class="field"><label>분류</label><select id="p-cat"><option value="">자동</option>${CATS.map((c) => `<option ${M.product.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
            <div class="field"><label>산지 <span class="cnt">선택</span></label><input type="text" id="p-origin" value="${esc(M.product.origin)}" placeholder="예: 제주 서귀포"></div>
            <div class="field"><label>구성 <span class="cnt">선택</span></label><input type="text" id="p-unit" value="${esc(M.product.unit)}" placeholder="예: 5kg 한 박스 (40~50과)"></div>
            <div class="field"><label>판매가 (원) <span class="cnt">선택</span></label><input type="number" id="p-price" value="${esc(M.product.price)}" placeholder="19900"></div>
            <div class="field full"><label>판매자 메모 <span class="cnt">AI가 참고하는 사실 정보</span></label><textarea id="p-memo" placeholder="예: 껍질이 얇고 당도가 높은 편. 주문 다음 날 수확해서 보냄. 한 박스 약 45개.">${esc(M.product.memo)}</textarea>
              <div style="margin-top:8px"><button type="button" class="btn small" id="trait-btn">✨ 품목 특징 추천받기</button> <span class="muted" id="trait-msg">누른 특징만 메모에 들어가요.</span></div>
              <div class="chips" id="trait-chips" style="margin-top:8px"></div></div>
            <details class="field full" ${photoUrl() ? "open" : ""}>
              <summary style="cursor:pointer;font-weight:700">＋ 직접 사진 넣기 <span class="muted">· 선택 (안 넣으면 자동)</span></summary>
              <label class="drop" id="drop" style="margin-top:8px">
                <div class="ph" id="ph" style="${photoUrl() ? `background-image:url('${photoUrl()}')` : ""}">${photoUrl() ? "" : "＋"}</div>
                <div><b>사진을 끌어다 놓거나 눌러서 고르세요</b><div class="muted">실제 상품 사진을 넣으면 영상이 실물과 더 똑같아져요.</div></div>
                <input type="file" id="photo" accept="image/*" hidden>
              </label>
            </details>
          </div>
          <div style="display:flex;gap:10px;align-items:center;margin-top:14px">
            <button class="btn primary" id="save-prod">${M.info ? "상품 정보 다시 저장" : "상품 저장"}</button>
            <span class="muted" id="save-msg"></span>
          </div>
          ${M.info ? `<div class="ident">✓ <b>${esc(M.info.name)}</b> · ${esc(M.info.category)}${M.info.en_name ? ` · AI용 설명: <i>${esc(M.info.en_name)}</i>` : ""}${M.info.look ? `<br>${esc(M.info.look)}` : ""}${M.info.traits ? `<br><b>AI가 채운 품목 특징</b> · ${esc(M.info.traits)}<br><span class="muted">틀린 내용이 있으면 판매자 메모에 바르게 적어 주세요.</span>` : ""}${M.info.cached.length ? `<br>이미 만든 AI 장면 ${M.info.cached.length}개는 다시 쓰고 비용이 들지 않아요.` : ""}</div>
          ${assetsPanelHtml(M.info)}
          ${S.boot.engine === "web" ? "" : `<div class="plan-cta"><div><b>한 편씩 말고, 일주일치를 한 번에</b><div class="muted">Claude가 분석해 둔 레퍼런스 중 이 상품에 맞는 5편을 골라 요일별로 기획하고 모두 만들어요.</div></div>
            <button class="btn yellow" id="plan-btn">✨ 일주일치 기획하기</button></div>`}
          ${M.info.auto_photo ? `<div class="lint" style="margin-top:8px"><b>사진을 자동으로 채웠어요 · ${M.info.auto_photo === "reuse" ? "예전에 올린 같은 품목 사진" : M.info.auto_photo === "web" ? "인터넷 무료 사진" : "AI가 그린 사진"}</b><div>실제 파는 상품과 다르면 위 칸에 직접 찍은 사진을 올리고 다시 저장해 주세요.</div></div>` : ""}
          ${M.info.real_photo === false ? `<div class="lint" style="margin-top:8px"><b>⚠ 올린 이미지가 실제 사진이 아니라 그림(일러스트)으로 보여요.</b><div>AI 장면이 실물과 달라질 수 있어요. 휴대폰으로 찍은 실제 상품 사진을 올리면 훨씬 정확해요.</div></div>` : ""}` : ""}
        </section>

        <section class="panel step ${M.info ? "" : "locked"}" id="step3">
          <div class="step-head"><span class="step-num">3</span><h2>${isClone() ? "장면별 문장" : "문구"}</h2>
            <div class="right"><button class="btn yellow" id="draft">${M.drafted ? "AI 초안 다시 쓰기" : isClone() ? "Claude가 내 상품으로 다시 쓰기" : "AI 문구 초안 만들기"}</button></div>
          </div>
          ${!M.info ? `<div class="locked-hint">2단계에서 <b>상품 저장</b>을 누르면 열려요.</div>` : ""}
          ${M.drafted ? `<div class="draft-note">${M.via === "규칙" ? "AI 연결이 안 돼서 규칙 문구만 채웠어요. 직접 고치거나 <a href='/keys?for=shortform' target='_top'>OpenAI 키</a>를 확인한 뒤 다시 눌러 주세요." : M.via === "이전 작업" ? "이전에 만든 영상의 문구예요." : `AI가 쓴 초안이에요${M.via ? ` (${esc(M.via)})` : ""}. 숫자·산지·보관법처럼 사실 확인이 필요한 말은 꼭 확인해 주세요. <b>*별표*</b>로 감싼 단어는 강조색으로 나와요.`}</div>` : `<div class="muted" style="margin-bottom:10px">초안 없이 직접 써도 돼요. <b>*별표*</b>로 감싼 단어는 영상에서 강조색으로 나와요. AI 장면 영상은 FAL_KEY가 필요하고, 문구 초안은 OpenAI 키로도 됩니다.</div>`}
          <div class="grid2" id="fields"></div>
          <div id="lint"></div>
        </section>

        <section class="panel step ${M.info ? "" : "locked"}" id="step4">
          <div class="step-head"><span class="step-num">4</span><h2>영상 만들기</h2></div>
          <div class="looks">
            <div class="look ${!M.opts.look ? "on" : ""}" data-look=""><b>기본 편집</b><span>위에서 고른 채우기 방식 그대로 자막·음성을 입혀요.</span></div>
            <div class="look ${M.opts.look === "origin" ? "on" : ""} ${replicateOn() ? "" : "disabled"}" data-look="origin"><b>산지 사진 → 영상</b><span>${replicateOn() ? "밭에서 찍은 사진처럼 만든 뒤 그 사진을 영상으로 바꾸고, 가운데에 짧은 글자를 올려요. 올린 영상이 있으면 구도를 참고해요." : "REPLICATE_API_TOKEN이 있어야 해요."}</span></div>
            <div class="look ${M.opts.look === "farmer" ? "on" : ""} ${replicateOn() ? "" : "disabled"}" data-look="farmer"><b>농부 소개 · 시댄스 2.5</b><span>${replicateOn() ? "농부가 상품을 들고 장면 대사를 말해요. 목소리는 영상 안에 들어가고, 가운데 글자도 올라가요." : "REPLICATE_API_TOKEN이 있어야 해요."}</span></div>
            <div class="look ${M.opts.look === "ucc" ? "on" : ""} ${replicateOn() ? "" : "disabled"}" data-look="ucc"><b>UCC · 시니어 소개</b><span>${replicateOn() ? "한국 남자 또는 여자 시니어(농부·어부)가 상품을 소개해요. 시댄스 2.5로 15초, 480p로 만들어요." : "REPLICATE_API_TOKEN이 있어야 해요."}</span></div>
          </div>
          <div class="opts" id="ucc-opts" ${M.opts.look === "ucc" ? "" : "hidden"}>
            <label>인물 <select id="o-ucc-who">
              <option value="man" ${M.opts.ucc_who !== "woman" ? "selected" : ""}>한국 남자 시니어</option>
              <option value="woman" ${M.opts.ucc_who === "woman" ? "selected" : ""}>한국 여자 시니어</option>
            </select></label>
            <label>역할 <select id="o-ucc-role">
              <option value="auto" ${!M.opts.ucc_role || M.opts.ucc_role === "auto" ? "selected" : ""}>상품에 맞게 (수산은 어부)</option>
              <option value="farmer" ${M.opts.ucc_role === "farmer" ? "selected" : ""}>농부</option>
              <option value="fisher" ${M.opts.ucc_role === "fisher" ? "selected" : ""}>어부</option>
            </select></label>
          </div>
          <div class="modes">
            <div class="mode ${M.mode === "smart" ? "on" : ""}" data-mode="smart"><b>똑똑하게 채우기</b><span>가져온 영상이 입력한 키워드의 실물인지 AI가 확인해요. 다른 음식이거나 없으면 상품 사진으로 이미지를 만들어 영상으로 바꿔요.</span></div>
            <div class="mode ${M.mode === "ai" ? "on" : ""} ${aiAvailable() ? "" : "disabled"}" data-mode="ai"><b>AI 장면 + 사진</b><span>${aiAvailable() ? "장면마다 Replicate/FAL이 상품 사진으로 5초 영상을 만들어요. 같은 장면은 캐시되어 처음만 비용이 들어요." : "<a href='/keys?for=shortform' target='_top'>내 API 키</a>에서 Replicate 키를 넣으면 켤 수 있어요."}</span></div>
            <div class="mode ${M.mode === "photo" ? "on" : ""}" data-mode="photo"><b>사진만 (무료·빠름)</b><span>${isClone() ? "캡처한 장면 초수대로 상품 사진을 영상으로 이어 붙여요." : "올린 사진을 천천히 확대하며 자막·음성을 입혀요. 1분 안팎."}</span></div>
          </div>
          <div class="opts">
            <label>배경음악 <select id="o-music">${S.boot.moods.map((m) => `<option ${M.opts.music === m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
            <label>목소리 <select id="o-voice">${voiceOptions().map((v) => `<option ${M.opts.voice === v ? "selected" : ""}>${v}</option>`).join("")}</select></label>
            ${isClone() ? `<label>말하기 <select id="o-vmode"><option value="narration" ${M.fields.voice_mode !== "text_only" ? "selected" : ""}>내레이션</option><option value="text_only" ${M.fields.voice_mode === "text_only" ? "selected" : ""}>자막 + 음악만</option></select></label>` : ""}
            <span class="chk-row">
              <label class="chk"><input type="checkbox" id="o-ailabel" ${M.opts.ai_label ? "checked" : ""}> ‘AI 생성 장면 포함’ 표시</label>
              ${motionOk(M.tpl) ? `<label class="chk" title="이 PC에서는 Python으로 모션·효과음·배경음악을 입혀요"><input type="checkbox" id="o-motion" ${M.opts.motion ? "checked" : ""}> ✨ 모션그래픽</label>` : ""}
            </span>
          </div>
          ${motionOk(M.tpl) ? motionStylePickerHtml(M.opts.motion_style || "clean") : ""}
          <div class="cost" id="cost"></div>
          <button class="btn primary" id="render" style="width:100%;padding:14px">영상 만들기</button>
          <div id="job"></div>
        </section>
      </div>

      <aside class="preview">
        <div class="phone ${t.layout === "letterbox" || t.output === "cards" ? "letterbox" : "full"}" id="phone">
          <div class="video" id="pv-video"></div>
          <div class="t1" id="pv-t1"></div><div class="t2" id="pv-t2"></div>
          <div class="label" id="pv-label"></div>
          <div class="cap" id="pv-cap"></div>
          <div class="info" id="pv-info"></div>
          <div class="ailabel" id="pv-ai">AI 생성 장면 포함</div>
        </div>
        <div class="scene-tabs" id="pv-tabs"></div>
        <div class="note">${isClone() ? "미리보기는 배치만 보여 줘요. 실제 영상은 캡처 초수대로 상품 사진이 이어져요." : "미리보기는 화면 배치만 보여 줘요. 실제 영상은 장면마다 다른 AI 영상이 들어가요."}</div>
      </aside>
    </div>`;

  bindMake();
  updatePreview();
  updateCost();
  runLint();
  if (M.job) showJob(M.job);
  S.previewTimer = setInterval(() => { if (!M.sceneLocked) { M.scene++; updatePreview(); } }, 2600);
}

/* 프레임 묶음 칸 수와, 표지를 뺀 장면 칸 수 */
function frameInfo(a) {
  const labels = a.frames && a.frames.length ? a.frames : ["시작", "25%", "50%", "75%", "표지"];
  const scenesN = labels[labels.length - 1] === "표지" ? labels.length - 1 : labels.length;
  return { n: labels.length, scenesN: Math.max(1, scenesN) };
}

function anatomyMini(a) {
  const fi = frameInfo(a);
  const measured = !!(a.capture && a.capture.count) || (a.scenes || []).some((s) => s.measured);
  const n = measured ? a.scenes.length : fi.scenesN;
  return `<div class="mini-ana">
    <div class="frames small">${Array.from({ length: n }, (_, i) => sceneFrame(a.meta.id, a.scenes[i], i, measured ? n : fi.n, "ftile sm")).join("")}</div>
    <div><b>${esc(a.summary || "")}</b>
      <div class="muted">${measured ? `캡처 ${n}컷 · 총 ${(a.capture && a.capture.total) || a.scenes.reduce((t, s) => t + Number(s.seconds || 0), 0)}초` : `${esc(LAYOUT_KO[a.layout] || "")} · ${esc(VOICE_KO[a.voice] || "")} · 장면 ${a.scenes.length}개`} · 템포 ${esc(a.pacing || "")}</div>
      <div class="structure" style="margin-top:6px">${a.scenes.map((s) => `<span>${esc(s.label || ROLE_KO[s.role] || s.role)} ${s.seconds ? `(${s.seconds}s)` : ""}</span>`).join("<i>→</i>")}</div></div>
  </div>`;
}

function photoUrl() { return S.make.product.photoData || (S.make.info && S.make.info.photo) || ""; }

function bindAssetUpload() {
  const M = S.make;
  const input = $("#asset-file");
  if (!input || !M.info) return;
  const ccBtn = $("#cc-search-btn");
  if (ccBtn) ccBtn.onclick = async () => {
    const msg = $("#cc-search-msg");
    const box = $("#cc-search-hits");
    if (msg) msg.textContent = "CC 검색 중…";
    if (box) box.innerHTML = "";
    try {
      const shot = ($("#cc-shot") && $("#cc-shot").value) || "any";
      const d = await api("/api/cc/search", {
        q: M.info.name || M.product.name,
        shot: shot === "any" ? "origin" : shot,
      });
      S._ccHits = d.hits || [];
      if (msg) msg.textContent = `${(d.providers || []).join(" · ") || "검색 완료"} · ${d.notice || ""}`;
      if (!box) return;
      const hits = S._ccHits;
      if (!hits.length) { box.innerHTML = `<div class="muted">CC 결과가 없어요. 상품명·키를 확인해 보세요.</div>`; return; }
      box.innerHTML = `<ul class="ref-hits">${hits.map((h, i) => `
        <li>
          ${h.thumbnail ? `<img src="${esc(h.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="ref-hit-ph"></div>`}
          <div>
            <a href="${esc(h.link)}" target="_blank" rel="noopener">${esc(h.title)}</a>
            <div class="muted">${esc(h.license)}${h.channel ? ` · ${esc(h.channel)}` : ""} · ${h.kind === "video" ? "영상" : "사진"}</div>
            <button type="button" class="btn small" data-cc-import="${i}" style="margin-top:6px">장면에 넣기</button>
          </div>
        </li>`).join("")}</ul>`;
      box.querySelectorAll("[data-cc-import]").forEach((btn) => {
        btn.onclick = async () => {
          const hit = S._ccHits[Number(btn.dataset.ccImport)];
          if (!hit) return;
          btn.disabled = true;
          btn.textContent = "받는 중…";
          try {
            const r = await api("/api/cc/import", {
              product: M.info.folder,
              hit,
              shot: ($("#cc-shot") && $("#cc-shot").value) || "any",
            });
            M.info.assets = r.assets || [];
            const p = S.boot.products.find((x) => x.folder === M.info.folder);
            if (p) p.assets = M.info.assets;
            toast("CC 소재를 넣었어요. 똑똑하게 채우기에서 우선 사용해요");
            renderMake();
          } catch (e) {
            btn.disabled = false;
            btn.textContent = "장면에 넣기";
            toast(e.message || "가져오기 실패", true);
          }
        };
      });
    } catch (e) {
      if (msg) msg.textContent = "";
      toast(e.message || "CC 검색 실패", true);
    }
  };
  input.onchange = async () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) return toast("40MB 이하 파일만 올릴 수 있어요", true);
    const msg = $("#asset-msg");
    if (msg) msg.textContent = "올리는 중…";
    try {
      const data = await readFileAsDataUrl(file);
      const shot = ($("#asset-shot") && $("#asset-shot").value) || "any";
      const d = await api("/api/product/upload", {
        product: M.info.folder,
        data,
        name: file.name.replace(/\.[^.]+$/, "").slice(0, 40),
        shot,
      });
      M.info.assets = d.assets || [];
      const p = S.boot.products.find((x) => x.folder === M.info.folder);
      if (p) p.assets = M.info.assets;
      toast("올렸어요. 똑똑하게 채우기에서 우선 사용해요");
      renderMake();
    } catch (e) {
      toast(e.message || "업로드 실패", true);
      if (msg) msg.textContent = "";
    }
  };
  document.querySelectorAll("[data-adel]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const d = await api("/api/product/assets/delete", { product: M.info.folder, id: btn.dataset.adel });
        M.info.assets = d.assets || [];
        const p = S.boot.products.find((x) => x.folder === M.info.folder);
        if (p) p.assets = M.info.assets;
        renderMake();
      } catch (e) {
        toast(e.message || "삭제 실패", true);
      }
    };
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("파일을 읽지 못했어요"));
    r.readAsDataURL(file);
  });
}
function aiAvailable() { return !!(S.boot.keys && (S.boot.keys.aiScene || S.boot.keys.fal || S.boot.keys.replicate)); }
function replicateOn() { return !!(S.boot.keys && S.boot.keys.replicate); }

/** Gemini 키가 있으면 Gemini 목소리를 앞에 둔다 */
function voiceOptions() {
  const all = S.boot.voices || ["여성", "남성"];
  if (!(S.boot.keys && S.boot.keys.gemini)) return all;
  const gem = all.filter((v) => String(v).startsWith("Gemini"));
  const rest = all.filter((v) => !String(v).startsWith("Gemini"));
  return gem.concat(rest);
}

function fieldsHtml(t) {
  const F = S.make.fields;
  let html = (t.fields || []).map((f) => {
    const v = F[f.key];
    if (f.type === "list") {
      const items = v || [];
      const markCls = f.key === "wrong" ? "x" : f.key === "right" ? "o" : "";
      const hasSrc = (f.sources || []).length > 0 && t.output !== "cards";
      return `<div class="field full" data-list="${esc(f.key)}">
        <label>${esc(f.label)} <span class="cnt">${f.min}~${f.max}개</span></label>
        ${items.map((it, i) => `<div class="list-item ${hasSrc ? "" : "nosrc"}">
          <span class="n ${markCls}">${markCls ? (markCls === "x" ? "X" : "O") : i + 1}</span>
          <input type="text" data-li="${esc(f.key)}" data-i="${i}" value="${esc(it.text)}" placeholder="${esc(f.hint || "")}">
          ${hasSrc ? sceneSelect(`data-ls="${esc(f.key)}" data-i="${i}"`, it.source) : ""}
          <button class="icon-btn" data-del="${esc(f.key)}" data-i="${i}" title="삭제" ${items.length <= f.min ? "disabled" : ""}>×</button>
        </div>`).join("")}
        ${items.length < f.max ? `<button class="btn small ghost" data-add="${esc(f.key)}">＋ 추가</button>` : ""}
        ${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ""}
      </div>`;
    }
    if (f.type === "source") {
      return `<div class="field"><label>${esc(f.label)}</label>${sceneSelect(`data-k="${esc(f.key)}"`, v || f.default)}</div>`;
    }
    const full = ["hook", "outro", "reveal", "verdict", "line1", "line2", "a_say", "b_say", "hook_text", "cta", "outro_card", "info"].includes(f.key);
    const len = String(v ?? "").replace(/\*/g, "").length;
    return `<div class="field ${full ? "full" : ""}">
      <label>${esc(f.label)} ${f.max ? `<span class="cnt ${len > f.max ? "over" : ""}" data-cnt="${esc(f.key)}">${len}/${f.max}</span>` : ""}</label>
      <input type="${f.type === "number" ? "number" : "text"}" data-k="${esc(f.key)}" value="${esc(v ?? "")}" placeholder="${esc(f.hint || "")}">
    </div>`;
  }).join("");
  if (isClone()) {
    const a = S.analysis[S.make.ref];
    const n = a.scenes.length, fr = frameInfo(a);
    html += `<div class="field full"><label>장면 (캡처 초수 ↔ 내 상품 문장)</label>
      ${(F.lines || []).map((ln, i) => {
        const s = a.scenes[i];
        const role = ln.role || (s && s.role) || "TIP";
        const fi = n > 1 ? Math.min(fr.scenesN - 1, Math.round((i / (n - 1)) * (fr.scenesN - 1))) : 0;
        const sec = (s && s.seconds) || ln.seconds || "";
        return `<div class="clone-row">
          <div class="ref-side">${s ? sceneFrame(a.meta.id, s, fi, fr.n, "ftile sm") : `<div class="ftile sm"></div>`}<div><span class="role r-${esc(role)}">${esc(ln.label || ROLE_KO[role] || role)}</span><div class="muted">${sec ? `<b>${esc(sec)}초</b> · ` : ""}${esc(s ? s.purpose || s.text || "" : "말로 고치기에서 추가한 장면")}</div></div></div>
          <div class="my-side">
            <input type="text" data-cl="${i}" value="${esc(ln.say)}" placeholder="이 장면에서 할 말">
            <div class="row2"><input type="text" data-cll="${i}" value="${esc(ln.label)}" placeholder="라벨 (예: TIP 1)">${sceneSelect(`data-cls="${i}"`, ln.source || "photo:1")}</div>
          </div></div>`;
      }).join("")}</div>`;
  }
  return html;
}

const ASSET_SHOTS = [
  { id: "any", label: "자동(아무 장면)" },
  { id: "origin", label: "산지 풍경" },
  { id: "crave", label: "먹는 장면" },
  { id: "hook", label: "대표 컷·자르기" },
  { id: "detail", label: "클로즈업" },
  { id: "prep", label: "손질" },
  { id: "pack", label: "포장" },
  { id: "hold", label: "손에 들기" },
  { id: "hero", label: "진열·상자" },
  { id: "store", label: "보관" },
];

function productAssets() {
  return (S.make.info && S.make.info.assets) || [];
}

function sceneOptions() {
  const uploads = productAssets().map((a) => ({
    id: `upload:${a.id}`,
    label: `내 ${a.kind === "video" ? "영상" : "사진"}: ${a.name}${a.shot && a.shot !== "any" ? ` · ${a.shot}` : ""}`,
  }));
  return [...uploads, ...(S.boot.scenes || [])];
}

function sceneSelect(attr, val) {
  return `<select ${attr}>${sceneOptions().map((s) => `<option value="${s.id}" ${s.id === val ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select>`;
}

function assetsPanelHtml(info) {
  const assets = info.assets || [];
  const ccOk = !!(S.boot.keys && (S.boot.keys.ccSearch || S.boot.keys.serpapi || S.boot.keys.youtubeCc));
  return `<div class="assets-box" id="assets-box">
    <div class="assets-head">
      <b>내 영상·사진 올리기</b>
      <span class="muted">산지·시식처럼 직접 찍은 파일을 올리면 똑똑하게 채우기에서 스톡보다 먼저 씁니다. (직접 찍거나 사용 권한이 있는 파일만)</span>
    </div>
    <div class="assets-row">
      <select id="asset-shot">${ASSET_SHOTS.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("")}</select>
      <label class="btn small ghost asset-up">파일 선택
        <input type="file" id="asset-file" accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp" hidden>
      </label>
      <span class="muted" id="asset-msg"></span>
    </div>
    ${assets.length ? `<ul class="assets-list">${assets.map((a) => `
      <li>
        <span class="assets-kind">${a.kind === "video" ? "▶" : "🖼"}</span>
        <div><b>${esc(a.name)}</b><div class="muted">${esc(a.shot === "any" ? "자동 매칭" : a.shot)} · ${(a.kind === "video" ? "영상" : "사진")}</div></div>
        <button type="button" class="btn small ghost" data-adel="${esc(a.id)}">삭제</button>
      </li>`).join("")}</ul>` : `<div class="muted" style="margin-top:8px">아직 올린 파일이 없어요. 산지 영상·먹는 장면을 올리면 관련 없는 스톡 대신 쓰여요.</div>`}
    <div class="assets-head" style="margin-top:16px">
      <b>크리에이티브 커먼즈 (자동)</b>
      <span class="muted"><b>똑똑하게 채우기</b> 때 AI가 대본에 맞는 유튜브 CC 영상을 찾아 구간을 잘라 넣습니다. 아래는 직접 확인하고 싶을 때만 쓰는 보조 검색이에요.</span>
    </div>
    <div class="assets-row">
      <select id="cc-shot">${ASSET_SHOTS.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("")}</select>
      <button type="button" class="btn small" id="cc-search-btn" ${ccOk ? "" : "disabled"}>${ccOk ? "CC 검색" : "키 필요"}</button>
      <span class="muted" id="cc-search-msg">${ccOk ? "" : "내 API 키에서 유튜브 영상 찾기 키를 넣어 주세요"}</span>
    </div>
    <div id="cc-search-hits"></div>
  </div>`;
}

/* 초안이 없을 때 리스트 칸을 빈 줄로 준비 */
// 모션그래픽은 카드(사진 묶음)만 빼고 모든 영상 템플릿·레퍼런스 복제에 쓸 수 있다
const motionOk = (tpl) => tpl === "clone" || ((S.boot.templates[tpl] || {}).output !== "cards" && !!S.boot.templates[tpl]);
/* 모션 템플릿 — Remotion Main.jsx MOTION_STYLES 와 id 를 맞춘다. focus만 노란 원이 나온다. */
const MOTION_STYLES = [
  { id: "clean", name: "클린", desc: "원·체크 없이 자막·배지만" },
  { id: "soft", name: "소프트", desc: "진행 바 + 얇은 제목선" },
  { id: "strip", name: "사이드 스트립", desc: "왼쪽 색 띠 + 스텝 번호" },
  { id: "corners", name: "코너 프레임", desc: "모서리 브라켓 포커스" },
  { id: "bold", name: "볼드 자막", desc: "큰 자막 중심, 장식 최소" },
  { id: "focus", name: "포커스 원", desc: "노란 원으로 상품 강조" },
];

/** 카드형 미니 샘플 — 선택 전에 스타일 차이를 눈으로 본다 */
function motionSampleHtml(s, on) {
  const deco = {
    clean: `<span class="ms-badge">STEP</span><span class="ms-cap">자막만 또렷</span><span class="ms-pill">정보</span>`,
    soft: `<span class="ms-line"></span><span class="ms-bars"><i></i><i></i><i></i><i></i></span><span class="ms-cap">부드러운 진행</span>`,
    strip: `<span class="ms-strip"></span><span class="ms-num">01</span><span class="ms-cap">사이드 강조</span>`,
    corners: `<span class="ms-corner tl"></span><span class="ms-corner tr"></span><span class="ms-corner bl"></span><span class="ms-corner br"></span><span class="ms-bars"><i></i><i></i><i></i></span><span class="ms-cap">브라켓 포커스</span>`,
    bold: `<span class="ms-big">큰 자막</span><span class="ms-sub">장식 거의 없음</span>`,
    focus: `<span class="ms-circle"></span><span class="ms-check">✓</span><span class="ms-bars"><i></i><i></i><i></i><i></i></span><span class="ms-cap">원형 포커스</span>`,
  };
  return `<button type="button" class="ms-card ${on ? "on" : ""}" data-mstyle="${s.id}" title="${esc(s.desc)}">
    <div class="ms-phone">${deco[s.id] || ""}</div>
    <b>${esc(s.name)}${s.id === "clean" ? " · 기본" : ""}</b>
    <span>${esc(s.desc)}</span>
  </button>`;
}

function motionStylePickerHtml(selected) {
  const cur = selected || "clean";
  return `<div id="motion-style-wrap" class="ms-wrap" hidden>
    <div class="ms-head">모션 템플릿 <span class="muted">샘플을 눌러 고르세요</span></div>
    <div class="ms-grid">${MOTION_STYLES.map((s) => motionSampleHtml(s, s.id === cur)).join("")}</div>
  </div>`;
}

function ensureFields(t) {
  const F = S.make.fields;
  for (const f of t.fields || []) {
    if (f.type === "list" && !F[f.key]) {
      F[f.key] = Array.from({ length: f.count || f.min || 1 }, (_, i) => ({ text: "", source: (f.sources || [])[i % Math.max(1, (f.sources || []).length)] || "photo:1" }));
    }
    if (f.type === "source" && !F[f.key]) F[f.key] = f.default;
  }
}

function bindMake() {
  const M = S.make, t = curTpl();
  ensureFields(t);
  $("#fields").innerHTML = fieldsHtml(t);

  const ts = $("#tpl-sel"); if (ts) ts.onchange = (e) => { location.hash = `#/make?tpl=${encodeURIComponent(e.target.value)}&ref=`; };
  const rs = $("#ref-sel"); if (rs) rs.onchange = (e) => { M.ref = e.target.value || null; renderMake(); };
  const rv = $("#ref-view"); if (rv) rv.onclick = () => openRef(M.ref);

  const ps = $("#prod-sel");
  if (ps) ps.onchange = () => {
    const p = S.boot.products.find((x) => x.folder === ps.value);
    // 다른 상품으로 바꾸면 이전 상품의 문구·결과·대화는 비운다
    M.job = null; M.chat = []; M.drafted = false; M.projectId = null; M.projectName = "";
    M.fields = isClone() ? {} : {};
    if (!p) { M.info = null; M.product = freshMake().product; renderMake(); return; }
    M.info = p;
    M.product = { name: p.name, category: p.category || "", origin: p.origin || "", price: p.price || "", unit: p.unit || "", memo: p.memo || "", photoData: null };
    renderMake();
  };

  const drop = $("#drop"), input = $("#photo");
  input.onchange = () => input.files[0] && loadPhoto(input.files[0]);
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) loadPhoto(f); });

  const bindP = (id, key) => { $(id).oninput = (e) => { M.product[key] = e.target.value; }; };
  bindP("#p-name", "name"); bindP("#p-origin", "origin"); bindP("#p-unit", "unit"); bindP("#p-price", "price"); bindP("#p-memo", "memo");
  $("#p-cat").onchange = (e) => { M.product.category = e.target.value; };
  $("#save-prod").onclick = saveProduct;
  bindTraits();
  bindProjects();
  bindAssetUpload();
  $("#draft").onclick = makeDraft;
  document.querySelectorAll(".mode").forEach((el) => el.addEventListener("click", () => {
    if (el.classList.contains("disabled")) return;
    M.mode = el.dataset.mode;
    document.querySelectorAll(".mode").forEach((x) => x.classList.toggle("on", x === el));
    updateCost(); updatePreview();
  }));
  document.querySelectorAll(".look").forEach((el) => el.addEventListener("click", () => {
    if (el.classList.contains("disabled")) return;
    M.opts.look = el.dataset.look || "";
    document.querySelectorAll(".look").forEach((x) => x.classList.toggle("on", x === el));
    if (M.opts.look) M.opts.ai_label = true;
    const lab = $("#o-ailabel"); if (lab && M.opts.look) lab.checked = true;
    const uccBox = $("#ucc-opts"); if (uccBox) uccBox.hidden = M.opts.look !== "ucc";
    updateCost(); updatePreview();
  }));
  const uccWho = $("#o-ucc-who"); if (uccWho) uccWho.onchange = (e) => { M.opts.ucc_who = e.target.value; };
  const uccRole = $("#o-ucc-role"); if (uccRole) uccRole.onchange = (e) => { M.opts.ucc_role = e.target.value; };
  $("#o-music").onchange = (e) => { M.opts.music = e.target.value; };
  $("#o-voice").onchange = (e) => { M.opts.voice = e.target.value; };
  $("#o-ailabel").onchange = (e) => { M.opts.ai_label = e.target.checked; updatePreview(); };
  const mo = $("#o-motion"); if (mo) mo.onchange = (e) => {
    M.opts.motion = e.target.checked;
    const wrap = $("#motion-style-wrap"); if (wrap) wrap.hidden = !e.target.checked;
  };
  const wrap = $("#motion-style-wrap");
  if (wrap) {
    wrap.hidden = !M.opts.motion;
    wrap.querySelectorAll("[data-mstyle]").forEach((btn) => {
      btn.onclick = () => {
        M.opts.motion_style = btn.dataset.mstyle;
        wrap.querySelectorAll(".ms-card").forEach((c) => c.classList.toggle("on", c === btn));
      };
    });
  }
  const vm = $("#o-vmode"); if (vm) vm.onchange = (e) => { M.fields.voice_mode = e.target.value; };
  $("#render").onclick = startRender;
  const pb = $("#plan-btn"); if (pb) pb.onclick = openPlan;
  bindFields();
}

function bindFields() {
  const M = S.make, box = $("#fields");
  box.oninput = (e) => {
    const t = curTpl(), el = e.target;
    if (el.dataset.k) {
      M.fields[el.dataset.k] = el.value;
      const f = t.fields.find((x) => x.key === el.dataset.k);
      const c = box.querySelector(`[data-cnt="${el.dataset.k}"]`);
      if (c && f) { const len = el.value.replace(/\*/g, "").length; c.textContent = `${len}/${f.max}`; c.classList.toggle("over", len > f.max); }
    }
    if (el.dataset.li) M.fields[el.dataset.li][+el.dataset.i].text = el.value;
    if (el.dataset.cl !== undefined) M.fields.lines[+el.dataset.cl].say = el.value;
    if (el.dataset.cll !== undefined) M.fields.lines[+el.dataset.cll].label = el.value;
    lockSceneFor(el);
    updatePreview();
    clearTimeout(S.lintTimer); S.lintTimer = setTimeout(runLint, 500);
  };
  box.onchange = (e) => {
    const el = e.target;
    if (el.dataset.ls) M.fields[el.dataset.ls][+el.dataset.i].source = el.value;
    else if (el.dataset.cls !== undefined) M.fields.lines[+el.dataset.cls].source = el.value;
    else if (el.tagName === "SELECT" && el.dataset.k) M.fields[el.dataset.k] = el.value;
    updatePreview(); updateCost();
  };
  box.onclick = (e) => {
    const t = curTpl(), el = e.target.closest("button"); if (!el) return;
    e.preventDefault();
    if (el.dataset.add) {
      const f = t.fields.find((x) => x.key === el.dataset.add), arr = M.fields[f.key];
      arr.push({ text: "", source: (f.sources || [])[arr.length % Math.max(1, (f.sources || []).length)] || "photo:1" });
    } else if (el.dataset.del) M.fields[el.dataset.del].splice(+el.dataset.i, 1);
    else return;
    box.innerHTML = fieldsHtml(t); updatePreview(); updateCost();
  };
}

/* 광고 문구 점검 (식품 표시·광고법에서 문제 되기 쉬운 표현) */
function allTexts() {
  const out = [];
  for (const v of Object.values(S.make.fields)) {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => out.push(typeof x === "string" ? x : x.text || x.say || ""));
  }
  return out.filter(Boolean);
}
async function runLint() {
  const box = $("#lint"); if (!box) return;
  try {
    const { hits } = await api("/api/lint", { texts: allTexts(), product: S.make.info && S.make.info.folder });
    box.innerHTML = hits.length ? `<div class="lint"><b>⚠ 광고 문구 점검 ${hits.length}건</b> <span class="muted">식품 광고에서 자주 문제 되는 표현이에요 (법률 검토를 대신하지는 않아요)</span>
      ${hits.map((h) => `<div><mark>${esc(h.word)}</mark> — ${esc(h.why)}<div class="muted">“${esc(h.text)}” → ${esc(h.tip || "")}</div></div>`).join("")}</div>` : "";
  } catch (e) { /* 무시 */ }
}

function lockSceneFor(el) {
  const scenes = buildScenes();
  let idx = -1;
  if (el.dataset.cl !== undefined || el.dataset.cll !== undefined) idx = +(el.dataset.cl ?? el.dataset.cll);
  else {
    const key = el.dataset.k || el.dataset.li;
    idx = scenes.findIndex((s) => s.key === key && (el.dataset.i === undefined || s.i === +el.dataset.i));
  }
  if (idx >= 0) { S.make.scene = idx; S.make.sceneLocked = true; }
}

function loadPhoto(file) {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    S.make.product.photoData = c.toDataURL("image/jpeg", 0.9);
    URL.revokeObjectURL(url);
    const ph = $("#ph"); ph.style.backgroundImage = `url('${S.make.product.photoData}')`; ph.textContent = "";
    updatePreview();
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    // 아이폰 사진(HEIC)은 브라우저가 못 그려서 파일 그대로 보내 스튜디오가 바꾼다
    if (!/\.hei[cf]$/i.test(file.name) && !/hei[cf]/i.test(file.type)) return toast("사진을 읽지 못했어요. JPG나 PNG로 올려 주세요.", true);
    const r = new FileReader();
    r.onload = () => {
      S.make.product.photoData = r.result;
      const ph = $("#ph"); ph.style.backgroundImage = ""; ph.textContent = "HEIC";
      toast("아이폰 사진이에요. 저장하면 스튜디오가 JPG로 바꿔요.");
    };
    r.readAsDataURL(file);
  };
  img.src = url;
}

/* ---------- 프로젝트: 작성 중인 작업 저장·불러오기 ---------- */
// scene(미리보기 장면)은 타이머가 계속 바꾸므로 담지 않는다
const PROJECT_KEYS = ["tpl", "ref", "mode", "product", "fields", "drafted", "via", "opts", "chat", "job"];

function projectState() {
  const M = S.make;
  const state = JSON.parse(JSON.stringify(Object.fromEntries(PROJECT_KEYS.map((k) => [k, M[k]]))));
  state.product.photoData = null; // 올리기 전 사진은 크기 때문에 담지 않는다. "상품 저장"한 사진은 folder 로 이어진다
  state.folder = M.info ? M.info.folder : "";
  return state;
}
const daysLeft = (p) => Math.max(1, Math.ceil((Date.parse(p.updated_at) + 7 * 864e5 - Date.now()) / 864e5));
const projectSig = () => JSON.stringify([S.make.projectName || "", projectState()]);

function openProject(p) {
  const M = Object.assign(freshMake(), JSON.parse(JSON.stringify(p.state)));
  M.info = S.boot.products.find((x) => x.folder === p.state.folder) || null;
  M.projectId = p.id; M.projectName = p.name;
  S.make = M;
  const hash = `#/make?tpl=${encodeURIComponent(M.tpl || "")}&ref=${encodeURIComponent(M.ref || "")}`;
  if (location.hash === hash) route(); else location.hash = hash;
}

/* 화면의 프로젝트 줄만 다시 그린다. 전체를 다시 그리면 입력 중인 칸의 커서가 튄다 */
function drawProjects() {
  const M = S.make, sel = $("#proj-sel");
  if (!sel) return;
  const list = S.projects || [];
  if (document.activeElement !== sel) {
    sel.innerHTML = `<option value="">저장한 프로젝트 불러오기… (${list.length})</option>` +
      list.map((p) => `<option value="${esc(p.id)}" ${p.id === M.projectId ? "selected" : ""}>${esc(p.name)} · ${daysLeft(p)}일 남음</option>`).join("");
  }
}

/* 저장은 한 번에 하나씩. manual 이 아니면 바뀐 게 있을 때만 */
let projectQueue = Promise.resolve();
function saveProject({ manual = false } = {}) {
  const M = S.make;
  projectQueue = projectQueue.then(async () => {
    if (M !== S.make) return;
    const typed = (M.projectName || "").trim(), title = typed || M.product.name.trim();
    if (!title) { if (manual) toast("프로젝트 이름이나 상품명을 입력해 주세요", true); return; }
    const sig = projectSig();
    if (!manual && sig === M.savedSig) return;
    try {
      const saved = await api("/api/project_save", { id: M.projectId, name: title, state: projectState() });
      M.projectId = saved.id; M.savedSig = sig;
      S.projects = await api("/api/projects");
      drawProjects();
      const msg = $("#proj-msg");
      if (msg) msg.textContent = `${manual ? "저장했어요" : "자동 저장했어요"} · ${new Date().toLocaleTimeString("ko-KR")} · 마지막 저장 후 7일이 지나면 지워져요.`;
      if (manual) toast(M.product.photoData ? "저장했어요. 올린 사진은 \"상품 저장\"을 눌러야 남아요" : "프로젝트를 저장했어요");
    } catch (e) {
      const msg = $("#proj-msg");
      if (msg) msg.textContent = `저장하지 못했어요: ${e.message}`;
      if (manual) toast(e.message, true);
    }
  });
  return projectQueue;
}
function autoSave() { if (S.boot && S.make.savedSig !== undefined) saveProject(); }
setInterval(autoSave, 3000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") autoSave(); });

function bindProjects() {
  const M = S.make, sel = $("#proj-sel"), name = $("#proj-name");
  // 화면을 연 것만으로는 저장하지 않는다. 여기서부터 바뀐 것만 자동 저장
  if (M.savedSig === undefined) M.savedSig = projectSig();
  drawProjects();
  if (!S.projects) api("/api/projects").then((list) => { S.projects = list; drawProjects(); }).catch(() => toast("저장한 프로젝트를 불러오지 못했어요", true));
  sel.onchange = async () => {
    const id = sel.value;
    sel.blur();
    await saveProject(); // 지금 작업을 저장하고 옮겨 간다
    const p = (S.projects || []).find((x) => x.id === id);
    if (p) openProject(p);
  };
  name.oninput = () => { M.projectName = name.value; };
  // 단계마다 저장 버튼 하나씩(상품 단계는 "상품 저장"이 대신한다). 어느 것을 눌러도 작업 전체가 저장된다
  document.querySelectorAll(".steps > section.step").forEach((step) => {
    if (step.querySelector("#save-prod")) return;
    const row = document.createElement("div");
    row.style.cssText = "display:flex;justify-content:flex-end;margin-top:14px";
    row.innerHTML = `<button type="button" class="btn small step-save">저장</button>`;
    row.firstChild.onclick = () => saveProject({ manual: true });
    step.appendChild(row);
  });
}

/* 추천 특징: 누르면 메모에 한 줄 넣고, 다시 누르면 뺀다. 자동으로 넣지 않는다. */
function bindTraits() {
  const M = S.make, btn = $("#trait-btn"), box = $("#trait-chips"), msg = $("#trait-msg");
  const lines = () => M.product.memo.split("\n").map((l) => l.trim()).filter(Boolean);
  const draw = () => {
    const list = M.traits && M.traits.name === M.product.name.trim() ? M.traits.list : [];
    box.innerHTML = list.map((t) => `<button type="button" class="chip ${lines().includes(t) ? "on" : ""}">${esc(t)}</button>`).join("");
    [...box.children].forEach((chip, i) => chip.onclick = () => {
      const t = list[i], now = lines();
      M.product.memo = (now.includes(t) ? now.filter((l) => l !== t) : [...now, t]).join("\n");
      $("#p-memo").value = M.product.memo;
      draw();
    });
  };
  const ask = async () => {
    const name = M.product.name.trim();
    if (!name) return toast("상품명을 먼저 입력해 주세요", true);
    btn.disabled = true; msg.textContent = "추천 특징을 찾는 중…";
    try {
      const d = await api("/api/traits", { name });
      M.traits = { name, list: d.traits };
      if (!M.product.category && d.category) { M.product.category = d.category; $("#p-cat").value = d.category; }
      msg.textContent = "맞는 것만 눌러 주세요. 누른 특징만 메모에 들어가요.";
      draw();
    } catch (e) {
      msg.textContent = "추천을 가져오지 못했어요. OpenAI 키를 확인해 주세요.";
    }
    btn.disabled = false;
  };
  btn.onclick = ask;
  $("#p-name").addEventListener("change", () => { if (M.product.name.trim()) ask(); });
  $("#p-memo").addEventListener("input", draw);
  draw();
}

async function saveProduct() {
  const M = S.make, btn = $("#save-prod");
  if (!M.product.name.trim()) return toast("상품명을 입력해 주세요", true);
  btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${M.product.photoData || (M.info && M.info.photo) ? "상품 저장 중…" : "사진 자동으로 구하는 중… (최대 1~2분)"}`;
  try {
    const body = { name: M.product.name, category: M.product.category, origin: M.product.origin, unit: M.product.unit, price: M.product.price, memo: M.product.memo };
    if (M.product.photoData) body.photo = M.product.photoData;
    if (M.info) body.from = M.info.folder;  // 이름만 바꿔 저장해도 사진을 이어받는다
    M.info = await api("/api/product", body);
    if (!M.info.assets) M.info.assets = [];
    M.product.photoData = null;
    M.product.category = M.info.category || M.product.category;
    S.boot.products = await api("/api/products");
    toast("상품을 저장했어요");
    await renderMake();
    saveProject();
  } catch (e) {
    toast(e.message, true); btn.disabled = false; btn.textContent = "상품 저장";
  }
}

async function makeDraft() {
  const M = S.make, t = curTpl(), btn = $("#draft");
  btn.disabled = true; btn.innerHTML = `<span class="spin"></span> 쓰는 중… (10~30초)`;
  try {
    if (isClone()) {
      const d = await api("/api/clone/draft", { product: M.info.folder, ref: M.ref });
      M.fields = { ...d.fields, voice_mode: M.fields.voice_mode };
      M.via = d.via;
    } else {
      const d = await api("/api/draft", { product: M.info.folder, template: M.tpl, ref: M.ref });
      const old = M.fields;
      M.fields = {};
      for (const f of t.fields) {
        const v = d.fields[f.key];
        if (f.type === "list") {
          M.fields[f.key] = (v || []).map((text, i) => ({ text, source: (old[f.key] && old[f.key][i] && old[f.key][i].source) || (f.sources || [])[i % Math.max(1, (f.sources || []).length)] || "photo:1" }));
        } else if (f.type === "source") M.fields[f.key] = old[f.key] || f.default;
        else M.fields[f.key] = v ?? "";
      }
      M.via = d.via;
    }
    M.drafted = true; M.scene = 0; M.sceneLocked = false;
    renderMake();
  } catch (e) {
    toast(e.message, true); btn.disabled = false; btn.textContent = "AI 문구 초안 만들기";
  }
}

/* 미리보기 장면 목록 */
function buildScenes() {
  const M = S.make, t = curTpl(), F = M.fields;
  const ctx = { ...(M.info || {}), name: (M.info && M.info.name) || M.product.name || "상품", ...flat(F) };
  if (isClone()) {
    const a = S.analysis[M.ref];
    return (F.lines || []).map((ln, i) => {
      const role = ln.role || ((a && a.scenes[i]) || {}).role || "TIP";
      return { key: "lines", i, cap: ln.say, label: role === "WRONG" || role === "RIGHT" ? "" : ln.label, mark: role === "WRONG" ? "X" : role === "RIGHT" ? "O" : "", src: ln.source };
    });
  }
  if (t.engine === "short") {
    // make_short.py 의 장면 순서와 같게 (특징 장면은 detail → hero → 스톡, 먹는 장면은 항상)
    const sc = [{ key: "hook_text", cap: F.hook_text, src: "ai:hook" }, { key: "origin", cap: `${F.origin || "산지"}에서 바로 보내드려요.`, src: "stock:origin" }];
    (F.features || []).forEach((x, i) => sc.push({ key: "features", i, cap: x.text, src: ["ai:detail", "ai:hero", "stock:product"][i] || "ai:hero" }));
    sc.push({ key: "crave", cap: "(먹는 장면 · 자동 문구)", src: "ai:crave" });
    if (F.price) sc.push({ key: "price", cap: `지금 ${Number(F.price).toLocaleString()}원에 드려요.`, src: "ai:hero" });
    sc.push({ key: "cta", cap: F.cta, src: "ai:hero" });
    return sc;
  }
  if (t.output === "cards") {
    const sc = [{ key: "title1", cap: "", src: "ai:hook", cover: true }];
    (F.items || []).forEach((x, i) => sc.push({ key: "items", i, cap: x.text, label: String(i + 1), src: x.source }));
    sc.push({ key: "outro_card", cap: F.outro_card, src: "ai:hero" });
    return sc;
  }
  const out = [];
  for (const s of t.segments || []) {
    if (s.each) {
      (F[s.each] || []).forEach((it, i) => {
        const c = { ...ctx, text: it.text, source: it.source, n: i + 1 };
        out.push({ key: s.each, i, cap: fill(s.say, c), label: s.label ? fill(s.label, c) : "", mark: s.mark, src: it.source });
      });
    } else {
      const cap = fill(s.say || s.text || "", ctx);
      if (s.optional && !cap) continue;
      const key = ((s.say || "").match(/\{(\w+)/) || [])[1];
      out.push({ key, cap, label: s.label ? fill(s.label, ctx) : "", mark: s.mark, src: fill(s.source || "", ctx), counter: s.counter ? fill(s.counter, ctx) + fill(s.unit || "", ctx) : "" });
    }
  }
  return out;
}
function flat(F) { const o = {}; for (const [k, v] of Object.entries(F)) if (!Array.isArray(v)) o[k] = v; return o; }

function cachedFrame(src) {
  const M = S.make;
  if (!M.info || !src || !src.startsWith("ai:")) return "";
  const shot = src.slice(3);
  return M.info.cached.includes(shot) ? `${API}/media/products/${encodeURIComponent(M.info.folder)}/_clips/ai_${shot}.jpg` : "";
}

function updatePreview() {
  const M = S.make, t = curTpl();
  if (!$("#phone")) return;
  const scenes = buildScenes();
  if (!scenes.length) return;
  const i = ((M.scene % scenes.length) + scenes.length) % scenes.length;
  const s = scenes[i];
  const ctx = { ...(M.info || {}), name: (M.info && M.info.name) || M.product.name || "상품", ...flat(M.fields) };
  const bg = ((M.mode === "ai" || M.mode === "smart") && cachedFrame(s.src)) || photoUrl();
  $("#pv-video").style.backgroundImage = bg ? `url('${bg}')` : "";
  const a = isClone() ? S.analysis[M.ref] : null;
  const hlColor = a && a.caption && a.caption.color === "green" ? "#5ae65a" : a && a.caption && a.caption.color === "red" ? "#ff5046" : "";
  $("#phone").style.setProperty("--hl", hlColor || "var(--accent)");
  $("#pv-t1").textContent = t.engine === "short" ? "" : fill(t.title ? t.title[0] : "", ctx);
  $("#pv-t2").textContent = fill(t.title ? t.title[1] : "", ctx) || "";
  $("#pv-t1").hidden = !$("#pv-t1").textContent;
  $("#pv-info").textContent = fill(t.info || "", ctx);
  $("#pv-info").hidden = !$("#pv-info").textContent;
  $("#pv-ai").hidden = !(M.opts.ai_label && (M.mode === "ai" || M.mode === "smart"));
  const lab = $("#pv-label");
  if (s.mark) lab.innerHTML = `<span style="display:inline-grid;place-items:center;width:20cqw;height:20cqw;border-radius:50%;border:2px solid #fff;color:#fff;font-size:15cqw;background:${s.mark === "O" ? "#3cc85a" : "#eb3232"}">${s.mark}</span>`;
  else if (s.counter) lab.innerHTML = `<span style="font-size:16cqw;padding:0 4cqw;border-radius:8px;background:rgba(0,0,0,.55)">${esc(s.counter)}</span>`;
  else lab.textContent = s.label || "";
  lab.style.top = s.mark ? "52%" : s.counter ? "36%" : "";
  $("#pv-cap").innerHTML = s.cover ? "" : t.engine === "short" || t.output === "cards" ? esc((s.cap || "…").replace(/\*/g, "")) : hl(s.cap || "…");
  $("#pv-tabs").innerHTML = scenes.map((x, k) => `<button class="${k === i ? "on" : ""}" data-sc="${k}">${k + 1}</button>`).join("") +
    `<button data-sc="auto" class="${M.sceneLocked ? "" : "on"}">자동</button>`;
  $("#pv-tabs").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.sc === "auto") M.sceneLocked = false; else { M.scene = +b.dataset.sc; M.sceneLocked = true; }
    updatePreview();
  };
}


function updateCost() {
  const M = S.make, el = $("#cost"); if (!el) return;
  if (M.opts.look === "origin") {
    el.innerHTML = "산지 사진 → 영상 · 장면마다 밭에서 찍은 듯한 사진을 만든 뒤 영상으로 바꿔요. 올린 영상이 있으면 그 구도를 참고하고, <b>*별표*</b> 단어가 가운데 크게 나와요. 장면당 1~3분, Replicate 요금이 들어요.";
    return;
  }
  if (M.opts.look === "farmer") {
    el.innerHTML = "농부 소개 · 시댄스 2.5가 농부가 대사를 말하는 영상을 만들어요. 목소리는 영상 안에 들어가서 따로 입힌 TTS는 빼요. 장면당 4~8초, 480p(가장 싼 화질) 기준 초당 약 $0.10입니다.";
    return;
  }
  if (M.opts.look === "ucc") {
    el.innerHTML = "UCC · 한국 시니어 농부 또는 어부가 상품을 소개하는 영상 한 편을 시댄스 2.5로 만들어요. 15초, 480p(가장 싼 화질)라 초당 약 $0.10, 한 편 약 $1.5입니다.";
    return;
  }
  const t = curTpl();
  if (t.output === "cards") { el.innerHTML = "카드는 이미 만든 AI 장면 사진이 있으면 그걸 배경으로, 없으면 올린 사진으로 만들어요. <b>추가 비용 없음.</b>"; return; }
  if (M.mode === "photo") { el.innerHTML = "사진만 사용 · <b>AI 장면 비용 없음</b> · 음성(무료 TTS)·자막·전환·배경음악이 들어가요."; return; }
  if (M.mode === "smart") {
    el.innerHTML = `똑똑하게 채우기 · 상품 키워드와 같은 품목인지 AI가 확인한 영상만 써요. 참치·문어·빵처럼 다른 음식이면 버리고, 맞는 영상이 없으면 <b>상품 사진으로 AI 이미지를 만들어 영상으로</b> 바꿔요.`;
    return;
  }
  const cached = new Set((M.info && M.info.cached) || []);
  // 서버는 같은 장면 종류라도 장면마다 하나씩 만든다 → 장면 수로 센다
  const ai = buildScenes().map((s) => s.src).filter((s) => s && s.startsWith("ai:")).map((s) => s.slice(3));
  const fresh = ai.filter((s) => !cached.has(s));
  const label = (id) => (S.boot.scenes.find((x) => x.id === "ai:" + id) || {}).label || id;
  el.innerHTML = `AI 장면 ${ai.length}개 사용 · <b>새로 만들 장면 ${fresh.length}개</b>${fresh.length ? ` (${fresh.map(label).map(esc).join(", ")}) · 예상 비용 약 ${(fresh.length * 800).toLocaleString()}원` : " · 추가 비용 없음"}<br>
    <span class="muted">새 장면 하나에 약 800원(장면 사진 1장 + 5초 영상, 2026년 11월 요금 기준 추정)이고 1~3분 걸려요. 한 번 만든 장면은 다음 영상에서 무료예요. 만든 뒤 Claude가 실물 사진과 같은지 점검해요.</span>`;
}

function collectFields() {
  const M = S.make, t = curTpl(), out = {};
  for (const f of t.fields) {
    const v = M.fields[f.key];
    if (f.type === "list") out[f.key] = (v || []).filter((x) => x.text.trim()).map((x) => ({ text: x.text.trim(), source: x.source }));
    else out[f.key] = typeof v === "string" ? v.trim() : v;
  }
  if (isClone()) {
    out.lines = (M.fields.lines || []).map((l) => ({ say: (l.say || "").trim(), label: l.label, role: l.role, source: l.source }));
    out.voice_mode = M.fields.voice_mode;
  }
  return { ...out, music: M.opts.music, voice: M.opts.voice, ai_label: M.opts.ai_label || !!M.opts.look,
    motion: motionOk(M.tpl) && M.opts.motion,
    motion_style: M.opts.motion_style || "clean",
    look: M.opts.look || "",
    ucc_who: M.opts.ucc_who === "woman" ? "woman" : "man",
    ucc_role: M.opts.ucc_role || "auto" };
}

function validate() {
  const t = curTpl(), F = collectFields(), errs = [];
  for (const f of t.fields) {
    const v = F[f.key];
    if (f.type === "list" && v.length < (f.min || 1)) errs.push(`${f.label}을(를) ${f.min}개 이상 써 주세요`);
    const required = ["hook", "line1", "hook_text", "reveal", "a_say", "b_say", "verdict"].concat(isClone() ? [] : ["title1"]);
    if (required.includes(f.key) && !v) errs.push(`${f.label}이(가) 비어 있어요`);
    if (f.key === "count" && t.id === "물량리빌" && !v) errs.push("개수(숫자)를 넣어 주세요");
  }
  if (isClone() && F.lines.some((l) => !l.say)) errs.push("비어 있는 장면 문장이 있어요. 초안을 만들거나 직접 써 주세요");
  return errs;
}

async function startRender() {
  const M = S.make;
  const errs = validate();
  if (errs.length) return toast(errs[0], true);
  const btn = $("#render");
  btn.disabled = true;
  try {
    const mode = M.mode === "ai" && !aiAvailable() ? "smart" : (M.mode || "smart");
    const fields = collectFields();
    const job = await api("/api/render", { product: M.info.folder, template: M.tpl, ref: M.ref, mode, fields });
    M.job = job.id;
    showJob(job.id);
    refreshBadge();
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}

async function showJob(id) {
  clearTimeout(S.poll);
  const box = $("#job"); if (!box) return;
  // 2초마다 HTML을 다시 그리면 <details>가 닫히므로, 펼친 상태를 기억한다
  const logOpen = !!box.querySelector("details.log-panel[open], details[open]");
  let j;
  try { j = await api("/api/jobs/" + encodeURIComponent(id)); } catch (e) { box.innerHTML = ""; return; }
  const btn = $("#render");
  if (j.status === "queued" || j.status === "running") {
    if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spin"></span> 만드는 중…`; }
    box.innerHTML = `<div class="progress"><div class="bar"><i></i></div>
      <div style="margin-top:6px"><b>${j.status === "queued" ? "앞 작업이 끝나면 시작해요" : esc(friendlyStep(j.log))}</b></div>
      <details class="log-panel"${logOpen ? " open" : ""}><summary class="muted">자세한 진행 기록</summary><div class="log">${esc(j.log.slice(-14).join("\n")) || "시작하는 중…"}</div></details></div>`;
    S.poll = setTimeout(() => showJob(id), 2000);
    return;
  }
  if (btn) { btn.disabled = false; btn.textContent = "다시 만들기"; }
  refreshBadge();
  if (j.status === "error") {
    box.innerHTML = `<div class="progress"><div class="status error">만들지 못했어요</div><p>${esc(j.error || "")}</p>
      <details class="log-panel"${logOpen ? " open" : ""}><summary class="muted">자세한 기록 (문제를 알릴 때 보여 주세요)</summary><div class="log">${esc(j.log.slice(-30).join("\n"))}</div></details></div>`;
    return;
  }
  box.innerHTML = resultHtml(j) + fidelityHtml(j) + chatHtml();
  bindResult(j);
}

/* 진행 기록 한 줄 → 쉬운 말 */
function friendlyStep(log) {
  const total = log.filter((l) => /^\s+\[/.test(l)).length;
  for (const l of [...log].reverse()) {
    let m;
    if ((m = l.match(/스톡 영상 채택:\s*(\w+)/))) return `레퍼런스와 비슷한 무료 스톡을 넣었어요 (‘${SHOT_KO[m[1]] || m[1]}’)`;
    if (/스톡 영상 검색/.test(l)) return "레퍼런스 장면과 비슷한 무료 스톡 영상을 찾는 중";
    if (/스톡 없음 → AI|스톡 영상 없음/.test(l)) return "스톡이 없어 AI 장면으로 이어가는 중";
    if ((m = l.match(/AI 장면 사진 생성: (\w+)/))) return `AI가 ‘${SHOT_KO[m[1]] || m[1]}’ 장면 사진을 만드는 중 (장면 ${total + 1})`;
    if ((m = l.match(/AI 영상 생성: (\w+)/))) return `‘${SHOT_KO[m[1]] || m[1]}’ 장면을 5초 영상으로 바꾸는 중… 1~3분 걸려요`;
    if (/배경음악 생성/.test(l)) return "배경음악을 만드는 중 (처음 한 번만)";
    if (/스톡 영상/.test(l)) return "비슷한 무료 스톡 영상을 찾는 중";
    if (/^\s+\[/.test(l)) return `장면 ${total}개 완성 · 다음 장면 준비 중`;
    if (/→/.test(l)) return "장면을 이어 붙이는 중";
  }
  return "준비 중";
}

function resultHtml(j) {
  const r = j.result;
  if (r.type === "cards") {
    return `<div class="progress"><div class="status done">✓ 카드 ${r.files.length}장 완성</div>
      <div class="cards" style="margin-top:10px">${r.files.map((f) => `<a href="${f}" download><img src="${f}" alt=""></a>`).join("")}</div>
      <div class="muted" style="margin-top:6px">카드를 눌러 한 장씩 저장하세요. 인스타 캐러셀·틱톡 사진 모드에 올리면 돼요.</div></div>`;
  }
  const sources = Array.isArray(r.sources) ? r.sources : [];
  const sourcesHtml = sources.length
    ? `<details class="sources-box" open style="margin-top:12px"><summary><b>영상 출처</b> <span class="muted">장면마다 어디서 가져왔는지</span></summary>
        <ol class="sources-list">${sources.map((s) => `<li><b>장면 ${s.scene}</b> · ${esc(s.label)}${s.attribution ? `<div class="muted">${esc(s.attribution)}</div>` : ""}</li>`).join("")}</ol>
      </details>`
    : `<div class="muted" style="margin-top:10px">출처 기록이 없어요. 다시 만들면 장면별 출처가 여기에 남아요.</div>`;
  return `<div class="result">
    <video src="${r.file}" controls playsinline preload="metadata"></video>
    <div>
      <div class="status done">✓ 완성${j.used_ai ? " · AI 장면 새로 생성됨" : ""}</div>
      <p class="muted">${esc(j.product)} · ${esc(j.template_name)} · ${esc(j.finished || "")}</p>
      ${(r.warnings || []).length ? `<div class="lint"><b>⚠ 일부 장면은 계획대로 만들지 못했어요</b>${r.warnings.map((w) => `<div>${esc(w)}</div>`).join("")}</div>` : ""}
      <div class="cta-row">
        <a class="btn primary" href="${r.file}" download>영상 저장 (mp4)</a>
        <button class="btn yellow" id="post-btn">📋 올릴 글 만들기</button>
        <button class="btn" id="hooks-btn">첫 문장만 다른 3편 (A/B)</button>
      </div>
      <a class="btn primary pub-next" href="#/publish?job=${encodeURIComponent(j.id)}">🚀 다음: 플랫폼에 올리기 →</a>
      <div class="muted" style="margin-top:6px">휴대폰에 옮길 때: 저장한 mp4를 카카오톡 ‘나와의 채팅’이나 휴대폰 연결로 보내면 돼요.</div>
      ${sourcesHtml}
      <div id="post-box">${j.post ? postHtml(j.post, []) : ""}</div>
      ${r.script ? `<details style="margin-top:12px"><summary>대본 보기</summary><div class="script">${esc(r.script)}</div></details>` : ""}
    </div></div>`;
}

const PLATFORM_KO = { youtube: "유튜브 쇼츠", instagram: "인스타 릴스", tiktok: "틱톡", naver: "네이버 클립" };
function postHtml(post, lint) {
  return `<div class="post">${(lint || []).length ? `<div class="lint"><b>⚠ 올릴 글 점검 ${lint.length}건</b>${lint.map((h) => `<div><mark>${esc(h.word)}</mark> — ${esc(h.why)}</div>`).join("")}</div>` : ""}
    ${Object.entries(post).filter(([, v]) => v && typeof v === "object").map(([k, v]) => {
      const text = [v.title, v.caption || v.description, (v.tags || []).join(" ")].filter(Boolean).join("\n\n");
      return `<div class="post-card"><div class="post-head"><b>${esc(PLATFORM_KO[k] || k)}</b><button class="btn small" data-copy="${esc(text)}">복사</button></div><div class="script">${esc(text)}</div></div>`;
    }).join("")}</div>`;
}
// http 주소(같은 와이파이의 다른 기기)에는 navigator.clipboard가 없다
async function copyText(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const box = document.body.appendChild(Object.assign(document.createElement("textarea"), { value: text }));
  box.select();
  const ok = document.execCommand("copy");
  box.remove();
  if (!ok) throw new Error("copy");
}
function bindCopy() {
  document.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => {
    try { await copyText(b.dataset.copy); toast("복사했어요"); }
    catch (e) { toast("복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요", true); }
  });
}

/* ---------- 업로드 화면: 완성 영상 고르기 → 플랫폼에 올리기 ---------- */
async function renderPublishPage(jobId) {
  $("#app").innerHTML = `<h1>업로드</h1><p class="lead">완성된 영상을 골라 유튜브 쇼츠·인스타 릴스·틱톡에 바로 올리거나 예약해요.</p><div id="pub-page"><div class="loading">불러오는 중…</div></div>`;
  const el = $("#pub-page");
  let jobs;
  try { jobs = (await api("/api/jobs")).filter((j) => j.status === "done" && j.result && j.result.type === "video"); }
  catch (e) { el.innerHTML = `<div class="empty panel">목록을 불러오지 못했어요: ${esc(e.message)}</div>`; return; }
  if (!jobs.length) { el.innerHTML = `<div class="empty panel">올릴 완성 영상이 없어요. <a href="#/make">영상 제작</a>에서 먼저 만들어 주세요.</div>`; return; }
  const j = jobs.find((x) => x.id === jobId) || jobs[0];
  S.lastJob = j;
  el.innerHTML = `<div class="pub-layout">
    <div class="panel pub-pick">
      <b>1. 올릴 영상</b>
      <div class="pub-list">${jobs.map((x) => `<a class="pub-vid${x.id === j.id ? " on" : ""}" href="#/publish?job=${encodeURIComponent(x.id)}">
        <video src="${x.result.file}#t=1" preload="metadata" muted></video>
        <span><b>${esc(x.product)}</b><br><span class="muted">${esc(x.template_name)} · ${esc(x.finished || x.created || "")}</span></span></a>`).join("")}</div>
    </div>
    <div>
      <div class="panel"><b>2. 미리보기</b><video class="pub-preview" src="${j.result.file}" controls playsinline preload="metadata"></video>
        ${j.post ? "" : `<button class="btn small" id="pub-postgen" style="margin-top:8px">📋 올릴 글 자동으로 쓰기</button>`}</div>
      <div id="pub-box"></div>
    </div>
  </div>`;
  const gen = $("#pub-postgen");
  if (gen) gen.onclick = async () => {
    gen.disabled = true; gen.innerHTML = `<span class="spin"></span> 쓰는 중…`;
    try { const d = await api("/api/post", { job: j.id }); j.post = d.post; gen.remove(); renderPublish(j, true); }
    catch (e) { toast(e.message, true); gen.disabled = false; gen.textContent = "📋 올릴 글 자동으로 쓰기"; }
  };
  renderPublish(j);
}

/* ---------- 플랫폼에 올리기 (유튜브 쇼츠·인스타 릴스·틱톡) ---------- */
const PUB = "/api/publish/";
async function pubApi(p, body) {
  const r = await fetch(PUB + p, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `요청 실패 (${r.status})`);
  return d;
}
const PUB_STATUS_KO = { waiting: "기다리는 중", running: "올리는 중…", done: "완료", error: "실패" };
function pubDefaults(j) {
  const p = j.post || {};
  const yt = p.youtube || {}, ig = p.instagram || {};
  return {
    title: yt.title || j.product || "",
    caption: ig.caption ? [ig.caption, (ig.tags || []).join(" ")].filter(Boolean).join("\n\n")
      : [yt.description, (yt.tags || []).join(" ")].filter(Boolean).join("\n\n"),
  };
}
async function renderPublish(j, refill = false) {
  const box = $("#pub-box");
  if (!box || !j.result || j.result.type !== "video") return;
  let st;
  try { st = await pubApi("status"); } catch (e) { box.innerHTML = ""; return; }
  const file = j.result.file;
  const prev = { title: $("#pub-title")?.value, caption: $("#pub-caption")?.value };
  const def = pubDefaults(j);
  const v = refill || prev.title === undefined ? def : prev;
  const row = (k, name) => {
    const s = st[k];
    const state = s.connected ? `<span class="status done">연결됨</span>`
      : !s.ready ? `<span class="muted">키 없음 · <a href="/keys?for=sns" target="_top">키 넣기</a></span>`
      : k === "youtube" ? `<a class="btn small" href="${PUB}youtube/connect" target="_blank" rel="noopener">구글 계정 연결</a>`
      : `<a class="btn small" href="${PUB}tiktok/connect" target="_blank" rel="noopener">틱톡 계정 연결</a>`;
    return `<label class="pub-row"><input type="checkbox" data-pub="${k}" ${s.connected ? "checked" : "disabled"}> <b>${name}</b> ${state}</label>`;
  };
  const mine = (st.queue || []).filter((q) => q.file === file);
  box.innerHTML = `<div class="panel" style="margin-top:14px">
    <div class="post-head"><b>3. 올릴 곳과 글</b><span class="muted">선택한 곳에 영상과 글을 바로 올려요</span></div>
    <div style="display:grid;gap:6px;margin:8px 0">${row("youtube", "유튜브 쇼츠")}${row("instagram", "인스타 릴스")}${row("tiktok", "틱톡")}</div>
    ${st.tiktok.ready && !st.tiktok.connected && !st.tiktok.paste ? `<div class="hint muted" style="margin-bottom:8px">틱톡 개발자 사이트 앱의 Redirect URI에 <code>${esc(st.tiktokRedirect)}</code> 를 넣어 두세요.</div>` : ""}
    ${st.tiktok.ready && !st.tiktok.connected && st.tiktok.paste ? `<div class="field" style="margin-bottom:8px"><label>틱톡 로그인 후 주소창 주소 붙여넣기</label>
      <div style="display:flex;gap:6px"><input type="text" id="tt-url" placeholder="https://...?code=..." style="flex:1"><button class="btn small" id="tt-finish">연결 마치기</button></div>
      <span class="hint">틱톡은 https 주소로만 돌아와서, 로그인 뒤 열린 페이지의 주소를 복사해 넣어야 해요.</span></div>` : ""}
    ${st.youtube.ready && !st.youtube.connected ? `<div class="hint muted" style="margin-bottom:8px">구글 클라우드 OAuth 클라이언트의 ‘승인된 리디렉션 URI’에 <code>${esc(st.youtubeRedirect)}</code> 를 넣어 두세요.</div>` : ""}
    <div class="field"><label>제목 <span class="muted">유튜브용 · 100자</span></label><input type="text" id="pub-title" maxlength="100" value="${esc(v.title)}"></div>
    <div class="field" style="margin-top:8px"><label>설명·캡션 <span class="muted">${j.post ? "‘올릴 글’에서 채웠어요" : "위 ‘올릴 글 자동으로 쓰기’로 채울 수 있어요"}</span></label><textarea id="pub-caption" rows="5">${esc(v.caption)}</textarea></div>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px">
      <label><input type="radio" name="pub-when" value="now" checked> 지금 올리기</label>
      <label><input type="radio" name="pub-when" value="later"> 예약</label>
      <input type="datetime-local" id="pub-at" hidden>
      <button class="btn primary" id="pub-go">선택한 곳에 올리기</button>
    </div>
    <div class="hint muted" style="margin-top:6px">예약: 유튜브는 지금 비공개로 올라가고 그 시각에 유튜브가 공개해요. 인스타·틱톡은 그 시각에 이 PC의 윙스팜이 켜져 있어야 올라가요(꺼져 있으면 켜진 뒤 바로).</div>
    ${mine.length ? `<div style="margin-top:10px;display:grid;gap:4px">${mine.map((q) => `<div class="pub-item"><b>${esc(PLATFORM_KO[q.platform])}</b> · ${esc(PUB_STATUS_KO[q.status])}${q.status === "waiting" ? ` · ${esc(new Date(q.at).toLocaleString("ko-KR"))}` : ""}
      ${q.message ? `<span class="muted"> — ${esc(q.message)}</span>` : ""}${q.url ? ` <a href="${esc(q.url)}" target="_blank" rel="noopener">보기</a>` : ""}
      ${q.status === "waiting" ? ` <button class="btn small" data-pubcancel="${q.id}">취소</button>` : ""}</div>`).join("")}</div>` : ""}
  </div>`;

  document.querySelectorAll("input[name=pub-when]").forEach((r) => r.onchange = () => { $("#pub-at").hidden = r.value !== "later" || !r.checked; });
  const tf = $("#tt-finish");
  if (tf) tf.onclick = async () => {
    try { await pubApi("tiktok/finish", { url: $("#tt-url").value }); toast("틱톡을 연결했어요"); renderPublish(j); }
    catch (e) { toast(e.message, true); }
  };
  document.querySelectorAll("[data-pubcancel]").forEach((b) => b.onclick = async () => {
    try { await pubApi("cancel", { id: b.dataset.pubcancel }); renderPublish(j); } catch (e) { toast(e.message, true); }
  });
  $("#pub-go").onclick = async () => {
    const platforms = [...document.querySelectorAll("[data-pub]:checked")].map((c) => c.dataset.pub);
    if (!platforms.length) return toast("올릴 곳을 골라 주세요", true);
    const later = document.querySelector("input[name=pub-when]:checked").value === "later";
    const atRaw = $("#pub-at").value;
    if (later && !atRaw) return toast("예약 시각을 골라 주세요", true);
    const at = later ? new Date(atRaw).toISOString() : undefined;
    const names = platforms.map((p) => PLATFORM_KO[p]).join(", ");
    if (!confirm(`${names}에 ${later ? new Date(atRaw).toLocaleString("ko-KR") + "에" : "지금 바로"} 올릴까요?\n올라가면 공개 게시물이 돼요.${platforms.includes("tiktok") ? "\n(틱톡은 앱 심사 전이면 ‘나만 보기’로만 올라가요)" : ""}`)) return;
    try {
      await pubApi("upload", { platforms, file, title: $("#pub-title").value, caption: $("#pub-caption").value, ai: j.mode !== "photo", at });
      toast(later ? "예약했어요" : "올리기 시작했어요");
      renderPublish(j);
    } catch (e) { toast(e.message, true); }
  };
  clearTimeout(S.pubPoll);
  if (mine.some((q) => q.status === "running" || (q.status === "waiting" && new Date(q.at) <= new Date()))) {
    S.pubPoll = setTimeout(() => { if (document.body.contains(box)) renderPublish(j); }, 5000);
  }
}
window.addEventListener("message", (e) => { if (e.data === "publish-connected" && S.lastJob) renderPublish(S.lastJob); });

/* 첫 문장만 바꾼 3편: 장면은 다시 쓰므로 AI 장면 비용이 들지 않는다 */
function hookKey() {
  const M = S.make;
  if (isClone()) return "lines";
  return ["hook", "line1", "hook_text"].find((k) => k in M.fields) || null;
}
async function makeHookAB(btn) {
  const M = S.make, key = hookKey();
  if (!key) return toast("이 형식은 첫 문장을 바꿀 수 없어요", true);
  const cur = collectFields();
  const hook = key === "lines" ? (cur.lines[0] || {}).say : cur[key];
  const rest = key === "lines" ? cur.lines.slice(1).map((l) => l.say) : allTexts().filter((t) => t !== hook);
  btn.disabled = true; btn.innerHTML = `<span class="spin"></span> 훅 쓰는 중…`;
  try {
    const { hooks } = await api("/api/hooks", { product: M.info.folder, kind: curTpl().name, hook, rest });
    for (const h of hooks) {
      const f = JSON.parse(JSON.stringify(cur));
      if (key === "lines") f.lines[0].say = h.text; else f[key] = h.text;
      await api("/api/render", { product: M.info.folder, template: M.tpl, ref: M.ref, mode: M.mode, fields: f });
    }
    toast(`첫 문장만 다른 ${hooks.length}편을 만들기 시작했어요: ${hooks.map((h) => h.type).join(" · ")}`);
    location.hash = "#/jobs";
  } catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = "첫 문장만 다른 3편 (A/B)"; }
}

function fidelityHtml(j) {
  const f = (j.fidelity || []).filter((x) => x.shot && x.shot !== "?");
  if (!f.length) return "";
  const bad = f.filter((x) => x.score !== null && x.score < 7);
  const notPhoto = f.some((x) => x.ref_is_photo === false);
  return `<div class="fidelity">
    <h3>실물 일치 점검 <span class="muted">· Claude가 AI 장면과 올린 사진을 비교했어요</span></h3>
    ${notPhoto ? `<p class="lint" style="margin:0 0 8px">올린 이미지가 실제 사진이 아니라 그림이라 정확히 비교하기 어려워요. 실제 상품 사진으로 다시 올려 주세요.</p>` : ""}
    <p class="muted" style="margin:0 0 8px">${bad.length ? `<b style="color:var(--red)">${bad.length}개 장면</b>이 실제 상품과 다르게 보일 수 있어요. 생물 상품은 ‘영상과 달라요’가 반품·낮은 별점으로 이어지니, 다시 만들기를 권해요.` : "모든 AI 장면이 실제 상품과 같은 상품으로 보여요."}</p>
    <div class="fid-grid">${f.map((x) => `<div class="fid ${x.score !== null && x.score < 7 ? "bad" : ""}">
      <div class="fimg" style="background-image:url('${API}/media/products/${encodeURIComponent(j.product)}/_clips/ai_${esc(x.shot)}.jpg?${Date.now() % 1e5}')"></div>
      <div><b>${esc(SHOT_KO[x.shot] || x.shot)}</b> <span class="score">${x.score ?? "?"}/10</span>
      <div class="muted">${esc(x.issue || "실물과 같아 보여요")}</div>
      ${x.score !== null && x.score < 7 ? `<div class="fid-actions"><button class="btn small" data-myphoto="${esc(x.shot)}">내 사진으로 바꾸기 (무료)</button><button class="btn small ghost" data-reshoot="${esc(x.shot)}">AI로 다시 만들기</button></div>` : ""}</div>
    </div>`).join("")}</div></div>`;
}

function chatHtml() {
  const M = S.make;
  return `<div class="chat panel">
    <h3>말로 고치기 <span class="muted">· Claude가 설정을 고친 뒤 다시 만들어요</span></h3>
    <div class="chat-log" id="chat-log">${M.chat.map((c) => `<div class="msg ${c.who}">${esc(c.text)}</div>`).join("") ||
      `<div class="muted">예: “첫 문장을 더 궁금하게 바꿔줘”, “남자 목소리로, 음악은 잔잔하게”, “2번째 장면 빼고 먹는 장면 하나 추가해줘”</div>`}</div>
    <form id="chat-form" class="chat-in"><input type="text" id="chat-text" placeholder="어떻게 고칠까요?"><button class="btn primary">보내기</button></form>
    <label class="chk" style="margin-top:6px"><input type="checkbox" id="chat-auto" checked> 고친 다음 바로 다시 만들기</label>
  </div>`;
}

/* 실물과 다른 AI 장면을 올린 사진 컷으로 바꾼다 (비용 없음) */
function useMyPhoto(shot) {
  const M = S.make, src = "ai:" + shot;
  let n = 0;
  for (const [k, v] of Object.entries(M.fields)) {
    if (v === src) { M.fields[k] = "photo:1"; n++; }
    else if (Array.isArray(v)) v.forEach((x) => { if (x && x.source === src) { x.source = "photo:1"; n++; } });
  }
  return n;
}

function bindResult(j) {
  const M = S.make;
  bindCopy();
  document.querySelectorAll("[data-myphoto]").forEach((b) => b.onclick = () => {
    const n = useMyPhoto(b.dataset.myphoto);
    if (!n) return toast("이 영상에서는 바꿀 장면이 없어요 (판매형은 장면이 고정이에요). ‘AI로 다시 만들기’를 써 주세요.", true);
    $("#fields").innerHTML = fieldsHtml(curTpl()); updatePreview(); updateCost();
    toast(`${n}개 장면을 내 사진 컷으로 바꿨어요. 다시 만들게요.`);
    startRender();
  });
  const pbtn = $("#post-btn");
  if (pbtn) pbtn.onclick = async () => {
    pbtn.disabled = true; pbtn.innerHTML = `<span class="spin"></span> 쓰는 중…`;
    try { const d = await api("/api/post", { job: j.id }); j.post = d.post; $("#post-box").innerHTML = postHtml(d.post, d.lint); bindCopy(); }
    catch (e) { toast(e.message, true); }
    pbtn.disabled = false; pbtn.textContent = "📋 올릴 글 다시 쓰기";
  };
  const hbtn = $("#hooks-btn");
  if (hbtn) hbtn.onclick = () => makeHookAB(hbtn);
  document.querySelectorAll("[data-reshoot]").forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try {
      const d = await api("/api/reshoot", { product: j.product, shot: b.dataset.reshoot });
      M.info = d.product;
      toast("이 장면을 치워 뒀어요. ‘다시 만들기’를 누르면 새로 만들어요.");
      updateCost();
    } catch (e) { toast(e.message, true); b.disabled = false; }
  });
  const form = $("#chat-form");
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const text = $("#chat-text").value.trim(); if (!text) return;
    M.chat.push({ who: "me", text });
    const log = $("#chat-log");
    log.innerHTML = M.chat.map((c) => `<div class="msg ${c.who}">${esc(c.text)}</div>`).join("") + `<div class="msg ai"><span class="spin"></span> 고치는 중…</div>`;
    const btn = form.querySelector("button"); btn.disabled = true;
    try {
      const fields = { ...collectFields() };
      const d = await api("/api/chat", { product: M.info.folder, template: M.tpl, ref: M.ref, fields, message: text });
      applyFields(d.fields);
      M.chat.push({ who: "ai", text: d.reply });
      const auto = $("#chat-auto").checked;
      $("#fields").innerHTML = fieldsHtml(curTpl()); updatePreview(); updateCost(); runLint();
      log.innerHTML = M.chat.map((c) => `<div class="msg ${c.who}">${esc(c.text)}</div>`).join("");
      $("#chat-text").value = "";
      if (auto) startRender();
    } catch (err) { M.chat.pop(); toast(err.message, true); log.innerHTML = M.chat.map((c) => `<div class="msg ${c.who}">${esc(c.text)}</div>`).join(""); }
    btn.disabled = false;
  };
}

/* 대화 수정 결과를 화면 상태로 */
function applyFields(nf) {
  const M = S.make;
  if (nf.music) M.opts.music = nf.music;
  if (nf.voice) M.opts.voice = nf.voice;
  if (nf.ai_label !== undefined) M.opts.ai_label = !!nf.ai_label;
  for (const [k, v] of Object.entries(nf)) {
    if (["music", "voice", "ai_label", "motion", "motion_style"].includes(k)) continue;
    if (k === "lines" && Array.isArray(v)) M.fields.lines = v.map((l) => ({ say: l.say || l.text || "", label: l.label || "", role: l.role || "TIP", source: l.source || "ai:hero" }));
    else if (Array.isArray(v)) M.fields[k] = v.map((x) => ({ text: x.text || x.say || "", source: x.source || "photo:1" }));
    else M.fields[k] = v;
  }
  const om = $("#o-music"); if (om) om.value = M.opts.music;
  const ov = $("#o-voice"); if (ov) ov.value = M.opts.voice;
}

/* ---------- 일주일치 기획 ---------- */
async function openPlan() {
  const M = S.make, m = $("#modal");
  m.innerHTML = `<div class="modal-box plan-box"><button class="modal-close">×</button><div class="modal-info" id="plan-body">
    <h2>${esc(M.info.name)} · 일주일 숏폼 기획</h2><div class="anatomy"><span class="spin"></span> Claude가 분석해 둔 레퍼런스 중에서 고르는 중… (20~40초)</div></div></div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ""; };
  $(".modal-close", m).onclick = close;
  m.onclick = (e) => { if (e.target === m) close(); };
  let d;
  try { d = await api("/api/plan", { product: M.info.folder, n: 5 }); }
  catch (e) { $("#plan-body").innerHTML += `<div class="lint">${esc(e.message)}</div>`; return; }
  const body = $("#plan-body"); if (!body) return;
  body.innerHTML = `<h2>${esc(M.info.name)} · 일주일 숏폼 기획</h2>
    ${d.note ? `<div class="formula"><b>이번 주 운영 팁</b><p>${esc(d.note)}</p></div>` : ""}
    <div class="plan-list">${d.plan.map((x, i) => `<label class="plan-item">
      <input type="checkbox" data-pi="${i}" checked>
      <span class="day">${esc(x.day)}</span>
      <img src="${thumb(x.ref)}" onerror="thumbFallback(this,'${esc(x.ref)}')" alt="">
      <div><b>${esc(x.title)}</b><div class="muted">${views(x.views)}회 · ${esc(shortName(x.template))} · ${esc(x.platform || "")} · 목표: ${esc(x.goal || "")}</div><div>${esc(x.why)}</div></div>
    </label>`).join("")}</div>
    <div class="modes" style="margin-top:12px">
      <div class="mode on" data-pm="photo"><b>사진만 (무료)</b><span>먼저 문구·흐름을 확인할 때</span></div>
      <div class="mode ${aiAvailable() ? "" : "disabled"}" data-pm="ai"><b>AI 장면</b><span>새 장면만 비용. 같은 상품끼리 장면을 함께 써요</span></div>
    </div>
    <button class="btn primary big" id="plan-run" style="width:100%">선택한 영상 모두 만들기</button>
    <div class="muted">문구는 Claude가 자동으로 쓰고, 다 만든 뒤 ‘완성된 영상’에서 열어 고칠 수 있어요. 광고 문구 점검 결과도 함께 표시돼요.</div>`;
  let pm = "photo";
  body.querySelectorAll("[data-pm]").forEach((el) => el.onclick = () => {
    if (el.classList.contains("disabled")) return;
    pm = el.dataset.pm; body.querySelectorAll("[data-pm]").forEach((x) => x.classList.toggle("on", x === el));
  });
  $("#plan-run").onclick = async () => {
    const items = d.plan.filter((_, i) => body.querySelector(`[data-pi="${i}"]`).checked).map((x) => ({ ref: x.ref, day: x.day }));
    if (!items.length) return toast("하나 이상 골라 주세요", true);
    try {
      await api("/api/plan/run", { product: M.info.folder, items, mode: pm });
      S.planUntil = Date.now() + 60000;
      close(); toast(`${items.length}편을 만들기 시작했어요. ‘완성된 영상’에서 진행 상황을 볼 수 있어요.`);
      location.hash = "#/jobs";
    } catch (e) { toast(e.message, true); }
  };
}

/* ---------- 만든 영상 ---------- */
async function renderJobs() {
  $("#app").innerHTML = `<h1>완성된 영상</h1><p class="lead">스튜디오에서 만든 영상과 카드입니다. 파일은 shortform/output 폴더에도 저장돼요.</p><div class="jobs" id="jobs"><div class="loading">불러오는 중…</div></div>`;
  const el = $("#jobs");
  try { S.jobs = await api("/api/jobs"); }
  catch (e) { el.innerHTML = `<div class="empty panel">목록을 불러오지 못했어요: ${esc(e.message)} <button class="btn small" onclick="renderJobs()">다시 시도</button></div>`; return; }
  if (!S.jobs.length) { el.innerHTML = `<div class="empty panel">아직 만든 영상이 없어요. <a href="#/refs">레퍼런스</a>에서 시작해 보세요.</div>`; return; }
  el.innerHTML = S.jobs.map((j) => {
    const r = j.result || {};
    const th = r.type === "video" ? `<video src="${r.file}#t=1" preload="metadata" muted></video>` : r.type === "cards" ? `<img src="${r.files[0]}" alt="">` : esc({ queued: "대기", running: "만드는 중", drafting: "문구 쓰는 중", error: "실패" }[j.status] || "");
    const st = { queued: "대기 중", running: "만드는 중", drafting: "문구 쓰는 중", done: "완성", error: "실패" }[j.status];
    const bad = (j.fidelity || []).filter((x) => x.score !== null && x.score < 7).length;
    return `<div class="panel job">
      <div class="thumb">${th}</div>
      <div>
        <div>${j.plan_day ? `<span class="tag tname">${esc(j.plan_day)}요일</span> ` : ""}<b>${esc(j.product)}</b> · ${esc(j.template_name)} <span class="status ${j.status}">${st}</span>${bad ? ` <span class="tag" style="background:var(--red-soft);color:var(--red)">실물 점검 ${bad}건</span>` : ""}${(j.lint || []).length ? ` <span class="tag" style="background:var(--red-soft);color:var(--red)">문구 점검 ${j.lint.length}건</span>` : ""}</div>
        <div class="muted">${esc(j.created)} · ${j.mode === "photo" ? "사진만" : j.mode === "smart" ? "똑똑하게 채우기" : "AI 장면"}${j.ref ? ` · 레퍼런스: ${esc((refOf(j.ref) || {}).title || j.ref)}` : ""}</div>
        ${j.error ? `<div class="muted" style="color:var(--red)">${esc(j.error)}</div>` : ""}
        ${Array.isArray(r.sources) && r.sources.length ? `<details style="margin-top:6px"><summary class="muted">영상 출처 ${r.sources.length}장면</summary><ol class="sources-list">${r.sources.map((s) => `<li><b>${s.scene}.</b> ${esc(s.label)}${s.attribution ? ` — ${esc(s.attribution)}` : ""}</li>`).join("")}</ol></details>` : ""}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        ${r.type === "video" ? `<a class="btn small" href="${r.file}" target="_blank">보기</a><a class="btn small" href="${r.file}" download>저장</a><a class="btn small primary" href="#/publish?job=${encodeURIComponent(j.id)}">올리기</a>` : ""}
        ${r.type === "cards" ? `<a class="btn small" href="${r.files[0]}" target="_blank">카드 보기</a>` : ""}
        ${j.status === "drafting" ? "" : `<button class="btn small" data-again="${esc(j.id)}">열어서 고치기</button>`}
        ${["done", "error"].includes(j.status) ? `<button class="btn small ghost" data-hide="${esc(j.id)}" title="영상 파일은 output 폴더에 남아요">목록에서 빼기</button>` : ""}
      </div>
    </div>`;
  }).join("");
  el.querySelectorAll("[data-again]").forEach((b) => b.addEventListener("click", () => again(b.dataset.again)));
  el.querySelectorAll("[data-hide]").forEach((b) => b.addEventListener("click", async () => {
    try { await api("/api/jobs/hide", { job: b.dataset.hide }); renderJobs(); refreshBadge(); }
    catch (e) { toast(e.message, true); }
  }));
  // 만드는 중인 영상이 있으면 몇 초마다 새로 고친다
  clearTimeout(S.jobsTimer);
  if (S.jobs.some((j) => ["queued", "running", "drafting"].includes(j.status)) || Date.now() < (S.planUntil || 0))
    S.jobsTimer = setTimeout(() => { if (parseHash().path.startsWith("/jobs")) renderJobs(); }, 4000);
}

async function again(id) {
  const j = S.jobs.find((x) => x.id === id);
  const p = S.boot.products.find((x) => x.folder === j.product);
  const M = freshMake();
  M.tpl = j.template; M.ref = j.ref; M.mode = j.mode; M.job = j.status === "done" ? j.id : null;
  if (p) { M.info = p; M.product = { name: p.name, category: p.category || "", origin: p.origin || "", price: p.price || "", unit: p.unit || "", memo: p.memo || "", photoData: null }; }
  const f = JSON.parse(JSON.stringify(j.fields || {}));
  for (const k of ["music", "voice", "ai_label", "motion", "motion_style"]) if (f[k] !== undefined) { M.opts[k] = f[k]; delete f[k]; }
  // 기획·API로 만든 작업은 리스트 칸이 문장만 들어 있을 수 있어 화면 형식으로 맞춘다
  const t = S.boot.templates[j.template];
  for (const fd of (t && t.fields) || []) {
    if (fd.type === "list" && Array.isArray(f[fd.key])) {
      const srcs = fd.sources || ["photo:1"];
      f[fd.key] = f[fd.key].map((x, i) => (typeof x === "string" ? { text: x, source: srcs[i % srcs.length] } : x));
    }
  }
  M.fields = f;
  M.drafted = true; M.via = "이전 작업";
  S.make = M;
  location.hash = `#/make?tpl=${encodeURIComponent(j.template)}&ref=${encodeURIComponent(j.ref || "")}`;
}

async function refreshBadge() {
  try {
    const jobs = await api("/api/jobs");
    const n = jobs.filter((j) => j.status === "queued" || j.status === "running").length;
    const b = $("#job-badge"); b.hidden = !n; b.textContent = n;
  } catch (e) { /* 무시 */ }
}

/* ---------- 시작 ---------- */
async function boot() {
  try {
    S.boot = await api("/api/bootstrap");
  } catch (e) {
    $("#app").innerHTML = `<div class="empty">서버에 연결하지 못했어요: ${esc(e.message)}</div>`;
    return;
  }
  if (S.make && S.make.mode === "ai" && !aiAvailable()) S.make.mode = "smart";
  // Gemini 키가 있으면 기본 목소리를 Gemini로, 없으면 무료 edge/OpenAI 여성
  if (S.make) {
    if (S.boot.keys && S.boot.keys.gemini) {
      if (!String(S.make.opts.voice || "").startsWith("Gemini")) S.make.opts.voice = "Gemini 여성 · 또렷한";
    } else if (String(S.make.opts.voice || "").startsWith("Gemini")) {
      S.make.opts.voice = "여성";
    }
  }
  if (S.boot.notice) {
    const bar = document.createElement("div");
    bar.className = "deploy-notice";
    bar.setAttribute("role", "status");
    bar.textContent = S.boot.notice;
    $("#app")?.prepend(bar);
  }
  window.addEventListener("hashchange", route);
  route();
  refreshBadge();
}
boot();
