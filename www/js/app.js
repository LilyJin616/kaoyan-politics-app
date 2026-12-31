/**
 * 研政脉络 - 主应用控制器
 * 覆盖：每日1章背诵、重点选择/问答题标注、脉络骨架梳理、交互式SVG知识脉络图、艾宾浩斯记忆曲线打卡
 */
(function () {
  const $ = (id) => document.getElementById(id);

  let data = null;
  let chapters = [];
  let chapterById = {};
  let allPointsFlat = []; // [{ chapter, point }]
  let pointLookup = {};   // { [pointId]: { chapter, point } }
  let state = null;
  let todayStr = MemoryCurve.formatLocalDate();

  // 当前全屏学习会话状态
  let study = null; // { chapter, mode: 'new'|'review'|'browse', stage: 'recite'|'synthesis'|'mindmap', hideBlanks, examFilter, zoom, mmView: 'svg'|'outline', synAnswers: {} }

  // 图库与考点库筛选状态
  let mapSubjectFilter = "all";
  let bankTypeFilter = "all";
  let bankQuery = "";

  // 打卡日历年月
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth();

  // 当前详情抽屉考点
  let currentDetailPointId = null;

  // ==================== 工具函数 ====================
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function stripBlanks(text) {
    return String(text || "").replace(/\{\{([^}]+)\}\}/g, "$1");
  }

  function renderClozeHtml(text, hideBlanks) {
    const escaped = esc(text);
    return escaped.replace(/\{\{([^}]+)\}\}/g, (_, kw) => {
      const cls = hideBlanks ? "cloze-blank masked" : "cloze-blank";
      return `<span class="${cls}" data-blank="1" title="点击显示/遮挡关键词">${kw}</span>`;
    });
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2300);
  }

  function renderExamBadges(p) {
    const arr = [];
    if (p.isChoiceKey) arr.push(`<span class="badge-choice">🎯 重点选择题</span>`);
    if (p.isEssayKey) arr.push(`<span class="badge-essay">✍️ 重点问答题</span>`);
    if (p.tag) arr.push(`<span class="badge-neutral">${esc(p.tag)}</span>`);
    return arr.join("");
  }

  // ==================== 初始化 ====================
  async function init() {
    todayStr = MemoryCurve.formatLocalDate();
    state = PoliticsStore.loadState();

    const savedTheme = localStorage.getItem("kaoyan_politics_theme");
    if (savedTheme === "dark") {
      document.body.classList.add("dark");
      $("themeToggleBtn").textContent = "☀️";
    }

    try {
      const resp = await fetch("./data/politics_chapters.json");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      data = await resp.json();
      chapters = data.chapters || [];
      chapterById = {};
      allPointsFlat = [];
      pointLookup = {};
      for (const ch of chapters) {
        chapterById[ch.id] = ch;
        for (const p of ch.points) {
          allPointsFlat.push({ chapter: ch, point: p });
          pointLookup[p.id] = { chapter: ch, point: p };
        }
      }
    } catch (err) {
      $("loadingView").innerHTML = `<p style="color:var(--red);padding:20px;">考点数据加载失败：${esc(err.message)}</p>`;
      return;
    }

    bindEvents();
    syncSettingsUI();
    renderAll();
    $("loadingView").classList.add("hidden");

    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  function renderAll() {
    todayStr = MemoryCurve.formatLocalDate();
    $("streakCount").textContent = PoliticsStore.calculateStreak(state.checkins, todayStr);
    renderHome();
    renderMaps();
    renderBank();
    renderStats();
  }

  // ==================== Tab 1: 今日计划 ====================
  function renderHome() {
    const plan = MemoryCurve.buildDailyPlan(chapters, state.chapterProgress, state.settings, todayStr);
    const checkin = state.checkins[todayStr];
    const isCheckedIn = Boolean(checkin && checkin.completed);

    const now = new Date();
    const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    $("homeDateLabel").textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · ${week[now.getDay()]}`;

    const unlockedMaps = Object.values(state.chapterProgress).filter((r) => r && r.mindmapUnlocked).length;
    $("homeNewQuota").textContent = plan.todayNewChapter ? "1" : "0";
    $("homeDueCount").textContent = plan.dueReviews.length;
    $("homeUnlockedMaps").textContent = unlockedMaps;

    const badge = $("homeCheckinBadge");
    if (isCheckedIn && plan.totalTasksLeft === 0) {
      badge.textContent = "✓ 今日已通关";
      badge.classList.add("done");
      $("homeHeadline").textContent = "今日新章与复习全部打卡完成！";
    } else if (isCheckedIn) {
      badge.textContent = "✓ 已打卡";
      badge.classList.add("done");
      $("homeHeadline").textContent = `还有 ${plan.dueReviews.length} 章待按曲线复盘`;
    } else {
      badge.textContent = "未打卡";
      badge.classList.remove("done");
      $("homeHeadline").textContent = plan.todayNewChapter
        ? `今日主线：${plan.todayNewChapter.subjectShort} · ${plan.todayNewChapter.chapterNum}`
        : `今日待复习 ${plan.dueReviews.length} 章`;
    }

    // 渲染今日新学章节卡片
    const newBox = $("todayNewChapterContainer");
    if (plan.todayNewChapter) {
      const ch = plan.todayNewChapter;
      $("homeNewHint").textContent = `预计 ${ch.estMinutes} 分钟 · 共 ${ch.points.length} 个核心考点`;
      newBox.innerHTML = `
        <div class="chapter-task-card">
          <div class="ch-meta-row">
            <span class="subject-tag" style="background:${ch.color}">${esc(ch.subjectShort)} · ${esc(ch.chapterNum)}</span>
            <span class="ch-est">${esc(ch.examWeight)}</span>
          </div>
          <h3 class="ch-title">${esc(ch.title)}</h3>
          <p class="ch-summary">${esc(ch.summary)}</p>
          <div class="exam-badges-row">
            <span class="badge-choice">🎯 重点选择题 ×${ch.choiceKeyCount}</span>
            <span class="badge-essay">✍️ 重点问答题 ×${ch.essayKeyCount}</span>
            <span class="badge-neutral">🗺️ 含知识脉络图</span>
          </div>
          <button class="btn-primary btn-lg" data-start-chapter="${ch.id}" data-mode="new">
            开始今日背诵（背完生成脉络图） →
          </button>
        </div>
      `;
    } else if (plan.learnedNewTodayChapter) {
      const ch = plan.learnedNewTodayChapter;
      const nextUnlearned = chapters.find((c) => !state.chapterProgress[c.id] || state.chapterProgress[c.id].stage === 0);
      $("homeNewHint").textContent = "今日 1 章新学配额已达成 ✓";
      newBox.innerHTML = `
        <div class="chapter-task-card">
          <div class="ch-meta-row">
            <span class="subject-tag" style="background:var(--green)">✓ 今日新章已完成</span>
            <span class="ch-est">${esc(ch.subjectShort)} · ${esc(ch.chapterNum)}</span>
          </div>
          <h3 class="ch-title">${esc(ch.title)}</h3>
          <div class="map-card-actions" style="margin-top:10px;">
            <button class="btn-secondary" data-open-map="${ch.id}">🗺️ 查看本章脉络图</button>
            ${
              nextUnlearned
                ? `<button class="btn-primary" data-start-chapter="${nextUnlearned.id}" data-mode="new">超前加背下一章 →</button>`
                : `<button class="btn-primary" disabled>全部 26 章已学完 🏆</button>`
            }
          </div>
        </div>
      `;
    } else {
      $("homeNewHint").textContent = "全部 26 章已学完！";
      newBox.innerHTML = `
        <div class="chapter-task-card" style="text-align:center;">
          <h3 class="ch-title">🎉 恭喜！考研政治 26 章已全部完成首轮背诵</h3>
          <p class="ch-summary">请坚持按下方艾宾浩斯记忆曲线定时复习脉络图，冲击高分！</p>
        </div>
      `;
    }

    // 渲染今日艾宾浩斯待复习章节列表
    const revBox = $("todayDueReviewsContainer");
    if (plan.dueReviews.length === 0) {
      $("homeDueHint").textContent = "今日无到期复习章节";
      revBox.innerHTML = `
        <div class="card" style="text-align:center;color:var(--text-2);font-size:13px;padding:16px;">
          今日暂无到期的艾宾浩斯复习章节，专注完成新章背诵与脉络梳理即可！
        </div>
      `;
    } else {
      $("homeDueHint").textContent = `共 ${plan.dueReviews.length} 章到达复习节点`;
      revBox.innerHTML = plan.dueReviews
        .map(({ chapter: ch, record: rec, overdue }) => {
          const intervalLabel = MemoryCurve.EBBINGHAUS_INTERVALS[Math.min(rec.stage - 1, 5)] || 30;
          const overdueTxt = overdue > 0 ? ` · 已逾期 ${overdue} 天` : " · 今日到期";
          return `
            <div class="review-row-card">
              <div class="rev-info">
                <div class="ch-meta-row" style="margin-bottom:2px;">
                  <span class="subject-tag" style="background:${ch.color}">${esc(ch.subjectShort)} ${esc(ch.chapterNum)}</span>
                  <span class="ch-est">第 ${rec.stage} 轮(${intervalLabel}天节点)${overdueTxt}</span>
                </div>
                <div class="rev-title">${esc(ch.title)}</div>
                <div class="rev-sub">🎯选择×${ch.choiceKeyCount} · ✍️问答×${ch.essayKeyCount}</div>
              </div>
              <button class="btn-primary btn-sm" data-start-chapter="${ch.id}" data-mode="review">脉络复盘 →</button>
            </div>
          `;
        })
        .join("");
    }

    // 渲染未来 7 天艾宾浩斯复习预测柱状图
    const forecast = MemoryCurve.forecastNext7Days(chapters, state.chapterProgress, todayStr);
    const maxC = Math.max(3, ...forecast.map((f) => f.count));
    $("forecastChart").innerHTML = forecast
      .map((item, idx) => {
        const h = item.count === 0 ? 5 : Math.max(14, Math.round((item.count / maxC) * 100));
        return `
          <div class="fc-col ${idx === 0 ? "is-today" : ""}" title="${item.chapters.map((c) => c.chapterNum).join("、") || "无到期复习"}">
            <span class="fc-num">${item.count}</span>
            <div class="fc-bar-wrap"><div class="fc-bar" style="height:${h}%"></div></div>
            <span class="fc-lbl">${item.label}</span>
          </div>
        `;
      })
      .join("");

    // 五大科目进度条
    const totalDone = chapters.filter((c) => state.chapterProgress[c.id]?.stage > 0).length;
    $("overallProgressText").textContent = `已背 ${totalDone} / ${chapters.length} 章`;
    $("subjectBars").innerHTML = data.subjects
      .map((sub) => {
        const subChs = chapters.filter((c) => c.subjectId === sub.id);
        const done = subChs.filter((c) => state.chapterProgress[c.id]?.stage > 0).length;
        const pct = subChs.length ? Math.round((done / subChs.length) * 100) : 0;
        return `
          <div>
            <div class="sb-top">
              <span><strong>${esc(sub.short)}</strong> <small style="color:var(--text-3)">${esc(sub.score)}</small></span>
              <span>${done} / ${subChs.length} 章</span>
            </div>
            <div class="sb-track"><div class="sb-fill" style="width:${pct}%;background:${sub.color}"></div></div>
          </div>
        `;
      })
      .join("");
  }

  // ==================== Tab 2: 知识脉络图库 ====================
  function renderMaps() {
    const filtered = mapSubjectFilter === "all"
      ? chapters
      : chapters.filter((c) => c.subjectId === mapSubjectFilter);

    const unlocked = chapters.filter((c) => state.chapterProgress[c.id]?.mindmapUnlocked).length;
    $("mapsCountHint").textContent = `已梳理生成 ${unlocked} / ${chapters.length} 张知识脉络图`;

    $("mapsGrid").innerHTML = filtered
      .map((ch) => {
        const rec = state.chapterProgress[ch.id];
        const statusText = !rec || rec.stage === 0
          ? "未背诵"
          : rec.status === "mastered"
          ? "✅ 已掌握"
          : `第 ${rec.stage} 轮 · 下次 ${rec.nextReviewDate?.slice(5) || ""}`;
        return `
          <div class="map-card">
            <div class="map-card-top">
              <span class="subject-tag" style="background:${ch.color}">${esc(ch.subjectShort)} · ${esc(ch.chapterNum)}</span>
              <span class="ch-est">${statusText}</span>
            </div>
            <h3 class="map-card-title">${esc(ch.title)}</h3>
            <div class="exam-badges-row" style="margin-bottom:8px;">
              <span class="badge-choice">🎯 重点选择 ×${ch.choiceKeyCount}</span>
              <span class="badge-essay">✍️ 重点问答 ×${ch.essayKeyCount}</span>
            </div>
            <div class="map-mini-preview">
              ${ch.mindmap.branches.map((b) => `<span class="map-branch-chip">${esc(b.title)}</span>`).join("")}
            </div>
            <div class="map-card-actions">
              <button class="btn-secondary" data-start-chapter="${ch.id}" data-mode="${rec && rec.stage > 0 ? "review" : "new"}">📖 背诵本章</button>
              <button class="btn-primary" data-open-map="${ch.id}">🗺️ 打开脉络图</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // ==================== Tab 3: 选择/问答考点总库 ====================
  function renderBank() {
    const q = bankQuery.trim().toLowerCase();
    const list = allPointsFlat.filter(({ chapter, point }) => {
      if (bankTypeFilter === "choice" && !point.isChoiceKey) return false;
      if (bankTypeFilter === "essay" && !point.isEssayKey) return false;
      if (bankTypeFilter === "both" && !(point.isChoiceKey && point.isEssayKey)) return false;
      if (bankTypeFilter === "weak" && state.pointMastery[point.id] !== "weak") return false;
      if (q) {
        const hay = `${chapter.subjectShort} ${chapter.title} ${point.title} ${point.content} ${point.mnemonic} ${point.pitfall}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    $("bankResultCount").textContent = `共匹配 ${list.length} 个必背考点`;

    if (list.length === 0) {
      $("bankPointList").innerHTML = `<div class="card" style="text-align:center;color:var(--text-2);padding:24px;">暂无匹配的考点</div>`;
      return;
    }

    $("bankPointList").innerHTML = list
      .map(({ chapter, point }) => {
        const m = state.pointMastery[point.id];
        const mBadge = m === "mastered" ? "🟢" : m === "fuzzy" ? "🟡" : m === "weak" ? "🔴" : "";
        return `
          <div class="bank-item" data-detail-point="${point.id}">
            <div class="bi-top">
              <span class="bi-ch">${esc(chapter.subjectShort)} · ${esc(chapter.chapterNum)} ${mBadge}</span>
              <div style="display:flex;gap:4px;">${renderExamBadges(point)}</div>
            </div>
            <h4 class="bi-title">${esc(point.title)}</h4>
            <div class="bi-preview">${esc(stripBlanks(point.content))}</div>
          </div>
        `;
      })
      .join("");
  }

  // ==================== Tab 4: 曲线统计与日历 ====================
  function renderStats() {
    const streak = PoliticsStore.calculateStreak(state.checkins, todayStr);
    const studiedChs = Object.values(state.chapterProgress).filter((r) => r && r.stage > 0);
    const masteredPts = Object.values(state.pointMastery).filter((v) => v === "mastered").length;

    let retSum = 0;
    for (const r of studiedChs) retSum += MemoryCurve.estimateRetention(r, todayStr);

    $("statStreak").textContent = streak;
    $("statChaptersDone").textContent = `${studiedChs.length}/${chapters.length}`;
    $("statPointsMastered").textContent = masteredPts;
    $("statRetention").textContent = studiedChs.length ? `${Math.round(retSum / studiedChs.length)}%` : "--%";

    renderCalendar();
  }

  function renderCalendar() {
    $("calendarMonthTitle").textContent = `${calYear}年${calMonth + 1}月 背诵打卡日历`;
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells = [];

    for (let i = 0; i < firstDay; i++) cells.push(`<div class="cal-cell empty"></div>`);
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const checked = Boolean(state.checkins[ds] && state.checkins[ds].completed);
      const isToday = ds === todayStr;
      cells.push(`<div class="cal-cell${checked ? " checked" : ""}${isToday ? " today" : ""}">${d}</div>`);
    }
    $("calendarGrid").innerHTML = cells.join("");
    const total = Object.values(state.checkins).filter((c) => c && c.completed).length;
    $("calTotalCheckins").textContent = `累计打卡 ${total} 天`;
  }

  // ==================== 全屏章节背诵 -> 脉络梳理 -> SVG脉络图 ====================
  function openChapterStudy(chapterId, mode = "new", initialStage = "recite") {
    const ch = chapterById[chapterId];
    if (!ch) return;

    study = {
      chapter: ch,
      mode,
      stage: initialStage,
      hideBlanks: Boolean(state.settings.defaultHideBlanks),
      examFilter: "all",
      zoom: 1,
      mmView: "svg",
      synAnswers: {},
    };

    $("studyChapterTitle").textContent = `${ch.subjectShort} · ${ch.chapterNum} ${ch.title}`;
    $("toggleBlanksBtn").textContent = study.hideBlanks ? "🙈" : "👁";
    $("chapterNoteInput").value = state.chapterNotes[ch.id] || "";

    $("studyOverlay").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    switchStudyStage(initialStage);
  }

  function closeChapterStudy() {
    $("studyOverlay").classList.add("hidden");
    document.body.style.overflow = "";
    study = null;
    renderAll();
  }

  function switchStudyStage(stage) {
    if (!study) return;
    study.stage = stage;

    $("stageRecite").classList.toggle("hidden", stage !== "recite");
    $("stageSynthesis").classList.toggle("hidden", stage !== "synthesis");
    $("stageMindmap").classList.toggle("hidden", stage !== "mindmap");
    $("toggleBlanksBtn").classList.toggle("hidden", stage !== "recite");

    const order = ["recite", "synthesis", "mindmap"];
    const curIdx = order.indexOf(stage);
    document.querySelectorAll("#studyStepper .step-dot").forEach((el) => {
      const idx = order.indexOf(el.dataset.step);
      el.classList.toggle("active", idx === curIdx);
      el.classList.toggle("done", idx < curIdx);
    });

    if (stage === "recite") renderReciteStage();
    if (stage === "synthesis") renderSynthesisStage();
    if (stage === "mindmap") renderMindmapStage();
  }

  function renderReciteStage() {
    const ch = study.chapter;
    $("reciteSummaryBox").innerHTML = `<strong>📌 本章主线：</strong>${esc(ch.summary)}`;

    document.querySelectorAll("#reciteExamFilter .rf-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === study.examFilter);
    });

    const visiblePoints = ch.points.filter((p) => {
      if (study.examFilter === "choice") return p.isChoiceKey;
      if (study.examFilter === "essay") return p.isEssayKey;
      return true;
    });

    const ratedCnt = ch.points.filter((p) => Boolean(state.pointMastery[p.id])).length;
    $("reciteRatedCount").textContent = `已自评 ${ratedCnt}/${ch.points.length}`;

    $("recitePointsList").innerHTML = visiblePoints
      .map((p, idx) => {
        const rating = state.pointMastery[p.id] || "";
        return `
          <div class="point-card ${rating ? `rated-${rating}` : ""}" data-point-card="${p.id}">
            <div class="pc-head">
              <span class="pc-num">考点 ${idx + 1}</span>
              <div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;">${renderExamBadges(p)}</div>
            </div>
            <h4 class="pc-title">${esc(p.title)}</h4>
            <div class="pc-content">${renderClozeHtml(p.content, study.hideBlanks)}</div>
            ${p.mnemonic ? `<div class="pc-callout callout-mnemonic"><strong>🧠 速记口诀：</strong>${esc(p.mnemonic)}</div>` : ""}
            ${p.pitfall ? `<div class="pc-callout callout-choice"><strong>🎯 选择题避坑：</strong>${esc(p.pitfall)}</div>` : ""}
            ${p.isEssayKey && p.essayGuide ? `<div class="pc-callout callout-essay"><strong>✍️ 问答题踩分指引：</strong>${esc(p.essayGuide)}</div>` : ""}
            <div class="rate-bar">
              <button class="rate-btn ${rating === "weak" ? "active-weak" : ""}" data-rate-point="${p.id}" data-val="weak">🔴 没记住</button>
              <button class="rate-btn ${rating === "fuzzy" ? "active-fuzzy" : ""}" data-rate-point="${p.id}" data-val="fuzzy">🟡 有点模糊</button>
              <button class="rate-btn ${rating === "mastered" ? "active-mastered" : ""}" data-rate-point="${p.id}" data-val="mastered">🟢 已背熟</button>
            </div>
          </div>
        `;
      })
      .join("");

    $("stageRecite").scrollTop = 0;
  }

  function renderSynthesisStage() {
    const ch = study.chapter;
    $("skeletonQuizList").innerHTML = ch.skeletonQuiz
      .map((q, qIdx) => {
        const picked = study.synAnswers[qIdx];
        const optsHtml = q.options
          .map((opt) => {
            let cls = "syn-opt";
            if (picked !== undefined) {
              if (opt === q.answer) cls += " ok";
              else if (opt === picked) cls += " err";
            }
            return `<button class="${cls}" data-syn-q="${qIdx}" data-syn-opt="${esc(opt)}">${esc(opt)}</button>`;
          })
          .join("");
        return `
          <div class="syn-quiz-card">
            <div class="syn-q-prompt">脉络梳理 ${qIdx + 1}：${esc(q.prompt)}</div>
            <div>${optsHtml}</div>
          </div>
        `;
      })
      .join("");
    $("stageSynthesis").scrollTop = 0;
  }

  function renderMindmapStage() {
    const ch = study.chapter;
    const isDark = document.body.classList.contains("dark");

    // 1. 渲染横向 SVG 脉络图
    const { svg } = MindmapEngine.renderMindmapSVG(ch, state.pointMastery, isDark);
    const inner = $("mmSvgInner");
    inner.innerHTML = svg;
    inner.style.transform = `scale(${study.zoom})`;

    // 2. 渲染纵向逻辑提纲树
    $("mmOutlineWrap").innerHTML = ch.mindmap.branches
      .map((b) => {
        const m = state.pointMastery[b.pointId];
        const dotCls = m === "mastered" ? "green" : m === "fuzzy" ? "amber" : m === "weak" ? "red" : "";
        return `
          <div class="ol-branch" style="border-left-color:${ch.color}" data-detail-point="${b.pointId}">
            <div class="ol-head">
              <span class="ol-title">${dotCls ? `<i class="st-dot ${dotCls}" style="margin-left:0"></i>` : ""}${esc(b.title)}</span>
              <span class="ol-rel">${esc(b.relation)}</span>
            </div>
            <div style="display:flex;gap:4px;">
              ${b.isChoiceKey ? `<span class="badge-choice">🎯 重点选择</span>` : ""}
              ${b.isEssayKey ? `<span class="badge-essay">✍️ 重点问答</span>` : ""}
            </div>
            <ul class="ol-children">
              ${b.children.map((c) => `<li>${esc(c)}</li>`).join("")}
            </ul>
          </div>
        `;
      })
      .join("");

    // 切换 SVG / Outline 显示
    $("mmSvgWrap").classList.toggle("hidden", study.mmView !== "svg");
    $("mmZoomControls").classList.toggle("hidden", study.mmView !== "svg");
    $("mmOutlineWrap").classList.toggle("hidden", study.mmView !== "outline");
    document.querySelectorAll(".mm-tab").forEach((t) => t.classList.toggle("active", t.dataset.view === study.mmView));

    // 用户心得展示
    const note = (state.chapterNotes[ch.id] || "").trim();
    const noteEl = $("mmNoteDisplay");
    if (note) {
      noteEl.classList.remove("hidden");
      noteEl.innerHTML = `<strong>📝 我的本章脉络心得：</strong>${esc(note)}`;
    } else {
      noteEl.classList.add("hidden");
    }

    // 底部打卡 / 艾宾浩斯复习评级面板
    const rec = state.chapterProgress[ch.id];
    const panel = $("mmCheckinPanel");

    if (!rec || rec.stage === 0) {
      panel.innerHTML = `
        <div class="mm-checkin-title">🗺️ 知识脉络图已生成！确认打卡写入艾宾浩斯记忆曲线</div>
        <button class="btn-primary btn-lg" id="confirmFirstStudyBtn">✅ 完成本章背诵打卡（明日开启第1轮复习）</button>
      `;
    } else if (rec.nextReviewDate && rec.nextReviewDate <= todayStr && rec.lastStudyDate !== todayStr) {
      const nextDays = MemoryCurve.EBBINGHAUS_INTERVALS[Math.min(rec.stage, 5)] || 30;
      panel.innerHTML = `
        <div class="mm-checkin-title">🔁 对照脉络图复盘后，请自评本章掌握程度</div>
        <div class="review-rating-grid">
          <button class="rr-btn forgot" data-review-rate="forgot">🔴 遗忘较多<small>明日重温</small></button>
          <button class="rr-btn fuzzy" data-review-rate="fuzzy">🟡 略显模糊<small>${rec.interval}天后巩固</small></button>
          <button class="rr-btn good" data-review-rate="good">🟢 脉络清晰<small>${nextDays}天后下轮</small></button>
        </div>
      `;
    } else {
      const ret = MemoryCurve.estimateRetention(rec, todayStr);
      panel.innerHTML = `
        <div class="mm-checkin-title">
          ✅ 本章已在艾宾浩斯第 ${rec.stage} 轮 · 下次复习：${rec.nextReviewDate || "--"}（当前留存约 ${ret}%）
        </div>
        <div class="dual-footer">
          <button class="btn-secondary" id="reReciteChapterBtn">📖 重新背诵</button>
          <button class="btn-primary" id="finishBrowseBtn">返回首页</button>
        </div>
      `;
    }
  }

  function handleCompleteFirstStudy() {
    const ch = study.chapter;
    const updated = MemoryCurve.completeFirstStudy(state.chapterProgress[ch.id], ch.id, todayStr);
    state.chapterProgress[ch.id] = updated;
    PoliticsStore.recordDailyCheckin(state, todayStr, ch.id, true);

    showCelebration(
      "🎉 今日章节打卡成功！",
      `已完成《${ch.subjectShort} · ${ch.chapterNum}》背诵与知识脉络梳理`,
      `艾宾浩斯第 1 轮复习已自动排期：${updated.nextReviewDate}（1天后）`
    );
  }

  function handleCompleteReview(rating) {
    const ch = study.chapter;
    const updated = MemoryCurve.completeChapterReview(state.chapterProgress[ch.id], rating, todayStr);
    state.chapterProgress[ch.id] = updated;
    PoliticsStore.recordDailyCheckin(state, todayStr, ch.id, false);

    const msgMap = {
      good: `脉络掌握清晰！已推进至第 ${updated.stage} 轮，下次复习：${updated.nextReviewDate}（${updated.interval}天后）`,
      fuzzy: `已记录巩固需求，将在 ${updated.nextReviewDate}（${updated.interval}天后）再次复盘本章`,
      forgot: `已重置至第 1 阶段，明天（${updated.nextReviewDate}）优先安排重温本章脉络图`,
    };
    showCelebration("✅ 曲线复习打卡完成！", `《${ch.subjectShort} · ${ch.chapterNum}》复盘已同步`, msgMap[rating]);
  }

  function showCelebration(title, desc, nextBoxText) {
    $("studyOverlay").classList.add("hidden");
    document.body.style.overflow = "";
    study = null;

    $("celebTitle").textContent = title;
    $("celebDesc").textContent = desc;
    $("celebNextBox").textContent = `📈 ${nextBoxText}`;
    $("completeModal").classList.remove("hidden");
    renderAll();
  }

  // ==================== 考点详情抽屉 ====================
  function openPointDetail(pointId) {
    const hit = pointLookup[pointId];
    if (!hit) return;
    currentDetailPointId = pointId;
    const { chapter: ch, point: p } = hit;
    const rating = state.pointMastery[p.id] || "";

    $("pdChapterRef").textContent = `${ch.subjectName} · ${ch.chapterNum} ${ch.title}`;
    $("pdTitle").textContent = p.title;
    $("pdBadges").innerHTML = renderExamBadges(p);

    $("pdBody").innerHTML = `
      <div class="pc-content" style="margin-bottom:12px;">${renderClozeHtml(p.content, false)}</div>
      ${p.mnemonic ? `<div class="pc-callout callout-mnemonic"><strong>🧠 速记口诀：</strong>${esc(p.mnemonic)}</div>` : ""}
      ${p.pitfall ? `<div class="pc-callout callout-choice"><strong>🎯 选择题避坑：</strong>${esc(p.pitfall)}</div>` : ""}
      ${p.isEssayKey && p.essayGuide ? `<div class="pc-callout callout-essay"><strong>✍️ 问答题踩分指引：</strong>${esc(p.essayGuide)}</div>` : ""}
      <div class="rate-bar" style="margin-top:12px;">
        <button class="rate-btn ${rating === "weak" ? "active-weak" : ""}" data-pd-rate="weak">🔴 标为薄弱</button>
        <button class="rate-btn ${rating === "fuzzy" ? "active-fuzzy" : ""}" data-pd-rate="fuzzy">🟡 标为模糊</button>
        <button class="rate-btn ${rating === "mastered" ? "active-mastered" : ""}" data-pd-rate="mastered">🟢 标为背熟</button>
      </div>
    `;
    $("pointDetailModal").classList.remove("hidden");
  }

  function syncSettingsUI() {
    $("setSubjectOrder").value = state.settings.subjectOrder;
    $("setDefaultHideBlanks").checked = Boolean(state.settings.defaultHideBlanks);
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    // 底部导航
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
        if (target === "home") renderHome();
        if (target === "maps") renderMaps();
        if (target === "bank") renderBank();
        if (target === "stats") renderStats();
      });
    });

    // 深色主题
    $("themeToggleBtn").addEventListener("click", () => {
      const dark = document.body.classList.toggle("dark");
      $("themeToggleBtn").textContent = dark ? "☀️" : "🌙";
      localStorage.setItem("kaoyan_politics_theme", dark ? "dark" : "light");
      if (study && study.stage === "mindmap") renderMindmapStage();
    });

    // 全局代理：开始背诵章节 / 打开脉络图 / 打开考点详情
    document.addEventListener("click", (e) => {
      const startBtn = e.target.closest("[data-start-chapter]");
      if (startBtn) {
        openChapterStudy(Number(startBtn.dataset.startChapter), startBtn.dataset.mode || "new", "recite");
        return;
      }
      const mapBtn = e.target.closest("[data-open-map]");
      if (mapBtn) {
        openChapterStudy(Number(mapBtn.dataset.openMap), "browse", "mindmap");
        return;
      }
      const detailNode = e.target.closest("[data-detail-point]");
      if (detailNode) {
        openPointDetail(detailNode.dataset.detailPoint);
        return;
      }
      const svgNode = e.target.closest("[data-point-id]");
      if (svgNode) {
        openPointDetail(svgNode.getAttribute("data-point-id"));
        return;
      }
      const blank = e.target.closest("[data-blank]");
      if (blank) {
        blank.classList.toggle("masked");
        return;
      }
      const rateBtn = e.target.closest("[data-rate-point]");
      if (rateBtn && study) {
        state.pointMastery[rateBtn.dataset.ratePoint] = rateBtn.dataset.val;
        PoliticsStore.saveState(state);
        renderReciteStage();
        return;
      }
      const synOpt = e.target.closest("[data-syn-q]");
      if (synOpt && study) {
        const qIdx = Number(synOpt.dataset.synQ);
        if (study.synAnswers[qIdx] !== undefined) return;
        study.synAnswers[qIdx] = synOpt.dataset.synOpt;
        renderSynthesisStage();
        return;
      }
      const revRate = e.target.closest("[data-review-rate]");
      if (revRate && study) {
        handleCompleteReview(revRate.dataset.reviewRate);
        return;
      }
      const pdRate = e.target.closest("[data-pd-rate]");
      if (pdRate && currentDetailPointId) {
        state.pointMastery[currentDetailPointId] = pdRate.dataset.pdRate;
        PoliticsStore.saveState(state);
        openPointDetail(currentDetailPointId);
        if (study && study.stage === "mindmap") renderMindmapStage();
        if (study && study.stage === "recite") renderReciteStage();
        renderBank();
        showToast("已更新该考点熟练度 ✓");
        return;
      }
      if (e.target.id === "confirmFirstStudyBtn" && study) {
        handleCompleteFirstStudy();
        return;
      }
      if (e.target.id === "reReciteChapterBtn" && study) {
        switchStudyStage("recite");
        return;
      }
      if (e.target.id === "finishBrowseBtn" && study) {
        closeChapterStudy();
        return;
      }
    });

    // 学习页顶部操作
    $("studyCloseBtn").addEventListener("click", closeChapterStudy);
    $("toggleBlanksBtn").addEventListener("click", () => {
      if (!study) return;
      study.hideBlanks = !study.hideBlanks;
      $("toggleBlanksBtn").textContent = study.hideBlanks ? "🙈" : "👁";
      renderReciteStage();
      showToast(study.hideBlanks ? "已隐藏核心关键词，点击可逐个揭晓" : "已显示完整背诵原文");
    });

    // 顶部三步导航允许自由回看
    $("studyStepper").addEventListener("click", (e) => {
      const dot = e.target.closest(".step-dot");
      if (!dot || !study) return;
      switchStudyStage(dot.dataset.step);
    });

    // 背诵页内选择/问答过滤
    $("reciteExamFilter").addEventListener("click", (e) => {
      const btn = e.target.closest(".rf-pill");
      if (!btn || !study) return;
      study.examFilter = btn.dataset.mode;
      renderReciteStage();
    });

    $("toSynthesisBtn").addEventListener("click", () => switchStudyStage("synthesis"));
    $("backToReciteBtn").addEventListener("click", () => switchStudyStage("recite"));
    $("generateMindmapBtn").addEventListener("click", () => {
      if (!study) return;
      const note = $("chapterNoteInput").value.trim();
      state.chapterNotes[study.chapter.id] = note;
      PoliticsStore.saveState(state);
      switchStudyStage("mindmap");
      showToast("已生成本章知识点脉络图 🗺️");
    });

    // 脉络图模式切换、缩放与导出
    document.querySelectorAll(".mm-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!study) return;
        study.mmView = btn.dataset.view;
        renderMindmapStage();
      });
    });
    $("mmZoomInBtn").addEventListener("click", () => {
      if (!study) return;
      study.zoom = Math.min(1.6, Number((study.zoom + 0.15).toFixed(2)));
      $("mmSvgInner").style.transform = `scale(${study.zoom})`;
    });
    $("mmZoomOutBtn").addEventListener("click", () => {
      if (!study) return;
      study.zoom = Math.max(0.55, Number((study.zoom - 0.15).toFixed(2)));
      $("mmSvgInner").style.transform = `scale(${study.zoom})`;
    });
    $("mmZoomResetBtn").addEventListener("click", () => {
      if (!study) return;
      study.zoom = 1;
      $("mmSvgInner").style.transform = "scale(1)";
    });
    $("mmExportBtn").addEventListener("click", () => {
      if (!study) return;
      const isDark = document.body.classList.contains("dark");
      const { svg } = MindmapEngine.renderMindmapSVG(study.chapter, state.pointMastery, isDark);
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `考研政治-${study.chapter.subjectShort}-${study.chapter.chapterNum}-脉络图.svg`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已导出高清 SVG 脉络图 ⬇");
    });

    // 脉络图库科目筛选
    $("mapSubjectFilters").addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      mapSubjectFilter = btn.dataset.subject;
      document.querySelectorAll("#mapSubjectFilters .filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
      renderMaps();
    });

    // 考点库搜索与选/问筛选
    let timer = null;
    $("bankSearchInput").addEventListener("input", (e) => {
      bankQuery = e.target.value;
      $("bankClearBtn").classList.toggle("hidden", !bankQuery);
      clearTimeout(timer);
      timer = setTimeout(renderBank, 120);
    });
    $("bankClearBtn").addEventListener("click", () => {
      bankQuery = "";
      $("bankSearchInput").value = "";
      $("bankClearBtn").classList.add("hidden");
      renderBank();
    });
    $("bankTypeFilters").addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      bankTypeFilter = btn.dataset.type;
      document.querySelectorAll("#bankTypeFilters .filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
      renderBank();
    });

    // 详情抽屉与打卡弹窗关闭
    $("pdCloseBtn").addEventListener("click", () => $("pointDetailModal").classList.add("hidden"));
    $("pointDetailModal").addEventListener("click", (e) => {
      if (e.target === $("pointDetailModal")) $("pointDetailModal").classList.add("hidden");
    });
    $("celebConfirmBtn").addEventListener("click", () => $("completeModal").classList.add("hidden"));

    // 日历翻月
    $("calPrevBtn").addEventListener("click", () => {
      calMonth--;
      if (calMonth < 0) { calMonth = 11; calYear--; }
      renderCalendar();
    });
    $("calNextBtn").addEventListener("click", () => {
      calMonth++;
      if (calMonth > 11) { calMonth = 0; calYear++; }
      renderCalendar();
    });

    // 设置项
    $("setSubjectOrder").addEventListener("change", () => {
      state.settings.subjectOrder = $("setSubjectOrder").value;
      PoliticsStore.saveState(state);
      renderHome();
      showToast("科目学习顺序已更新 ✓");
    });
    $("setDefaultHideBlanks").addEventListener("change", () => {
      state.settings.defaultHideBlanks = $("setDefaultHideBlanks").checked;
      PoliticsStore.saveState(state);
      showToast("默认关键词遮挡设置已保存 ✓");
    });

    // 备份导出 / 导入 / 重置
    $("exportDataBtn").addEventListener("click", () => {
      const json = PoliticsStore.exportBackupJson(state);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kaoyan-politics-backup-${todayStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已导出政治背诵进度备份 📤");
    });
    $("importDataBtn").addEventListener("click", () => $("importFileInput").click());
    $("importFileInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state = PoliticsStore.importBackupJson(String(reader.result));
          syncSettingsUI();
          renderAll();
          showToast("背诵与打卡记录已恢复 ✓");
        } catch (err) {
          showToast(`导入失败：${err.message}`);
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });
    $("resetProgressBtn").addEventListener("click", () => {
      if (!confirm("确定清空所有考研政治背诵记录、脉络心得与打卡日历吗？")) return;
      state = PoliticsStore.resetAll();
      syncSettingsUI();
      renderAll();
      showToast("所有记录已清空");
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
