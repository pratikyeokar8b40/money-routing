/* ClearLoop v0.1.0 — Interactive HTML5 Canvas Directed Payment Graph */
(function (global) {
  "use strict";

  global.ClearLoop = global.ClearLoop || {};

  function GraphView(canvasEl, tooltipEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d");
    this.tooltip = tooltipEl;
    this.companies = [];
    this.edges = [];
    this.balances = {};
    this.highlightedCycle = null; // array of node IDs
    this.nodePositions = {};
    this.dragNodeId = null;
    this.hoverNodeId = null;
    this.width = 760;
    this.height = 480;

    this._bindEvents();
    this.resize();
  }

  GraphView.prototype.resize = function () {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(320, Math.floor(rect.width));
    this.height = 480;
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._ensurePositions(false);
    this.render();
  };

  GraphView.prototype.setData = function (companies, edges, balances, highlightedCycle) {
    this.companies = companies || [];
    this.edges = edges || [];
    this.balances = balances || {};
    this.highlightedCycle = highlightedCycle || null;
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
    const rx = Math.min(this.width * 0.38, 290);
    const ry = Math.min(this.height * 0.37, 182);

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

  GraphView.prototype._isEdgeInHighlightedCycle = function (fromId, toId) {
    if (!this.highlightedCycle || this.highlightedCycle.length < 2) return false;
    const nodes = this.highlightedCycle;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i] === fromId && nodes[(i + 1) % nodes.length] === toId) {
        return true;
      }
    }
    return false;
  };

  GraphView.prototype._isNodeInHighlightedCycle = function (id) {
    return Array.isArray(this.highlightedCycle) && this.highlightedCycle.indexOf(id) !== -1;
  };

  GraphView.prototype.render = function () {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // Subtle background grid
    ctx.strokeStyle = "rgba(36, 48, 73, 0.35)";
    ctx.lineWidth = 1;
    for (let x = 0; x < this.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
      ctx.stroke();
    }
    for (let y = 0; y < this.height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
      ctx.stroke();
    }

    const hasHighlight = Array.isArray(this.highlightedCycle) && this.highlightedCycle.length >= 2;
    const edgeSet = new Set(this.edges.map((e) => e.fromId + "->" + e.toId));

    // Draw non-highlighted edges first, then highlighted edges on top
    const orderedEdges = this.edges.slice().sort((a, b) => {
      const aHi = this._isEdgeInHighlightedCycle(a.fromId, a.toId) ? 1 : 0;
      const bHi = this._isEdgeInHighlightedCycle(b.fromId, b.toId) ? 1 : 0;
      return aHi - bHi;
    });

    orderedEdges.forEach((edge) => {
      const p1 = this.nodePositions[edge.fromId];
      const p2 = this.nodePositions[edge.toId];
      if (!p1 || !p2) return;

      const isHi = this._isEdgeInHighlightedCycle(edge.fromId, edge.toId);
      const isBidirectional = edgeSet.has(edge.toId + "->" + edge.fromId);
      const curveOffset = isBidirectional ? 28 : 14;

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;

      const midX = (p1.x + p2.x) / 2 + nx * curveOffset;
      const midY = (p1.y + p2.y) / 2 + ny * curveOffset;

      const nodeRadius = 25;
      // Compute tangent near target node for arrowhead placement
      const tEnd = 0.86;
      const endX = (1 - tEnd) * (1 - tEnd) * p1.x + 2 * (1 - tEnd) * tEnd * midX + tEnd * tEnd * p2.x;
      const endY = (1 - tEnd) * (1 - tEnd) * p1.y + 2 * (1 - tEnd) * tEnd * midY + tEnd * tEnd * p2.y;

      const angleToEnd = Math.atan2(p2.y - midY, p2.x - midX);
      const arrowTipX = p2.x - Math.cos(angleToEnd) * (nodeRadius + 4);
      const arrowTipY = p2.y - Math.sin(angleToEnd) * (nodeRadius + 4);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(midX, midY, arrowTipX, arrowTipY);

      if (isHi) {
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 3.2;
        ctx.shadowColor = "rgba(16, 185, 129, 0.55)";
        ctx.shadowBlur = 10;
      } else if (hasHighlight) {
        ctx.strokeStyle = "rgba(100, 116, 139, 0.25)";
        ctx.lineWidth = 1.4;
      } else {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
        ctx.lineWidth = 1.8;
      }
      ctx.stroke();

      // Arrowhead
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
      ctx.fillStyle = isHi ? "#10b981" : hasHighlight ? "rgba(100, 116, 139, 0.3)" : "#94a3b8";
      ctx.fill();
      ctx.restore();

      // Edge amount pill at midpoint of curve
      const labelX = 0.25 * p1.x + 0.5 * midX + 0.25 * p2.x;
      const labelY = 0.25 * p1.y + 0.5 * midY + 0.25 * p2.y;
      const labelText = "₹" + edge.amount.toFixed(0) + "L";

      if (!hasHighlight || isHi) {
        ctx.save();
        ctx.font = isHi ? "700 11px sans-serif" : "600 10px sans-serif";
        const tw = ctx.measureText(labelText).width;
        const padX = 5;
        ctx.fillStyle = isHi ? "#064e3b" : "rgba(15, 23, 42, 0.9)";
        ctx.strokeStyle = isHi ? "#10b981" : "rgba(71, 85, 105, 0.7)";
        ctx.lineWidth = 1;
        this._roundRect(ctx, labelX - tw / 2 - padX, labelY - 9, tw + padX * 2, 18, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isHi ? "#ecfdf5" : "#cbd5e1";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(labelText, labelX, labelY);
        ctx.restore();
      }
    });

    // Draw company nodes
    this.companies.forEach((company) => {
      const pos = this.nodePositions[company.id];
      if (!pos) return;

      const isHi = this._isNodeInHighlightedCycle(company.id);
      const isHover = this.hoverNodeId === company.id;
      const r = isHi || isHover ? 26 : 23;

      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);

      if (isHi) {
        ctx.fillStyle = "#065f46";
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 3;
        ctx.shadowColor = "rgba(16, 185, 129, 0.6)";
        ctx.shadowBlur = 14;
      } else if (isHover) {
        ctx.fillStyle = "#1d4ed8";
        ctx.strokeStyle = "#93c5fd";
        ctx.lineWidth = 2.5;
      } else {
        ctx.fillStyle = hasHighlight ? "#111827" : "#1e293b";
        ctx.strokeStyle = hasHighlight ? "#334155" : "#3b82f6";
        ctx.lineWidth = 2;
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Node short label
      ctx.save();
      ctx.font = "700 10.5px sans-serif";
      ctx.fillStyle = hasHighlight && !isHi && !isHover ? "#64748b" : "#f8fafc";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = company.shortName.length > 10 ? company.shortName.slice(0, 9) + "…" : company.shortName;
      ctx.fillText(label, pos.x, pos.y);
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
      if (Math.hypot(x - pos.x, y - pos.y) <= 27) {
        return c;
      }
    }
    return null;
  };

  GraphView.prototype._getCoords = function (evt) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: evt.clientX - rect.left,
      y: evt.clientY - rect.top
    };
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
        self.nodePositions[self.dragNodeId].x = Math.max(32, Math.min(self.width - 32, pt.x));
        self.nodePositions[self.dragNodeId].y = Math.max(32, Math.min(self.height - 32, pt.y));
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
        self.tooltip.innerHTML =
          "<strong>" + hit.name + "</strong><br/>" +
          "GSTIN: <span class='mono'>" + hit.gstin + "</span><br/>" +
          "Receivables: ₹" + bal.receivables.toFixed(1) + " L<br/>" +
          "Payables: ₹" + bal.payables.toFixed(1) + " L<br/>" +
          "Net Position: ₹" + (bal.netPosition >= 0 ? "+" : "") + bal.netPosition.toFixed(1) + " L";
        self.tooltip.style.left = Math.min(self.width - 230, pt.x + 14) + "px";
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
