/* ==========================================================================
   Plasma Conduit: Shadow Relay - Core Engine (Phase 2)
   ========================================================================== */

(() => {
  "use strict";

  // --------------------------------------------------------------------------
  // 1. Configuration
  // --------------------------------------------------------------------------
  const CONFIG = {
    WIDTH: 1000,
    HEIGHT: 600,
    MAX_DT: 0.05,
    GRID_SIZE: 40,
    LEVELS: [
      { id: 1, name: "RELAY GATE" },
      { id: 2, name: "TWIN CONDUIT" },
      { id: 3, name: "SHADOW CORE" },
    ],
    COLORS: {
      bgTop: "#050814",
      bgMid: "#091126",
      bgBottom: "#0e1530",
      gridMajor: "rgba(0, 229, 255, 0.09)",
      gridMinor: "rgba(41, 121, 255, 0.04)",
      cyan: "#00e5ff",
      blue: "#2979ff",
      purple: "#9d4edd",
      textPrimary: "#eef6ff",
      textMuted: "rgba(214, 232, 255, 0.68)",
    },
  };

  // --------------------------------------------------------------------------
  // 2. Game State
  // --------------------------------------------------------------------------
  const State = {
    mode: "menu", // 'menu' | 'instructions' | 'levelSelect' | 'playing'
    currentLevel: 1,
    time: 0,
    lastTimestamp: 0,
    running: false,
    particles: [],
    conduits: [],
  };

  // --------------------------------------------------------------------------
  // 3. Input Module (Ready for Phase 3 gameplay controls)
  // --------------------------------------------------------------------------
  const Input = {
    keys: new Set(),

    init() {
      window.addEventListener("keydown", (event) => {
        this.keys.add(event.code);
      });
      window.addEventListener("keyup", (event) => {
        this.keys.delete(event.code);
      });
      window.addEventListener("blur", () => {
        this.keys.clear();
      });
    },

    isDown(code) {
      return this.keys.has(code);
    },
  };

  // --------------------------------------------------------------------------
  // 4. Environment & Effects Data
  // --------------------------------------------------------------------------
  function initBackgroundEffects() {
    State.particles = Array.from({ length: 42 }, () => ({
      x: Math.random() * CONFIG.WIDTH,
      y: Math.random() * CONFIG.HEIGHT,
      radius: 1 + Math.random() * 2.2,
      speedY: 14 + Math.random() * 26,
      driftX: (Math.random() - 0.5) * 14,
      color:
        Math.random() < 0.45
          ? CONFIG.COLORS.cyan
          : Math.random() < 0.78
          ? CONFIG.COLORS.blue
          : CONFIG.COLORS.purple,
      alpha: 0.25 + Math.random() * 0.55,
    }));

    // Substation energy conduit paths with animated traveling pulses
    State.conduits = [
      {
        color: CONFIG.COLORS.cyan,
        speed: 0.22,
        phase: 0.1,
        points: [
          [0, 120],
          [160, 120],
          [210, 170],
          [210, 420],
          [150, 480],
          [0, 480],
        ],
      },
      {
        color: CONFIG.COLORS.purple,
        speed: 0.18,
        phase: 0.45,
        points: [
          [1000, 130],
          [840, 130],
          [790, 180],
          [790, 410],
          [850, 470],
          [1000, 470],
        ],
      },
      {
        color: CONFIG.COLORS.blue,
        speed: 0.26,
        phase: 0.75,
        points: [
          [0, 540],
          [290, 540],
          [340, 495],
          [660, 495],
          [710, 540],
          [1000, 540],
        ],
      },
      {
        color: CONFIG.COLORS.cyan,
        speed: 0.2,
        phase: 0.3,
        points: [
          [260, 0],
          [260, 60],
          [320, 100],
          [680, 100],
          [740, 60],
          [740, 0],
        ],
      },
    ];
  }

  function getPolylineLength(points) {
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
      total += Math.hypot(
        points[i][0] - points[i - 1][0],
        points[i][1] - points[i - 1][1]
      );
    }
    return total;
  }

  function getPointAtDistance(points, dist) {
    let remaining = dist;
    for (let i = 1; i < points.length; i += 1) {
      const [x1, y1] = points[i - 1];
      const [x2, y2] = points[i];
      const segLen = Math.hypot(x2 - x1, y2 - y1);
      if (remaining <= segLen) {
        const t = segLen === 0 ? 0 : remaining / segLen;
        return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
      }
      remaining -= segLen;
    }
    return points[points.length - 1];
  }

  // --------------------------------------------------------------------------
  // 5. Renderer Module
  // --------------------------------------------------------------------------
  const Renderer = {
    canvas: null,
    ctx: null,

    init(canvasId) {
      this.canvas = document.getElementById(canvasId);
      if (!this.canvas) {
        throw new Error(`Canvas element "#${canvasId}" not found.`);
      }
      this.canvas.width = CONFIG.WIDTH;
      this.canvas.height = CONFIG.HEIGHT;

      this.ctx = this.canvas.getContext("2d");
      if (!this.ctx) {
        throw new Error("Could not initialize 2D rendering context.");
      }
    },

    drawSubstationBackground(time) {
      const { ctx } = this;
      const { WIDTH, HEIGHT, GRID_SIZE, COLORS } = CONFIG;

      // Deep futuristic gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      bgGrad.addColorStop(0, COLORS.bgTop);
      bgGrad.addColorStop(0.55, COLORS.bgMid);
      bgGrad.addColorStop(1, COLORS.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Pulsing ambient plasma glows (cyan, blue, purple)
      const pulse = 0.5 + 0.5 * Math.sin(time * 1.4);

      const leftGlow = ctx.createRadialGradient(180, 170, 20, 180, 170, 380);
      leftGlow.addColorStop(0, `rgba(157, 78, 221, ${0.18 + pulse * 0.06})`);
      leftGlow.addColorStop(1, "rgba(157, 78, 221, 0)");
      ctx.fillStyle = leftGlow;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      const rightGlow = ctx.createRadialGradient(820, 420, 20, 820, 420, 380);
      rightGlow.addColorStop(0, `rgba(0, 229, 255, ${0.15 + pulse * 0.06})`);
      rightGlow.addColorStop(1, "rgba(0, 229, 255, 0)");
      ctx.fillStyle = rightGlow;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      const centerGlow = ctx.createRadialGradient(500, 300, 30, 500, 300, 340);
      centerGlow.addColorStop(0, `rgba(41, 121, 255, ${0.14 + pulse * 0.04})`);
      centerGlow.addColorStop(1, "rgba(41, 121, 255, 0)");
      ctx.fillStyle = centerGlow;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Substation structural silhouettes
      ctx.fillStyle = "rgba(3, 7, 18, 0.72)";
      ctx.fillRect(0, 0, 110, HEIGHT);
      ctx.fillRect(WIDTH - 110, 0, 110, HEIGHT);
      ctx.fillRect(0, 520, WIDTH, 80);

      // Substation pylons / towers
      ctx.fillStyle = "rgba(6, 12, 28, 0.85)";
      const towers = [145, 815];
      for (const tx of towers) {
        ctx.fillRect(tx, 190, 40, 340);
        ctx.fillRect(tx - 10, 230, 60, 14);
        ctx.fillRect(tx - 10, 330, 60, 14);
      }

      // Tactical grid overlay
      ctx.lineWidth = 1;
      for (let x = 0; x <= WIDTH; x += GRID_SIZE) {
        ctx.strokeStyle = x % (GRID_SIZE * 5) === 0 ? COLORS.gridMajor : COLORS.gridMinor;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, HEIGHT);
        ctx.stroke();
      }
      for (let y = 0; y <= HEIGHT; y += GRID_SIZE) {
        ctx.strokeStyle = y % (GRID_SIZE * 5) === 0 ? COLORS.gridMajor : COLORS.gridMinor;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(WIDTH, y + 0.5);
        ctx.stroke();
      }
    },

    drawConduits(time) {
      const { ctx } = this;

      for (const conduit of State.conduits) {
        const pts = conduit.points;

        // Base glowing conduit line
        ctx.save();
        ctx.lineWidth = 3;
        ctx.strokeStyle = conduit.color;
        ctx.globalAlpha = 0.28;
        ctx.shadowColor = conduit.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.stroke();

        // Traveling plasma pulse orb
        const len = getPolylineLength(pts);
        const progress = (time * conduit.speed + conduit.phase) % 1;
        const [px, py] = getPointAtDistance(pts, progress * len);

        ctx.globalAlpha = 1;
        ctx.shadowBlur = 20;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = conduit.color;
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.globalAlpha = 0.45;
        ctx.fill();
        ctx.restore();
      }
    },

    drawParticles() {
      const { ctx } = this;
      for (const p of State.particles) {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    },

    drawPlayingPlaceholder(time) {
      const { ctx } = this;
      const { WIDTH, HEIGHT, COLORS } = CONFIG;
      const level = CONFIG.LEVELS.find((l) => l.id === State.currentLevel) || CONFIG.LEVELS[0];
      const pulse = 0.5 + 0.5 * Math.sin(time * 3);

      // Platform floor
      ctx.save();
      ctx.fillStyle = "#0b1733";
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2;
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 14;
      ctx.fillRect(100, 480, 800, 26);
      ctx.strokeRect(100, 480, 800, 26);

      // Relay beacon on right side
      ctx.fillStyle = COLORS.purple;
      ctx.shadowColor = COLORS.purple;
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(780, 446, 18 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();

      // Player placeholder on left side
      ctx.fillStyle = COLORS.cyan;
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 18;
      ctx.fillRect(190, 428, 32, 52);

      // Center status text
      ctx.shadowBlur = 0;
      ctx.textAlign = "center";
      ctx.fillStyle = COLORS.textPrimary;
      ctx.font = "600 22px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(`SECTOR 0${level.id}: ${level.name}`, WIDTH / 2, HEIGHT / 2 - 20);

      ctx.fillStyle = COLORS.textMuted;
      ctx.font = "400 14px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText("Game initialized — ready for Phase 3 gameplay systems.", WIDTH / 2, HEIGHT / 2 + 12);
      ctx.restore();
    },

    render(state) {
      this.drawSubstationBackground(state.time);
      this.drawConduits(state.time);
      this.drawParticles();

      if (state.mode === "playing") {
        this.drawPlayingPlaceholder(state.time);
      }
    },
  };

  // --------------------------------------------------------------------------
  // 6. UI Controller (Menu, Instructions, Level Selection, HUD)
  // --------------------------------------------------------------------------
  const UI = {
    screens: {},
    hudLevelLabel: null,

    init() {
      this.screens = {
        menu: document.getElementById("menu-screen"),
        instructions: document.getElementById("instructions-screen"),
        levelSelect: document.getElementById("level-select-screen"),
        playing: document.getElementById("hud-screen"),
      };
      this.hudLevelLabel = document.getElementById("hud-level-label");

      document.getElementById("btn-start").addEventListener("click", () => {
        Game.startGame(State.currentLevel);
      });

      document.getElementById("btn-instructions").addEventListener("click", () => {
        Game.setMode("instructions");
      });

      document.getElementById("btn-levels").addEventListener("click", () => {
        Game.setMode("levelSelect");
      });

      document.getElementById("btn-back-instructions").addEventListener("click", () => {
        Game.setMode("menu");
      });

      document.getElementById("btn-back-levels").addEventListener("click", () => {
        Game.setMode("menu");
      });

      document.getElementById("btn-hud-menu").addEventListener("click", () => {
        Game.setMode("menu");
      });

      document.querySelectorAll(".level-card").forEach((card) => {
        card.addEventListener("click", () => {
          const levelNum = Number(card.dataset.level) || 1;
          Game.startGame(levelNum);
        });
      });

      this.sync(State.mode);
    },

    sync(mode) {
      Object.entries(this.screens).forEach(([key, el]) => {
        if (!el) return;
        el.classList.toggle("active", key === mode);
      });

      if (mode === "playing" && this.hudLevelLabel) {
        const level = CONFIG.LEVELS.find((l) => l.id === State.currentLevel) || CONFIG.LEVELS[0];
        this.hudLevelLabel.textContent = `SECTOR 0${level.id} // ${level.name}`;
      }
    },
  };

  // --------------------------------------------------------------------------
  // 7. Core Game Controller
  // --------------------------------------------------------------------------
  const Game = {
    init() {
      Renderer.init("game-canvas");
      Input.init();
      initBackgroundEffects();
      UI.init();

      State.running = true;
      State.lastTimestamp = performance.now();
      requestAnimationFrame((ts) => this.loop(ts));
    },

    setMode(mode) {
      State.mode = mode;
      UI.sync(mode);
    },

    startGame(level = 1) {
      State.currentLevel = level;
      this.setMode("playing");
    },

    update(dt) {
      State.time += dt;

      // Drift ambient plasma particles upward
      for (const p of State.particles) {
        p.y -= p.speedY * dt;
        p.x += p.driftX * dt;

        if (p.y < -10) {
          p.y = CONFIG.HEIGHT + 10;
          p.x = Math.random() * CONFIG.WIDTH;
        }
        if (p.x < -10) p.x = CONFIG.WIDTH + 10;
        if (p.x > CONFIG.WIDTH + 10) p.x = -10;
      }
    },

    loop(timestamp) {
      if (!State.running) return;

      const rawDt = (timestamp - State.lastTimestamp) / 1000;
      State.lastTimestamp = timestamp;
      const dt = Math.min(Math.max(rawDt, 0), CONFIG.MAX_DT);

      this.update(dt);
      Renderer.render(State);

      requestAnimationFrame((ts) => this.loop(ts));
    },
  };

  window.addEventListener("DOMContentLoaded", () => {
    Game.init();
  });
})();
