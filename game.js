/* ==========================================================================
   Plasma Conduit: Shadow Relay - Core Engine (Phase 1)
   ========================================================================== */

(() => {
  "use strict";

  // --------------------------------------------------------------------------
  // 1. Configuration
  // --------------------------------------------------------------------------
  const CONFIG = {
    WIDTH: 1000,
    HEIGHT: 600,
    MAX_DT: 0.05, // Clamp delta time (seconds) to keep simulation stable
    GRID_SIZE: 40,
    COLORS: {
      bgTop: "#070b16",
      bgBottom: "#0e1529",
      gridMajor: "rgba(0, 229, 255, 0.08)",
      gridMinor: "rgba(0, 229, 255, 0.03)",
      cyan: "#00e5ff",
      violet: "#8b5cf6",
      textPrimary: "#eaf4ff",
      textMuted: "rgba(234, 244, 255, 0.65)",
    },
  };

  // --------------------------------------------------------------------------
  // 2. Game State
  // --------------------------------------------------------------------------
  const State = {
    mode: "boot", // 'boot' | 'menu' | 'playing' | 'paused'
    time: 0,
    lastTimestamp: 0,
    running: false,
  };

  // --------------------------------------------------------------------------
  // 3. Input Module (Ready to expand in future phases)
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
  // 4. Renderer Module
  // --------------------------------------------------------------------------
  const Renderer = {
    canvas: null,
    ctx: null,

    init(canvasId) {
      this.canvas = document.getElementById(canvasId);
      if (!this.canvas) {
        throw new Error(`Canvas element "#${canvasId}" not found.`);
      }

      // Enforce fixed logical resolution
      this.canvas.width = CONFIG.WIDTH;
      this.canvas.height = CONFIG.HEIGHT;

      this.ctx = this.canvas.getContext("2d");
      if (!this.ctx) {
        throw new Error("Could not initialize 2D rendering context.");
      }
    },

    clearAndDrawBackground(time) {
      const { ctx } = this;
      const { WIDTH, HEIGHT, GRID_SIZE, COLORS } = CONFIG;

      // Dark futuristic gradient backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      bgGrad.addColorStop(0, COLORS.bgTop);
      bgGrad.addColorStop(1, COLORS.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Subtle ambient plasma glows
      const pulse = 0.5 + 0.5 * Math.sin(time * 1.4);

      const leftGlow = ctx.createRadialGradient(
        WIDTH * 0.2,
        HEIGHT * 0.25,
        20,
        WIDTH * 0.2,
        HEIGHT * 0.25,
        360
      );
      leftGlow.addColorStop(0, `rgba(139, 92, 246, ${0.14 + pulse * 0.05})`);
      leftGlow.addColorStop(1, "rgba(139, 92, 246, 0)");
      ctx.fillStyle = leftGlow;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      const rightGlow = ctx.createRadialGradient(
        WIDTH * 0.82,
        HEIGHT * 0.78,
        20,
        WIDTH * 0.82,
        HEIGHT * 0.78,
        340
      );
      rightGlow.addColorStop(0, `rgba(0, 229, 255, ${0.12 + pulse * 0.04})`);
      rightGlow.addColorStop(1, "rgba(0, 229, 255, 0)");
      ctx.fillStyle = rightGlow;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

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

    drawBootScreen(time) {
      const { ctx } = this;
      const { WIDTH, HEIGHT, COLORS } = CONFIG;
      const centerX = WIDTH / 2;
      const centerY = HEIGHT / 2;
      const alphaPulse = 0.65 + 0.35 * Math.sin(time * 2.2);

      // Center conduit line accent
      ctx.save();
      ctx.strokeStyle = `rgba(0, 229, 255, ${0.35 * alphaPulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(centerX - 240, centerY + 28);
      ctx.lineTo(centerX + 240, centerY + 28);
      ctx.stroke();

      // Main title
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0, 229, 255, 0.45)";
      ctx.shadowBlur = 18;
      ctx.fillStyle = COLORS.textPrimary;
      ctx.font = "700 44px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText("PLASMA CONDUIT", centerX, centerY - 22);

      // Subtitle
      ctx.shadowColor = "rgba(139, 92, 246, 0.5)";
      ctx.shadowBlur = 12;
      ctx.fillStyle = COLORS.cyan;
      ctx.font = "500 20px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText("SHADOW RELAY", centerX, centerY + 56);

      // Status caption
      ctx.shadowBlur = 0;
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = "400 13px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText("ENGINE READY  •  1000 × 600", centerX, HEIGHT - 32);
      ctx.restore();
    },

    render(state) {
      this.clearAndDrawBackground(state.time);

      if (state.mode === "boot") {
        this.drawBootScreen(state.time);
      }
    },
  };

  // --------------------------------------------------------------------------
  // 5. Core Game Controller
  // --------------------------------------------------------------------------
  const Game = {
    init() {
      Renderer.init("game-canvas");
      Input.init();

      State.running = true;
      State.lastTimestamp = performance.now();
      requestAnimationFrame((ts) => this.loop(ts));
    },

    update(dt) {
      State.time += dt;
      // Future phases will update player physics, platforms, hazards, and relays here.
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

  // Start once DOM is ready
  window.addEventListener("DOMContentLoaded", () => {
    Game.init();
  });
})();
