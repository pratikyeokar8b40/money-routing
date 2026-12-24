/* Money Routing v0.5.0 — Zero-Overflow Interactive Canvas Graph (Outer Labels + Crisp Tickers) */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  function getTicker(company) {
    const words = String(company.shortName || company.name || company.id)
      .replace(/[^A-Za-z0-9\s&]/g, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return String(company.shortName || company.id).slice(0, 3).toUpperCase();
  }

  function GraphView(canvasEl, tooltipEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d");
    this.tooltip = tooltipEl;
    this.companies = [];
    this.edges = [];
    this.balances = {};
    this.creditScores = {};
    this.highlightedPath = null; // { nodes: [], mode: "cycle" | "chain" }
    this.overlayEdges = []; // [{ fromId, toId, amount, kind: "CLEARED_BY_NETTING"|"INSURED_PAID" }]
    this.nodePositions = {};
    this.dragNodeId = null;
    this.hoverNodeId = null;
    this.width = 760;
    this.height = 540;

    this._bindEvents();
    this.resize();
  }

  GraphView.prototype.resize = function () {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(360, Math.floor(rect.width));
    this.height = 540;
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._ensurePositions(false);
    this.render();
  };

  GraphView.prototype.setOverlayEdges = function (overlayEdges) {
    this.overlayEdges = overlayEdges || [];
    this.render();
  };

  GraphView.prototype.setData = function (companies, edges, balances, highlightedPath, creditScores) {
    this.companies = companies || [];
    this.edges = edges || [];
    this.balances = balances || {};
    this.highlightedPath = highlightedPath || null;
    this.creditScores = creditScores || {};
    this._ensurePositions(false);
    this.render();
  };

  GraphView.prototype.resetLayout = function () {
    this.nodePositions = {};
    this._ensurePositions(true);
    this.render();
  };

  GraphView.prototype._ensurePositions = function (forceReset) {
    const count = this.companies.length;
    if (count === 0) return;

    const cx = this.width / 2;
    const cy = this.height / 2;
    // Leave generous outer margin so external company labels never clip
    const rx = Math.min(this.width * 0.34, 255);
    const ry = Math.min(this.height * 0.34, 178);

    this.companies.forEach((c, idx) => {
      if (forceReset || !this.nodePositions[c.id]) {
        const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
        this.nodePositions[c.id] = {
          x: cx + rx * Math.cos(angle),
          y: cy + ry * Math.sin(angle)
        };
      }
    });
  };

  GraphView.prototype._isEdgeHighlighted = function (fromId, toId) {
    if (!this.highlightedPath || !Array.isArray(this.highlightedPath.nodes)) return false;
    const nodes = this.highlightedPath.nodes;
    const isCycle = this.highlightedPath.mode === "cycle";
    const limit = isCycle ? nodes.length : nodes.length - 1;
    for (let i = 0; i < limit; i++) {
      const nextIdx = (i + 1) % nodes.length;
      if (nodes[i] === fromId && nodes[nextIdx] === toId) return true;
    }
    return false;
  };

  GraphView.prototype._isNodeHighlighted = function (id) {
    return (
      this.highlightedPath &&
      Array.isArray(this.highlightedPath.nodes) &&
      this.highlightedPath.nodes.indexOf(id) !== -1
    );
  };

  GraphView.prototype.render = function () {
    const ctx = this.ctx;
    const isDark = document.documentElement.classList.contains("dark");
    ctx.clearRect(0, 0, this.width, this.height);

    // Subtle background grid (adapts to Light & Dark mode)
    ctx.strokeStyle = isDark ? "rgba(51, 65, 85, 0.35)" : "rgba(226, 232, 240, 0.85)";
    ctx.lineWidth = 1;
    for (let x = 0; x < this.width; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
      ctx.stroke();
    }
    for (let y = 0; y < this.height; y += 44) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
      ctx.stroke();
    }

    const hasHighlight = Boolean(
      this.highlightedPath && this.highlightedPath.nodes && this.highlightedPath.nodes.length >= 2
    );
    const isChainMode = hasHighlight && this.highlightedPath.mode === "chain";
    const hiStroke = isChainMode ? "#f59e0b" : "#10b981";
    const hiGlow = isChainMode ? "rgba(245, 158, 11, 0.55)" : "rgba(16, 185, 129, 0.55)";
    const hiFill = isChainMode ? "#78350f" : "#065f46";
    const hiBorder = isChainMode ? "#fbbf24" : "#34d399";

    const combinedEdges = this.edges.slice();
    const activeKeys = new Set(combinedEdges.map((e) => e.fromId + "->" + e.toId));
    (this.overlayEdges || []).forEach((ov) => {
      const k = ov.fromId + "->" + ov.toId;
      if (!activeKeys.has(k)) {
        combinedEdges.push({ fromId: ov.fromId, toId: ov.toId, amount: ov.amount, overlayKind: ov.kind });
        activeKeys.add(k);
      }
    });
    const edgeSet = new Set(combinedEdges.map((e) => e.fromId + "->" + e.toId));
    const orderedEdges = combinedEdges.slice().sort((a, b) => {
      const aHi = (this._isEdgeHighlighted(a.fromId, a.toId) || a.overlayKind) ? 1 : 0;
      const bHi = (this._isEdgeHighlighted(b.fromId, b.toId) || b.overlayKind) ? 1 : 0;
      return aHi - bHi;
    });

    const deferredLabels = [];

    // 1. Draw edges
    orderedEdges.forEach((edge) => {
      const p1 = this.nodePositions[edge.fromId];
      const p2 = this.nodePositions[edge.toId];
      if (!p1 || !p2) return;

      const isHi = this._isEdgeHighlighted(edge.fromId, edge.toId);
      const isBidirectional = edgeSet.has(edge.toId + "->" + edge.fromId);
      const curveOffset = isBidirectional ? 30 : 14;

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;

      const midX = (p1.x + p2.x) / 2 + nx * curveOffset;
      const midY = (p1.y + p2.y) / 2 + ny * curveOffset;

      const nodeRadius = 21;
      const angleToEnd = Math.atan2(p2.y - midY, p2.x - midX);
      const arrowTipX = p2.x - Math.cos(angleToEnd) * (nodeRadius + 4);
      const arrowTipY = p2.y - Math.sin(angleToEnd) * (nodeRadius + 4);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(midX, midY, arrowTipX, arrowTipY);

      const isNettedOv = edge.overlayKind === "CLEARED_BY_NETTING";
      const isInsuredOv = edge.overlayKind === "INSURED_PAID";
      if (isHi) {
        ctx.strokeStyle = hiStroke;
        ctx.lineWidth = 3.2;
        ctx.shadowColor = hiGlow;
        ctx.shadowBlur = 10;
      } else if (isNettedOv) {
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 2.8;
        ctx.shadowColor = "rgba(16, 185, 129, 0.55)";
        ctx.shadowBlur = 10;
      } else if (isInsuredOv) {
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 2.8;
        ctx.shadowColor = "rgba(59, 130, 246, 0.55)";
        ctx.shadowBlur = 10;
      } else if (hasHighlight) {
        ctx.strokeStyle = isDark ? "rgba(100, 116, 139, 0.22)" : "rgba(148, 163, 184, 0.3)";
        ctx.lineWidth = 1.3;
      } else {
        ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.42)";
        ctx.lineWidth = 1.6;
      }
      ctx.stroke();

      const headLen = isHi ? 11 : 8;
      ctx.beginPath();
      ctx.moveTo(arrowTipX, arrowTipY);
      ctx.lineTo(
        arrowTipX - headLen * Math.cos(angleToEnd - Math.PI / 6),
        arrowTipY - headLen * Math.sin(angleToEnd - Math.PI / 6)
      );
      ctx.lineTo(
        arrowTipX - headLen * Math.cos(angleToEnd + Math.PI / 6),
        arrowTipY - headLen * Math.sin(angleToEnd + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fillStyle = isHi ? hiStroke : isNettedOv ? "#10b981" : isInsuredOv ? "#3b82f6" : hasHighlight ? (isDark ? "rgba(100, 116, 139, 0.28)" : "rgba(148, 163, 184, 0.4)") : (isDark ? "#94a3b8" : "#64748b");
      ctx.fill();
      ctx.restore();

      // Defer edge amount labels so highlighted labels render ABOVE dimmed nodes (zero overlap!)
      if (!hasHighlight || isHi || isNettedOv || isInsuredOv) {
        const t = 0.5;
        const labelX = (1 - t) * (1 - t) * p1.x + 2 * (1 - t) * t * midX + t * t * p2.x;
        const labelY = (1 - t) * (1 - t) * p1.y + 2 * (1 - t) * t * midY + t * t * p2.y;
        deferredLabels.push({
          x: labelX,
          y: labelY,
          text: isNettedOv ? "NET ₹" + edge.amount.toFixed(0) + "L" : isInsuredOv ? "NBFC ₹" + edge.amount.toFixed(0) + "L" : "₹" + edge.amount.toFixed(0) + "L",
          isHi: isHi || isNettedOv || isInsuredOv
        });
      }
    });

    // 2. Draw company nodes (clean circular ticker + crisp outer name pill)
    const cx = this.width / 2;
    const cy = this.height / 2;

    this.companies.forEach((company) => {
      const pos = this.nodePositions[company.id];
      if (!pos) return;

      const isHi = this._isNodeHighlighted(company.id);
      const isHover = this.hoverNodeId === company.id;
      const r = isHi || isHover ? 22 : 19;

      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);

      if (isHi) {
        ctx.fillStyle = hiFill;
        ctx.strokeStyle = hiBorder;
        ctx.lineWidth = 3;
        ctx.shadowColor = hiGlow;
        ctx.shadowBlur = 14;
      } else if (isHover) {
        ctx.fillStyle = "#6366f1";
        ctx.strokeStyle = "#a5b4fc";
        ctx.lineWidth = 2.5;
      } else {
        ctx.fillStyle = isDark
          ? (hasHighlight ? "#111827" : "#1e293b")
          : (hasHighlight ? "#f1f5f9" : "#ffffff");
        ctx.strokeStyle = hasHighlight
          ? (isDark ? "#334155" : "#cbd5e1")
          : "#6366f1";
        ctx.lineWidth = 2;
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Short 2-3 char ticker centered inside circle (never overflows!)
      ctx.save();
      ctx.font = "700 10.5px sans-serif";
      ctx.fillStyle = isHi || isHover ? "#ffffff" : (hasHighlight ? "#94a3b8" : (isDark ? "#f8fafc" : "#1e293b"));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(getTicker(company), pos.x, pos.y);
      ctx.restore();

      // Full shortName placed radially OUTSIDE the circle so it never collides with inner edges
      const ang = Math.atan2(pos.y - cy, pos.x - cx);
      const labelDist = r + 15;
      let lx = pos.x + Math.cos(ang) * labelDist;
      let ly = pos.y + Math.sin(ang) * labelDist;

      ctx.save();
      ctx.font = isHi || isHover ? "700 11px sans-serif" : "600 10.5px sans-serif";
      const fullLabel = company.shortName || company.id;
      const tw = ctx.measureText(fullLabel).width;

      // Smart horizontal alignment based on side of circle
      const cosA = Math.cos(ang);
      if (cosA > 0.35) {
        lx = pos.x + r + 8 + tw / 2;
      } else if (cosA < -0.35) {
        lx = pos.x - r - 8 - tw / 2;
      }
      // Keep inside canvas bounds
      lx = Math.max(tw / 2 + 8, Math.min(this.width - tw / 2 - 8, lx));
      ly = Math.max(14, Math.min(this.height - 14, ly));

      // Subtle pill behind external name
      ctx.fillStyle = isHi
        ? (isChainMode ? "rgba(120, 53, 15, 0.94)" : "rgba(6, 78, 59, 0.94)")
        : (isDark ? "rgba(15, 23, 42, 0.88)" : "rgba(255, 255, 255, 0.94)");
      ctx.strokeStyle = isHi ? hiBorder : (isDark ? "rgba(51, 65, 85, 0.75)" : "#e2e8f0");
      ctx.lineWidth = 1;
      this._roundRect(ctx, lx - tw / 2 - 6, ly - 9, tw + 12, 18, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isHi ? "#ffffff" : (hasHighlight && !isHover ? "#94a3b8" : (isDark ? "#f1f5f9" : "#111827"));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fullLabel, lx, ly);
      ctx.restore();
    });

    // 3. Draw edge amount pills on top (highlighted ones strictly last so they are never covered!)
    deferredLabels.forEach((lbl) => {
      ctx.save();
      ctx.font = lbl.isHi ? "700 11px sans-serif" : "600 9.5px sans-serif";
      const tw = ctx.measureText(lbl.text).width;
      const padX = 5;
      ctx.fillStyle = lbl.isHi ? hiFill : (isDark ? "rgba(15, 23, 42, 0.92)" : "rgba(255, 255, 255, 0.95)");
      ctx.strokeStyle = lbl.isHi ? hiStroke : (isDark ? "rgba(71, 85, 105, 0.65)" : "#cbd5e1");
      ctx.lineWidth = lbl.isHi ? 1.5 : 1;
      this._roundRect(ctx, lbl.x - tw / 2 - padX, lbl.y - 9, tw + padX * 2, 18, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = lbl.isHi ? "#ffffff" : (isDark ? "#cbd5e1" : "#334155");
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl.text, lbl.x, lbl.y);
      ctx.restore();
    });
  };

  GraphView.prototype._roundRect = function (ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  GraphView.prototype._hitTestNode = function (x, y) {
    for (let i = 0; i < this.companies.length; i++) {
      const c = this.companies[i];
      const pos = this.nodePositions[c.id];
      if (!pos) continue;
      if (Math.hypot(x - pos.x, y - pos.y) <= 25) return c;
    }
    return null;
  };

  GraphView.prototype._getCoords = function (evt) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
  };

  GraphView.prototype._bindEvents = function () {
    const self = this;

    this.canvas.addEventListener("mousedown", function (e) {
      const pt = self._getCoords(e);
      const hit = self._hitTestNode(pt.x, pt.y);
      if (hit) self.dragNodeId = hit.id;
    });

    window.addEventListener("mouseup", function () {
      self.dragNodeId = null;
    });

    this.canvas.addEventListener("mousemove", function (e) {
      const pt = self._getCoords(e);
      if (self.dragNodeId && self.nodePositions[self.dragNodeId]) {
        self.nodePositions[self.dragNodeId].x = Math.max(48, Math.min(self.width - 48, pt.x));
        self.nodePositions[self.dragNodeId].y = Math.max(36, Math.min(self.height - 36, pt.y));
        self.render();
        return;
      }

      const hit = self._hitTestNode(pt.x, pt.y);
      const nextHover = hit ? hit.id : null;
      if (nextHover !== self.hoverNodeId) {
        self.hoverNodeId = nextHover;
        self.render();
      }

      if (hit) {
        const bal = self.balances[hit.id] || { receivables: 0, payables: 0, netPosition: 0 };
        const cs = self.creditScores[hit.id];
        self.tooltip.innerHTML =
          "<strong>" + hit.name + "</strong><br/>" +
          "GSTIN: <span class='mono'>" + hit.gstin + "</span><br/>" +
          (cs ? "B2B CIBIL Score: <strong>" + cs.score + " (" + cs.tier + ")</strong><br/>" : "") +
          "Receivables: ₹" + bal.receivables.toFixed(1) + " L · Payables: ₹" + bal.payables.toFixed(1) + " L<br/>" +
          "Net Position: ₹" + (bal.netPosition >= 0 ? "+" : "") + bal.netPosition.toFixed(1) + " L";
        self.tooltip.style.left = Math.min(self.width - 250, pt.x + 14) + "px";
        self.tooltip.style.top = Math.max(10, pt.y - 10) + "px";
        self.tooltip.classList.remove("hidden");
      } else {
        self.tooltip.classList.add("hidden");
      }
    });

    this.canvas.addEventListener("mouseleave", function () {
      self.hoverNodeId = null;
      self.tooltip.classList.add("hidden");
      self.render();
    });

    window.addEventListener("resize", function () {
      self.resize();
    });
  };

  global.ClearLoop.GraphView = GraphView;
})(window);
