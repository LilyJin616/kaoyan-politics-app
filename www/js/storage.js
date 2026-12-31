/**
 * 本地持久化存储引擎（兼容浏览器与 Capacitor APK 离线运行）
 */
(function (root) {
  const STORAGE_KEY = "kaoyan_politics_curve_v1";

  const DEFAULT_SETTINGS = {
    subjectOrder: "all", // all | mayuan | maozhongte | xishixiang | shigang | sixiu
    defaultHideBlanks: true, // 背诵时默认遮挡 {{关键词}}，点击逐个揭晓
    examFilter: "all", // all | choice | essay
  };

  function getDefaultState() {
    return {
      version: 1,
      settings: { ...DEFAULT_SETTINGS },
      chapterProgress: {}, // { [chapterId]: ChapterRecord }
      pointMastery: {},    // { [pointId]: 'mastered' | 'fuzzy' | 'weak' }
      chapterNotes: {},    // { [chapterId]: '用户的本章脉络心得...' }
      checkins: {},        // { 'YYYY-MM-DD': { completed: true, newChapters: [1], reviewedChapters: [2] } }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return getDefaultState();
      const parsed = JSON.parse(raw);
      const base = getDefaultState();
      return {
        ...base,
        ...parsed,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        chapterProgress: parsed.chapterProgress || {},
        pointMastery: parsed.pointMastery || {},
        chapterNotes: parsed.chapterNotes || {},
        checkins: parsed.checkins || {},
      };
    } catch (e) {
      console.warn("Load politics state failed:", e);
      return getDefaultState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error("Save politics state failed:", e);
      return false;
    }
  }

  function recordDailyCheckin(state, todayStr, chapterId, isNew) {
    const prev = state.checkins[todayStr] || {
      completed: true,
      newChapters: [],
      reviewedChapters: [],
    };
    prev.completed = true;
    if (isNew) {
      if (!prev.newChapters.includes(chapterId)) prev.newChapters.push(chapterId);
    } else {
      if (!prev.reviewedChapters.includes(chapterId)) prev.reviewedChapters.push(chapterId);
    }
    state.checkins[todayStr] = prev;
    saveState(state);
  }

  function calculateStreak(checkins, todayStr) {
    let streak = 0;
    let cursor = todayStr;
    if (!checkins[cursor] || !checkins[cursor].completed) {
      cursor = root.MemoryCurve.addDays(todayStr, -1);
    }
    while (checkins[cursor] && checkins[cursor].completed) {
      streak++;
      cursor = root.MemoryCurve.addDays(cursor, -1);
    }
    return streak;
  }

  function exportBackupJson(state) {
    return JSON.stringify(
      {
        app: "KaoyanPoliticsMindmap",
        exportedAt: new Date().toISOString(),
        state,
      },
      null,
      2
    );
  }

  function importBackupJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    const incoming = parsed.state || parsed;
    if (!incoming || typeof incoming.chapterProgress !== "object") {
      throw new Error("无效的考研政治备份文件");
    }
    const base = getDefaultState();
    const merged = {
      ...base,
      ...incoming,
      settings: { ...DEFAULT_SETTINGS, ...(incoming.settings || {}) },
    };
    saveState(merged);
    return merged;
  }

  function resetAll() {
    const fresh = getDefaultState();
    saveState(fresh);
    return fresh;
  }

  root.PoliticsStore = {
    DEFAULT_SETTINGS,
    loadState,
    saveState,
    recordDailyCheckin,
    calculateStreak,
    exportBackupJson,
    importBackupJson,
    resetAll,
  };
})(typeof window !== "undefined" ? window : globalThis);
