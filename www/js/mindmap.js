/**
 * 可交互章节知识点脉络图（SVG 思维导图）动态渲染引擎
 * 特性：
 * - 自动布局三层结构：章节核心主题 -> 脉络主干分支（带逻辑关系标签+选择/问答徽章+掌握状态灯） -> 考点叶节点
 * - 点击任意分支节点即可回调展开对应必背考点原文、口诀与问答题踩分指引
 * - 支持一键导出高清 SVG 文件
 */
(function (root) {
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function masteryColor(status) {
    if (status === "mastered") return "#10B981";
    if (status === "fuzzy") return "#F59E0B";
    if (status === "weak") return "#EF4444";
    return "#94A3B8";
  }

  /**
   * 渲染横向 SVG 知识点脉络图
   * @returns {{ svg: string, width: number, height: number }}
   */
  function renderMindmapSVG(chapter, pointMastery = {}, isDark = false) {
    const mm = chapter.mindmap;
    const branches = mm.branches || [];
    const accent = chapter.color || "#2563EB";

    const bgCard = isDark ? "#1C2438" : "#FFFFFF";
    const bgLeaf = isDark ? "#232E47" : "#F8FAFC";
    const strokeCol = isDark ? "#334155" : "#CBD5E1";
    const textMain = isDark ? "#F1F5F9" : "#0F172A";
    const textSub = isDark ? "#94A3B8" : "#475569";

    const leafH = 34;
    const leafGap = 10;
    const branchGap = 24;
    const padY = 26;

    // 先计算每个分支的垂直块高度
    const layouts = [];
    let curY = padY;
    for (const b of branches) {
      const children = b.children || [];
      const blockH = Math.max(66, children.length * leafH + Math.max(0, children.length - 1) * leafGap);
      const centerY = curY + blockH / 2;
      layouts.push({ branch: b, topY: curY, blockH, centerY });
      curY += blockH + branchGap;
    }

    const totalH = Math.max(300, curY - branchGap + padY);
    const totalW = 920;

    // 坐标列
    const rootX = 22;
    const rootW = 196;
    const rootH = 66;
    const rootY = totalH / 2 - rootH / 2;

    const brX = 308;
    const brW = 224;
    const brH = 62;

    const leafX = 602;
    const leafW = 296;

    const parts = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" class="mindmap-svg">`);
    parts.push(`
      <defs>
        <linearGradient id="rootGrad_${chapter.id}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${accent}"/>
          <stop offset="100%" stop-color="#4F46E5"/>
        </linearGradient>
        <filter id="nodeShadow" x="-8%" y="-12%" width="116%" height="130%">
          <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0F172A" flood-opacity="${isDark ? "0.4" : "0.08"}"/>
        </filter>
      </defs>
    `);

    // 1. 画连线（根节点 -> 主干分支，主干分支 -> 叶节点）
    const rootRightX = rootX + rootW;
    const rootMidY = totalH / 2;

    for (const item of layouts) {
      const b = item.branch;
      const bMidY = item.centerY;
      const c1x = rootRightX + 46;
      const c2x = brX - 46;
      parts.push(`<path d="M ${rootRightX} ${rootMidY} C ${c1x} ${rootMidY}, ${c2x} ${bMidY}, ${brX} ${bMidY}" fill="none" stroke="${accent}" stroke-width="2.4" stroke-opacity="0.65"/>`);

      // 关系小标签
      if (b.relation) {
        const relX = (rootRightX + brX) / 2;
        const relY = (rootMidY + bMidY) / 2 - 4;
        const relW = Math.max(54, b.relation.length * 13 + 14);
        parts.push(`<rect x="${relX - relW / 2}" y="${relY - 11}" width="${relW}" height="20" rx="10" fill="${isDark ? "#1E293B" : "#EFF6FF"}" stroke="${accent}" stroke-opacity="0.4"/>`);
        parts.push(`<text x="${relX}" y="${relY + 3}" text-anchor="middle" font-size="11" font-weight="700" fill="${isDark ? "#93C5FD" : accent}">${esc(b.relation)}</text>`);
      }

      // 主干 -> 叶节点连线
      const children = b.children || [];
      const bRightX = brX + brW;
      const leafStartY = item.centerY - (children.length * leafH + Math.max(0, children.length - 1) * leafGap) / 2;
      children.forEach((childText, idx) => {
        const ly = leafStartY + idx * (leafH + leafGap);
        const lMidY = ly + leafH / 2;
        parts.push(`<path d="M ${bRightX} ${bMidY} C ${bRightX + 34} ${bMidY}, ${leafX - 34} ${lMidY}, ${leafX} ${lMidY}" fill="none" stroke="${strokeCol}" stroke-width="1.8"/>`);

        // 叶节点卡片
        parts.push(`
          <g class="mm-leaf-node" data-point-id="${esc(b.pointId)}" style="cursor:pointer;">
            <rect x="${leafX}" y="${ly}" width="${leafW}" height="${leafH}" rx="10" fill="${bgLeaf}" stroke="${strokeCol}" stroke-width="1.2"/>
            <circle cx="${leafX + 14}" cy="${lMidY}" r="3.5" fill="${accent}"/>
            <text x="${leafX + 25}" y="${lMidY + 4.5}" font-size="12.5" font-weight="600" fill="${textMain}">${esc(childText)}</text>
          </g>
        `);
      });
    }

    // 2. 画主干分支节点（带选择题/问答题双色徽章与熟练度指示灯）
    for (const item of layouts) {
      const b = item.branch;
      const by = item.centerY - brH / 2;
      const mColor = masteryColor(pointMastery[b.pointId]);

      // 构造 [选] / [问] 徽章 SVG
      let badgesSvg = "";
      let bx = brX + 14;
      const badgeY = by + 36;
      if (b.isChoiceKey) {
        badgesSvg += `
          <rect x="${bx}" y="${badgeY}" width="48" height="18" rx="5" fill="${isDark ? "rgba(37,99,235,0.28)" : "#DBEAFE"}"/>
          <text x="${bx + 24}" y="${badgeY + 12.5}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${isDark ? "#93C5FD" : "#1D4ED8"}">🎯选择</text>
        `;
        bx += 54;
      }
      if (b.isEssayKey) {
        badgesSvg += `
          <rect x="${bx}" y="${badgeY}" width="48" height="18" rx="5" fill="${isDark ? "rgba(220,38,38,0.28)" : "#FEE2E2"}"/>
          <text x="${bx + 24}" y="${badgeY + 12.5}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${isDark ? "#FCA5A5" : "#B91C1C"}">✍️问答</text>
        `;
        bx += 54;
      }

      parts.push(`
        <g class="mm-branch-node" data-point-id="${esc(b.pointId)}" filter="url(#nodeShadow)" style="cursor:pointer;">
          <rect x="${brX}" y="${by}" width="${brW}" height="${brH}" rx="14" fill="${bgCard}" stroke="${accent}" stroke-width="1.8"/>
          <circle cx="${brX + brW - 16}" cy="${by + 18}" r="5.5" fill="${mColor}"/>
          <text x="${brX + 14}" y="${by + 25}" font-size="14" font-weight="800" fill="${textMain}">${esc(b.title)}</text>
          ${badgesSvg}
          <text x="${brX + brW - 12}" y="${by + 49}" text-anchor="end" font-size="10.5" fill="${textSub}">点击看详情›</text>
        </g>
      `);
    }

    // 3. 画根节点
    parts.push(`
      <g filter="url(#nodeShadow)">
        <rect x="${rootX}" y="${rootY}" width="${rootW}" height="${rootH}" rx="18" fill="url(#rootGrad_${chapter.id})"/>
        <text x="${rootX + rootW / 2}" y="${rootY + 27}" text-anchor="middle" font-size="11.5" font-weight="700" fill="rgba(255,255,255,0.88)">${esc(chapter.subjectShort)} · ${esc(chapter.chapterNum)}</text>
        <text x="${rootX + rootW / 2}" y="${rootY + 49}" text-anchor="middle" font-size="15" font-weight="800" fill="#FFFFFF">${esc(mm.root)}</text>
      </g>
    `);

    parts.push(`</svg>`);
    return { svg: parts.join(""), width: totalW, height: totalH };
  }

  const api = { renderMindmapSVG };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.MindmapEngine = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
