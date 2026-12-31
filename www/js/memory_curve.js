/**
 * 考研政治艾宾浩斯常规记忆曲线调度引擎（按章节为每日基本单元）
 * 标准艾宾浩斯复习节点：第 1、2、4、7、15、30 天（共 6 轮巩固）
 */
(function (root) {
  const MS_PER_DAY = 86400000;
  // 经典艾宾浩斯复习间隔序列（天）
  const EBBINGHAUS_INTERVALS = [1, 2, 4, 7, 15, 30];

  function formatLocalDate(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function addDays(dateStr, days) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + days);
    return formatLocalDate(dt);
  }

  function diffDays(fromDateStr, toDateStr) {
    const [y1, m1, d1] = fromDateStr.split("-").map(Number);
    const [y2, m2, d2] = toDateStr.split("-").map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / MS_PER_DAY);
  }

  function createChapterRecord(chapterId) {
    return {
      chapterId,
      stage: 0, // 0=未学, 1~6 对应 EBBINGHAUS_INTERVALS 节点, 7=已完成全部6轮(彻底掌握)
      interval: 0,
      firstStudyDate: null,
      lastStudyDate: null,
      nextReviewDate: null,
      reviewCount: 0,
      mindmapUnlocked: false,
      status: "new", // new | learning | review | mastered
    };
  }

  /**
   * 完成一章的首次背诵 + 章节脉络梳理，进入艾宾浩斯第 1 节点（明日第 1 天复习）
   */
  function completeFirstStudy(prevRecord, chapterId, todayStr = formatLocalDate()) {
    const rec = { ...createChapterRecord(chapterId), ...(prevRecord || {}) };
    rec.firstStudyDate = rec.firstStudyDate || todayStr;
    rec.lastStudyDate = todayStr;
    rec.stage = 1;
    rec.interval = EBBINGHAUS_INTERVALS[0]; // 1天后第1次复习
    rec.nextReviewDate = addDays(todayStr, rec.interval);
    rec.mindmapUnlocked = true;
    rec.status = "learning";
    return rec;
  }

  /**
   * 完成一章的记忆曲线复习
   * @param {'good'|'fuzzy'|'forgot'} rating 复习熟练度自评
   */
  function completeChapterReview(prevRecord, rating = "good", todayStr = formatLocalDate()) {
    const rec = { ...createChapterRecord(prevRecord?.chapterId), ...(prevRecord || {}) };
    rec.lastStudyDate = todayStr;
    rec.reviewCount = (rec.reviewCount || 0) + 1;
    rec.mindmapUnlocked = true;

    let nextStage = rec.stage || 1;
    if (rating === "forgot") {
      // 遗忘较重：退回第 1 节点，明日立即复盘
      nextStage = 1;
      rec.interval = EBBINGHAUS_INTERVALS[0];
      rec.status = "learning";
    } else if (rating === "fuzzy") {
      // 略显模糊：停留在当前节点再巩固一次
      nextStage = Math.max(1, Math.min(nextStage, EBBINGHAUS_INTERVALS.length));
      rec.interval = EBBINGHAUS_INTERVALS[nextStage - 1];
      rec.status = nextStage >= 3 ? "review" : "learning";
    } else {
      // 掌握清晰：推进到下一个艾宾浩斯曲线节点 (1->2->4->7->15->30)
      nextStage = nextStage + 1;
      if (nextStage > EBBINGHAUS_INTERVALS.length) {
        rec.stage = EBBINGHAUS_INTERVALS.length + 1;
        rec.interval = 30;
        rec.nextReviewDate = addDays(todayStr, 30); // 考前 30 天循环保鲜
        rec.status = "mastered";
        return rec;
      }
      rec.interval = EBBINGHAUS_INTERVALS[nextStage - 1];
      rec.status = nextStage >= 3 ? "review" : "learning";
    }

    rec.stage = nextStage;
    rec.nextReviewDate = addDays(todayStr, rec.interval);
    return rec;
  }

  /**
   * 估算某章节当前的记忆留存率 (0~100%)
   */
  function estimateRetention(rec, todayStr = formatLocalDate()) {
    if (!rec || !rec.lastStudyDate || !rec.interval) return 0;
    const elapsed = Math.max(0, diffDays(rec.lastStudyDate, todayStr));
    const stability = Math.max(1, rec.interval / 0.18);
    const r = Math.exp(-elapsed / stability);
    return Math.round(Math.max(12, Math.min(100, r * 100)));
  }

  /**
   * 生成今日背诵打卡任务（1 个新学章节 + 所有到期记忆曲线复习章节）
   */
  function buildDailyPlan(chapters, chapterProgress, settings, todayStr = formatLocalDate()) {
    const preferredSubject = settings?.subjectOrder || "all";

    // 1. 筛出今日到期（含逾期）的复习章节
    const dueReviews = [];
    let learnedNewTodayChapter = null;

    for (const ch of chapters) {
      const rec = chapterProgress[ch.id];
      if (!rec) continue;
      if (rec.firstStudyDate === todayStr) {
        learnedNewTodayChapter = ch;
      }
      if (rec.nextReviewDate && rec.nextReviewDate <= todayStr && rec.lastStudyDate !== todayStr) {
        const overdue = diffDays(rec.nextReviewDate, todayStr);
        dueReviews.push({
          chapter: ch,
          record: rec,
          overdue,
        });
      }
    }

    // 优先复习逾期最久、记忆阶段最靠前（最易遗忘）的章节
    dueReviews.sort((a, b) => b.overdue - a.overdue || a.record.stage - b.record.stage);

    // 2. 确定今日新学章节（每天 1 章；若今日已完成 1 章新学，则今日新学配额已达成）
    let todayNewChapter = null;
    if (!learnedNewTodayChapter) {
      const unlearned = chapters.filter((ch) => !chapterProgress[ch.id] || chapterProgress[ch.id].stage === 0);
      if (preferredSubject !== "all") {
        todayNewChapter = unlearned.find((ch) => ch.subjectId === preferredSubject) || unlearned[0] || null;
      } else {
        todayNewChapter = unlearned[0] || null;
      }
    }

    return {
      todayNewChapter,
      learnedNewTodayChapter,
      dueReviews,
      totalTasksLeft: (todayNewChapter ? 1 : 0) + dueReviews.length,
    };
  }

  /**
   * 预测未来 7 天艾宾浩斯复习章节数量与明细
   */
  function forecastNext7Days(chapters, chapterProgress, todayStr = formatLocalDate()) {
    const chMap = {};
    for (const ch of chapters) chMap[ch.id] = ch;

    const days = [];
    for (let i = 0; i < 7; i++) {
      const target = addDays(todayStr, i);
      const list = [];
      for (const id in chapterProgress) {
        const rec = chapterProgress[id];
        if (!rec || !rec.nextReviewDate) continue;
        if (i === 0) {
          if (rec.nextReviewDate <= todayStr && rec.lastStudyDate !== todayStr) {
            if (chMap[rec.chapterId]) list.push(chMap[rec.chapterId]);
          }
        } else if (rec.nextReviewDate === target) {
          if (chMap[rec.chapterId]) list.push(chMap[rec.chapterId]);
        }
      }
      days.push({
        date: target,
        label: i === 0 ? "今日" : i === 1 ? "明日" : target.slice(5),
        count: list.length,
        chapters: list,
      });
    }
    return days;
  }

  const api = {
    EBBINGHAUS_INTERVALS,
    formatLocalDate,
    addDays,
    diffDays,
    createChapterRecord,
    completeFirstStudy,
    completeChapterReview,
    estimateRetention,
    buildDailyPlan,
    forecastNext7Days,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.MemoryCurve = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
