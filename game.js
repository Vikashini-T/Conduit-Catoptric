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
    PHYSICS: {
      GRAVITY: 1500,
      MOVE_SPEED: 290,
      JUMP_VELOCITY: -580,
      PLAYER_WIDTH: 30,
      PLAYER_HEIGHT: 48,
    },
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
    paused: false,
    lost: false,
    loseReason: "",
    timeLeft: null,
    particles: [],
    conduits: [],
  };

  // --------------------------------------------------------------------------
  // 2b. Progression & Persistence (Phase 15 - localStorage)
  // --------------------------------------------------------------------------
  const Progress = {
    STORAGE_KEY: "plasma_conduit_progress_v1",
    unlocked: [1],
    completed: [],

    load() {
      try {
        const raw = localStorage.getItem(this.STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.unlocked)) this.unlocked = parsed.unlocked;
        if (Array.isArray(parsed.completed)) this.completed = parsed.completed;
        if (!this.unlocked.includes(1)) this.unlocked.push(1);
      } catch {
        // Ignore storage errors
      }
    },

    save() {
      try {
        localStorage.setItem(
          this.STORAGE_KEY,
          JSON.stringify({ unlocked: this.unlocked, completed: this.completed })
        );
      } catch {
        // Ignore storage errors
      }
    },

    isUnlocked(level) {
      return this.unlocked.includes(level);
    },

    isCompleted(level) {
      return this.completed.includes(level);
    },

    completeLevel(level) {
      if (!this.completed.includes(level)) {
        this.completed.push(level);
      }
      const next = level + 1;
      if (next <= 3 && !this.unlocked.includes(next)) {
        this.unlocked.push(next);
      }
      this.save();
    },
  };

  // --------------------------------------------------------------------------
  // 2c. Procedural Web Audio & VFX Engine (Phase 17 - No external assets)
  // --------------------------------------------------------------------------
  const AudioEngine = {
    ctx: null,
    enabled: true,
    ambientGain: null,
    ambientStarted: false,
    lastRotSfx: 0,

    ensureContext() {
      if (!this.enabled) return null;
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          this.ctx = new AC();
        }
        if (this.ctx.state === "suspended") {
          this.ctx.resume();
        }
        return this.ctx;
      } catch {
        return null;
      }
    },

    startAmbient() {
      const ctx = this.ensureContext();
      if (!ctx || this.ambientStarted) return;
      this.ambientStarted = true;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc1.type = "sine";
      osc1.frequency.value = 55;
      osc2.type = "triangle";
      osc2.frequency.value = 110.5;
      filter.type = "lowpass";
      filter.frequency.value = 260;
      gain.gain.value = this.enabled ? 0.035 : 0;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc1.start();
      osc2.start();
      this.ambientGain = gain;
    },

    toggle() {
      this.enabled = !this.enabled;
      if (this.ambientGain && this.ctx) {
        this.ambientGain.gain.setTargetAtTime(
          this.enabled ? 0.035 : 0,
          this.ctx.currentTime,
          0.1
        );
      }
      if (this.enabled) this.startAmbient();
      return this.enabled;
    },

    playTone(freq, duration, type = "sine", vol = 0.05) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    },

    jump() {
      this.playTone(320, 0.12, "sine", 0.045);
      setTimeout(() => this.playTone(480, 0.08, "sine", 0.03), 40);
    },

    rotateTick(time) {
      if (time - this.lastRotSfx < 0.09) return;
      this.lastRotSfx = time;
      this.playTone(620, 0.035, "triangle", 0.02);
    },

    receiverCharged() {
      this.playTone(523.25, 0.18, "sine", 0.05);
      setTimeout(() => this.playTone(659.25, 0.2, "sine", 0.05), 110);
      setTimeout(() => this.playTone(783.99, 0.35, "sine", 0.06), 220);
    },

    fail() {
      this.playTone(130, 0.35, "sawtooth", 0.07);
      setTimeout(() => this.playTone(90, 0.4, "sawtooth", 0.06), 120);
    },
  };

  let hitFlash = 0;

  // --------------------------------------------------------------------------
  // 3. Input Module (Ready for Phase 3 gameplay controls)
  // --------------------------------------------------------------------------
  const Input = {
    keys: new Set(),
    justPressed: new Set(),

    init() {
      window.addEventListener("keydown", (event) => {
        if (
          event.code === "Space" ||
          event.code === "ArrowLeft" ||
          event.code === "ArrowRight" ||
          event.code === "ArrowUp" ||
          event.code === "ArrowDown"
        ) {
          event.preventDefault();
        }
        if (!this.keys.has(event.code)) {
          this.justPressed.add(event.code);
        }
        this.keys.add(event.code);
      });
      window.addEventListener("keyup", (event) => {
        this.keys.delete(event.code);
      });
      window.addEventListener("blur", () => {
        this.keys.clear();
        this.justPressed.clear();
      });
    },

    isDown(code) {
      return this.keys.has(code);
    },

    wasPressed(code) {
      return this.justPressed.has(code);
    },

    endFrame() {
      this.justPressed.clear();
    },
  };

  // --------------------------------------------------------------------------
  // 4. Level Environments, Platforms & Player Module (Phase 5)
  // --------------------------------------------------------------------------
  const LEVEL_DATA = {
    1: {
      name: "TUTORIAL ROOM",
      tutorial: true,
      spawn: { x: 110, y: 472 },
      relay: { x: 800, y: 310, r: 24 },
      sunSource: { x: 220, y: 0 },
      reflectors: [
        { x: 470, y: 468, angle: -0.95, radius: 28 },
      ],
      platforms: [
        // Clean flat training room floor (no gaps)
        { x: 0, y: 520, w: 1000, h: 80, type: "ground" },
        // Substation side walls
        { x: 0, y: 0, w: 28, h: 520, type: "wall" },
        { x: 972, y: 0, w: 28, h: 520, type: "wall" },
      ],
      pipes: [
        { x1: 28, y1: 120, x2: 190, y2: 120, r: 7 },
        { x1: 800, y1: 120, x2: 972, y2: 120, r: 7 },
        { x1: 800, y1: 120, x2: 800, y2: 286, r: 6 },
      ],
      warningLights: [
        { x: 110, y: 516 },
        { x: 800, y: 282 },
      ],
      conduitStrips: [
        { x: 28, y: 536, w: 944, h: 6, color: "#00e5ff" },
      ],
    },
    2: {
      name: "DUAL-TARGET CHALLENGE",
      timeLimit: 75,
      spawn: { x: 75, y: 472 },
      relay: { x: 500, y: 155, r: 22 },
      receivers: [
        { x: 245, y: 290, r: 22 },
        { x: 755, y: 290, r: 22 },
      ],
      sunSource: { x: 140, y: 0 },
      reflectors: [
        { x: 170, y: 387, angle: 0.25, radius: 28 },
        { x: 500, y: 230, angle: 0.65, radius: 28 },
        { x: 830, y: 387, angle: -2.4, radius: 28 },
      ],
      surges: [
        { x: 356, y: 486, w: 120, h: 34, offset: 0 },
        { x: 524, y: 486, w: 120, h: 34, offset: 2.2 },
        { x: 420, y: 235, w: 160, h: 30, offset: 1.1 },
      ],
      platforms: [
        // Ground platforms with two trench gaps
        { x: 0, y: 520, w: 230, h: 80, type: "ground" },
        { x: 340, y: 520, w: 320, h: 80, type: "ground" },
        { x: 770, y: 520, w: 230, h: 80, type: "ground" },
        // Outer walls & inner relay pillars
        { x: 0, y: 0, w: 28, h: 520, type: "wall" },
        { x: 972, y: 0, w: 28, h: 520, type: "wall" },
        { x: 280, y: 340, w: 24, h: 100, type: "wall" },
        { x: 696, y: 340, w: 24, h: 100, type: "wall" },
        // Symmetric twin elevated catwalks
        { x: 100, y: 425, w: 140, h: 20, type: "elevated" },
        { x: 760, y: 425, w: 140, h: 20, type: "elevated" },
        { x: 170, y: 330, w: 150, h: 20, type: "elevated" },
        { x: 680, y: 330, w: 150, h: 20, type: "elevated" },
        { x: 390, y: 265, w: 220, h: 20, type: "elevated" },
        { x: 430, y: 195, w: 140, h: 18, type: "elevated" },
      ],
      pipes: [
        { x1: 28, y1: 110, x2: 390, y2: 110, r: 7 },
        { x1: 610, y1: 110, x2: 972, y2: 110, r: 7 },
        { x1: 292, y1: 110, x2: 292, y2: 340, r: 6 },
        { x1: 708, y1: 110, x2: 708, y2: 340, r: 6 },
      ],
      warningLights: [
        { x: 222, y: 516 },
        { x: 348, y: 516 },
        { x: 652, y: 516 },
        { x: 778, y: 516 },
        { x: 500, y: 191 },
      ],
      conduitStrips: [
        { x: 28, y: 536, w: 192, h: 6, color: "#00e5ff" },
        { x: 352, y: 536, w: 296, h: 6, color: "#9d4edd" },
        { x: 782, y: 536, w: 190, h: 6, color: "#00e5ff" },
      ],
    },
  };

  // --------------------------------------------------------------------------
  // 4c. Interactive Tutorial System (Level 1 - Phase 11)
  // --------------------------------------------------------------------------
  const Tutorial = {
    step: 0,
    stepTime: 0,
    dismissed: false,
    moved: false,
    jumped: false,
    selected: false,
    rotated: false,

    STEPS: [
      {
        title: "STEP 1 • MOVE",
        text: "Press A / D or Left / Right arrows to move.",
        hint: "Hint: Try walking right toward the reflector dish.",
      },
      {
        title: "STEP 2 • JUMP",
        text: "Press Spacebar to jump.",
        hint: "Hint: Tap Space to activate your suit thrusters.",
      },
      {
        title: "STEP 3 • REFLECTOR",
        text: "Approach the reflector and press [E] or click it to select.",
        hint: "Hint: You can also click directly on the glowing dish.",
      },
      {
        title: "STEP 4 • ALIGN SUNLIGHT",
        text: "Rotate with ←/→ or drag to reflect the sunbeam into the receiver.",
        hint: "Hint: Aim the bright cyan beam straight at the pulsing target.",
      },
    ],

    reset() {
      this.step = 0;
      this.stepTime = 0;
      this.dismissed = false;
      this.moved = false;
      this.jumped = false;
      this.selected = false;
      this.rotated = false;
    },

    update(dt) {
      const level = getActiveLevel();
      if (!level.tutorial || this.dismissed) return;

      if (Input.wasPressed("KeyX")) {
        this.dismissed = true;
        return;
      }

      this.stepTime += dt;

      if (Math.abs(Player.vx) > 10) this.moved = true;
      if (!Player.onGround) this.jumped = true;
      if (BeamSystem.selectedIndex >= 0 || BeamSystem.draggingIndex >= 0) {
        this.selected = true;
      }
      if (
        this.selected &&
        (BeamSystem.draggingIndex >= 0 ||
          Input.isDown("ArrowLeft") ||
          Input.isDown("ArrowRight") ||
          Input.isDown("KeyQ"))
      ) {
        this.rotated = true;
      }

      if (this.step === 0 && this.moved) {
        this.step = 1;
        this.stepTime = 0;
      } else if (this.step === 1 && this.jumped) {
        this.step = 2;
        this.stepTime = 0;
      } else if (this.step === 2 && this.selected) {
        this.step = 3;
        this.stepTime = 0;
      }
    },

    draw(ctx, time) {
      const level = getActiveLevel();
      if (!level.tutorial) return;

      // Always highlight the solar receiver during step 3 until charged
      if (!BeamSystem.allCharged && this.step >= 2 && level.relay) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 5);
        ctx.save();
        ctx.strokeStyle = "rgba(0, 229, 255, 0.85)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(level.relay.x, level.relay.y, 38 + pulse * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = "600 11px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#00e5ff";
        ctx.fillText("SOLAR RECEIVER", level.relay.x, level.relay.y + 58);
        ctx.restore();
      }

      // Level complete banner overrides tutorial box
      if (BeamSystem.allCharged) {
        ctx.save();
        ctx.textAlign = "center";
        ctx.fillStyle = "#00ffaa";
        ctx.shadowColor = "#000000";
        ctx.shadowBlur = 8;
        ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(
          "LEVEL 1 COMPLETE — PRESS [ENTER] FOR SECTOR 02",
          CONFIG.WIDTH / 2,
          84
        );
        ctx.restore();
        return;
      }

      if (this.dismissed) return;

      const current = this.STEPS[this.step];
      if (!current) return;

      const boxW = 540;
      const boxH = this.stepTime > 6 ? 78 : 58;
      const bx = (CONFIG.WIDTH - boxW) / 2;
      const by = 56;

      ctx.save();
      ctx.fillStyle = "rgba(6, 13, 30, 0.88)";
      ctx.strokeStyle = "rgba(0, 229, 255, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#00e5ff";
      ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(`${current.title}   •   [X] DISMISS`, CONFIG.WIDTH / 2, by + 18);

      ctx.fillStyle = "#eef6ff";
      ctx.font = "500 14px 'Segoe UI', system-ui, sans-serif";
      ctx.fillText(current.text, CONFIG.WIDTH / 2, by + 40);

      if (this.stepTime > 6) {
        ctx.fillStyle = "#ffe082";
        ctx.font = "500 12px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(current.hint, CONFIG.WIDTH / 2, by + 62);
      }
      ctx.restore();
    },
  };

  // --------------------------------------------------------------------------
  // 4d. Shadow Hazard System (Phase 12 - 3s delayed player echo)
  // --------------------------------------------------------------------------
  const ShadowHazard = {
    DELAY: 3.0, // Exactly 3 seconds
    history: [], // [{ t, x, y, facing }]
    x: 0,
    y: 0,
    facing: 1,
    active: false,

    reset() {
      this.history = [];
      this.active = false;
      this.x = Player.x;
      this.y = Player.y;
      this.facing = Player.facing;
    },

    update(time) {
      const level = getActiveLevel();
      if (level.tutorial) {
        this.active = false;
        return;
      }

      // Record current player position with timestamp
      this.history.push({ t: time, x: Player.x, y: Player.y, facing: Player.facing });

      // Find the sample from exactly 3 seconds ago
      const targetTime = time - this.DELAY;
      while (this.history.length > 1 && this.history[1].t <= targetTime) {
        this.history.shift();
      }

      if (this.history.length > 0 && this.history[0].t <= targetTime) {
        const sample = this.history[0];
        this.x = sample.x;
        this.y = sample.y;
        this.facing = sample.facing;
        this.active = true;

        // Collision check with player
        const hit =
          Player.x < this.x + Player.w - 6 &&
          Player.x + Player.w - 6 > this.x &&
          Player.y < this.y + Player.h - 6 &&
          Player.y + Player.h - 6 > this.y;

        if (hit) {
          State.lost = true;
          State.loseReason = "CAUGHT BY SHADOW";
          hitFlash = 0.85;
          AudioEngine.fail();
        }
      }
    },

    draw(ctx, time) {
      if (!this.active) return;
      const pulse = 0.5 + 0.5 * Math.sin(time * 8);

      ctx.save();
      ctx.translate(this.x + Player.w / 2, this.y);
      ctx.scale(this.facing, 1);

      // Dark glowing purple aura
      ctx.shadowColor = "#9d4edd";
      ctx.shadowBlur = 24 + pulse * 8;
      ctx.fillStyle = "rgba(28, 8, 48, 0.92)";

      // Shadow body silhouette
      ctx.beginPath();
      ctx.roundRect(-12, 16, 24, 30, 4);
      ctx.fill();

      // Shadow head
      ctx.beginPath();
      ctx.roundRect(-10, 0, 20, 16, 5);
      ctx.fill();

      // Glowing purple eyes
      ctx.shadowBlur = 12;
      ctx.fillStyle = "#e0aaff";
      ctx.fillRect(1, 5, 7, 3);

      // Outline glow
      ctx.strokeStyle = "#b5179e";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-12, 16, 24, 30);

      ctx.restore();
    },
  };

  // --------------------------------------------------------------------------
  // 4e. Electrical Voltage Surge System (Phase 13 - Level 2+)
  // --------------------------------------------------------------------------
  const VoltageSurges = {
    IDLE_DUR: 2.6,
    WARN_DUR: 1.2,
    ACTIVE_DUR: 1.3,
    audioCtx: null,
    zones: [],

    loadLevel() {
      const level = getActiveLevel();
      this.zones = (level.surges || []).map((s) => ({
        x: s.x,
        y: s.y,
        w: s.w,
        h: s.h,
        timer: s.offset || 0,
        phase: "idle", // 'idle' | 'warning' | 'active'
      }));
    },

    playTone(freq, duration, type = "sawtooth", gainVal = 0.05) {
      try {
        if (!this.audioCtx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          this.audioCtx = new AC();
        }
        if (this.audioCtx.state === "suspended") {
          this.audioCtx.resume();
        }
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);
        gain.gain.setValueAtTime(gainVal, this.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.start();
        osc.stop(this.audioCtx.currentTime + duration);
      } catch {
        // Ignore audio errors if browser blocks autoplay
      }
    },

    update(dt) {
      const level = getActiveLevel();
      if (level.tutorial || this.zones.length === 0) return;

      const cycle = this.IDLE_DUR + this.WARN_DUR + this.ACTIVE_DUR;

      for (const z of this.zones) {
        const prevPhase = z.phase;
        z.timer = (z.timer + dt) % cycle;

        if (z.timer < this.IDLE_DUR) {
          z.phase = "idle";
        } else if (z.timer < this.IDLE_DUR + this.WARN_DUR) {
          z.phase = "warning";
        } else {
          z.phase = "active";
        }

        if (z.phase !== prevPhase) {
          if (z.phase === "warning") this.playTone(440, 0.14, "triangle", 0.03);
          if (z.phase === "active") this.playTone(180, 0.25, "sawtooth", 0.05);
        }

        if (z.phase === "active") {
          const hit =
            Player.x < z.x + z.w &&
            Player.x + Player.w > z.x &&
            Player.y < z.y + z.h &&
            Player.y + Player.h > z.y;
          if (hit) {
            this.playTone(110, 0.35, "sawtooth", 0.08);
            State.lost = true;
            State.loseReason = "VOLTAGE SURGE SHOCK";
            hitFlash = 0.85;
            AudioEngine.fail();
          }
        }
      }
    },

    draw(ctx, time) {
      if (getActiveLevel().tutorial) return;

      for (const z of this.zones) {
        ctx.save();
        if (z.phase === "idle") {
          ctx.strokeStyle = "rgba(0, 229, 255, 0.22)";
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(z.x, z.y, z.w, z.h);
          ctx.setLineDash([]);
        } else if (z.phase === "warning") {
          const blink = 0.35 + 0.55 * Math.abs(Math.sin(time * 14));
          ctx.fillStyle = `rgba(255, 167, 38, ${blink * 0.28})`;
          ctx.strokeStyle = `rgba(255, 167, 38, ${blink})`;
          ctx.lineWidth = 2;
          ctx.fillRect(z.x, z.y, z.w, z.h);
          ctx.strokeRect(z.x, z.y, z.w, z.h);

          ctx.fillStyle = "#ffe082";
          ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("⚡ SURGE", z.x + z.w / 2, z.y - 6);
        } else {
          // Active electrical surge
          ctx.fillStyle = "rgba(0, 229, 255, 0.35)";
          ctx.fillRect(z.x, z.y, z.w, z.h);

          ctx.strokeStyle = "#ffffff";
          ctx.shadowColor = "#00e5ff";
          ctx.shadowBlur = 18;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          const steps = 6;
          for (let i = 0; i <= steps; i += 1) {
            const px = z.x + (z.w * i) / steps;
            const py = z.y + z.h * 0.5 + Math.sin(time * 48 + i * 2.1) * (z.h * 0.38);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    },
  };

  function getActiveLevel() {
    return LEVEL_DATA[State.currentLevel] || LEVEL_DATA[1];
  }

  // --------------------------------------------------------------------------
  // 4b. Catoptric Reflector & Sunbeam System (Phase 6)
  // --------------------------------------------------------------------------
  const BeamSystem = {
    reflectors: [],
    activeIndex: -1,
    selectedIndex: -1,
    draggingIndex: -1,
    hoveredIndex: -1,
    relayCharged: false,
    beams: [], // [{ x1, y1, x2, y2, color }]

    receivers: [], // [{ x, y, r, charge, hit, charged, pulseAnim }]
    allCharged: false,

    loadLevel() {
      const level = getActiveLevel();
      this.reflectors = (level.reflectors || []).map((r) => ({
        x: r.x,
        y: r.y,
        angle: r.angle,
        radius: r.radius || 28,
      }));
      const recList = level.receivers && level.receivers.length > 0
        ? level.receivers
        : [level.relay];
      this.receivers = recList.map((r) => ({
        x: r.x,
        y: r.y,
        r: r.r || 22,
        charge: 0,
        hit: false,
        charged: false,
        pulseAnim: 0,
      }));
      this.activeIndex = -1;
      this.selectedIndex = -1;
      this.draggingIndex = -1;
      this.relayCharged = false;
      this.allCharged = false;
      this.beams = [];
    },

    initPointer() {
      const canvas = Renderer.canvas;
      if (!canvas) return;

      const getPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((e.clientX - rect.left) / rect.width) * CONFIG.WIDTH,
          y: ((e.clientY - rect.top) / rect.height) * CONFIG.HEIGHT,
        };
      };

      canvas.addEventListener("pointerdown", (e) => {
        if (State.mode !== "playing") return;
        const pos = getPos(e);
        let hit = -1;
        for (let i = 0; i < this.reflectors.length; i += 1) {
          const ref = this.reflectors[i];
          if (Math.hypot(pos.x - ref.x, pos.y - ref.y) <= ref.radius + 18) {
            hit = i;
            break;
          }
        }
        if (hit >= 0) {
          this.selectedIndex = hit;
          this.draggingIndex = hit;
          const ref = this.reflectors[hit];
          ref.angle = Math.atan2(pos.y - ref.y, pos.x - ref.x);
        } else {
          this.selectedIndex = -1;
        }
      });

      window.addEventListener("pointermove", (e) => {
        if (State.mode !== "playing") return;
        const pos = getPos(e);
        this.hoveredIndex = -1;
        for (let i = 0; i < this.reflectors.length; i += 1) {
          const ref = this.reflectors[i];
          if (Math.hypot(pos.x - ref.x, pos.y - ref.y) <= ref.radius + 18) {
            this.hoveredIndex = i;
            break;
          }
        }
        if (this.draggingIndex >= 0) {
          const ref = this.reflectors[this.draggingIndex];
          ref.angle = Math.atan2(pos.y - ref.y, pos.x - ref.x);
        }
      });

      window.addEventListener("pointerup", () => {
        this.draggingIndex = -1;
      });
    },

    rayCircleHit(ox, oy, dx, dy, cx, cy, r) {
      const fx = ox - cx;
      const fy = oy - cy;
      const b = 2 * (fx * dx + fy * dy);
      const c = fx * fx + fy * fy - r * r;
      let disc = b * b - 4 * c;
      if (disc < 0) return null;
      disc = Math.sqrt(disc);
      const t = (-b - disc) / 2;
      return t > 6 ? t : null;
    },

    // Reflect normalized incident vector (dx, dy) across surface normal (nx, ny)
    reflectVector(dx, dy, nx, ny) {
      const dot = dx * nx + dy * ny;
      return {
        dx: dx - 2 * dot * nx,
        dy: dy - 2 * dot * ny,
      };
    },

    update(dt) {
      const level = getActiveLevel();
      const px = Player.x + Player.w / 2;
      const py = Player.y + Player.h / 2;

      // Find nearest reflector within player interaction range
      this.activeIndex = -1;
      let bestDist = 78;
      for (let i = 0; i < this.reflectors.length; i += 1) {
        const ref = this.reflectors[i];
        const d = Math.hypot(px - ref.x, py - ref.y);
        if (d < bestDist) {
          bestDist = d;
          this.activeIndex = i;
        }
      }

      // Toggle reflector selection with E when player approaches
      if (Input.wasPressed("KeyE")) {
        if (this.selectedIndex >= 0 && this.selectedIndex === this.activeIndex) {
          this.selectedIndex = -1;
        } else if (this.activeIndex >= 0) {
          this.selectedIndex = this.activeIndex;
        } else {
          this.selectedIndex = -1;
        }
      }

      // Rotate selected reflector with Arrow keys (no conflict with A/D movement)
      const rotTarget = this.selectedIndex >= 0 ? this.selectedIndex : this.activeIndex;
      if (rotTarget >= 0) {
        const ref = this.reflectors[rotTarget];
        const rotSpeed = 1.9;
        if (this.selectedIndex >= 0) {
          if (Input.isDown("ArrowLeft")) {
            ref.angle -= rotSpeed * dt;
            AudioEngine.rotateTick(State.time);
          }
          if (Input.isDown("ArrowRight")) {
            ref.angle += rotSpeed * dt;
            AudioEngine.rotateTick(State.time);
          }
        }
        if (Input.isDown("KeyQ")) {
          ref.angle -= rotSpeed * dt;
          AudioEngine.rotateTick(State.time);
        }
      }

      // Trace sunbeam from fixed skylight source using vector reflection math
      this.beams = [];
      this.relayCharged = false;
      for (const rec of this.receivers) {
        rec.hit = false;
      }

      if (!level.sunSource || this.reflectors.length === 0) return;

      const src = level.sunSource;
      const firstRef = this.reflectors[0];

      // Normalized incoming sunlight direction vector
      const inLen = Math.hypot(firstRef.x - src.x, firstRef.y - src.y) || 1;
      let dirX = (firstRef.x - src.x) / inLen;
      let dirY = (firstRef.y - src.y) / inLen;

      // Incoming sunlight ray hits the first reflector
      this.beams.push({
        x1: src.x,
        y1: src.y,
        x2: firstRef.x,
        y2: firstRef.y,
        color: "#ffe082",
      });

      let curX = firstRef.x;
      let curY = firstRef.y;
      let curRef = firstRef;
      const visited = new Set([0]);
      const relay = level.relay;
      const relayR = relay.r || 22;

      for (let bounce = 0; bounce < 4; bounce += 1) {
        // Compute reflected ray direction: r = d - 2(d · n)n
        const nx = Math.cos(curRef.angle);
        const ny = Math.sin(curRef.angle);
        const reflected = this.reflectVector(dirX, dirY, nx, ny);
        dirX = reflected.dx;
        dirY = reflected.dy;

        let bestT = 1200;
        let hitType = "wall";
        let hitIndex = -1;

        // Check all solar receiver intersections
        for (let i = 0; i < this.receivers.length; i += 1) {
          const rec = this.receivers[i];
          const tRelay = this.rayCircleHit(curX, curY, dirX, dirY, rec.x, rec.y, rec.r + 8);
          if (tRelay !== null && tRelay < bestT) {
            bestT = tRelay;
            hitType = "relay";
            hitIndex = i;
          }
        }

        // Check other reflectors
        for (let i = 0; i < this.reflectors.length; i += 1) {
          if (visited.has(i)) continue;
          const r = this.reflectors[i];
          const tRef = this.rayCircleHit(curX, curY, dirX, dirY, r.x, r.y, r.radius);
          if (tRef !== null && tRef < bestT) {
            bestT = tRef;
            hitType = "reflector";
            hitIndex = i;
          }
        }

        const endX = curX + dirX * bestT;
        const endY = curY + dirY * bestT;

        this.beams.push({
          x1: curX,
          y1: curY,
          x2: endX,
          y2: endY,
          color: hitType === "relay" ? "#00ffaa" : "#00e5ff",
        });

        if (hitType === "relay") {
          this.relayCharged = true;
          if (this.receivers[hitIndex]) this.receivers[hitIndex].hit = true;
          break;
        }
        if (hitType === "reflector" && hitIndex >= 0) {
          visited.add(hitIndex);
          curRef = this.reflectors[hitIndex];
          curX = curRef.x;
          curY = curRef.y;
        } else {
          break;
        }
      }

      // Update solar receiver charging & activation animation
      const chargeRate = 0.55; // ~1.8s to fully charge
      const decayRate = 0.25;
      let chargedCount = 0;
      for (const rec of this.receivers) {
        if (rec.hit && !rec.charged) {
          rec.charge = Math.min(1, rec.charge + chargeRate * dt);
          if (rec.charge >= 1) {
            rec.charged = true;
            rec.pulseAnim = 1; // Trigger activation shockwave
            AudioEngine.receiverCharged();
          }
        } else if (!rec.hit && !rec.charged) {
          rec.charge = Math.max(0, rec.charge - decayRate * dt);
        }
        if (rec.pulseAnim > 0) {
          rec.pulseAnim = Math.max(0, rec.pulseAnim - dt * 1.4);
        }
        if (rec.charged) chargedCount += 1;
      }
      this.allCharged = this.receivers.length > 0 && chargedCount === this.receivers.length;
    },

    draw(ctx, time) {
      const level = getActiveLevel();
      const pulse = 0.5 + 0.5 * Math.sin(time * 5);

      // Draw fixed sunlight source aperture
      if (level.sunSource) {
        const s = level.sunSource;
        ctx.save();
        ctx.fillStyle = "#ffe082";
        ctx.shadowColor = "#ffe082";
        ctx.shadowBlur = 24;
        ctx.beginPath();
        ctx.arc(s.x, s.y + 4, 16 + pulse * 3, 0, Math.PI);
        ctx.fill();
        ctx.restore();
      }

      // Draw light beams
      ctx.save();
      ctx.lineCap = "round";
      for (const beam of this.beams) {
        // Outer glow
        ctx.strokeStyle = beam.color;
        ctx.shadowColor = beam.color;
        ctx.shadowBlur = 22;
        ctx.lineWidth = 7 + pulse * 2;
        ctx.globalAlpha = 0.38;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();

        // Bright core
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
      }
      ctx.restore();

      // Draw parabolic reflector assemblies
      for (let i = 0; i < this.reflectors.length; i += 1) {
        const ref = this.reflectors[i];
        const isHighlighted = i === this.activeIndex || i === this.hoveredIndex || i === this.draggingIndex;

        ctx.save();
        ctx.translate(ref.x, ref.y);

        // Pedestal base
        ctx.fillStyle = "#10203d";
        ctx.fillRect(-6, 4, 12, 24);
        ctx.fillRect(-16, 22, 32, 6);

        // Rotatable parabolic dish
        ctx.rotate(ref.angle);
        ctx.strokeStyle = isHighlighted ? "#ffffff" : CONFIG.COLORS.cyan;
        ctx.shadowColor = CONFIG.COLORS.cyan;
        ctx.shadowBlur = isHighlighted ? 20 : 12;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 22, Math.PI * 0.62, Math.PI * 1.38);
        ctx.stroke();

        // Forward aiming emitter node
        ctx.fillStyle = "#ffe082";
        ctx.shadowColor = "#ffe082";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(6, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();

        // Helpful interaction label when near/hovering/selected
        const isSelected = i === this.selectedIndex;
        if (isSelected || isHighlighted) {
          ctx.save();
          ctx.font = "600 11px 'Segoe UI', system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = isSelected ? "#00ffaa" : "#eafaff";
          ctx.shadowColor = "#000000";
          ctx.shadowBlur = 6;
          ctx.fillText(
            isSelected ? "[←/→ or DRAG] ROTATE • [E] RELEASE" : "[E] or CLICK TO SELECT",
            ref.x,
            ref.y - 34
          );
          ctx.restore();
        }
      }
    },
  };

  const Player = {
    x: 80,
    y: 472,
    w: CONFIG.PHYSICS.PLAYER_WIDTH,
    h: CONFIG.PHYSICS.PLAYER_HEIGHT,
    vx: 0,
    vy: 0,
    facing: 1,
    onGround: false,
    animState: "idle", // 'idle' | 'walk' | 'jump'
    animTime: 0,

    reset() {
      const level = getActiveLevel();
      this.x = level.spawn.x;
      this.y = level.spawn.y;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1;
      this.onGround = true;
      this.animState = "idle";
      this.animTime = 0;
    },

    update(dt, platforms) {
      const { GRAVITY, MOVE_SPEED, JUMP_VELOCITY } = CONFIG.PHYSICS;

      // Horizontal input (A/D always move; ArrowLeft/Right move when no reflector is selected)
      let moveDir = 0;
      const arrowsLocked = BeamSystem.selectedIndex >= 0;
      if (Input.isDown("KeyA") || (!arrowsLocked && Input.isDown("ArrowLeft"))) moveDir -= 1;
      if (Input.isDown("KeyD") || (!arrowsLocked && Input.isDown("ArrowRight"))) moveDir += 1;

      this.vx = moveDir * MOVE_SPEED;
      if (moveDir !== 0) {
        this.facing = moveDir;
      }

      // Jump input (Space)
      if (Input.isDown("Space") && this.onGround) {
        this.vy = JUMP_VELOCITY;
        this.onGround = false;
        AudioEngine.jump();
      }

      // Apply gravity
      this.vy += GRAVITY * dt;

      // Move horizontally & resolve X collisions
      this.x += this.vx * dt;
      for (const p of platforms) {
        if (this.intersects(p)) {
          if (this.vx > 0) this.x = p.x - this.w;
          else if (this.vx < 0) this.x = p.x + p.w;
        }
      }

      // Keep inside horizontal game boundaries
      if (this.x < 0) this.x = 0;
      if (this.x + this.w > CONFIG.WIDTH) this.x = CONFIG.WIDTH - this.w;

      // Move vertically & resolve Y collisions
      this.y += this.vy * dt;
      this.onGround = false;
      for (const p of platforms) {
        if (this.intersects(p)) {
          if (this.vy > 0) {
            this.y = p.y - this.h;
            this.vy = 0;
            this.onGround = true;
          } else if (this.vy < 0) {
            this.y = p.y + p.h;
            this.vy = 0;
          }
        }
      }

      // Keep inside vertical game boundaries
      if (this.y < 0) {
        this.y = 0;
        if (this.vy < 0) this.vy = 0;
      }
      // Respawn if player falls into a trench gap
      if (this.y > CONFIG.HEIGHT) {
        this.reset();
        return;
      }

      // Update animation state
      this.animTime += dt;
      if (!this.onGround) {
        this.animState = "jump";
      } else if (Math.abs(this.vx) > 5) {
        this.animState = "walk";
      } else {
        this.animState = "idle";
      }
    },

    intersects(rect) {
      return (
        this.x < rect.x + rect.w &&
        this.x + this.w > rect.x &&
        this.y < rect.y + rect.h &&
        this.y + this.h > rect.y
      );
    },

    draw(ctx) {
      const cx = this.x + this.w / 2;
      const idleBob = this.animState === "idle" ? Math.sin(this.animTime * 4) * 1.5 : 0;
      const walkSwing = this.animState === "walk" ? Math.sin(this.animTime * 14) * 6 : 0;
      const jumpTuck = this.animState === "jump" ? -3 : 0;

      ctx.save();
      ctx.translate(cx, this.y + idleBob);
      ctx.scale(this.facing, 1);

      // Soft cyan rim glow so player stands out from background
      ctx.shadowColor = CONFIG.COLORS.cyan;
      ctx.shadowBlur = 16;

      // Jump thruster exhaust flame
      if (this.animState === "jump") {
        ctx.fillStyle = "#ffe082";
        ctx.beginPath();
        ctx.moveTo(-7, 42);
        ctx.lineTo(0, 56 + Math.sin(this.animTime * 40) * 4);
        ctx.lineTo(7, 42);
        ctx.closePath();
        ctx.fill();
      }

      // Legs
      ctx.shadowBlur = 6;
      ctx.fillStyle = "#0e2244";
      ctx.fillRect(-10 - walkSwing * 0.5, 34 + jumpTuck, 8, 14);
      ctx.fillRect(2 + walkSwing * 0.5, 34 - jumpTuck * 0.5, 8, 14);

      // Glowing boots
      ctx.fillStyle = CONFIG.COLORS.cyan;
      ctx.fillRect(-10 - walkSwing * 0.5, 44 + jumpTuck, 8, 4);
      ctx.fillRect(2 + walkSwing * 0.5, 44 - jumpTuck * 0.5, 8, 4);

      // Torso armor (high-contrast bright cyan/white shell)
      ctx.shadowBlur = 14;
      ctx.fillStyle = "#d9fbff";
      ctx.fillRect(-11, 16, 22, 20);
      ctx.fillStyle = "#162d57";
      ctx.fillRect(-8, 19, 16, 14);

      // Chest plasma core
      ctx.fillStyle = "#00e5ff";
      ctx.beginPath();
      ctx.arc(0, 26, 4, 0, Math.PI * 2);
      ctx.fill();

      // Arms
      ctx.shadowBlur = 4;
      ctx.fillStyle = "#00e5ff";
      ctx.fillRect(-14, 18 + walkSwing * 0.4, 4, 14);
      ctx.fillRect(10, 18 - walkSwing * 0.4, 4, 14);

      // Helmet
      ctx.shadowBlur = 14;
      ctx.fillStyle = "#eefaff";
      ctx.beginPath();
      ctx.roundRect(-10, 0, 20, 16, 5);
      ctx.fill();

      // Visor facing forward
      ctx.shadowBlur = 8;
      ctx.fillStyle = "#081226";
      ctx.fillRect(-2, 4, 11, 7);
      ctx.fillStyle = "#00e5ff";
      ctx.fillRect(1, 6, 7, 3);

      ctx.restore();
    },
  };

  // --------------------------------------------------------------------------
  // 5. Environment & Effects Data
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

    drawEnvironment(level, time) {
      const { ctx } = this;
      const { COLORS } = CONFIG;
      const blink = 0.45 + 0.55 * Math.abs(Math.sin(time * 4));

      // Industrial electrical pipes behind platforms
      ctx.save();
      for (const pipe of level.pipes) {
        ctx.strokeStyle = "#162642";
        ctx.lineWidth = pipe.r * 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(pipe.x1, pipe.y1);
        ctx.lineTo(pipe.x2, pipe.y2);
        ctx.stroke();

        // Metallic sheen highlight
        ctx.strokeStyle = "rgba(110, 180, 255, 0.25)";
        ctx.lineWidth = Math.max(2, pipe.r * 0.45);
        ctx.beginPath();
        ctx.moveTo(pipe.x1, pipe.y1 - 2);
        ctx.lineTo(pipe.x2, pipe.y2 - 2);
        ctx.stroke();
      }
      ctx.restore();

      // Platforms & walls with metallic plating
      for (const p of level.platforms) {
        ctx.save();
        const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
        if (p.type === "wall") {
          grad.addColorStop(0, "#10203d");
          grad.addColorStop(1, "#070e1f");
        } else {
          grad.addColorStop(0, "#152a4f");
          grad.addColorStop(1, "#091224");
        }

        ctx.fillStyle = grad;
        ctx.fillRect(p.x, p.y, p.w, p.h);

        // Cyan glowing border edge
        ctx.strokeStyle = p.type === "wall" ? "rgba(41, 121, 255, 0.65)" : COLORS.cyan;
        ctx.lineWidth = 2;
        ctx.shadowColor = p.type === "wall" ? COLORS.blue : COLORS.cyan;
        ctx.shadowBlur = p.type === "elevated" ? 10 : 6;
        ctx.strokeRect(p.x, p.y, p.w, p.h);

        // Metallic surface seams / rivets
        ctx.shadowBlur = 0;
        if (p.type === "elevated" || p.type === "ground") {
          ctx.fillStyle = "rgba(0, 229, 255, 0.22)";
          ctx.fillRect(p.x + 2, p.y + 2, p.w - 4, 3);

          ctx.strokeStyle = "rgba(180, 220, 255, 0.12)";
          ctx.lineWidth = 1;
          for (let sx = p.x + 40; sx < p.x + p.w - 10; sx += 40) {
            ctx.beginPath();
            ctx.moveTo(sx, p.y + 3);
            ctx.lineTo(sx, p.y + Math.min(p.h, 24));
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Glowing energy conduit strips embedded in ground/platforms
      ctx.save();
      for (const strip of level.conduitStrips) {
        ctx.fillStyle = strip.color;
        ctx.shadowColor = strip.color;
        ctx.shadowBlur = 12;
        ctx.globalAlpha = 0.65 + 0.25 * Math.sin(time * 3);
        ctx.fillRect(strip.x, strip.y, strip.w, strip.h);
      }
      ctx.restore();

      // Pulsing amber/red warning lights near gaps and walls
      ctx.save();
      for (const light of level.warningLights) {
        ctx.fillStyle = `rgba(255, 167, 38, ${blink})`;
        ctx.shadowColor = "#ff9100";
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(light.x, light.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },

    drawPlayingPlaceholder(time) {
      const { ctx } = this;
      const { COLORS } = CONFIG;
      const level = getActiveLevel();
      const pulse = 0.5 + 0.5 * Math.sin(time * 3);

      this.drawEnvironment(level, time);

      // Draw sunbeams & parabolic reflectors
      BeamSystem.draw(ctx, time);

      // Solar receivers with charging progress gauge & activation animation
      ctx.save();
      for (const rec of BeamSystem.receivers) {
        const isDone = rec.charged;
        const baseColor = isDone ? "#00ffaa" : rec.hit ? "#00e5ff" : COLORS.purple;

        // Activation shockwave animation
        if (rec.pulseAnim > 0) {
          ctx.strokeStyle = `rgba(0, 255, 170, ${rec.pulseAnim})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(rec.x, rec.y, rec.r + (1 - rec.pulseAnim) * 52, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Core receiver sphere
        ctx.fillStyle = baseColor;
        ctx.shadowColor = baseColor;
        ctx.shadowBlur = isDone ? 34 : 22;
        ctx.beginPath();
        ctx.arc(rec.x, rec.y, 16 + pulse * 3, 0, Math.PI * 2);
        ctx.fill();

        // Orbiting glowing particles around active/charged receivers
        if (rec.hit || isDone) {
          const count = isDone ? 6 : 3;
          ctx.fillStyle = isDone ? "#00ffaa" : "#00e5ff";
          for (let p = 0; p < count; p += 1) {
            const ang = time * 3.2 + (p * Math.PI * 2) / count;
            const px = rec.x + Math.cos(ang) * 32;
            const py = rec.y + Math.sin(ang) * 32;
            ctx.beginPath();
            ctx.arc(px, py, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Charging progress ring
        if (rec.charge > 0) {
          ctx.shadowBlur = 10;
          ctx.strokeStyle = isDone ? "#ffffff" : "#00e5ff";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(
            rec.x,
            rec.y,
            26,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * rec.charge
          );
          ctx.stroke();
        }

        // Status label
        ctx.shadowBlur = 8;
        ctx.font = "700 12px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        if (isDone) {
          ctx.fillStyle = "#00ffaa";
          ctx.fillText("CHARGED • OBJECTIVE COMPLETE", rec.x, rec.y - 38);
        } else if (rec.charge > 0) {
          ctx.fillStyle = "#00e5ff";
          ctx.fillText(`CHARGING ${Math.round(rec.charge * 100)}%`, rec.x, rec.y - 38);
        }
      }

      // Draw electrical voltage surge zones (Level 2+)
      VoltageSurges.draw(ctx, time);

      // Draw custom futuristic player character
      Player.draw(ctx);

      // Draw trailing shadow hazard (Level 2+)
      ShadowHazard.draw(ctx, time);

      // Pause overlay
      if (State.paused) {
        ctx.save();
        ctx.fillStyle = "rgba(4, 8, 20, 0.65)";
        ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
        ctx.textAlign = "center";
        ctx.fillStyle = "#00e5ff";
        ctx.shadowColor = "#00e5ff";
        ctx.shadowBlur = 18;
        ctx.font = "800 32px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("PAUSED", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 8);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#eaf4ff";
        ctx.font = "500 14px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("Click Pause / Resume to continue", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 24);
        ctx.restore();
      }

      // Brief hit flash VFX
      if (hitFlash > 0) {
        ctx.save();
        ctx.fillStyle = `rgba(255, 64, 129, ${hitFlash * 0.45})`;
        ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
        ctx.restore();
      }

      // Lose state banner
      if (State.lost) {
        ctx.save();
        ctx.fillStyle = "rgba(8, 4, 18, 0.72)";
        ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
        ctx.textAlign = "center";
        ctx.fillStyle = "#e0aaff";
        ctx.shadowColor = "#9d4edd";
        ctx.shadowBlur = 18;
        ctx.font = "800 32px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(State.loseReason || "CAUGHT BY SHADOW", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 14);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#eaf4ff";
        ctx.font = "500 16px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("Press [R] to Retry", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 24);
        ctx.restore();
      }

      // Level 2 countdown timer & receiver progress HUD
      if (State.timeLeft !== null) {
        ctx.save();
        ctx.textAlign = "center";
        ctx.font = "700 15px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = State.timeLeft < 15 ? "#ff5252" : "#00e5ff";
        ctx.shadowColor = "#000000";
        ctx.shadowBlur = 8;
        const done = BeamSystem.receivers.filter((r) => r.charged).length;
        ctx.fillText(
          `TIME: ${Math.ceil(State.timeLeft)}s   •   RECEIVERS: ${done} / ${BeamSystem.receivers.length}`,
          CONFIG.WIDTH / 2,
          36
        );
        ctx.restore();
      }

      // Level 2 complete banner
      if (BeamSystem.allCharged && State.currentLevel === 2) {
        ctx.save();
        ctx.textAlign = "center";
        ctx.fillStyle = "#00ffaa";
        ctx.shadowColor = "#000000";
        ctx.shadowBlur = 10;
        ctx.font = "800 24px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("LEVEL 2 COMPLETE!", CONFIG.WIDTH / 2, 110);
        ctx.fillStyle = "#eaf4ff";
        ctx.font = "500 14px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("Press [ENTER] to Return to Menu", CONFIG.WIDTH / 2, 136);
        ctx.restore();
      }

      // Interactive tutorial guidance (Level 1)
      Tutorial.draw(ctx, time);

      ctx.restore();
    },

    drawStoryIllustration(time) {
      const { ctx } = this;
      const { WIDTH, HEIGHT, COLORS } = CONFIG;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6);
      const flicker = 0.6 + 0.4 * Math.sin(time * 18);

      ctx.save();

      // Substation floor deck
      ctx.fillStyle = "#081226";
      ctx.fillRect(0, 320, WIDTH, 48);
      ctx.strokeStyle = "rgba(0, 229, 255, 0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 320);
      ctx.lineTo(WIDTH, 320);
      ctx.stroke();

      // Incoming sunbeam from upper-left skylight
      const beamGrad = ctx.createLinearGradient(120, 0, 490, 260);
      beamGrad.addColorStop(0, "rgba(255, 238, 160, 0.35)");
      beamGrad.addColorStop(1, "rgba(0, 229, 255, 0.12)");
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(90, 0);
      ctx.lineTo(155, 0);
      ctx.lineTo(505, 255);
      ctx.lineTo(475, 265);
      ctx.closePath();
      ctx.fill();

      // Bright core beam to parabolic reflector
      ctx.strokeStyle = "rgba(255, 244, 184, 0.9)";
      ctx.shadowColor = "#ffe082";
      ctx.shadowBlur = 18;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(122, 0);
      ctx.lineTo(490, 258);
      ctx.stroke();

      // Redirected cyan plasma beam from reflector to solar receiver
      ctx.strokeStyle = COLORS.cyan;
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 22;
      ctx.lineWidth = 4 + pulse * 1.5;
      ctx.beginPath();
      ctx.moveTo(490, 258);
      ctx.lineTo(800, 175);
      ctx.stroke();

      // Parabolic reflector dish assembly (center)
      ctx.shadowBlur = 14;
      ctx.strokeStyle = COLORS.cyan;
      ctx.fillStyle = "#112244";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(490, 258, 36, Math.PI * 0.65, Math.PI * 1.45);
      ctx.stroke();

      // Reflector pedestal
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#0e1a36";
      ctx.fillRect(482, 265, 16, 55);
      ctx.fillRect(462, 310, 56, 10);

      // Solar receiver tower (right)
      ctx.fillStyle = "#0d1a35";
      ctx.fillRect(780, 195, 40, 125);
      ctx.strokeStyle = "rgba(0, 229, 255, 0.5)";
      ctx.lineWidth = 2;
      ctx.strokeRect(780, 195, 40, 125);

      ctx.fillStyle = COLORS.cyan;
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(800, 175, 20 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();

      // Player silhouette (left-center)
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 16;
      ctx.fillStyle = "#1fe4ff";
      ctx.fillRect(300, 266, 26, 54);
      ctx.fillStyle = "#071022";
      ctx.fillRect(305, 274, 16, 10);

      // Trailing shadow entity mimicking player
      ctx.shadowColor = COLORS.purple;
      ctx.shadowBlur = 20;
      ctx.fillStyle = `rgba(157, 78, 221, ${0.42 + pulse * 0.2})`;
      ctx.fillRect(236, 266, 26, 54);
      ctx.fillStyle = `rgba(90, 24, 154, ${0.55})`;
      ctx.fillRect(194, 270, 22, 50);

      // Voltage surge arcs on the far left pylon
      ctx.strokeStyle = `rgba(41, 121, 255, ${flicker})`;
      ctx.shadowColor = COLORS.blue;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(145, 230);
      ctx.lineTo(132 + Math.sin(time * 24) * 6, 258);
      ctx.lineTo(154, 282);
      ctx.lineTo(138, 315);
      ctx.stroke();

      // Top horizon fog separating illustration from HUD area
      const topFade = ctx.createLinearGradient(0, 0, 0, 70);
      topFade.addColorStop(0, "rgba(5, 8, 20, 0.75)");
      topFade.addColorStop(1, "rgba(5, 8, 20, 0)");
      ctx.shadowBlur = 0;
      ctx.fillStyle = topFade;
      ctx.fillRect(0, 0, WIDTH, 70);

      // Slight bottom vignette behind story card
      const botFade = ctx.createLinearGradient(0, 320, 0, HEIGHT);
      botFade.addColorStop(0, "rgba(5, 8, 20, 0.35)");
      botFade.addColorStop(1, "rgba(5, 8, 20, 0.92)");
      ctx.fillStyle = botFade;
      ctx.fillRect(0, 320, WIDTH, HEIGHT - 320);

      ctx.restore();
    },

    render(state) {
      this.drawSubstationBackground(state.time);
      this.drawConduits(state.time);
      this.drawParticles();

      if (state.mode === "story") {
        this.drawStoryIllustration(state.time);
      } else if (state.mode === "playing") {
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
        story: document.getElementById("story-screen"),
        instructions: document.getElementById("instructions-screen"),
        levelSelect: document.getElementById("level-select-screen"),
        complete: document.getElementById("complete-screen"),
        lose: document.getElementById("lose-screen"),
        playing: document.getElementById("hud-screen"),
      };
      this.hudLevelLabel = document.getElementById("hud-level-label");

      document.getElementById("btn-start").addEventListener("click", () => {
        Game.setMode("story");
      });

      document.getElementById("btn-story-continue").addEventListener("click", () => {
        Game.startGame(1);
      });

      document.getElementById("btn-instructions").addEventListener("click", () => {
        Game.setMode("instructions");
      });

      document.getElementById("btn-levels").addEventListener("click", () => {
        this.updateLevelCards();
        Game.setMode("levelSelect");
      });

      document.getElementById("btn-back-instructions").addEventListener("click", () => {
        Game.setMode("menu");
      });

      document.getElementById("btn-back-levels").addEventListener("click", () => {
        Game.setMode("menu");
      });

      document.getElementById("btn-hud-sound").addEventListener("click", () => {
        const on = AudioEngine.toggle();
        document.getElementById("btn-hud-sound").textContent = on ? "Sound: On" : "Sound: Off";
      });

      document.getElementById("btn-hud-pause").addEventListener("click", () => {
        State.paused = !State.paused;
        document.getElementById("btn-hud-pause").textContent = State.paused ? "Resume" : "Pause";
      });

      document.getElementById("btn-hud-menu").addEventListener("click", () => {
        State.paused = false;
        document.getElementById("btn-hud-pause").textContent = "Pause";
        Game.setMode("menu");
      });

      document.getElementById("btn-complete-replay").addEventListener("click", () => {
        Game.startGame(State.currentLevel);
      });

      document.getElementById("btn-lose-retry").addEventListener("click", () => {
        Game.startGame(State.currentLevel);
      });

      document.getElementById("btn-lose-menu").addEventListener("click", () => {
        Game.setMode("menu");
      });

      document.getElementById("btn-complete-next").addEventListener("click", () => {
        if (State.currentLevel < 2) {
          Game.startGame(State.currentLevel + 1);
        } else {
          this.updateLevelCards();
          Game.setMode("levelSelect");
        }
      });

      document.querySelectorAll(".level-card").forEach((card) => {
        card.addEventListener("click", () => {
          const levelNum = Number(card.dataset.level) || 1;
          if (!Progress.isUnlocked(levelNum)) return;
          Game.startGame(levelNum);
        });
      });

      this.updateLevelCards();
      this.sync(State.mode);
    },

    updateLevelCards() {
      document.querySelectorAll(".level-card").forEach((card) => {
        const levelNum = Number(card.dataset.level) || 1;
        const unlocked = Progress.isUnlocked(levelNum);
        const completed = Progress.isCompleted(levelNum);
        const tagEl = card.querySelector(".level-tag");

        card.classList.toggle("locked", !unlocked);
        card.classList.toggle("completed", completed);
        card.disabled = !unlocked;

        if (tagEl) {
          if (!unlocked) tagEl.textContent = "LOCKED";
          else if (completed) tagEl.textContent = "COMPLETED";
          else tagEl.textContent = "UNLOCKED";
        }
      });
    },

    updateHUD() {
      if (State.mode !== "playing") return;
      const level = getActiveLevel();
      const objEl = document.getElementById("hud-objective");
      const recEl = document.getElementById("hud-receivers");
      const timerEl = document.getElementById("hud-timer");
      const shadowEl = document.getElementById("hud-shadow");
      const surgeEl = document.getElementById("hud-surge");

      if (objEl) {
        objEl.textContent = level.tutorial
          ? "Charge 1 solar receiver"
          : "Charge both receivers & evade hazards";
      }
      if (recEl) {
        const done = BeamSystem.receivers.filter((r) => r.charged).length;
        recEl.textContent = `RECEIVERS: ${done}/${BeamSystem.receivers.length}`;
      }
      if (timerEl) {
        if (State.timeLeft !== null) {
          timerEl.style.display = "inline-block";
          timerEl.textContent = `TIME: ${Math.ceil(State.timeLeft)}s`;
          timerEl.className = State.timeLeft < 15 ? "hud-pill hud-status danger" : "hud-pill";
        } else {
          timerEl.style.display = "none";
        }
      }
      if (shadowEl) {
        if (level.tutorial) {
          shadowEl.textContent = "SHADOW: OFF";
          shadowEl.className = "hud-pill hud-status";
        } else {
          shadowEl.textContent = ShadowHazard.active ? "SHADOW: TRACKING" : "SHADOW: ARMED";
          shadowEl.className = ShadowHazard.active
            ? "hud-pill hud-status purple"
            : "hud-pill hud-status warn";
        }
      }
      if (surgeEl) {
        if (level.tutorial) {
          surgeEl.textContent = "SURGE: OFF";
          surgeEl.className = "hud-pill hud-status";
        } else {
          const anyActive = VoltageSurges.zones.some((z) => z.phase === "active");
          const anyWarn = VoltageSurges.zones.some((z) => z.phase === "warning");
          if (anyActive) {
            surgeEl.textContent = "SURGE: ACTIVE";
            surgeEl.className = "hud-pill hud-status danger";
          } else if (anyWarn) {
            surgeEl.textContent = "SURGE: WARNING";
            surgeEl.className = "hud-pill hud-status warn";
          } else {
            surgeEl.textContent = "SURGE: SAFE";
            surgeEl.className = "hud-pill hud-status";
          }
        }
      }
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
      Progress.load();
      Renderer.init("game-canvas");
      Input.init();
      BeamSystem.initPointer();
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
      State.paused = false;
      State.lost = false;
      State.loseReason = "";
      hitFlash = 0;
      AudioEngine.startAmbient();
      State.timeLeft = getActiveLevel().timeLimit || null;
      const pauseBtn = document.getElementById("btn-hud-pause");
      if (pauseBtn) pauseBtn.textContent = "Pause";
      Player.reset();
      BeamSystem.loadLevel();
      Tutorial.reset();
      ShadowHazard.reset();
      VoltageSurges.loadLevel();
      this.setMode("playing");
    },

    update(dt) {
      if (State.paused) return;
      State.time += dt;
      if (hitFlash > 0) hitFlash = Math.max(0, hitFlash - dt * 2.5);

      if (State.mode === "playing") {
        if (Input.isDown("KeyR")) {
          State.lost = false;
          State.loseReason = "";
          State.timeLeft = getActiveLevel().timeLimit || null;
          Player.reset();
          BeamSystem.loadLevel();
          Tutorial.reset();
          ShadowHazard.reset();
          VoltageSurges.loadLevel();
          return;
        }
        if (State.lost) {
          const loseTitle = document.getElementById("lose-title");
          if (loseTitle) loseTitle.textContent = State.loseReason || "SYSTEM FAILURE";
          this.setMode("lose");
          return;
        }

        if (State.timeLeft !== null && !BeamSystem.allCharged) {
          State.timeLeft = Math.max(0, State.timeLeft - dt);
          if (State.timeLeft === 0) {
            State.lost = true;
            State.loseReason = "TIME EXPIRED";
            AudioEngine.fail();
            const loseTitle = document.getElementById("lose-title");
            if (loseTitle) loseTitle.textContent = State.loseReason;
            this.setMode("lose");
            return;
          }
        }

        Player.update(dt, getActiveLevel().platforms);
        BeamSystem.update(dt);
        Tutorial.update(dt);
        ShadowHazard.update(State.time);
        VoltageSurges.update(dt);
        UI.updateHUD();
        if (BeamSystem.allCharged) {
          Progress.completeLevel(State.currentLevel);
          UI.updateLevelCards();
          const titleEl = document.getElementById("complete-title");
          const nextBtn = document.getElementById("btn-complete-next");
          if (titleEl) titleEl.textContent = `SECTOR 0${State.currentLevel} COMPLETE`;
          if (nextBtn) {
            nextBtn.textContent = State.currentLevel < 2 ? "Continue" : "Level Select";
          }
          this.setMode("complete");
        }
      }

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
      Input.endFrame();

      requestAnimationFrame((ts) => this.loop(ts));
    },
  };

  window.addEventListener("DOMContentLoaded", () => {
    Game.init();
  });
})();
