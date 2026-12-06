/**
 * Album Artwork Color Palette Extractor + Seamless Apple Music Stage Engine
 * - Writes dynamic --accent-r/g/b ONLY onto #immersive-stage (keeps main UI Midnight Slate)
 * - Radial-feathers every cropped artwork blob (destination-in) to eliminate straight cut edges
 * - Matches canvas aspect ratio to viewport & drives smooth non-repeating multi-sine orbits
 */
(function (global) {
  const DEFAULT_PALETTE = {
    base: [12, 10, 18],
    colors: [
      [195, 52, 84],
      [88, 62, 188],
      [30, 122, 182],
      [134, 38, 118]
    ],
    accent: [250, 45, 72]
  };

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;

    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r:
          h = (g - b) / d + (g < b ? 6 : 0);
          break;
        case g:
          h = (b - r) / d + 2;
          break;
        case b:
          h = (r - g) / d + 4;
          break;
      }
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      Math.round(hue2rgb(p, q, h) * 255),
      Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
    ];
  }

  function colorDistance(a, b) {
    const dr = a[0] - b[0];
    const dg = a[1] - b[1];
    const db = a[2] - b[2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function tuneForStage(rgb, minLight = 0.22, maxLight = 0.52, minSat = 0.38) {
    let [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    if (s < 0.08) {
      h = 0.64;
      s = 0.24;
    } else {
      s = Math.max(minSat, Math.min(0.92, s * 1.18));
    }
    l = Math.max(minLight, Math.min(maxLight, l));
    return hslToRgb(h, s, l);
  }

  function tuneForAccent(rgb) {
    let [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    if (s < 0.14) {
      return [250, 45, 72];
    }
    s = Math.max(0.62, Math.min(0.95, s * 1.25));
    l = Math.max(0.48, Math.min(0.62, l));
    return hslToRgb(h, s, l);
  }

  /**
   * Builds a pre-blurred texture once per track change.
   * When softMask=true, applies a smooth destination-in radial gradient mask so the
   * texture becomes an edgeless color cloud with zero square border seams.
   */
  function buildBlurredTexture(img, size, blurPx, cropRect, filterExtra = "", softMask = true) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const pad = Math.round(size * 0.14);

    const drawSource = () => {
      const sw = img.naturalWidth || img.width;
      const sh = img.naturalHeight || img.height;
      if (cropRect) {
        ctx.drawImage(
          img,
          cropRect.x * sw,
          cropRect.y * sh,
          cropRect.w * sw,
          cropRect.h * sh,
          -pad,
          -pad,
          size + pad * 2,
          size + pad * 2
        );
      } else {
        ctx.drawImage(img, -pad, -pad, size + pad * 2, size + pad * 2);
      }
    };

    if ("filter" in ctx) {
      ctx.filter = `blur(${blurPx}px) saturate(1.54) brightness(0.98) contrast(1.12) ${filterExtra}`.trim();
      drawSource();
      ctx.filter = "none";
    } else {
      const tiny = document.createElement("canvas");
      tiny.width = Math.max(16, Math.round(size / 5));
      tiny.height = Math.max(16, Math.round(size / 5));
      const tCtx = tiny.getContext("2d");
      tCtx.drawImage(img, 0, 0, tiny.width, tiny.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tiny, 0, 0, size, size);
    }

    if (softMask) {
      ctx.globalCompositeOperation = "destination-in";
      const half = size * 0.5;
      const grad = ctx.createRadialGradient(half, half, 0, half, half, size * 0.48);
      grad.addColorStop(0.0, "rgba(0, 0, 0, 1)");
      grad.addColorStop(0.35, "rgba(0, 0, 0, 0.88)");
      grad.addColorStop(0.65, "rgba(0, 0, 0, 0.42)");
      grad.addColorStop(0.86, "rgba(0, 0, 0, 0.1)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      ctx.globalCompositeOperation = "source-over";
    }

    return canvas;
  }

  /**
   * Creates 1 full-coverage deep base layer + 5 radial-feathered zoomed crop blobs.
   */
  function createBlurredArtTextures(img) {
    if (!img) return null;
    return [
      buildBlurredTexture(img, 180, 18, null, "brightness(0.76) saturate(1.45)", false),
      buildBlurredTexture(img, 180, 12, { x: 0.0, y: 0.0, w: 0.48, h: 0.48 }, "", true),
      buildBlurredTexture(img, 180, 12, { x: 0.5, y: 0.04, w: 0.48, h: 0.48 }, "", true),
      buildBlurredTexture(img, 180, 11, { x: 0.24, y: 0.22, w: 0.52, h: 0.52 }, "brightness(1.08)", true),
      buildBlurredTexture(img, 180, 12, { x: 0.04, y: 0.5, w: 0.48, h: 0.48 }, "", true),
      buildBlurredTexture(img, 180, 12, { x: 0.48, y: 0.48, w: 0.48, h: 0.48 }, "", true)
    ];
  }

  function extractPaletteFromArtwork(artworkUrl) {
    return new Promise((resolve) => {
      if (!artworkUrl) {
        resolve({ palette: DEFAULT_PALETTE, layers: null });
        return;
      }

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";

      let settled = false;
      const timer = setTimeout(() => {
        finish({ palette: DEFAULT_PALETTE, layers: null });
      }, 6000);

      function finish(result) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        resolve(result);
      }

      img.onload = () => {
        try {
          const size = 48;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, size, size);
          const pixels = ctx.getImageData(0, 0, size, size).data;

          const buckets = new Map();
          for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const a = pixels[i + 3];
            if (a < 180) continue;

            const [, s, l] = rgbToHsl(r, g, b);
            const qr = r >> 4;
            const qg = g >> 4;
            const qb = b >> 4;
            const key = (qr << 8) | (qg << 4) | qb;

            const richnessWeight =
              (0.08 + Math.pow(s, 1.45) * 5.2) * (l > 0.08 && l < 0.88 ? 1.5 : 0.22);

            let entry = buckets.get(key);
            if (!entry) {
              entry = { rSum: 0, gSum: 0, bSum: 0, count: 0, weight: 0 };
              buckets.set(key, entry);
            }
            entry.rSum += r;
            entry.gSum += g;
            entry.bSum += b;
            entry.count += 1;
            entry.weight += richnessWeight;
          }

          const sorted = Array.from(buckets.values())
            .map((e) => ({
              rgb: [
                Math.round(e.rSum / e.count),
                Math.round(e.gSum / e.count),
                Math.round(e.bSum / e.count)
              ],
              weight: e.weight
            }))
            .sort((a, b) => b.weight - a.weight);

          const chosen = [];
          for (const item of sorted) {
            if (chosen.length === 0) {
              chosen.push(item.rgb);
              continue;
            }
            const distinct = chosen.every((c) => colorDistance(c, item.rgb) > 48);
            if (distinct) {
              chosen.push(item.rgb);
              if (chosen.length >= 4) break;
            }
          }

          while (chosen.length < 4) {
            const seed = chosen[0] || [120, 75, 210];
            const [h, s, l] = rgbToHsl(seed[0], seed[1], seed[2]);
            const shifted = hslToRgb(
              (h + 0.14 * chosen.length) % 1,
              Math.max(0.32, s),
              Math.min(0.5, Math.max(0.22, l + 0.06))
            );
            chosen.push(shifted);
          }

          const stageColors = chosen.map((c, idx) =>
            tuneForStage(c, idx === 0 ? 0.18 : 0.24, idx === 0 ? 0.42 : 0.52, 0.4)
          );

          const baseHue = rgbToHsl(stageColors[0][0], stageColors[0][1], stageColors[0][2]);
          const deepBase = hslToRgb(baseHue[0], Math.min(0.5, baseHue[1]), 0.07);

          let bestAccentCandidate = chosen[0];
          let maxVivid = -1;
          for (const c of chosen) {
            const [, s, l] = rgbToHsl(c[0], c[1], c[2]);
            const vivid = s * (1 - Math.abs(l - 0.5));
            if (vivid > maxVivid) {
              maxVivid = vivid;
              bestAccentCandidate = c;
            }
          }

          const layers = createBlurredArtTextures(img);
          finish({
            palette: {
              base: deepBase,
              colors: stageColors,
              accent: tuneForAccent(bestAccentCandidate)
            },
            layers
          });
        } catch {
          finish({ palette: DEFAULT_PALETTE, layers: null });
        }
      };

      img.onerror = () => {
        finish({ palette: DEFAULT_PALETTE, layers: null });
      };

      img.src = artworkUrl;
    });
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clonePalette(p) {
    return {
      base: [...p.base],
      colors: p.colors.map((c) => [...c]),
      accent: [...p.accent]
    };
  }

  /**
   * Seamless Apple Music Stage Engine (animates only when Stage is open)
   */
  class AmbientStageEngine {
    constructor(immersiveCanvas, stageElement) {
      this.immersiveCanvas = immersiveCanvas;
      this.stageElement = stageElement || (immersiveCanvas && immersiveCanvas.closest("#immersive-stage")) || null;
      this.immersiveCtx = immersiveCanvas ? immersiveCanvas.getContext("2d") : null;

      this.current = clonePalette(DEFAULT_PALETTE);
      this.from = clonePalette(DEFAULT_PALETTE);
      this.target = clonePalette(DEFAULT_PALETTE);
      this.transitionProgress = 1;
      this.transitionDuration = 1.35;

      this.activeLayers = null;
      this.prevLayers = null;
      this.imageFade = 1;

      this.isPlaying = false;
      this.immersiveOpen = false;
      this.currentSpeed = 0.4;
      this.phaseTime = 0;
      this.lastFrameTime = performance.now();
      this.rafId = null;
      this.closeStopTimer = null;

      this.reducedMotionQuery = global.matchMedia
        ? global.matchMedia("(prefers-reduced-motion: reduce)")
        : { matches: false };
      this.prefersReducedMotion = Boolean(this.reducedMotionQuery.matches);

      this.blobSpecs = [
        { texIdx: 1, scale: 1.05, rotSpeed: -0.22, ax1: 0.3, fx1: 0.48, ax2: 0.1, fx2: 0.79, ay1: 0.26, fy1: 0.41, ay2: 0.08, fy2: 0.67, px: 0.6, alpha: 0.68, blend: "source-over" },
        { texIdx: 2, scale: 0.98, rotSpeed: 0.26, ax1: 0.29, fx1: 0.59, ax2: 0.11, fx2: 0.89, ay1: 0.28, fy1: 0.47, ay2: 0.09, fy2: 0.83, px: 2.1, alpha: 0.62, blend: "source-over" },
        { texIdx: 3, scale: 0.9, rotSpeed: -0.29, ax1: 0.33, fx1: 0.43, ax2: 0.09, fx2: 0.73, ay1: 0.28, fy1: 0.57, ay2: 0.1, fy2: 0.97, px: 3.8, alpha: 0.3, blend: "screen" },
        { texIdx: 4, scale: 1.08, rotSpeed: 0.19, ax1: 0.31, fx1: 0.63, ax2: 0.09, fx2: 0.41, ay1: 0.27, fy1: 0.51, ay2: 0.08, fy2: 0.76, px: 5.0, alpha: 0.56, blend: "source-over" },
        { texIdx: 5, scale: 0.95, rotSpeed: -0.24, ax1: 0.32, fx1: 0.53, ax2: 0.11, fx2: 0.71, ay1: 0.25, fy1: 0.61, ay2: 0.09, fy2: 0.91, px: 1.4, alpha: 0.52, blend: "source-over" }
      ];

      this.paletteClouds = [
        { fx1: 0.47, fx2: 0.81, fy1: 0.39, fy2: 0.69, px: 0.5, rx: 0.3, ry: 0.24, size: 0.68, alpha: 0.22, colorIdx: 0 },
        { fx1: 0.53, fx2: 0.91, fy1: 0.49, fy2: 0.77, px: 2.9, rx: 0.28, ry: 0.26, size: 0.64, alpha: 0.2, colorIdx: 1 },
        { fx1: 0.61, fx2: 0.37, fy1: 0.55, fy2: 0.85, px: 4.4, rx: 0.26, ry: 0.25, size: 0.58, alpha: 0.18, colorIdx: 2 }
      ];

      this.setupCanvasResolution();
      this.applyCssAccent(this.current.accent);

      this.loop = this.loop.bind(this);
      this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
      this.handleReducedMotionChange = this.handleReducedMotionChange.bind(this);
      this.handleResize = this.handleResize.bind(this);

      document.addEventListener("visibilitychange", this.handleVisibilityChange);
      global.addEventListener("resize", this.handleResize);
      if (this.reducedMotionQuery.addEventListener) {
        this.reducedMotionQuery.addEventListener("change", this.handleReducedMotionChange);
      }
    }

    setupCanvasResolution() {
      if (!this.immersiveCanvas) return;
      const vw = Math.max(320, global.innerWidth || 1280);
      const vh = Math.max(320, global.innerHeight || 720);
      const shortSide = 260;
      if (vw >= vh) {
        this.immersiveCanvas.height = shortSide;
        this.immersiveCanvas.width = Math.round(shortSide * (vw / vh));
      } else {
        this.immersiveCanvas.width = shortSide;
        this.immersiveCanvas.height = Math.round(shortSide * (vh / vw));
      }
    }

    handleResize() {
      this.setupCanvasResolution();
      if (this.immersiveOpen) {
        this.renderActiveFrame();
      }
    }

    handleVisibilityChange() {
      if (document.hidden) {
        this.stopLoop();
      } else if (this.immersiveOpen && !this.prefersReducedMotion) {
        this.lastFrameTime = performance.now();
        this.startLoop();
      }
    }

    handleReducedMotionChange(e) {
      this.prefersReducedMotion = Boolean(e.matches);
      if (this.prefersReducedMotion) {
        this.stopLoop();
        this.transitionProgress = 1;
        this.imageFade = 1;
        this.current = clonePalette(this.target);
        this.applyCssAccent(this.current.accent);
        if (this.immersiveOpen) this.renderActiveFrame();
      } else if (this.immersiveOpen && !document.hidden) {
        this.lastFrameTime = performance.now();
        this.startLoop();
      }
    }

    startLoop() {
      if (this.rafId !== null) return;
      this.rafId = requestAnimationFrame(this.loop);
    }

    stopLoop() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    setPlaying(playing) {
      this.isPlaying = Boolean(playing);
    }

    setImmersiveOpen(open) {
      this.immersiveOpen = Boolean(open);
      if (this.closeStopTimer) {
        clearTimeout(this.closeStopTimer);
        this.closeStopTimer = null;
      }

      if (this.immersiveOpen) {
        this.setupCanvasResolution();
        this.transitionProgress = 1;
        this.imageFade = 1;
        this.current = clonePalette(this.target);
        this.applyCssAccent(this.current.accent);
        this.renderActiveFrame();
        if (!document.hidden && !this.prefersReducedMotion) {
          this.lastFrameTime = performance.now();
          this.startLoop();
        }
      } else {
        this.closeStopTimer = setTimeout(() => {
          this.closeStopTimer = null;
          if (!this.immersiveOpen) {
            this.stopLoop();
          }
        }, 460);
      }
    }

    applyCssAccent(accentRgb) {
      if (this.stageElement) {
        this.stageElement.style.setProperty("--accent-r", String(Math.round(accentRgb[0])));
        this.stageElement.style.setProperty("--accent-g", String(Math.round(accentRgb[1])));
        this.stageElement.style.setProperty("--accent-b", String(Math.round(accentRgb[2])));
      }
    }

    applyMainBackdropTint(palette) {
      if (!palette || !palette.colors || !palette.colors[0]) return;
      const primary = palette.colors[1] || palette.colors[0];
      const r = Math.round(78 * 0.48 + primary[0] * 0.52);
      const g = Math.round(110 * 0.48 + primary[1] * 0.52);
      const b = Math.round(156 * 0.48 + primary[2] * 0.52);
      document.documentElement.style.setProperty("--ambient-r", String(r));
      document.documentElement.style.setProperty("--ambient-g", String(g));
      document.documentElement.style.setProperty("--ambient-b", String(b));
    }

    async updateFromArtwork(artworkUrl) {
      const { palette, layers } = await extractPaletteFromArtwork(artworkUrl);
      this.from = clonePalette(this.current);
      this.target = clonePalette(palette);
      this.transitionProgress = 0;

      this.prevLayers = this.activeLayers;
      this.activeLayers = layers;
      this.imageFade = 0;

      if (artworkUrl) {
        this.applyMainBackdropTint(palette);
      }

      if (!this.immersiveOpen || this.prefersReducedMotion) {
        this.transitionProgress = 1;
        this.imageFade = 1;
        this.current = clonePalette(palette);
        this.applyCssAccent(this.current.accent);
        if (this.immersiveOpen) this.renderActiveFrame();
      }
    }

    stepPalette(dt) {
      if (this.transitionProgress < 1) {
        this.transitionProgress = Math.min(1, this.transitionProgress + dt / this.transitionDuration);
        const t = 1 - Math.pow(1 - this.transitionProgress, 3);

        for (let ch = 0; ch < 3; ch++) {
          this.current.base[ch] = lerp(this.from.base[ch], this.target.base[ch], t);
          this.current.accent[ch] = lerp(this.from.accent[ch], this.target.accent[ch], t);
          for (let c = 0; c < 4; c++) {
            this.current.colors[c][ch] = lerp(this.from.colors[c][ch], this.target.colors[c][ch], t);
          }
        }
        this.applyCssAccent(this.current.accent);
      }

      if (this.imageFade < 1) {
        this.imageFade = Math.min(1, this.imageFade + dt / this.transitionDuration);
      }
    }

    drawLayerSet(ctx, width, height, layers, masterAlpha, t) {
      if (!layers || masterAlpha <= 0.01) return;
      const diag = Math.hypot(width, height);
      const maxDim = Math.max(width, height);

      const baseTex = layers[0];
      if (baseTex) {
        const bx = width * (0.5 + Math.sin(t * 0.24) * 0.06);
        const by = height * (0.5 + Math.cos(t * 0.19) * 0.06);
        const baseSize = diag * 1.32;
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.94 * masterAlpha;
        ctx.translate(bx, by);
        ctx.rotate(t * 0.095);
        ctx.drawImage(baseTex, -baseSize * 0.5, -baseSize * 0.5, baseSize, baseSize);
        ctx.restore();
      }

      for (let i = 0; i < this.blobSpecs.length; i++) {
        const s = this.blobSpecs[i];
        const tex = layers[s.texIdx % layers.length];
        if (!tex) continue;

        const cx = width * (0.5 + Math.sin(t * s.fx1 + s.px) * s.ax1 + Math.sin(t * s.fx2 + s.px * 1.7) * s.ax2);
        const cy = height * (0.5 + Math.cos(t * s.fy1 + s.px * 1.2) * s.ay1 + Math.cos(t * s.fy2 + s.px * 0.7) * s.ay2);
        const breathe = 1 + Math.sin(t * 0.62 + i * 1.4) * 0.12;
        const drawSize = maxDim * s.scale * breathe;

        ctx.save();
        ctx.globalCompositeOperation = s.blend;
        ctx.globalAlpha = s.alpha * masterAlpha;
        ctx.translate(cx, cy);
        ctx.rotate(t * s.rotSpeed + i * 1.15);
        ctx.drawImage(tex, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
        ctx.restore();
      }
    }

    renderToContext(ctx, width, height) {
      if (!ctx) return;
      const t = this.phaseTime;
      const [br, bg, bb] = this.current.base;

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgb(${Math.round(br)}, ${Math.round(bg)}, ${Math.round(bb)})`;
      ctx.fillRect(0, 0, width, height);

      if (this.prevLayers && this.imageFade < 1) {
        this.drawLayerSet(ctx, width, height, this.prevLayers, 1 - this.imageFade, t);
      }
      if (this.activeLayers) {
        this.drawLayerSet(ctx, width, height, this.activeLayers, this.imageFade, t);
      }

      ctx.globalCompositeOperation = "source-over";
      const minDim = Math.min(width, height);
      const fallbackBoost = this.activeLayers ? 1 : 2.4;

      for (let i = 0; i < this.paletteClouds.length; i++) {
        const c = this.paletteClouds[i];
        const color = this.current.colors[c.colorIdx % this.current.colors.length];
        const r = Math.round(color[0]);
        const g = Math.round(color[1]);
        const b = Math.round(color[2]);

        const cx = width * (0.5 + Math.sin(t * c.fx1 + c.px) * c.rx * 0.7 + Math.sin(t * c.fx2) * c.rx * 0.3);
        const cy = height * (0.5 + Math.cos(t * c.fy1 + c.px) * c.ry * 0.7 + Math.cos(t * c.fy2) * c.ry * 0.3);
        const radius = minDim * c.size * (1 + Math.sin(t * 0.68 + i) * 0.12);

        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        const alpha = Math.min(0.65, c.alpha * fallbackBoost);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    renderActiveFrame() {
      if (this.immersiveCtx && this.immersiveCanvas) {
        this.renderToContext(
          this.immersiveCtx,
          this.immersiveCanvas.width,
          this.immersiveCanvas.height
        );
      }
    }

    loop(now) {
      this.rafId = null;
      if (!this.immersiveOpen || document.hidden || this.prefersReducedMotion) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      const targetSpeed = this.isPlaying ? 1.0 : 0.38;
      this.currentSpeed += (targetSpeed - this.currentSpeed) * Math.min(1, dt * 3.0);
      this.phaseTime += dt * this.currentSpeed;

      this.stepPalette(dt);
      this.renderActiveFrame();

      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  global.AmbientStageEngine = AmbientStageEngine;
  global.DEFAULT_STAGE_PALETTE = DEFAULT_PALETTE;
})(window);

/**
 * Yandex Disk Public API + Smart Track Filename Parser + Official Album Metadata Resolver
 * Works seamlessly on both http(s):// and file:// (via automatic JSONP fallback).
 */
(function (global) {
  const CACHE_KEY = "am_vault_metadata_cache_v8";
  const LEGACY_CACHE_KEYS = [
    "am_vault_metadata_cache_v7",
    "am_vault_metadata_cache_v6",
    "am_vault_metadata_cache_v5",
    "am_vault_metadata_cache_v4",
    "am_vault_metadata_cache_v3",
    "am_vault_metadata_cache_v2",
    "am_vault_metadata_cache_v1"
  ];
  const LOCKED_YEARS_KEY = "am_vault_locked_years_v1";
  const MB_CACHE_KEY = "am_vault_mb_cache_v1";
  const TARGETED_FIX_KINO_SHINE_KEY = "am_vault_targeted_fix_kino_shine_v1";
  const TARGETED_FIX_ONE_OF_THE_GIRLS_KEY = "am_vault_targeted_fix_one_of_the_girls_v1";
  const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

  const GENRE_GROUPS = ["EDM / Dance", "Electronic", "Pop", "Hip-Hop / R&B", "Phonk", "Rock"];

  // Tier 1: Canonical Track-Level Overrides (exact international Spotify/Apple taxonomy)
  const GENRE_OVERRIDES = [
    // EDM / Dance
    { title: "levels", artist: "avicii", genre: "EDM / Dance", order: 1 },
    { title: "alone", artist: "alan walker", genre: "EDM / Dance", order: 2 },
    { title: "darkside", artist: "alan walker", genre: "EDM / Dance", order: 3 },
    { title: "faded", artist: "alan walker", genre: "EDM / Dance", order: 4 },
    { title: "force", artist: "alan walker", genre: "EDM / Dance", order: 5 },
    { title: "sing me to sleep", artist: "alan walker", genre: "EDM / Dance", order: 6 },
    { title: "the spectre", artist: "alan walker", genre: "EDM / Dance", order: 7 },
    { title: "lily", artist: "alan walker", genre: "EDM / Dance", order: 8 },
    { title: "on my way", artist: "alan walker", genre: "EDM / Dance", order: 9 },
    { title: "nova", artist: "ahrix", genre: "EDM / Dance", order: 10 },
    { title: "frisbee", artist: "ahxello", genre: "EDM / Dance", order: 11 },
    { title: "holo", artist: "ampyx", genre: "EDM / Dance", order: 12 },
    { title: "rise", artist: "ampyx", genre: "EDM / Dance", order: 13 },
    { title: "meant to be", artist: "arc north", genre: "EDM / Dance", order: 14 },
    { title: "outside", artist: "calvin harris", genre: "EDM / Dance", order: 15 },
    { title: "on & on", artist: "cartoon", genre: "EDM / Dance", order: 16 },
    { title: "why we lose", artist: "cartoon", genre: "EDM / Dance", order: 17 },
    { title: "make me move", artist: "culture code", genre: "EDM / Dance", order: 18 },
    { title: "invincible", artist: "deaf kev", genre: "EDM / Dance", order: 19 },
    { title: "drive my car", artist: "deamn", genre: "EDM / Dance", order: 20 },
    { title: "save me", artist: "deamn", genre: "EDM / Dance", order: 21 },
    { title: "sign", artist: "deamn", genre: "EDM / Dance", order: 22 },
    { title: "let me love you", artist: "dj snake", genre: "EDM / Dance", order: 23 },
    { title: "run free", artist: "deep chills", genre: "EDM / Dance", order: 24 },
    { title: "everything", artist: "diamond eyes", genre: "EDM / Dance", order: 25 },
    { title: "my heart", artist: "different heaven", genre: "EDM / Dance", order: 26 },
    { title: "blank", artist: "disfigure", genre: "EDM / Dance", order: 27 },
    { title: "savannah", artist: "diviners", genre: "EDM / Dance", order: 28 },
    { title: "tropic love", artist: "diviners", genre: "EDM / Dance", order: 29 },
    { title: "stereo love", artist: "edward maya", genre: "EDM / Dance", order: 30 },
    { title: "symbolism", artist: "electro light", genre: "EDM / Dance", order: 31 },
    { title: "limitless", artist: "elektronomia", genre: "EDM / Dance", order: 32 },
    { title: "sky high", artist: "elektronomia", genre: "EDM / Dance", order: 33 },
    { title: "summersong 2018", artist: "elektronomia", genre: "EDM / Dance", order: 34 },
    { title: "summertime", artist: ["erik lund", "eric lund"], genre: "EDM / Dance", order: 35 },
    { title: "cloud 9", artist: ["itro", "tobu"], genre: "EDM / Dance", order: 36 },
    { title: "adventure", artist: "jjd", genre: "EDM / Dance", order: 37 },
    { title: "heroes tonight", artist: "janji", genre: "EDM / Dance", order: 38 },
    { title: "firefly", artist: "jim yosef", genre: "EDM / Dance", order: 39 },
    { title: "linked", artist: "jim yosef", genre: "EDM / Dance", order: 40 },
    { title: "earth", artist: "k 391", genre: "EDM / Dance", order: 41 },
    { title: "firestone", artist: "kygo", genre: "EDM / Dance", order: 42 },
    { title: "dreams pt ii", artist: "lost sky", genre: "EDM / Dance", order: 43 },
    { title: "fearless pt ii", artist: "lost sky", genre: "EDM / Dance", order: 44 },
    { title: "where we started", artist: "lost sky", genre: "EDM / Dance", order: 45 },
    { title: "i took a pill in ibiza", artist: "mike posner", genre: "EDM / Dance", order: 46 },
    { title: "love u", artist: "razihel", genre: "EDM / Dance", order: 47 },
    { title: "puzzle", artist: "retrovision", genre: "EDM / Dance", order: 48 },
    { title: "seasons", artist: ["rival", "cadmium"], genre: "EDM / Dance", order: 49 },
    { title: "light it up", artist: "robin hustin", genre: "EDM / Dance", order: 50 },
    { title: "shine", artist: "spektrem", genre: "EDM / Dance", order: 51 },
    { title: "feel good", artist: "syn cole", genre: "EDM / Dance", order: 52 },
    { title: "seve", artist: "tez cadey", genre: "EDM / Dance", order: 53 },
    { title: "candyland", artist: "tobu", genre: "EDM / Dance", order: 54 },
    { title: "hope", artist: "tobu", genre: "EDM / Dance", order: 55 },
    { title: "road so far", artist: "tonyz", genre: "EDM / Dance", order: 56 },
    { title: "superhero", artist: "unknown brain", genre: "EDM / Dance", order: 57 },
    { title: "why do i", artist: "unknown brain", genre: "EDM / Dance", order: 58 },
    { title: "nevada", artist: "vicetone", genre: "EDM / Dance", order: 59 },
    { title: "nothing stopping me", artist: "vicetone", genre: "EDM / Dance", order: 60 },
    { title: "clarity", artist: "zedd", genre: "EDM / Dance", order: 61 },

    // Electronic (Synthwave, Darkwave, Witch House, Dreamwave, Retrowave, Vaporwave, Ambient/IDM)
    { title: "fluxxwave", artist: "clovis reyes", genre: "Electronic", order: 1 },
    { title: "suffocation", artist: "crystal castles", genre: "Electronic", order: 2 },
    { title: "u weren t here i really miss you", artist: "cult member", genre: "Electronic", order: 3 },
    { title: "still love you", artist: "glm rst", genre: "Electronic", order: 4 },
    { title: "genesis", artist: "grimes", genre: "Electronic", order: 5 },
    { title: "resonance", artist: "home", genre: "Electronic", order: 6 },
    { title: "after dark", artist: "mr kitty", genre: "Electronic", order: 7 },
    { title: "imagination", artist: ["narion", "naron"], genre: "Electronic", order: 8 },
    { title: "clouds", artist: "pastel ghost", genre: "Electronic", order: 9 },
    { title: "dark beach", artist: "pastel ghost", genre: "Electronic", order: 10 },
    { title: "embrace", artist: "pastel ghost", genre: "Electronic", order: 11 },
    { title: "iris", artist: "pastel ghost", genre: "Electronic", order: 12 },
    { title: "silhouette", artist: "pastel ghost", genre: "Electronic", order: 13 },
    { title: "goth", artist: "sidewalks and skeletons", genre: "Electronic", order: 14, year: "2015" },
    { title: "distant echoes", artist: ["vxllain", "voj", "narvent"], genre: "Electronic", order: 15 },
    { title: "i love u", artist: "wiv", genre: "Electronic", order: 16 },
    { title: "ice", artist: "zertal", genre: "Electronic", order: 17, year: "2026" },

    // Pop
    { title: "sweet but psycho", artist: "ava max", genre: "Pop", order: 1 },
    { title: "safe and sound", artist: "capital cities", genre: "Pop", order: 2 },
    { title: "heat waves", artist: "glass animals", genre: "Pop", order: 3 },
    { title: "washing machine heart", artist: "mitski", genre: "Pop", order: 4 },
    { title: "stay", artist: ["the kid laroi", "justin bieber"], genre: "Pop", order: 5 },

    // Hip-Hop / R&B
    { title: "nuts", artist: "lil peep", genre: "Hip-Hop / R&B", order: 1 },
    { title: "one of the girls", artist: "the weeknd", genre: "Hip-Hop / R&B", order: 2 },
    { title: "teeth", artist: "xxxtentacion", genre: "Hip-Hop / R&B", order: 3, year: "2015" },

    // Phonk
    { title: "metamorphosis", artist: "interworld", genre: "Phonk", order: 1, year: "2021" },
    { title: "legacy", artist: "pixy", genre: "Phonk", order: 2 },
    { title: "night drive", artist: "wilee", genre: "Phonk", order: 3 },

    // Rock
    { title: "eyes without a face", artist: "billy idol", genre: "Rock", order: 1 },
    { title: "спокойная ночь", artist: ["kino", "кино"], genre: "Rock", order: 2, year: "1989" }
  ];

  // Canonical Track Hints (linked with GENRE_OVERRIDES for ambiguous names, earlier singles, and Cover Art Archive fallback)
  const CANONICAL_TRACK_HINTS = [
    {
      title: "teeth",
      artist: "xxxtentacion",
      canonicalArtist: "XXXTENTACION",
      canonicalTitle: "Teeth",
      preferredQueries: ["XXXTENTACION Teeth", "XXXTENTACION Teeth Interlude"],
      mbArtist: "XXXTENTACION",
      mbTitle: "Teeth"
    },
    {
      title: "resonance",
      artist: "home",
      canonicalArtist: "HOME",
      canonicalTitle: "Resonance",
      preferredAlbum: "Odyssey",
      preferredQueries: ["HOME Odyssey Resonance", "HOME Resonance"],
      mbArtist: "HOME",
      mbTitle: "Resonance",
      mbReleaseGroupTitle: "Odyssey"
    },
    {
      title: "drive my car",
      artist: "deamn",
      canonicalArtist: "DEAMN",
      canonicalTitle: "Drive My Car",
      preferSingle: true,
      preferredAlbum: "Drive My Car",
      preferredQueries: ["DEAMN Drive My Car", "DEAMN Drive My Car single"]
    },
    {
      title: "sign",
      artist: "deamn",
      canonicalArtist: "DEAMN",
      canonicalTitle: "Sign",
      preferSingle: true,
      preferredAlbum: "Sign",
      preferredQueries: ["DEAMN Sign", "DEAMN Sign single"]
    },
    {
      title: "save me",
      artist: "deamn",
      canonicalArtist: "DEAMN",
      canonicalTitle: "Save Me",
      preferSingle: true,
      preferredAlbum: "Save Me",
      preferredQueries: ["DEAMN Save Me", "DEAMN Save Me single"]
    },
    {
      title: "спокойная ночь",
      artist: ["kino", "кино"],
      canonicalArtist: "Кино",
      canonicalTitle: "Спокойная ночь",
      preferredAlbum: "Последний герой",
      preferredQueries: ["Кино Последний герой Спокойная ночь", "Kino Posledniy Geroy Spokoynaya noch", "Кино Спокойная ночь"],
      mbArtist: "Кино",
      mbTitle: "Спокойная ночь",
      mbReleaseGroupTitle: "Последний герой"
    },
    {
      title: "shine",
      artist: "spektrem",
      canonicalArtist: "Spektrem",
      canonicalTitle: "Shine",
      preferSingle: true,
      preferredAlbum: "Shine",
      preferredQueries: ["Spektrem Shine", "Spektrem Shine single", "Spektrem Shine NCS"],
      mbArtist: "Spektrem",
      mbTitle: "Shine",
      mbReleaseGroupTitle: "Shine"
    },
    {
      title: "one of the girls",
      artist: ["the weeknd", "jennie", "lily rose depp"],
      canonicalArtist: "The Weeknd",
      canonicalTitle: "One Of The Girls",
      preferredAlbum: "The Highlights",
      allowCompilation: true,
      preferDeluxe: true,
      preferredQueries: [
        "The Weeknd The Highlights Deluxe One Of The Girls",
        "The Weeknd One Of The Girls The Highlights",
        "The Weeknd One Of The Girls"
      ],
      mbArtist: "The Weeknd",
      mbTitle: "One Of The Girls",
      mbReleaseGroupTitle: "The Highlights"
    }
  ];

  function findCanonicalTrackHint({ rawName = "", title = "", artist = "" }) {
    const parsed = rawName ? parseTrackFilename(rawName) : null;
    const normTitle = normalizeText(stripFeaturing(title || (parsed && parsed.title) || ""));
    const normBaseTitle = normalizeText(stripVariantParentheses(stripFeaturing(title || (parsed && parsed.title) || "")));
    const normArtist = normalizeText(artist || (parsed && parsed.artist) || "");
    const normRaw = normalizeText(parsed ? parsed.rawBase : rawName);

    for (const hint of CANONICAL_TRACK_HINTS) {
      const ruleTitle = normalizeText(hint.title);
      const ruleArtists = (Array.isArray(hint.artist) ? hint.artist : [hint.artist])
        .map((a) => normalizeText(a))
        .filter(Boolean);
      const titleHit =
        (normTitle && normTitle === ruleTitle) ||
        (normBaseTitle && normBaseTitle === ruleTitle) ||
        hasWholePhrase(normTitle, ruleTitle) ||
        hasWholePhrase(normRaw, ruleTitle);
      if (!titleHit) continue;

      const artistHit =
        ruleArtists.length === 0 ||
        ruleArtists.some(
          (ra) =>
            (normArtist && (normArtist === ra || hasWholePhrase(normArtist, ra) || hasWholePhrase(ra, normArtist))) ||
            hasWholePhrase(normRaw, ra)
        );

      if (artistHit) return hint;
    }
    return null;
  }

  // Tier 2: Primary/Core Artist -> Genre Taxonomy for automatic future-track classification
  const ARTIST_GENRE_HINTS = {
    // EDM / Dance (Progressive House, Electro House, Melodic Dubstep, Future Bass, Tropical House, DnB, NCS)
    "alan walker": "EDM / Dance",
    "avicii": "EDM / Dance",
    "ahrix": "EDM / Dance",
    "ahxello": "EDM / Dance",
    "ampyx": "EDM / Dance",
    "arc north": "EDM / Dance",
    "calvin harris": "EDM / Dance",
    "cartoon": "EDM / Dance",
    "jeja": "EDM / Dance",
    "culture code": "EDM / Dance",
    "deaf kev": "EDM / Dance",
    "deamn": "EDM / Dance",
    "dj snake": "EDM / Dance",
    "deep chills": "EDM / Dance",
    "diamond eyes": "EDM / Dance",
    "different heaven": "EDM / Dance",
    "disfigure": "EDM / Dance",
    "diviners": "EDM / Dance",
    "edward maya": "EDM / Dance",
    "electro light": "EDM / Dance",
    "elektronomia": "EDM / Dance",
    "erik lund": "EDM / Dance",
    "eric lund": "EDM / Dance",
    "itro": "EDM / Dance",
    "jjd": "EDM / Dance",
    "janji": "EDM / Dance",
    "jim yosef": "EDM / Dance",
    "k 391": "EDM / Dance",
    "kygo": "EDM / Dance",
    "lost sky": "EDM / Dance",
    "razihel": "EDM / Dance",
    "retrovision": "EDM / Dance",
    "rival": "EDM / Dance",
    "cadmium": "EDM / Dance",
    "robin hustin": "EDM / Dance",
    "tobimorrow": "EDM / Dance",
    "spektrem": "EDM / Dance",
    "syn cole": "EDM / Dance",
    "tez cadey": "EDM / Dance",
    "tobu": "EDM / Dance",
    "tonyz": "EDM / Dance",
    "unknown brain": "EDM / Dance",
    "vicetone": "EDM / Dance",
    "zedd": "EDM / Dance",
    "marshmello": "EDM / Dance",
    "martin garrix": "EDM / Dance",
    "thefatrat": "EDM / Dance",
    "illenium": "EDM / Dance",
    "gryffin": "EDM / Dance",
    "david guetta": "EDM / Dance",
    "tiesto": "EDM / Dance",
    "armin van buuren": "EDM / Dance",
    "deadmau5": "EDM / Dance",
    "skrillex": "EDM / Dance",
    "porter robinson": "EDM / Dance",
    "madeon": "EDM / Dance",
    "seven lions": "EDM / Dance",
    "alesso": "EDM / Dance",
    "galantis": "EDM / Dance",
    "the chainsmokers": "EDM / Dance",
    "chainsmokers": "EDM / Dance",
    "major lazer": "EDM / Dance",
    "afrojack": "EDM / Dance",
    "hardwell": "EDM / Dance",
    "don diablo": "EDM / Dance",
    "oliver heldens": "EDM / Dance",
    "kshmr": "EDM / Dance",
    "r3hab": "EDM / Dance",
    "san holo": "EDM / Dance",
    "slushii": "EDM / Dance",
    "pegboard nerds": "EDM / Dance",
    "tokyo machine": "EDM / Dance",
    "teminite": "EDM / Dance",
    "nitro fun": "EDM / Dance",
    "axero": "EDM / Dance",
    "lensko": "EDM / Dance",
    "laszlo": "EDM / Dance",
    "aero chord": "EDM / Dance",
    "feint": "EDM / Dance",
    "pendulum": "EDM / Dance",
    "sub focus": "EDM / Dance",
    "netsky": "EDM / Dance",
    "wilkinson": "EDM / Dance",
    "chase & status": "EDM / Dance",
    "flume": "EDM / Dance",
    "odesza": "EDM / Dance",
    "medasin": "EDM / Dance",
    "jai wolf": "EDM / Dance",
    "said the sky": "EDM / Dance",
    "dabin": "EDM / Dance",
    "slander": "EDM / Dance",
    "nghtmre": "EDM / Dance",
    "excision": "EDM / Dance",
    "alex skrindo": "EDM / Dance",
    "distrion": "EDM / Dance",
    "vanze": "EDM / Dance",
    "warriyo": "EDM / Dance",
    "glude": "EDM / Dance",
    "clarx": "EDM / Dance",
    "ship wrek": "EDM / Dance",
    "koven": "EDM / Dance",
    "headhunterz": "EDM / Dance",
    "brennan heart": "EDM / Dance",
    "da tweekaz": "EDM / Dance",

    // Electronic (Synthwave, Darkwave, Witch House, Dreamwave, Retrowave, Vaporwave, Ambient)
    "pastel ghost": "Electronic",
    "crystal castles": "Electronic",
    "mr kitty": "Electronic",
    "home": "Electronic",
    "grimes": "Electronic",
    "sidewalks and skeletons": "Electronic",
    "cult member": "Electronic",
    "glm rst": "Electronic",
    "clovis reyes": "Electronic",
    "vxllain": "Electronic",
    "voj": "Electronic",
    "narvent": "Electronic",
    "wiv": "Electronic",
    "zertal": "Electronic",
    "naron": "Electronic",
    "narion": "Electronic",
    "kavinsky": "Electronic",
    "timecop1983": "Electronic",
    "the midnight": "Electronic",
    "gunship": "Electronic",
    "carpenter brut": "Electronic",
    "perturbator": "Electronic",
    "dynatron": "Electronic",
    "fm 84": "Electronic",
    "lazerhawk": "Electronic",
    "m83": "Electronic",
    "boards of canada": "Electronic",
    "aphex twin": "Electronic",
    "tycho": "Electronic",
    "bonobo": "Electronic",
    "four tet": "Electronic",
    "bicep": "Electronic",
    "jamie xx": "Electronic",
    "burial": "Electronic",
    "moderat": "Electronic",
    "apparat": "Electronic",
    "jon hopkins": "Electronic",
    "floating points": "Electronic",
    "blank banshee": "Electronic",
    "clams casino": "Electronic",
    "crim3s": "Electronic",
    "white ring": "Electronic",
    "salem": "Electronic",
    "ic3peak": "Electronic",
    "mareux": "Electronic",
    "boy harsher": "Electronic",
    "plenka": "Electronic",
    "antent": "Electronic",
    "com truise": "Electronic",
    "neon indian": "Electronic",
    "chromatics": "Electronic",

    // Phonk
    "interworld": "Phonk",
    "wilee": "Phonk",
    "pixy": "Phonk",
    "kordhell": "Phonk",
    "dvrst": "Phonk",
    "ghostface playa": "Phonk",
    "playaphonk": "Phonk",
    "mc orsen": "Phonk",
    "pharmacist": "Phonk",
    "hensonn": "Phonk",
    "kxllswxtch": "Phonk",
    "lxst cxntury": "Phonk",
    "freddie dredd": "Phonk",
    "haarper": "Phonk",
    "shadxwbxrn": "Phonk",
    "ogryzek": "Phonk",
    "moon deity": "Phonk",
    "soudiere": "Phonk",
    "dj smokey": "Phonk",
    "kslv noh": "Phonk",
    "sxmpra": "Phonk",

    // Hip-Hop / R&B
    "the weeknd": "Hip-Hop / R&B",
    "xxxtentacion": "Hip-Hop / R&B",
    "lil peep": "Hip-Hop / R&B",
    "juice wrld": "Hip-Hop / R&B",
    "travis scott": "Hip-Hop / R&B",
    "drake": "Hip-Hop / R&B",
    "kendrick lamar": "Hip-Hop / R&B",
    "kanye west": "Hip-Hop / R&B",
    "frank ocean": "Hip-Hop / R&B",
    "sza": "Hip-Hop / R&B",
    "brent faiyaz": "Hip-Hop / R&B",
    "daniel caesar": "Hip-Hop / R&B",
    "bryson tiller": "Hip-Hop / R&B",
    "6lack": "Hip-Hop / R&B",
    "j cole": "Hip-Hop / R&B",
    "21 savage": "Hip-Hop / R&B",
    "metro boomin": "Hip-Hop / R&B",
    "future": "Hip-Hop / R&B",
    "playboi carti": "Hip-Hop / R&B",
    "lil uzi vert": "Hip-Hop / R&B",
    "post malone": "Hip-Hop / R&B",
    "childish gambino": "Hip-Hop / R&B",
    "tyler the creator": "Hip-Hop / R&B",
    "mac miller": "Hip-Hop / R&B",
    "kid cudi": "Hip-Hop / R&B",
    "asap rocky": "Hip-Hop / R&B",
    "don toliver": "Hip-Hop / R&B",
    "joji": "Hip-Hop / R&B",
    "tory lanez": "Hip-Hop / R&B",
    "partynextdoor": "Hip-Hop / R&B",
    "khalid": "Hip-Hop / R&B",
    "summer walker": "Hip-Hop / R&B",
    "giveon": "Hip-Hop / R&B",
    "steve lacy": "Hip-Hop / R&B",
    "ghostemane": "Hip-Hop / R&B",
    "bones": "Hip-Hop / R&B",
    "eminem": "Hip-Hop / R&B",

    // Pop
    "ava max": "Pop",
    "capital cities": "Pop",
    "glass animals": "Pop",
    "mitski": "Pop",
    "the kid laroi": "Pop",
    "justin bieber": "Pop",
    "taylor swift": "Pop",
    "dua lipa": "Pop",
    "billie eilish": "Pop",
    "olivia rodrigo": "Pop",
    "ariana grande": "Pop",
    "harry styles": "Pop",
    "katy perry": "Pop",
    "lady gaga": "Pop",
    "charlie puth": "Pop",
    "shawn mendes": "Pop",
    "ed sheeran": "Pop",
    "bruno mars": "Pop",
    "selena gomez": "Pop",
    "halsey": "Pop",
    "lorde": "Pop",
    "lana del rey": "Pop",
    "clairo": "Pop",
    "beabadoobee": "Pop",
    "the neighbourhood": "Pop",
    "cigarettes after sex": "Pop",
    "chase atlantic": "Pop",
    "conan gray": "Pop",
    "troye sivan": "Pop",
    "sabrina carpenter": "Pop",
    "chappell roan": "Pop",
    "charli xcx": "Pop",
    "tate mcrae": "Pop",
    "benson boone": "Pop",
    "gracie abrams": "Pop",
    "adele": "Pop",
    "sia": "Pop",

    // Rock
    "billy idol": "Rock",
    "kino": "Rock",
    "кино": "Rock",
    "arctic monkeys": "Rock",
    "nirvana": "Rock",
    "radiohead": "Rock",
    "queen": "Rock",
    "linkin park": "Rock",
    "green day": "Rock",
    "foo fighters": "Rock",
    "red hot chili peppers": "Rock",
    "metallica": "Rock",
    "ac dc": "Rock",
    "guns n roses": "Rock",
    "led zeppelin": "Rock",
    "pink floyd": "Rock",
    "the beatles": "Rock",
    "tame impala": "Rock",
    "the strokes": "Rock",
    "muse": "Rock",
    "coldplay": "Rock",
    "imagine dragons": "Rock",
    "twenty one pilots": "Rock",
    "my chemical romance": "Rock",
    "fall out boy": "Rock",
    "paramore": "Rock",
    "evanescence": "Rock",
    "bring me the horizon": "Rock",
    "system of a down": "Rock",
    "deftones": "Rock",
    "the cure": "Rock",
    "depeche mode": "Rock",
    "joy division": "Rock",
    "new order": "Rock",
    "the smiths": "Rock",
    "the killers": "Rock",
    "oasis": "Rock",
    "weezer": "Rock"
  };

  function hasWholePhrase(haystack, needle) {
    if (!haystack || !needle) return false;
    return (` ${haystack} `).includes(` ${needle} `);
  }

  function detectArtistGenreHint(artistStr) {
    if (!artistStr) return "";
    const primaryNorm = normalizeText(extractPrimaryArtist(artistStr));
    if (primaryNorm && ARTIST_GENRE_HINTS[primaryNorm]) {
      return ARTIST_GENRE_HINTS[primaryNorm];
    }
    const tokens = splitArtistTokens(artistStr);
    for (const tok of tokens) {
      if (tok && ARTIST_GENRE_HINTS[tok]) {
        return ARTIST_GENRE_HINTS[tok];
      }
    }
    return "";
  }

  function detectKeywordGenreSignal({ rawName = "", album = "" }) {
    const context = `${rawName || ""} ${album || ""}`.trim();
    if (!context) return "";

    if (
      /(?:\b(?:electronic\s*gems|synthwave|darkwave|witch\s*house|dreamwave|retrowave|vaporwave|chillwave|coldwave|wavevision|lofi\s*girl|ambient\s*electronic|breakbeat)\b)/i.test(
        context
      )
    ) {
      return "Electronic";
    }
    if (/\b(?:phonk\s*domain|drift\s*phonk|brazilian\s*phonk|memphis\s*phonk|phonk)\b/i.test(context)) {
      return "Phonk";
    }
    if (
      /(?:\[\s*ncs\s*(?:release)?\s*\]|\b(?:ncs|nocopyrightsounds|trap\s*nation|chill\s*nation|proximity|monstercat|spinnin'?|revealed\s*recordings|armada|cloudkid|xkito|mrsuicidesheep|future\s*bass|electro\s*house|progressive\s*house|tropical\s*house|melodic\s*dubstep|deep\s*house|big\s*room|slap\s*house|bass\s*house|melodic\s*house|tech\s*house|house\s*(?:music|mix|anthem)|glitch\s*hop|drum\s*(?:&|and)\s*bass|dnb|dubstep|hardstyle|trance|edm)\b)/i.test(
        context
      )
    ) {
      return "EDM / Dance";
    }
    return "";
  }

  function mapProviderTagsToGroup(tags) {
    const cleanTags = (Array.isArray(tags) ? tags : [tags])
      .map((t) => String(t || "").trim())
      .filter(Boolean);
    if (cleanTags.length === 0) return "";
    if (cleanTags.length === 1 && GENRE_GROUPS.includes(cleanTags[0])) return cleanTags[0];

    const joined = cleanTags.join(" | ").toLowerCase();

    if (/\bphonk\b/i.test(joined)) {
      return "Phonk";
    }
    if (
      /\b(?:dance|edm|house|club|trance|dubstep|future\s*bass|tropical|progressive\s*house|electro\s*house|electro|drum\s*(?:&|and)\s*bass|dnb|hardstyle|big\s*room|glitch\s*hop|techno)\b/i.test(
        joined
      )
    ) {
      return "EDM / Dance";
    }
    if (/\b(?:hip[\s-]*hop|rap|r&b|rnb|soul|trap|afrobeats?)\b/i.test(joined)) {
      return "Hip-Hop / R&B";
    }
    if (/\b(?:rock|punk|metal|grunge|new\s*wave|post[\s-]*punk|indie\s*rock|hard\s*rock|alternative\s*rock)\b/i.test(joined)) {
      return "Rock";
    }
    if (/\belectronic\b/i.test(joined)) {
      return "Electronic";
    }
    if (/\b(?:pop|indie\s*pop|synth[\s-]*pop|dream\s*pop|singer[\s/]*songwriter)\b/i.test(joined)) {
      return "Pop";
    }
    if (/\balternative\b/i.test(joined)) {
      return "Rock";
    }
    return "Electronic";
  }

  function mapRawGenreToGroup(rawGenre) {
    const clean = String(rawGenre || "").trim();
    if (!clean) return "Electronic";
    if (GENRE_GROUPS.includes(clean)) return clean;
    return mapProviderTagsToGroup([clean]) || "Electronic";
  }

  function findGenreOverride({ rawName = "", title = "", artist = "" }) {
    const parsed = rawName ? parseTrackFilename(rawName) : null;
    const normTitle = normalizeText(stripFeaturing(title || (parsed && parsed.title) || ""));
    const normArtist = normalizeText(artist || (parsed && parsed.artist) || "");
    const normRaw = normalizeText(parsed ? parsed.rawBase : rawName);

    for (const rule of GENRE_OVERRIDES) {
      const ruleTitle = normalizeText(rule.title);
      const ruleArtists = (Array.isArray(rule.artist) ? rule.artist : [rule.artist])
        .map((a) => normalizeText(a))
        .filter(Boolean);

      const titleMatch =
        (normTitle && normTitle === ruleTitle) ||
        hasWholePhrase(normTitle, ruleTitle) ||
        hasWholePhrase(normRaw, ruleTitle);
      if (!titleMatch) continue;

      const artistMatch =
        ruleArtists.length === 0 ||
        ruleArtists.some(
          (ra) =>
            (normArtist && (normArtist === ra || hasWholePhrase(normArtist, ra) || hasWholePhrase(ra, normArtist))) ||
            hasWholePhrase(normRaw, ra)
        );

      if (artistMatch) {
        return rule;
      }
    }
    return null;
  }

  function resolveGenreGroup(info) {
    // Tier 1: Explicit curated song+artist overrides
    const rule = findGenreOverride(info);
    if (rule) {
      return { genre: rule.genre, genreOrder: rule.order, overrideYear: rule.year || "" };
    }

    // Tier 2: Channel/filename/album keyword signals + canonical artist taxonomy hints
    const keywordSignal = detectKeywordGenreSignal({
      rawName: info.rawName || "",
      album: info.album || ""
    });
    if (keywordSignal) {
      return { genre: keywordSignal, genreOrder: 999, overrideYear: "" };
    }

    const artistHint =
      detectArtistGenreHint(info.artist || "") ||
      (info.rawName ? detectArtistGenreHint((parseTrackFilename(info.rawName) || {}).artist || "") : "");
    if (artistHint) {
      return { genre: artistHint, genreOrder: 999, overrideYear: "" };
    }

    // Tier 3: Cross-check iTunes + Deezer provider genre tags (prioritizing Dance/House/Electro over generic Electronic/Pop)
    const crossTags = [
      ...(Array.isArray(info.itunesGenres) ? info.itunesGenres : []),
      ...(Array.isArray(info.deezerGenres) ? info.deezerGenres : []),
      info.genreRaw || "",
      info.genre || ""
    ];
    const mapped = mapProviderTagsToGroup(crossTags);
    return { genre: mapped || "Electronic", genreOrder: 999, overrideYear: "" };
  }

  function normalizeGenre(rawGenre) {
    return mapRawGenreToGroup(rawGenre);
  }

  function normalizeAlbumTitle(albumTitle) {
    return String(albumTitle || "")
      .replace(/\s+[-–—]\s*(?:Single|EP)$/i, "")
      .replace(
        /\s*(?:\(|\[)\s*(?:Remaster(?:ed)?|Deluxe(?:\s+Edition)?|Super\s+Deluxe|Expanded(?:\s+Edition)?|Special(?:\s+Edition)?|Collector'?s\s+Edition|Anniversary(?:\s+Edition)?|Bonus\s+Track(?:s)?(?:\s+Version)?|Explicit|Clean|Reissue|Complete\s+Edition)[^)\]]*(?:\)|\])/gi,
        ""
      )
      .replace(/\s+/g, " ")
      .trim();
  }

  const AUDIO_EXTENSIONS = new Set([
    "mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "webm", "alac"
  ]);

  const CHANNEL_PREFIXES = [
    "electronic gems",
    "phonk domain",
    "mrsuicidesheep",
    "suicidesheep",
    "trap nation",
    "chill nation",
    "proximity",
    "xkito music",
    "cloudkid",
    "selected.",
    "selected",
    "koala kontrol",
    "the vibe guide",
    "majestic casual",
    "ncs",
    "monstercat",
    "lofi girl",
    "chilledcow",
    "dreamscape",
    "wavevision",
    "ambient",
    "synthwave"
  ];

  const VERSION_TAG_REGEX =
    /\(([^)]*(?:slowed|reverb|sped\s*up|nightcore|acoustic|live|remix|mix|edit|instrumental|version|vip|bootleg|extended|radio|8d)[^)]*)\)|\[([^\]]*(?:slowed|reverb|sped\s*up|nightcore|acoustic|live|remix|mix|edit|instrumental|version)[^\]]*)\]/gi;

  const UNWANTED_VARIANT_WORDS = [
    "remix",
    "sped up",
    "slowed",
    "nightcore",
    "karaoke",
    "instrumental",
    "tribute",
    "cover",
    "8-bit",
    "8 bit",
    "lullaby",
    "ringtone",
    "lo-fi",
    "lofi",
    "phonk",
    "bass boosted",
    "acoustic",
    "live"
  ];

  function loadMetaCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return {};
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }

  function saveMetaCache(cache) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  function loadMbCache() {
    try {
      const raw = localStorage.getItem(MB_CACHE_KEY);
      if (!raw) return {};
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }

  function saveMbCache(cache) {
    try {
      localStorage.setItem(MB_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadLockedYearsMap() {
    try {
      const raw = localStorage.getItem(LOCKED_YEARS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveLockedYearsMap(map) {
    try {
      localStorage.setItem(LOCKED_YEARS_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getLockedYearKeys(trackOrName) {
    if (!trackOrName) return [];
    if (typeof trackOrName === "string") return [trackOrName];
    const keys = [];
    if (trackOrName.id) keys.push(String(trackOrName.id));
    if (trackOrName.name) {
      keys.push(String(trackOrName.name));
      const parsed = parseTrackFilename(trackOrName.name);
      if (parsed && parsed.rawBase) keys.push(parsed.rawBase.toLowerCase());
    }
    return keys;
  }

  function isValidReleaseYear(val) {
    const str = String(val || "").trim();
    if (!/^\d{4}$/.test(str)) return false;
    const num = Number(str);
    return num >= 1950 && num <= Math.max(2026, new Date().getFullYear());
  }

  function getLockedYear(trackOrName) {
    const map = loadLockedYearsMap();
    for (const k of getLockedYearKeys(trackOrName)) {
      const entry = map[k];
      const y = entry && typeof entry === "object" ? entry.year : entry;
      if (isValidReleaseYear(y)) return String(y);
    }
    return "";
  }

  function setLockedYear(trackOrName, yearStr) {
    const map = loadLockedYearsMap();
    const keys = getLockedYearKeys(trackOrName);
    const clean = isValidReleaseYear(yearStr) ? String(yearStr).trim() : "";

    if (!clean) {
      for (const k of keys) {
        delete map[k];
      }
      saveLockedYearsMap(map);
      return "";
    }

    const primaryKey = keys[0];
    if (primaryKey) {
      map[primaryKey] = { year: clean, lockedAt: Date.now() };
      saveLockedYearsMap(map);
    }
    return clean;
  }

  function purgeLegacyMetaCaches() {
    try {
      for (const oldKey of LEGACY_CACHE_KEYS) {
        localStorage.removeItem(oldKey);
      }
    } catch {
      // Ignore storage errors
    }
  }

  purgeLegacyMetaCaches();
  let metaCache = loadMetaCache();
  let mbCache = loadMbCache();

  function runTargetedKinoShineMigration() {
    try {
      if (localStorage.getItem(TARGETED_FIX_KINO_SHINE_KEY) === "1") return;

      const isTargetedEntry = (rawKey, entryVal = null) => {
        const keyStr = String(rawKey || "").toLowerCase();
        const normKey = keyStr
          .replace(/[^\p{L}\p{N}\s:]/gu, " ")
          .replace(/\s+/g, " ")
          .trim();

        const dataObj = entryVal && entryVal.data ? entryVal.data : null;
        const dataBlob = dataObj
          ? `${dataObj.artist || ""} ${dataObj.title || ""} ${dataObj.album || ""}`.toLowerCase()
          : "";

        const combined = `${normKey} ${dataBlob}`;
        const matchesKino =
          combined.includes("спокойная ночь") ||
          combined.includes("spokoynaya noch") ||
          /(?:^|\s|::)(?:kino|кино)(?:\s|::|$)/u.test(normKey);
        const matchesSpektremShine =
          (normKey.includes("spektrem") && normKey.includes("shine")) ||
          (dataObj &&
            String(dataObj.artist || "").toLowerCase().includes("spektrem") &&
            String(dataObj.title || "").toLowerCase().includes("shine"));

        return Boolean(matchesKino || matchesSpektremShine);
      };

      let metaChanged = false;
      for (const k of Object.keys(metaCache)) {
        if (isTargetedEntry(k, metaCache[k])) {
          delete metaCache[k];
          metaChanged = true;
        }
      }
      if (metaChanged) {
        saveMetaCache(metaCache);
      }

      let mbChanged = false;
      for (const k of Object.keys(mbCache)) {
        if (isTargetedEntry(k)) {
          delete mbCache[k];
          mbChanged = true;
        }
      }
      if (mbChanged) {
        saveMbCache(mbCache);
      }

      localStorage.setItem(TARGETED_FIX_KINO_SHINE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }

  runTargetedKinoShineMigration();

  function runTargetedOneOfTheGirlsMigration() {
    try {
      if (localStorage.getItem(TARGETED_FIX_ONE_OF_THE_GIRLS_KEY) === "1") return;

      const isOneOfTheGirlsEntry = (rawKey, entryVal = null) => {
        const normKey = String(rawKey || "")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s:]/gu, " ")
          .replace(/\s+/g, " ")
          .trim();
        const dataObj = entryVal && entryVal.data ? entryVal.data : null;
        const normTitle = dataObj
          ? String(dataObj.title || "")
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\s]/gu, " ")
              .replace(/\s+/g, " ")
              .trim()
          : "";
        return normKey.includes("one of the girls") || normTitle.includes("one of the girls");
      };

      let metaChanged = false;
      for (const k of Object.keys(metaCache)) {
        if (isOneOfTheGirlsEntry(k, metaCache[k])) {
          delete metaCache[k];
          metaChanged = true;
        }
      }
      if (metaChanged) {
        saveMetaCache(metaCache);
      }

      let mbChanged = false;
      for (const k of Object.keys(mbCache)) {
        if (isOneOfTheGirlsEntry(k)) {
          delete mbCache[k];
          mbChanged = true;
        }
      }
      if (mbChanged) {
        saveMbCache(mbCache);
      }

      localStorage.setItem(TARGETED_FIX_ONE_OF_THE_GIRLS_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }

  runTargetedOneOfTheGirlsMigration();

  function clearMetaCache() {
    metaCache = {};
    mbCache = {};
    try {
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(MB_CACHE_KEY);
      purgeLegacyMetaCaches();
    } catch {
      // Ignore
    }
  }

  function jsonpRequest(url, callbackParam = "callback", timeoutMs = 9000) {
    return new Promise((resolve, reject) => {
      const cbName = "__amv_cb_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now();
      const script = document.createElement("script");
      const sep = url.includes("?") ? "&" : "?";
      const fullUrl = `${url}${sep}${callbackParam}=${cbName}`;

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("JSONP request timed out"));
      }, timeoutMs);

      function cleanup() {
        clearTimeout(timer);
        delete global[cbName];
        if (script.parentNode) {
          script.parentNode.removeChild(script);
        }
      }

      global[cbName] = (data) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(data);
      };

      script.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("JSONP script load error"));
      };

      script.src = fullUrl;
      script.async = true;
      document.head.appendChild(script);
    });
  }

  function normalizeText(str) {
    return (str || "")
      .toLowerCase()
      .replace(/[øØ]/g, "o")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokenize(str) {
    const clean = normalizeText(str);
    return clean ? clean.split(" ") : [];
  }

  function stripFeaturing(str) {
    return (str || "")
      .replace(/\s*(?:\(|\[)?(?:feat\.?|ft\.?|featuring)\s+[^)\]-]+(?:\)|\])?/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractPrimaryArtist(artistStr) {
    const stripped = stripFeaturing(String(artistStr || "")).trim();
    if (!stripped) return "";
    const parts = stripped
      .split(/\s*(?:,|&|\s+x\s+|\s+\/\s+)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts[0] || stripped;
  }

  function hasArtistMatch(aNorm, bNorm) {
    if (!aNorm || !bNorm) return false;
    if (aNorm === bNorm) return true;
    return aNorm.length >= 4 && bNorm.length >= 4 && (hasWholePhrase(aNorm, bNorm) || hasWholePhrase(bNorm, aNorm));
  }

  function parseTrackFilename(filename) {
    const baseName = String(filename || "")
      .replace(/\.[^.]+$/, "")
      .replace(/_/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const versionTags = [];
    const withoutVersions = baseName
      .replace(VERSION_TAG_REGEX, (_, g1, g2) => {
        const tag = (g1 || g2 || "").trim();
        if (tag) versionTags.push(tag);
        return " ";
      })
      .replace(/\s+/g, " ")
      .trim();

    let rawLeft = "";
    let rawRight = withoutVersions;
    let strippedChannelPrefix = false;

    const dashParts = withoutVersions.split(/\s+-\s+|\s+–\s+|\s+—\s+/);
    if (dashParts.length >= 2) {
      const firstLower = dashParts[0].trim().toLowerCase();
      if (CHANNEL_PREFIXES.includes(firstLower)) {
        strippedChannelPrefix = true;
        const remainder = dashParts.slice(1).join(" - ").trim();
        const innerDash = remainder.split(/\s+-\s+/);
        if (innerDash.length >= 2) {
          rawLeft = innerDash[0].trim();
          rawRight = innerDash.slice(1).join(" - ").trim();
        } else {
          rawLeft = "";
          rawRight = remainder;
        }
      } else {
        rawLeft = dashParts[0].trim();
        rawRight = dashParts.slice(1).join(" - ").trim();
      }
    }

    const artistClean = stripFeaturing(rawLeft);
    const titleClean = stripFeaturing(rawRight);
    const fullArtist = artistClean || rawLeft;
    const primaryArtist = extractPrimaryArtist(fullArtist);

    return {
      rawBase: baseName,
      artist: fullArtist,
      primaryArtist,
      title: titleClean || rawRight || baseName,
      rawLeft,
      rawRight,
      versionTag: versionTags.join(" · "),
      hasExplicitRemixOrEdit: /\b(remix|mix|vip|bootleg|edit|cover|acoustic)\b/i.test(baseName),
      hasSlowedOrSped: /\b(slowed|reverb|sped\s*up|nightcore)\b/i.test(baseName),
      strippedChannelPrefix
    };
  }

  function isConcreteCanonicalAlbum(albumTitle) {
    const norm = String(albumTitle || "").trim().toLowerCase();
    return Boolean(norm && norm !== "single" && norm !== "personal collection" && norm !== "loading album...");
  }

  function scoreCandidate(candidate, parsed, fallbackSearchStr, canonicalHint = null) {
    const candArtist = normalizeText(candidate.artist || "");
    const candPrimary = normalizeText(extractPrimaryArtist(candidate.artist || ""));
    const candAllArtists = splitArtistTokens(candidate.artist || "");
    const candTitle = normalizeText(stripFeaturing(candidate.title || ""));
    const candBaseTitle = normalizeText(stripVariantParentheses(stripFeaturing(candidate.title || "")));
    const candAlbum = normalizeText(candidate.album || "");
    const candCombined = `${candArtist} ${candTitle}`.trim();

    const rawTargetArtist = (canonicalHint && canonicalHint.canonicalArtist) || parsed.artist || "";
    const rawTargetTitle = (canonicalHint && canonicalHint.canonicalTitle) || parsed.title || "";
    const rawPrimaryArtist = extractPrimaryArtist(rawTargetArtist) || parsed.primaryArtist;

    const normTargetArtist = normalizeText(rawTargetArtist);
    const normTargetPrimary = normalizeText(rawPrimaryArtist);
    const normTargetTitle = normalizeText(stripFeaturing(rawTargetTitle));
    const normTargetBaseTitle = normalizeText(stripVariantParentheses(stripFeaturing(rawTargetTitle)));

    const isSwappedPair = Boolean(
      !canonicalHint &&
        normTargetTitle &&
        normTargetArtist &&
        candTitle === normTargetArtist &&
        candAllArtists.some((ca) => hasArtistMatch(ca, normalizeText(extractPrimaryArtist(rawTargetTitle))))
    );

    const effTargetTitle = isSwappedPair ? normTargetArtist : normTargetTitle;
    const effTargetBaseTitle = isSwappedPair ? normTargetArtist : normTargetBaseTitle;
    const effTargetPrimary = isSwappedPair
      ? normalizeText(extractPrimaryArtist(rawTargetTitle))
      : normTargetPrimary;
    const effTargetAllArtists = isSwappedPair ? splitArtistTokens(rawTargetTitle) : splitArtistTokens(rawTargetArtist);
    const targetFull = normalizeText(fallbackSearchStr || `${rawPrimaryArtist} ${rawTargetTitle}`);

    let score = 0;
    let titleMatched = false;
    let titleMatchRatio = 0;

    const cmpCandTitle = candBaseTitle || candTitle;
    const cmpTargetTitle = effTargetBaseTitle || effTargetTitle;

    if (cmpTargetTitle && cmpCandTitle) {
      if (candTitle === effTargetTitle || cmpCandTitle === cmpTargetTitle) {
        score += 55;
        titleMatched = true;
        titleMatchRatio = 1;
      } else if (hasWholePhrase(cmpCandTitle, cmpTargetTitle) || hasWholePhrase(candTitle, effTargetTitle)) {
        score += 38;
        titleMatched = true;
        titleMatchRatio = 0.9;
      } else if (!effTargetPrimary && parsed.strippedChannelPrefix && hasWholePhrase(effTargetTitle, cmpCandTitle)) {
        score += 52;
        titleMatched = true;
        titleMatchRatio = 1;
      } else {
        const targetTokens = tokenize(cmpTargetTitle);
        const candTokens = tokenize(cmpCandTitle);
        const hits = targetTokens.filter((t) => candTokens.includes(t) || hasWholePhrase(cmpCandTitle, t)).length;
        titleMatchRatio = targetTokens.length ? hits / targetTokens.length : 0;
        if (hits > 0 && titleMatchRatio >= 0.5) {
          score += Math.round(titleMatchRatio * 30);
          titleMatched = true;
        } else {
          titleMatched = false;
          score -= 140;
        }
      }
    } else if (cmpTargetTitle) {
      titleMatched = false;
      score -= 140;
    }

    let primaryArtistMatched = false;
    if (effTargetPrimary) {
      const allTargetMatched =
        effTargetAllArtists.length > 0 &&
        effTargetAllArtists.every((ta) => candAllArtists.some((ca) => hasArtistMatch(ca, ta)));
      const inCandTokens = candAllArtists.some((ca) => hasArtistMatch(ca, effTargetPrimary));

      if (hasArtistMatch(candPrimary, effTargetPrimary)) {
        score += 55;
        primaryArtistMatched = true;
        if (allTargetMatched) score += 8;
      } else if (allTargetMatched) {
        score += 46;
        primaryArtistMatched = true;
      } else if (inCandTokens) {
        score -= 28;
      } else {
        score -= 80;
      }
    } else if (targetFull) {
      const fullTokens = tokenize(targetFull);
      const hits = fullTokens.filter((t) => candCombined.includes(t)).length;
      if (fullTokens.length > 0) {
        score += Math.round((hits / fullTokens.length) * 85);
      }
      if (fullTokens.length >= 2 && candArtist) {
        const artistWords = tokenize(candArtist);
        if (artistWords.includes(fullTokens[0])) {
          score += 28;
          primaryArtistMatched = true;
        } else {
          score -= 28;
        }
      }
    }

    let hasUnwantedVariant = false;
    for (const bad of UNWANTED_VARIANT_WORDS) {
      const targetMentioned =
        normalizeText(parsed.rawBase).includes(bad) ||
        (bad === "slowed" && parsed.hasSlowedOrSped) ||
        (bad === "remix" && parsed.hasExplicitRemixOrEdit);

      if (!targetMentioned && (hasWholePhrase(candTitle, bad) || hasWholePhrase(candAlbum, bad))) {
        hasUnwantedVariant = true;
        score -= bad === "remix" || bad === "cover" || bad === "karaoke" || bad === "tribute" || bad === "lullaby" ? 42 : 28;
      }
    }

    if (!parsed.hasExplicitRemixOrEdit && /\b(?:piano\s+version|8[\s-]*bit|orchestral|instrumental)\b/i.test(`${candidate.title || ""} ${candidate.album || ""}`)) {
      hasUnwantedVariant = true;
      score -= 42;
    }

    if (
      SPAM_SLEEP_REGEX.test(`${candidate.title || ""} ${candidate.artist || ""}`) &&
      !SPAM_SLEEP_REGEX.test(rawTargetTitle)
    ) {
      hasUnwantedVariant = true;
      score -= 60;
    }

    if (!/super\s*slowed|ultra\s*slowed|2x\s*slowed/i.test(parsed.rawBase)) {
      if (/(?:super|ultra|2x)\s*slowed/i.test(`${candTitle} ${candAlbum}`)) {
        hasUnwantedVariant = true;
        score -= 24;
      }
    }

    if (parsed.hasSlowedOrSped && primaryArtistMatched && (candTitle.includes("slowed") || candAlbum.includes("extras"))) {
      score += 6;
    }

    const hasTitleRemasterOrVersionNoise = /\b(?:remaster(?:ed)?|anniversary|live|acoustic|remix|cover|karaoke|slowed|sped\s*up|nightcore)\b/i.test(
      `${candTitle} ${candAlbum}`
    );
    if (!parsed.hasExplicitRemixOrEdit && !parsed.hasSlowedOrSped && !hasUnwantedVariant && !hasTitleRemasterOrVersionNoise && titleMatched && score >= 70) {
      score += 14;
    }

    const cleanNormAlbum = normalizeText(normalizeAlbumTitle(candidate.album || ""));
    const preferSingle = Boolean(canonicalHint && canonicalHint.preferSingle);
    const preferredAlbumNorm =
      canonicalHint && canonicalHint.preferredAlbum
        ? normalizeText(normalizeAlbumTitle(canonicalHint.preferredAlbum))
        : "";
    const isExplicitlyAllowedAlbum = Boolean(
      canonicalHint &&
        canonicalHint.allowCompilation &&
        preferredAlbumNorm &&
        cleanNormAlbum === preferredAlbumNorm
    );

    const effectiveOwnerPrimary = effTargetPrimary || (primaryArtistMatched ? candPrimary : "");
    const candAlbumArtistNorm = normalizeText(extractPrimaryArtist(candidate.albumArtist || ""));
    const isAlbumCompilation =
      !isExplicitlyAllowedAlbum &&
      (isCompilationOrReissueAlbum(candidate.album, candidate.artist, candidate.albumArtist, rawTargetTitle) ||
        candidate.recordType === "compile" ||
        (candidate.trackCount >= 25 && (!candAlbumArtistNorm || (effectiveOwnerPrimary && !hasArtistMatch(candAlbumArtistNorm, effectiveOwnerPrimary)))));

    if (isAlbumCompilation) {
      score -= 90;
    }

    const isExplicitSingleOrEp =
      /\s[-–—]\s*(?:Single|EP)$/i.test(candidate.album || "") ||
      candidate.recordType === "single" ||
      candidate.recordType === "ep";
    const isSingleOrEp = isExplicitSingleOrEp || Boolean(effTargetBaseTitle && cleanNormAlbum === effTargetBaseTitle);
    const isSelfTitledSingle = Boolean(
      !isAlbumCompilation &&
        primaryArtistMatched &&
        titleMatched &&
        cleanNormAlbum &&
        effTargetBaseTitle &&
        cleanNormAlbum === effTargetBaseTitle &&
        isSingleOrEp
    );

    const albumArtistOwnedByPrimary = Boolean(
      effectiveOwnerPrimary &&
        primaryArtistMatched &&
        (!candidate.albumArtist ||
          (!ARTIST_COMP_REGEX.test(candidate.albumArtist) &&
            hasArtistMatch(candAlbumArtistNorm, effectiveOwnerPrimary)))
    );

    candidate._isStudioAlbum = false;
    candidate._isSingleOrEp = false;
    candidate._isSelfTitledSingle = isSelfTitledSingle;

    if (!isAlbumCompilation && primaryArtistMatched && titleMatched && candidate.album) {
      if (preferredAlbumNorm && cleanNormAlbum === preferredAlbumNorm) {
        score += 36;
        if (canonicalHint && canonicalHint.preferDeluxe && /\bdeluxe\b/i.test(candidate.album || "")) {
          score += 12;
        }
      }

      if (preferSingle) {
        if (isSelfTitledSingle || cleanNormAlbum === effTargetBaseTitle) {
          score += 22;
          if (/\s[-–—]\s*Single$/i.test(candidate.album || "") || candidate.recordType === "single") {
            score += 8;
          }
          candidate._isSingleOrEp = true;
        } else {
          score -= 18;
        }
      } else if (!isSingleOrEp && isConcreteCanonicalAlbum(candidate.album) && albumArtistOwnedByPrimary) {
        score += 14;
        candidate._isStudioAlbum = true;
      } else if (isSingleOrEp) {
        score += 10;
        candidate._isSingleOrEp = true;
      }
    }

    candidate._titleMatched = titleMatched;
    candidate._titleMatchRatio = titleMatchRatio;
    candidate._isComp = isAlbumCompilation;
    candidate._primaryMatched = primaryArtistMatched;

    if (candidate.provider === "itunes") {
      score += 1;
    }

    candidate._score = score;
    return score;
  }

  async function queryItunes(term) {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=12`;
    let data = null;

    if (global.location && global.location.protocol !== "file:") {
      try {
        const res = await fetch(url);
        if (res.ok) {
          data = await res.json();
        }
      } catch {
        // Fall through to JSONP
      }
    }

    if (!data) {
      data = await jsonpRequest(url, "callback");
    }

    const list = Array.isArray(data && data.results) ? data.results : [];
    return list.map((item) => {
      const art = (item.artworkUrl100 || item.artworkUrl60 || "").replace(
        /\/\d+x\d+bb\./,
        "/600x600bb."
      );
      return {
        provider: "itunes",
        title: item.trackName || "",
        artist: item.artistName || "",
        album: item.collectionName || "",
        albumArtist: item.collectionArtistName || "",
        trackCount: item.trackCount || 0,
        artworkUrl: art,
        releaseYear: item.releaseDate ? String(item.releaseDate).slice(0, 4) : "",
        genre: item.primaryGenreName || "",
        durationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
        trackViewUrl: item.trackViewUrl || ""
      };
    });
  }

  const SPAM_SLEEP_REGEX =
    /\b(?:sleep|sleeping|bedtime|relaxing|meditation|white\s+noise|study\s+beats|baby|calm|deep\s+sleep|insomnia)\b/i;
  const COMPILATION_REISSUE_REGEX =
    /\b(?:various\s+artists?|top\s*(?:10|20|40|50|100|200|tracks|hits|songs|charts?)?|best\s+of|ncs|nocopyrightsounds|melodic\s+house|console\s+mix|top\s+tracks\s+from|electronic\s+producers|ultra\s+(?:summer|music|hits|weekend|dance|festival)|the\s+beat|the\s+highlights|greatest(?:\s+hits)?|now\s+(?:that'?s|hits|\d+)|^now$|club\s+hits|summer\s+hits|gaming(?:\s+music|\s+hits|\s+mix)?|workout(?:\s+hits|\s+mix|\s+music)?|hits\s+\d{4}|\bhits\b|essential|collection|anthology|vol\.?(?:\s*\d+)?|volume(?:\s*\d+)?|yearmix|mixed\s+by|mixtape|\bmix\b|anniversary|deluxe|remaster(?:ed)?|reissue|complete\s+edition|expanded\s+edition|special\s+edition|soundtrack|tribute|karaoke|lullaby|8[\s-]*bit|piano\s+version|cover|sleeping|bedtime|relaxing|meditation|white\s+noise|study\s+beats|deep\s+sleep|insomnia)\b/i;
  const ARTIST_COMP_REGEX = /\b(?:various\s+artists?|compilation|ncs|nocopyrightsounds|ultra\s+music|ministry\s+of\s+sound)\b/i;
  const VARIANT_VERSION_REGEX =
    /\b(?:slowed|reverb|sped\s*up|nightcore|2x\s*slowed|super\s*slowed|ultra\s*slowed|chopped)\b/i;

  function isCompilationOrReissueAlbum(albumTitle, artistName, albumArtistName = "", targetTrackTitle = "") {
    const artistNorm = String(artistName || "").trim();
    const albumArtistNorm = String(albumArtistName || "").trim();
    const albumNorm = String(albumTitle || "").trim();
    const targetLower = String(targetTrackTitle || "").toLowerCase();

    if (ARTIST_COMP_REGEX.test(artistNorm) || ARTIST_COMP_REGEX.test(albumArtistNorm)) return true;

    const spamMatch =
      SPAM_SLEEP_REGEX.exec(albumNorm) ||
      SPAM_SLEEP_REGEX.exec(artistNorm) ||
      SPAM_SLEEP_REGEX.exec(albumArtistNorm);
    if (spamMatch && !targetLower.includes(spamMatch[0].toLowerCase())) {
      return true;
    }

    if (!albumNorm) return false;
    return COMPILATION_REISSUE_REGEX.test(albumNorm);
  }

  function stripVariantParentheses(str) {
    return String(str || "")
      .replace(/\s*(?:\(|\[)(?:[^)\]]*(?:slowed|reverb|sped\s*up|nightcore|remaster(?:ed)?|anniversary|deluxe|reissue|radio\s*edit|original\s*mix|single\s*version|album\s*version|explicit|clean|interlude|extended)[^)\]]*)(?:\)|\])/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanDisplayTitle(rawTitle) {
    const original = String(rawTitle || "").trim();
    if (!original) return "";

    const GUEST_TAG_RE = /^(?:feat\.?|ft\.?|featuring|with)(?:\s|$|:|\.)/i;
    const LABEL_TAG_RE =
      /\b(?:radio\s+edit|original\s+mix|extended\s+mix|club\s+mix|slowed|reverb|sped\s*up|nightcore|interlude|remaster(?:ed)?|official|single\s+version|album\s+version|explicit|clean|bonus\s+track|acoustic|live|vip|edit|version)\b/i;

    let cleaned = original.replace(/\s*(?:\(([^()]*)\)|\[([^\[\]]*)\])/g, (full, parenBody, bracketBody) => {
      const inner = String(parenBody !== undefined ? parenBody : bracketBody || "").trim();
      if (!inner) return "";
      if (GUEST_TAG_RE.test(inner) || LABEL_TAG_RE.test(inner)) {
        return " ";
      }
      return full;
    });

    cleaned = cleaned
      .replace(/\s+/g, " ")
      .replace(/\s*[-–—]\s*$/g, "")
      .replace(/^\s*[-–—]\s*/g, "")
      .replace(/\s+/g, " ")
      .trim();

    return cleaned || original;
  }

  function splitArtistTokens(artistStr) {
    return String(artistStr || "")
      .split(/\s*(?:,|&|feat\.?|ft\.?|featuring|\bx\b|\s+\/\s+)\s*/i)
      .map((s) => normalizeText(s))
      .filter(Boolean);
  }

  function isStrictTrackMatch(candidate, parsed, targetHints = null) {
    const targetTitleRaw = (targetHints && targetHints.title) || parsed.title || "";
    const targetArtistRaw = (targetHints && targetHints.artist) || parsed.artist || "";

    const candTitleNorm = normalizeText(stripFeaturing(candidate.title || ""));
    const candBaseTitleNorm = normalizeText(stripVariantParentheses(stripFeaturing(candidate.title || "")));
    const targetTitleNorm = normalizeText(stripFeaturing(targetTitleRaw));
    const targetBaseTitleNorm = normalizeText(stripVariantParentheses(stripFeaturing(targetTitleRaw)));

    if (!candTitleNorm || !targetTitleNorm) return false;

    const titleMatches =
      candTitleNorm === targetTitleNorm ||
      (targetBaseTitleNorm && candBaseTitleNorm === targetBaseTitleNorm);

    if (!titleMatches) {
      if (!targetArtistRaw && parsed.strippedChannelPrefix) {
        const candCombo = normalizeText(`${candidate.artist || ""} ${candBaseTitleNorm}`);
        const rawCombo = normalizeText(parsed.title || parsed.rawRight || "");
        if (!candCombo || candCombo !== rawCombo) return false;
      } else {
        return false;
      }
    }

    if (targetArtistRaw) {
      const candArtists = splitArtistTokens(candidate.artist || "");
      const targetArtists = splitArtistTokens(targetArtistRaw);
      const exactIntersection = candArtists.some((ca) =>
        targetArtists.some((ta) => ca === ta || (ta.length >= 4 && ca.length >= 4 && (ca.includes(ta) || ta.includes(ca))))
      );
      if (!exactIntersection) return false;
    }

    const candLabel = `${candidate.title || ""} ${candidate.album || ""}`.toLowerCase();
    if (!parsed.hasExplicitRemixOrEdit && /\b(?:remix|cover|karaoke|tribute|8-bit|8 bit|instrumental)\b/i.test(candLabel)) {
      return false;
    }

    return true;
  }

  function extractReleaseYearCandidate(cand) {
    return isValidReleaseYear(cand && cand.releaseYear) ? String(cand.releaseYear) : "";
  }

  function evaluateYearConsensus(candidates, { parsed, targetHints = null, fileDurationSec = 0, preferredAlbum = "" }) {
    const strictMatched = [];
    const targetTitleForFilter = (targetHints && targetHints.title) || (parsed && parsed.title) || "";

    for (const cand of candidates) {
      const yearStr = extractReleaseYearCandidate(cand);
      if (!yearStr) continue;
      if (isCompilationOrReissueAlbum(cand.album, cand.artist, cand.albumArtist, targetTitleForFilter)) continue;
      if (/\b(?:remaster(?:ed)?|reissue|anniversary)\b/i.test(cand.title || "")) continue;
      if (!isStrictTrackMatch(cand, parsed, targetHints)) continue;
      strictMatched.push({ ...cand, yearStr, yearNum: Number(yearStr) });
    }

    const originalPool = strictMatched.filter(
      (c) => !VARIANT_VERSION_REGEX.test(`${c.title || ""} ${c.album || ""}`)
    );
    const versionPool = strictMatched.filter((c) =>
      VARIANT_VERSION_REGEX.test(`${c.title || ""} ${c.album || ""}`)
    );

    const scorePool = (pool) => {
      if (pool.length === 0) return null;

      const earliestByProvider = new Map();
      for (const c of pool) {
        const prev = earliestByProvider.get(c.provider);
        if (!prev || c.yearNum < prev.yearNum) {
          earliestByProvider.set(c.provider, c);
        }
      }

      const entries = Array.from(earliestByProvider.values()).sort((a, b) => a.yearNum - b.yearNum);

      if (entries.length >= 2) {
        for (let i = 0; i < entries.length; i++) {
          const base = entries[i];
          const agreeing = entries.filter((other) => Math.abs(other.yearNum - base.yearNum) <= 1);
          if (agreeing.length >= 2) {
            agreeing.sort((a, b) => a.yearNum - b.yearNum);
            return {
              year: agreeing[0].yearStr,
              yearConfidence: "verified",
              yearSource: agreeing.map((e) => e.provider).join("+")
            };
          }
        }
      }

      if (fileDurationSec > 10 && !parsed.hasSlowedOrSped) {
        const durMatched = pool
          .filter((c) => c.durationSec > 10 && Math.abs(c.durationSec - fileDurationSec) <= 4)
          .sort((a, b) => a.yearNum - b.yearNum);
        if (durMatched.length > 0) {
          return {
            year: durMatched[0].yearStr,
            yearConfidence: "verified",
            yearSource: durMatched[0].provider
          };
        }
      }

      return null;
    };

    const prefNorm = normalizeText(normalizeAlbumTitle(preferredAlbum));
    if (prefNorm) {
      const prefPool = originalPool.filter(
        (c) => normalizeText(normalizeAlbumTitle(c.album || "")) === prefNorm
      );
      const prefConsensus = scorePool(prefPool);
      if (prefConsensus) return prefConsensus;
    }

    const originalConsensus = scorePool(originalPool);
    if (originalConsensus) return originalConsensus;

    if (parsed.hasSlowedOrSped) {
      const versionConsensus = scorePool(versionPool);
      if (versionConsensus) return versionConsensus;
    }

    return { year: "", yearConfidence: "unverified", yearSource: "none" };
  }

  async function queryDeezer(term) {
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=10&output=jsonp`;
    const data = await jsonpRequest(url, "callback");
    const list = Array.isArray(data && data.data) ? data.data : [];
    return list.map((item) => ({
      provider: "deezer",
      trackId: item.id || null,
      title: item.title || "",
      artist: (item.artist && item.artist.name) || "",
      album: (item.album && item.album.title) || "",
      albumId: (item.album && item.album.id) || null,
      recordType: (item.album && item.album.record_type) || "",
      albumArtist: "",
      artworkUrl:
        (item.album && (item.album.cover_xl || item.album.cover_big || item.album.cover_medium)) ||
        "",
      releaseYear: "",
      genre: "",
      durationSec: item.duration || 0,
      trackViewUrl: item.link || ""
    }));
  }

  async function queryDeezerTrackDetails(trackId) {
    if (!trackId) return null;
    try {
      const url = `https://api.deezer.com/track/${encodeURIComponent(trackId)}?output=jsonp`;
      const tr = await jsonpRequest(url, "callback", 6000);
      if (!tr || tr.error) return null;
      const dateStr = tr.release_date || (tr.album && tr.album.release_date) || "";
      const y = dateStr ? String(dateStr).slice(0, 4) : "";
      return {
        releaseYear: isValidReleaseYear(y) ? y : "",
        durationSec: tr.duration || 0,
        contributors: Array.isArray(tr.contributors) ? tr.contributors.map((x) => x && x.name).filter(Boolean) : []
      };
    } catch {
      return null;
    }
  }

  async function queryDeezerAlbumDetails(albumId) {
    if (!albumId) return null;
    try {
      const url = `https://api.deezer.com/album/${encodeURIComponent(albumId)}?output=jsonp`;
      const album = await jsonpRequest(url, "callback", 6000);
      if (!album) return null;
      const genres =
        album.genres && Array.isArray(album.genres.data)
          ? album.genres.data.map((g) => g.name).filter(Boolean)
          : [];
      const releaseYear = album.release_date ? String(album.release_date).slice(0, 4) : "";
      return {
        genre: genres[0] || "",
        genres,
        releaseYear: isValidReleaseYear(releaseYear) ? releaseYear : "",
        recordType: album.record_type || "",
        albumArtist: (album.artist && album.artist.name) || "",
        nbTracks: album.nb_tracks || 0
      };
    } catch {
      return null;
    }
  }

  let mbQueue = Promise.resolve();
  let lastMbCallAt = 0;

  function escapeLucene(str) {
    return String(str || "").replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, "\\$1").trim();
  }

  async function probeImageUrl(url, timeoutMs = 4500) {
    if (!url) return false;
    if (typeof Image !== "undefined") {
      return new Promise((resolve) => {
        let done = false;
        const img = new Image();
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          img.onload = null;
          img.onerror = null;
          resolve(false);
        }, timeoutMs);
        img.onload = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(true);
        };
        img.onerror = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(false);
        };
        img.src = url;
      });
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(url, { method: "HEAD", redirect: "follow", signal: controller.signal });
      clearTimeout(timer);
      return Boolean(res && res.ok);
    } catch {
      return false;
    }
  }

  async function fetchCoverArtArchiveUrl({ mbReleaseGroupId = "", mbReleaseId = "" }) {
    const urls = [];
    if (mbReleaseGroupId) {
      urls.push(`https://coverartarchive.org/release-group/${encodeURIComponent(mbReleaseGroupId)}/front-500`);
    }
    if (mbReleaseId) {
      urls.push(`https://coverartarchive.org/release/${encodeURIComponent(mbReleaseId)}/front-500`);
    }
    for (const candidateUrl of urls) {
      const ok = await probeImageUrl(candidateUrl, 5000);
      if (ok) return candidateUrl;
    }
    return "";
  }

  async function queryMusicBrainz(artist, title, preferredAlbum = "") {
    const cleanTitle = String(title || "").trim();
    const cleanArtist = String(artist || "").trim();
    if (!cleanTitle) return [];

    const prefKey = String(preferredAlbum || "").trim().toLowerCase();
    const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${prefKey}`;
    const cached = mbCache[cacheKey];
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS && Array.isArray(cached.items)) {
      return cached.items;
    }

    const run = async () => {
      const waitMs = Math.max(0, 1080 - (Date.now() - lastMbCallAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      lastMbCallAt = Date.now();

      const luceneParts = [`recording:"${escapeLucene(cleanTitle)}"`];
      if (cleanArtist) {
        luceneParts.push(`artist:"${escapeLucene(cleanArtist)}"`);
      }
      const query = luceneParts.join(" AND ");
      const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(query)}&fmt=json&limit=8`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) return [];
        const data = await res.json();
        const recs = Array.isArray(data && data.recordings) ? data.recordings : [];

        const prefNorm = normalizeText(preferredAlbum);
        const mapped = [];
        for (const rec of recs) {
          const credits = Array.isArray(rec["artist-credit"])
            ? rec["artist-credit"].map((c) => c.name || (c.artist && c.artist.name) || "").join(" ")
            : "";
          const releases = Array.isArray(rec.releases) ? rec.releases : [];
          let validYears = [];
          let hasNonCompilationRelease = releases.length === 0;
          let chosenRel = null;
          let chosenScore = -1;

          for (const rel of releases) {
            const rg = rel["release-group"] || {};
            const secTypes = Array.isArray(rg["secondary-types"]) ? rg["secondary-types"] : [];
            const isCompType = secTypes.some((st) => /^(compilation|live|remix)$/i.test(st));
            if (isCompType || isCompilationOrReissueAlbum(rel.title, credits, "", cleanTitle)) continue;
            hasNonCompilationRelease = true;
            const y = rel.date ? String(rel.date).slice(0, 4) : "";
            const yNum = isValidReleaseYear(y) ? Number(y) : 9999;
            if (yNum < 9999) validYears.push(yNum);

            let relScore = 10000 - yNum;
            if (prefNorm && normalizeText(rel.title || "") === prefNorm) {
              relScore += 5000;
            }
            if (rg.id || rel.id) relScore += 50;
            if (relScore > chosenScore) {
              chosenScore = relScore;
              chosenRel = rel;
            }
          }

          if (!hasNonCompilationRelease) continue;

          const firstRelYear = rec["first-release-date"] ? String(rec["first-release-date"]).slice(0, 4) : "";
          if (isValidReleaseYear(firstRelYear)) {
            validYears.push(Number(firstRelYear));
          }

          if (validYears.length === 0 && !chosenRel) continue;
          const earliest = validYears.length > 0 ? String(Math.min(...validYears)) : "";
          const chosenRg = chosenRel ? chosenRel["release-group"] || {} : {};

          mapped.push({
            provider: "musicbrainz",
            title: rec.title || "",
            artist: credits.trim(),
            album: chosenRel ? chosenRel.title || "" : releases[0] ? releases[0].title || "" : "",
            mbReleaseId: (chosenRel && chosenRel.id) || "",
            mbReleaseGroupId: chosenRg.id || "",
            artworkUrl: "",
            releaseYear: earliest,
            genre: "",
            durationSec: rec.length ? Math.round(rec.length / 1000) : 0
          });
        }

        mbCache[cacheKey] = { cachedAt: Date.now(), items: mapped };
        saveMbCache(mbCache);
        return mapped;
      } catch {
        return [];
      }
    };

    const ticket = mbQueue.then(run, run);
    mbQueue = ticket.catch(() => {});
    return ticket;
  }

  async function queryMusicBrainzReleaseGroupCover(artist, releaseGroupTitle, fallbackTrackTitle) {
    const cleanArtist = String(artist || "").trim();
    const cleanRg = String(releaseGroupTitle || "").trim();
    if (!cleanArtist || !cleanRg) return null;

    const cacheKey = `rg::${cleanArtist.toLowerCase()}::${cleanRg.toLowerCase()}`;
    const cached = mbCache[cacheKey];
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS && Array.isArray(cached.items)) {
      return cached.items[0] || null;
    }

    const run = async () => {
      const waitMs = Math.max(0, 1080 - (Date.now() - lastMbCallAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      lastMbCallAt = Date.now();

      const query = `releasegroup:"${escapeLucene(cleanRg)}" AND artist:"${escapeLucene(cleanArtist)}"`;
      const url = `https://musicbrainz.org/ws/2/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=4`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) return null;
        const data = await res.json();
        const groups = Array.isArray(data && data["release-groups"]) ? data["release-groups"] : [];
        const match =
          groups.find((g) => normalizeText(g.title) === normalizeText(cleanRg)) || groups[0];
        if (!match || !match.id) return null;

        const artUrl = await fetchCoverArtArchiveUrl({ mbReleaseGroupId: match.id });
        if (!artUrl) return null;
        const credits = Array.isArray(match["artist-credit"])
          ? match["artist-credit"].map((c) => c.name || (c.artist && c.artist.name) || "").join(" ")
          : cleanArtist;
        const firstDate = match["first-release-date"] ? String(match["first-release-date"]).slice(0, 4) : "";
        const item = {
          provider: "musicbrainz",
          title: fallbackTrackTitle || cleanRg,
          artist: credits.trim() || cleanArtist,
          album: match.title || cleanRg,
          mbReleaseGroupId: match.id,
          artworkUrl: artUrl,
          releaseYear: isValidReleaseYear(firstDate) ? firstDate : "",
          genre: "",
          durationSec: 0
        };
        mbCache[cacheKey] = { cachedAt: Date.now(), items: [item] };
        saveMbCache(mbCache);
        return item;
      } catch {
        return null;
      }
    };

    const ticket = mbQueue.then(run, run);
    mbQueue = ticket.catch(() => {});
    return ticket;
  }

  function applyFinalYearAndGenreGovernance(track, parsed, resolved) {
    const rawDisplayTitle = resolved.title || (parsed && parsed.title) || "";
    if (rawDisplayTitle) {
      resolved.title = cleanDisplayTitle(rawDisplayTitle);
    }
    if (resolved.album) {
      resolved.album = normalizeAlbumTitle(resolved.album) || resolved.album;
    }
    const manualYear = getLockedYear(track);
    const classified = resolveGenreGroup({
      rawName: track.name,
      title: resolved.title || parsed.title,
      artist: resolved.artist || parsed.artist,
      album: resolved.album || "",
      genreRaw: resolved.genreRaw || resolved.genre || "",
      itunesGenres: resolved.itunesGenres || [],
      deezerGenres: resolved.deezerGenres || []
    });

    resolved.genreRaw = resolved.genreRaw || resolved.genre || "";
    resolved.genre = classified.genre;
    resolved.genreOrder = classified.genreOrder;

    if (manualYear) {
      resolved.year = manualYear;
      resolved.releaseYear = manualYear;
      resolved.yearSource = "manual";
      resolved.yearConfidence = "locked";
    } else if (classified.overrideYear && isValidReleaseYear(classified.overrideYear)) {
      resolved.year = classified.overrideYear;
      resolved.releaseYear = classified.overrideYear;
      resolved.yearSource = "override";
      resolved.yearConfidence = "locked";
    } else if (resolved.yearConfidence === "verified" && isValidReleaseYear(resolved.year || resolved.releaseYear)) {
      const y = String(resolved.year || resolved.releaseYear);
      resolved.year = y;
      resolved.releaseYear = y;
    } else {
      resolved.year = "";
      resolved.releaseYear = "";
      resolved.yearSource = resolved.yearSource || "none";
      resolved.yearConfidence = "unverified";
    }
    return resolved;
  }

  function pickCanonicalCandidate(allCandidates, canonicalHint = null) {
    const artworkCandidates = allCandidates.filter(
      (c) => c && c.artworkUrl && typeof c._score === "number" && c._titleMatched !== false
    );
    if (artworkCandidates.length === 0) return null;

    const nonComps = artworkCandidates.filter((c) => !c._isComp && c._score >= 45);
    const pool = nonComps.length > 0 ? nonComps : artworkCandidates.filter((c) => c._score >= 40);
    if (pool.length === 0) return null;

    const earliestSelfTitledSingleYear = pool.reduce((minY, c) => {
      if (!c._isSelfTitledSingle) return minY;
      const y = isValidReleaseYear(c.releaseYear) ? Number(c.releaseYear) : 9999;
      return y < minY ? y : minY;
    }, 9999);

    const getEffectiveScore = (c) => {
      let s = c._score;
      if (!canonicalHint?.preferSingle && c._isStudioAlbum && earliestSelfTitledSingleYear < 9999) {
        const albYear = isValidReleaseYear(c.releaseYear) ? Number(c.releaseYear) : 9999;
        if (earliestSelfTitledSingleYear < albYear) {
          s -= 5;
        }
      }
      return s;
    };

    let topScore = -999;
    for (const c of pool) {
      const es = getEffectiveScore(c);
      if (es > topScore) topScore = es;
    }

    const finalists = pool.filter((c) => topScore - getEffectiveScore(c) <= 2);
    finalists.sort((a, b) => {
      if (canonicalHint?.preferSingle) {
        const aExplicitSingle = /\s[-–—]\s*Single$/i.test(a.album || "") || a.recordType === "single" ? 1 : 0;
        const bExplicitSingle = /\s[-–—]\s*Single$/i.test(b.album || "") || b.recordType === "single" ? 1 : 0;
        if (bExplicitSingle !== aExplicitSingle) return bExplicitSingle - aExplicitSingle;
      }
      const aYear = isValidReleaseYear(a.releaseYear) ? Number(a.releaseYear) : 9999;
      const bYear = isValidReleaseYear(b.releaseYear) ? Number(b.releaseYear) : 9999;
      if (aYear !== bYear) return aYear - bYear;
      return getEffectiveScore(b) - getEffectiveScore(a);
    });

    return finalists[0] || pool[0];
  }

  async function resolveTrackMetadata(track, options = {}) {
    const forceRefresh = Boolean(options.forceRefresh);
    const parsed = parseTrackFilename(track.name);
    const cacheKey = track.customSearchQuery || parsed.rawBase.toLowerCase();

    if (!forceRefresh && metaCache[cacheKey]) {
      const entry = metaCache[cacheKey];
      if (Date.now() - entry.cachedAt < CACHE_TTL_MS && entry.data && entry.data.artworkUrl) {
        const cachedData = { ...entry.data };
        applyFinalYearAndGenreGovernance(track, parsed, cachedData);
        return { parsed, resolved: cachedData };
      }
    }

    const customTerm = track.customSearchQuery ? track.customSearchQuery.trim() : "";
    const parsedForMatch = customTerm ? parseTrackFilename(customTerm) : parsed;
    const canonicalHint = customTerm
      ? null
      : findCanonicalTrackHint({
          rawName: track.name,
          title: parsedForMatch.title,
          artist: parsedForMatch.artist
        });

    const primaryArtist =
      (canonicalHint && canonicalHint.canonicalArtist) ||
      parsedForMatch.primaryArtist ||
      extractPrimaryArtist(parsedForMatch.artist);
    const rawCleanTitle =
      stripVariantParentheses(stripFeaturing(parsedForMatch.title))
        .replace(/-/g, " ")
        .replace(/\s+/g, " ")
        .trim() || parsedForMatch.title;
    const cleanTitle = (canonicalHint && canonicalHint.canonicalTitle) || rawCleanTitle;

    const primaryQuery =
      customTerm ||
      (canonicalHint && canonicalHint.preferredQueries && canonicalHint.preferredQueries[0]) ||
      [primaryArtist, cleanTitle].filter(Boolean).join(" ").trim() ||
      parsedForMatch.rawBase;
    const secondaryQuery =
      parsedForMatch.rawRight && parsedForMatch.rawRight !== primaryQuery ? parsedForMatch.rawRight : "";

    const dzPrimaryQuery =
      !customTerm && primaryArtist && cleanTitle
        ? `artist:"${primaryArtist}" track:"${cleanTitle}"`
        : secondaryQuery && parsedForMatch.strippedChannelPrefix
        ? secondaryQuery
        : primaryQuery;

    const allCandidates = [];
    const evaluateCandidates = (candidates, queryRef) => {
      for (const cand of candidates) {
        cand._queryRef = queryRef;
        allCandidates.push(cand);
        if (!cand.artworkUrl) continue;
        scoreCandidate(cand, parsedForMatch, queryRef, canonicalHint);
      }
    };

    const [itunesPrimary, dzPrimary] = await Promise.all([
      queryItunes(primaryQuery).catch(() => []),
      queryDeezer(dzPrimaryQuery).catch(() => [])
    ]);
    if (!customTerm && primaryArtist && cleanTitle) {
      dzPrimary.forEach((c) => {
        c._fromStructuredArtist = true;
      });
    }
    evaluateCandidates(itunesPrimary, primaryQuery);
    evaluateCandidates(dzPrimary, dzPrimaryQuery);

    let preliminaryBest = pickCanonicalCandidate(allCandidates, canonicalHint);
    let preliminaryScore = preliminaryBest ? preliminaryBest._score : -999;
    let bestIsCompilation = Boolean(preliminaryBest && preliminaryBest._isComp);
    const prefAlbumNorm =
      canonicalHint && canonicalHint.preferredAlbum
        ? normalizeText(normalizeAlbumTitle(canonicalHint.preferredAlbum))
        : "";
    const missingPreferredAlbum = Boolean(
      prefAlbumNorm &&
        (!preliminaryBest || normalizeText(normalizeAlbumTitle(preliminaryBest.album)) !== prefAlbumNorm)
    );

    if (!preliminaryBest || preliminaryScore < 65 || bestIsCompilation || missingPreferredAlbum) {
      const singleQuery =
        primaryArtist && cleanTitle ? `${primaryArtist} ${cleanTitle} single` : `${primaryQuery} single`;
      const extraPromises = [
        queryItunes(singleQuery).catch(() => []),
        queryDeezer(singleQuery).catch(() => [])
      ];
      if (canonicalHint && Array.isArray(canonicalHint.preferredQueries)) {
        for (const hq of canonicalHint.preferredQueries) {
          if (hq && hq !== primaryQuery) {
            extraPromises.push(queryItunes(hq).catch(() => []));
            extraPromises.push(queryDeezer(hq).catch(() => []));
          }
        }
      }
      if (secondaryQuery && secondaryQuery !== primaryQuery) {
        extraPromises.push(queryItunes(secondaryQuery).catch(() => []));
      }
      if (!customTerm && primaryArtist && cleanTitle && dzPrimary.length === 0) {
        extraPromises.push(queryDeezer(`${primaryArtist} ${parsedForMatch.title}`).catch(() => []));
      }
      const extraBatches = await Promise.all(extraPromises);
      for (const batch of extraBatches) {
        evaluateCandidates(batch, singleQuery);
      }
      preliminaryBest = pickCanonicalCandidate(allCandidates, canonicalHint);
      preliminaryScore = preliminaryBest ? preliminaryBest._score : -999;
    }

    const targetHints =
      preliminaryBest &&
      preliminaryScore >= 70 &&
      (canonicalHint ||
        parsedForMatch.strippedChannelPrefix ||
        (preliminaryBest.artist &&
          normalizeText(preliminaryBest.title) === normalizeText(parsedForMatch.artist)))
        ? {
            artist: (canonicalHint && canonicalHint.canonicalArtist) || preliminaryBest.artist,
            title: (canonicalHint && canonicalHint.canonicalTitle) || preliminaryBest.title
          }
        : null;

    if (
      targetHints &&
      allCandidates.filter((c) => c.provider === "deezer" && isStrictTrackMatch(c, parsedForMatch, targetHints)).length === 0
    ) {
      try {
        const hintPrimaryArtist = extractPrimaryArtist(targetHints.artist);
        const hintCleanTitle = stripVariantParentheses(stripFeaturing(targetHints.title));
        const dzHintQuery =
          hintPrimaryArtist && hintCleanTitle
            ? `artist:"${hintPrimaryArtist}" track:"${hintCleanTitle}"`
            : `${targetHints.artist} ${targetHints.title}`;
        const dzHintResults = await queryDeezer(dzHintQuery);
        evaluateCandidates(dzHintResults, dzHintQuery);
      } catch {
        // Ignore fallback failure
      }
    }

    const normCleanTitle = normalizeText(cleanTitle);
    const strictDzForDates = allCandidates
      .filter((c) => {
        if (c.provider !== "deezer" || !c.trackId || c._isComp) return false;
        if (isCompilationOrReissueAlbum(c.album, c.artist, c.albumArtist, cleanTitle)) return false;
        if (isStrictTrackMatch(c, parsedForMatch, targetHints)) return true;
        if (!c._fromStructuredArtist || !normCleanTitle) return false;
        const cTitleNorm = normalizeText(stripVariantParentheses(stripFeaturing(c.title || "")));
        const candLabel = `${c.title || ""} ${c.album || ""}`.toLowerCase();
        const banned = !parsedForMatch.hasExplicitRemixOrEdit && /\b(?:remix|cover|karaoke|tribute|8-bit|8 bit|instrumental)\b/i.test(candLabel);
        return cTitleNorm === normCleanTitle && !banned;
      })
      .sort((a, b) => (b._score || 0) - (a._score || 0))
      .slice(0, 4);

    if (strictDzForDates.length > 0) {
      const targetPrimNorm = normalizeText(primaryArtist);
      await Promise.all(
        strictDzForDates.map(async (c) => {
          const [det, alb] = await Promise.all([
            queryDeezerTrackDetails(c.trackId),
            c.albumId ? queryDeezerAlbumDetails(c.albumId) : Promise.resolve(null)
          ]);
          if (det && det.releaseYear) c.releaseYear = det.releaseYear;
          else if (alb && alb.releaseYear) c.releaseYear = alb.releaseYear;

          if (det && Array.isArray(det.contributors) && det.contributors.length > 0) {
            const leadNorm = normalizeText((alb && alb.albumArtist) || "") || targetPrimNorm;
            const seenArtists = new Set();
            const uniqueContributors = [];
            for (const name of det.contributors) {
              const trimmed = String(name || "").trim();
              const norm = normalizeText(trimmed);
              if (!norm || seenArtists.has(norm)) continue;
              seenArtists.add(norm);
              uniqueContributors.push(trimmed);
            }
            const ordered = uniqueContributors.slice().sort((a, b) => {
              const aHit = hasArtistMatch(normalizeText(a), leadNorm) ? 0 : 1;
              const bHit = hasArtistMatch(normalizeText(b), leadNorm) ? 0 : 1;
              return aHit - bHit;
            });
            c.artist = ordered.join(", ");
          } else if (alb && alb.albumArtist && targetPrimNorm && hasArtistMatch(normalizeText(alb.albumArtist), targetPrimNorm)) {
            c.artist = alb.albumArtist;
          }

          if (alb) {
            if (alb.genres && alb.genres.length > 0) c._dzGenres = alb.genres;
            else if (alb.genre) c._dzGenres = [alb.genre];
            if (alb.recordType) c.recordType = alb.recordType;
            if (alb.albumArtist) c.albumArtist = alb.albumArtist;
            if (alb.nbTracks) c.trackCount = alb.nbTracks;
            c._albumChecked = true;
          }
          if (c.artworkUrl) {
            scoreCandidate(c, parsedForMatch, c._queryRef || primaryQuery, canonicalHint);
          }
        })
      );
    }

    let bestCandidate = pickCanonicalCandidate(allCandidates, canonicalHint);
    if (bestCandidate && bestCandidate.provider === "deezer" && bestCandidate.albumId && !bestCandidate._albumChecked) {
      const alb = await queryDeezerAlbumDetails(bestCandidate.albumId);
      if (alb) {
        if (alb.genres && alb.genres.length > 0) bestCandidate._dzGenres = alb.genres;
        else if (alb.genre) bestCandidate._dzGenres = [alb.genre];
        if (alb.recordType) bestCandidate.recordType = alb.recordType;
        if (alb.albumArtist) bestCandidate.albumArtist = alb.albumArtist;
        if (alb.nbTracks) bestCandidate.trackCount = alb.nbTracks;
        if (alb.releaseYear && !bestCandidate.releaseYear) bestCandidate.releaseYear = alb.releaseYear;
        bestCandidate._albumChecked = true;
        scoreCandidate(bestCandidate, parsedForMatch, bestCandidate._queryRef || primaryQuery, canonicalHint);
        bestCandidate = pickCanonicalCandidate(allCandidates, canonicalHint);
      }
    }

    const bestScorePreMb = bestCandidate ? bestCandidate._score : -999;
    const needsCoverArtArchiveFallback =
      !bestCandidate ||
      bestScorePreMb < 40 ||
      !bestCandidate._titleMatched ||
      (prefAlbumNorm && normalizeText(normalizeAlbumTitle(bestCandidate.album)) !== prefAlbumNorm);

    let mbCandidatesCache = null;
    if (needsCoverArtArchiveFallback) {
      const mbArtist =
        (canonicalHint && (canonicalHint.mbArtist || canonicalHint.canonicalArtist)) ||
        primaryArtist ||
        (targetHints && targetHints.artist) ||
        "";
      const mbTitle =
        (canonicalHint && canonicalHint.mbTitle) ||
        (targetHints && targetHints.title) ||
        cleanTitle;

      const caaPromises = [
        queryMusicBrainz(mbArtist, mbTitle, (canonicalHint && canonicalHint.preferredAlbum) || "")
      ];
      if (canonicalHint && canonicalHint.mbReleaseGroupTitle) {
        caaPromises.push(
          queryMusicBrainzReleaseGroupCover(mbArtist, canonicalHint.mbReleaseGroupTitle, mbTitle)
        );
      }

      const [mbRecs, mbRgHit] = await Promise.all(caaPromises);
      if (Array.isArray(mbRecs)) {
        mbCandidatesCache = mbRecs;
        allCandidates.push(...mbRecs);
        for (const mbCand of mbRecs.slice(0, 3)) {
          if (!mbCand.artworkUrl && (mbCand.mbReleaseGroupId || mbCand.mbReleaseId)) {
            const artUrl = await fetchCoverArtArchiveUrl(mbCand);
            if (artUrl) {
              mbCand.artworkUrl = artUrl;
              scoreCandidate(mbCand, parsedForMatch, primaryQuery, canonicalHint);
            }
          }
        }
      }
      if (mbRgHit && mbRgHit.artworkUrl) {
        allCandidates.push(mbRgHit);
        scoreCandidate(mbRgHit, parsedForMatch, primaryQuery, canonicalHint);
      }
      bestCandidate = pickCanonicalCandidate(allCandidates, canonicalHint);
    }

    const bestScore = bestCandidate ? bestCandidate._score : -999;

    const manualYearPreCheck = getLockedYear(track);
    const overrideCheck = findGenreOverride({
      rawName: track.name,
      title: bestCandidate ? bestCandidate.title : cleanTitle,
      artist: bestCandidate ? bestCandidate.artist : primaryArtist
    });
    const hasLockedYear = Boolean(manualYearPreCheck || (overrideCheck && overrideCheck.year));

    const prefAlbumName = (canonicalHint && canonicalHint.preferredAlbum) || "";
    let yearResult = hasLockedYear
      ? { year: manualYearPreCheck || overrideCheck.year, yearConfidence: "locked", yearSource: manualYearPreCheck ? "manual" : "override" }
      : evaluateYearConsensus(allCandidates, {
          parsed: parsedForMatch,
          targetHints,
          fileDurationSec: track.fileDurationSec || 0,
          preferredAlbum: prefAlbumName
        });

    if (!hasLockedYear && yearResult.yearConfidence !== "verified") {
      const mbArtist =
        (targetHints && targetHints.artist) ||
        primaryArtist ||
        (bestCandidate && bestScore >= 75 ? bestCandidate.artist : "");
      const mbTitle = (targetHints && targetHints.title) || cleanTitle;
      const fallbackPromises = [
        mbCandidatesCache
          ? Promise.resolve(mbCandidatesCache)
          : queryMusicBrainz(mbArtist, mbTitle, prefAlbumName)
      ];
      if (canonicalHint && canonicalHint.allowCompilation && primaryArtist && cleanTitle) {
        const standardItunesQuery = `${primaryArtist} ${cleanTitle}`.trim();
        if (standardItunesQuery !== primaryQuery) {
          fallbackPromises.push(queryItunes(standardItunesQuery).catch(() => []));
        }
      }
      const [mbCandidates, extraItunes] = await Promise.all(fallbackPromises);
      if (Array.isArray(mbCandidates) && mbCandidates.length > 0 && !mbCandidatesCache) {
        allCandidates.push(...mbCandidates);
      }
      if (Array.isArray(extraItunes) && extraItunes.length > 0) {
        allCandidates.push(...extraItunes);
      }
      if ((mbCandidates && mbCandidates.length > 0) || (extraItunes && extraItunes.length > 0)) {
        yearResult = evaluateYearConsensus(allCandidates, {
          parsed: parsedForMatch,
          targetHints,
          fileDurationSec: track.fileDurationSec || 0,
          preferredAlbum: prefAlbumName
        });
      }
    }

    let resolved;
    if (bestCandidate && bestScore >= 40 && bestCandidate._titleMatched !== false) {
      const candPrimaryNorm = normalizeText(extractPrimaryArtist(bestCandidate.artist));
      const candTitleNorm = normalizeText(stripVariantParentheses(stripFeaturing(bestCandidate.title)));

      const itunesGenres = Array.from(
        new Set(
          allCandidates
            .filter(
              (c) =>
                c.provider === "itunes" &&
                c.genre &&
                (hasArtistMatch(normalizeText(extractPrimaryArtist(c.artist)), candPrimaryNorm) ||
                  isStrictTrackMatch(c, parsedForMatch, targetHints)) &&
                (!candTitleNorm ||
                  hasWholePhrase(normalizeText(stripVariantParentheses(stripFeaturing(c.title))), candTitleNorm) ||
                  hasWholePhrase(candTitleNorm, normalizeText(stripVariantParentheses(stripFeaturing(c.title)))))
            )
            .map((c) => c.genre)
        )
      );

      const deezerGenres = Array.from(
        new Set(
          allCandidates
            .filter(
              (c) =>
                c.provider === "deezer" &&
                Array.isArray(c._dzGenres) &&
                c._dzGenres.length > 0 &&
                (hasArtistMatch(normalizeText(extractPrimaryArtist(c.artist)), candPrimaryNorm) ||
                  isStrictTrackMatch(c, parsedForMatch, targetHints))
            )
            .flatMap((c) => c._dzGenres)
        )
      );

      let genreRaw = bestCandidate.genre || deezerGenres[0] || itunesGenres[0] || "";
      if (bestCandidate.provider === "deezer" && bestCandidate._dzGenres && bestCandidate._dzGenres.length > 0) {
        genreRaw = bestCandidate._dzGenres[0];
      }

      const cleanAlbum = normalizeAlbumTitle(bestCandidate.album) || bestCandidate.album || "Single";

      resolved = {
        title: bestCandidate.title || cleanTitle || parsed.title,
        artist: bestCandidate.artist || primaryArtist || parsed.artist || "Unknown Artist",
        album: cleanAlbum,
        artworkUrl: bestCandidate.artworkUrl,
        year: yearResult.year,
        releaseYear: yearResult.year,
        yearSource: yearResult.yearSource,
        yearConfidence: yearResult.yearConfidence,
        genreRaw,
        itunesGenres,
        deezerGenres,
        genre: "",
        genreOrder: 999,
        durationSec: bestCandidate.durationSec || 0,
        provider: bestCandidate.provider,
        matchScore: bestScore,
        yearCandidates: allCandidates
          .filter((c) => c.releaseYear && !isCompilationOrReissueAlbum(c.album, c.artist, c.albumArtist, cleanTitle))
          .slice(0, 12)
          .map((c) => ({
            provider: c.provider,
            title: c.title,
            artist: c.artist,
            album: c.album,
            releaseYear: c.releaseYear,
            durationSec: c.durationSec || 0
          }))
      };
    } else {
      resolved = {
        title: (canonicalHint && canonicalHint.canonicalTitle) || parsed.title || parsed.rawBase,
        artist: (canonicalHint && canonicalHint.canonicalArtist) || parsed.artist || "Unknown Artist",
        album: "Personal Collection",
        artworkUrl: "",
        year: yearResult.year,
        releaseYear: yearResult.year,
        yearSource: yearResult.yearSource,
        yearConfidence: yearResult.yearConfidence,
        genreRaw: "",
        itunesGenres: [],
        deezerGenres: [],
        genre: "",
        genreOrder: 999,
        durationSec: 0,
        provider: "filename",
        matchScore: 0,
        yearCandidates: []
      };
    }

    applyFinalYearAndGenreGovernance(track, parsed, resolved);

    if (resolved.artworkUrl) {
      metaCache[cacheKey] = {
        cachedAt: Date.now(),
        data: resolved
      };
      saveMetaCache(metaCache);
    }

    return { parsed, resolved };
  }

  function reverifyYearWithDuration(track, actualDurationSec) {
    if (!track || !actualDurationSec || actualDurationSec < 10) return null;
    if (track.yearConfidence === "locked" || track.yearConfidence === "verified") return null;

    const parsed = parseTrackFilename(track.name);
    const cacheKey = track.customSearchQuery || parsed.rawBase.toLowerCase();
    const cached = metaCache[cacheKey] && metaCache[cacheKey].data;
    const candidates = (cached && Array.isArray(cached.yearCandidates) ? cached.yearCandidates : track.yearCandidates) || [];
    if (candidates.length === 0) return null;

    const result = evaluateYearConsensus(candidates, {
      parsed,
      targetHints: track.artist && track.title ? { artist: track.artist, title: track.title } : null,
      fileDurationSec: actualDurationSec
    });

    if (result.yearConfidence === "verified" && result.year) {
      if (cached) {
        cached.year = result.year;
        cached.releaseYear = result.year;
        cached.yearConfidence = "verified";
        cached.yearSource = result.yearSource;
        saveMetaCache(metaCache);
      }
      return result;
    }
    return null;
  }

  function getNetworkProfile() {
    const conn =
      typeof navigator !== "undefined" &&
      (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
    const saveData = Boolean(conn && conn.saveData);
    const effectiveType = String((conn && conn.effectiveType) || "4g").toLowerCase();
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return {
      offline,
      saveData,
      effectiveType,
      constrained:
        offline || saveData || effectiveType === "slow-2g" || effectiveType === "2g" || effectiveType === "3g"
    };
  }

  function isConstrainedNetwork() {
    return getNetworkProfile().constrained;
  }

  function waitWithAbort(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      }
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }

  async function fetchWithRetry(
    url,
    fetchOptions = {},
    { retries = 3, timeoutMs = 13500, backoffMs = [700, 1500, 2800], signal = null } = {}
  ) {
    let lastError = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal && signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const attemptController = new AbortController();
      let timedOut = false;
      const timeoutTimer = setTimeout(() => {
        timedOut = true;
        attemptController.abort();
      }, timeoutMs);

      const onExternalAbort = () => {
        attemptController.abort();
      };
      if (signal) {
        signal.addEventListener("abort", onExternalAbort, { once: true });
      }

      try {
        const res = await fetch(url, {
          ...fetchOptions,
          signal: attemptController.signal
        });
        if (!res.ok) {
          const err = new Error(`HTTP ${res.status}`);
          err.status = res.status;
          const retryableStatus = res.status === 408 || res.status === 429 || res.status >= 500;
          if (!retryableStatus || attempt >= retries) {
            throw err;
          }
          lastError = err;
        } else {
          return res;
        }
      } catch (err) {
        if (signal && signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        if (err && typeof err.status === "number" && err.status !== 408 && err.status !== 429 && err.status < 500) {
          throw err;
        }
        lastError = timedOut ? new Error(`Request timed out after ${timeoutMs}ms`) : err;
        if (attempt >= retries) {
          throw lastError;
        }
      } finally {
        clearTimeout(timeoutTimer);
        if (signal) {
          signal.removeEventListener("abort", onExternalAbort);
        }
      }

      const delay = Array.isArray(backoffMs)
        ? backoffMs[Math.min(attempt, backoffMs.length - 1)]
        : 700 * Math.pow(2, attempt);
      await waitWithAbort(delay, signal);
    }

    throw lastError || new Error("Network request failed after retries");
  }

  function peekCachedTrackMetadata(track) {
    if (!track || !track.name) return null;
    const parsed = parseTrackFilename(track.name);
    const cacheKey = track.customSearchQuery || parsed.rawBase.toLowerCase();
    const entry = metaCache[cacheKey];
    if (entry && Date.now() - entry.cachedAt < CACHE_TTL_MS && entry.data && entry.data.artworkUrl) {
      const cachedData = { ...entry.data };
      applyFinalYearAndGenreGovernance(track, parsed, cachedData);
      return { parsed, resolved: cachedData };
    }
    return null;
  }

  function isAudioResource(item) {
    if (!item || item.type !== "file") return false;
    if (item.media_type === "audio") return true;
    if (item.mime_type && item.mime_type.startsWith("audio/")) return true;
    const ext = (item.name || "").split(".").pop().toLowerCase();
    return AUDIO_EXTENSIONS.has(ext);
  }

  async function fetchYandexFolder(publicKey, options = {}) {
    const cleanKey = (publicKey || "").trim();
    if (!cleanKey) {
      throw new Error("Please enter a valid Yandex Disk folder link.");
    }

    const signal = options.signal || null;
    const limit = 100;
    let offset = 0;
    let folderName = "Yandex Music Vault";
    let allItems = [];
    let total = 0;

    do {
      const apiUrl =
        `https://cloud-api.yandex.net/v1/disk/public/resources?public_key=${encodeURIComponent(cleanKey)}` +
        `&limit=${limit}&offset=${offset}`;
      let res;
      try {
        res = await fetchWithRetry(
          apiUrl,
          { referrerPolicy: "no-referrer" },
          { retries: 3, timeoutMs: 13500, backoffMs: [700, 1500, 2800], signal }
        );
      } catch (err) {
        if (err && typeof err.status === "number") {
          throw new Error(`Yandex Disk API returned HTTP ${err.status}`);
        }
        throw err;
      }
      const data = await res.json();

      if (offset === 0 && data.name) {
        folderName = data.name;
      }

      if (data.type === "file") {
        allItems = [data];
        total = 1;
        break;
      }

      const embedded = data._embedded || {};
      const items = Array.isArray(embedded.items) ? embedded.items : [];
      total = typeof embedded.total === "number" ? embedded.total : items.length;
      allItems.push(...items);
      offset += items.length;

      if (items.length === 0) break;
    } while (offset < total);

    const audioFiles = allItems.filter(isAudioResource);

    return {
      publicKey: cleanKey,
      folderName,
      fetchedAt: Date.now(),
      tracks: audioFiles.map((item) => {
        const parsed = parseTrackFilename(item.name);
        return {
          id: `${cleanKey}::${item.path || item.name}`,
          publicKey: cleanKey,
          path: item.path || "",
          name: item.name,
          mimeType: item.mime_type || "audio/mpeg",
          size: item.size || 0,
          streamUrl: item.file || "",
          streamFetchedAt: Date.now(),
          parsed,
          title: cleanDisplayTitle(parsed.title),
          artist: parsed.artist || "Unknown Artist",
          album: "Loading album...",
          artworkUrl: "",
          year: "",
          releaseYear: "",
          yearSource: "none",
          yearConfidence: "unverified",
          genre: "",
          durationSec: 0,
          versionTag: parsed.versionTag,
          metadataLoaded: false
        };
      })
    };
  }

  async function getFreshStreamUrl(publicKey, path, options = {}) {
    const endpoint =
      `https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=${encodeURIComponent(publicKey)}` +
      (path ? `&path=${encodeURIComponent(path)}` : "");
    const retries = Number.isInteger(options.retries) ? options.retries : 5;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 15000;
    const backoffMs = Array.isArray(options.backoffMs)
      ? options.backoffMs
      : [800, 1600, 3200, 6000, 8000];
    let res;
    try {
      res = await fetchWithRetry(
        endpoint,
        { referrerPolicy: "no-referrer" },
        { retries, timeoutMs, backoffMs, signal: options.signal || null }
      );
    } catch (err) {
      if (err && typeof err.status === "number") {
        const wrapped = new Error(`Failed to refresh audio stream URL (HTTP ${err.status})`);
        wrapped.status = err.status;
        wrapped.isTerminal = err.status === 404 || err.status === 410;
        throw wrapped;
      }
      throw err;
    }
    const data = await res.json();
    if (!data.href) {
      throw new Error("Yandex Disk did not return a playable stream href.");
    }
    return data.href;
  }

  global.MusicAPI = {
    fetchYandexFolder,
    getFreshStreamUrl,
    fetchWithRetry,
    resolveTrackMetadata,
    peekCachedTrackMetadata,
    reverifyYearWithDuration,
    parseTrackFilename,
    cleanDisplayTitle,
    clearMetaCache,
    normalizeGenre,
    normalizeAlbumTitle,
    extractPrimaryArtist,
    resolveGenreGroup,
    getLockedYear,
    setLockedYear,
    loadLockedYearsMap,
    isValidReleaseYear,
    isConstrainedNetwork,
    getNetworkProfile,
    GENRE_GROUPS
  };
})(window);

/**
 * Cloud Music Vault — Main Application Controller
 * Minimalist logo-free layout, Quick Picks focal Home, 60fps compositor animations,
 * mobile-first ergonomics, and 100% preserved Yandex Disk & Immersive Stage logic.
 */
(function () {
  const DEFAULT_YANDEX_URL = "https://disk.yandex.com/d/CEZQUrxUbWESNg";
  const STATE_KEY = "am_vault_state_v1";
  const LIBRARY_SNAPSHOT_KEY = "am_vault_library_snapshot_v1";
  const AUDIO_CACHE_NAME = "am_vault_audio_cache_v1";
  const AUDIO_CACHE_LRU_KEY = "am_vault_audio_cache_lru_v1";
  const AUDIO_CACHE_MAX_BYTES = 500 * 1024 * 1024;
  const YANDEX_CORS_BLOCKED_KEY = "am_vault_yandex_cors_blocked_until";
  const YANDEX_CORS_BLOCK_TTL_MS = 1000 * 60 * 30;
  const SILENT_WAV_DATA_URI =
    "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
  const VOLUME_DEFAULT_VERSION = 1;
  const STREAM_MAX_AGE_MS = 1000 * 60 * 20;
  const COLLECTION_NAV_LABEL = "Library";
  const HOME_FEATURED_ARTIST = "Pastel Ghost";

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const whole = Math.floor(sec);
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function loadPersistedState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  const saved = loadPersistedState() || {};
  const needsVolumeDefaultReset = saved.volumeDefaultVersion !== VOLUME_DEFAULT_VERSION;

  const state = {
    sources:
      Array.isArray(saved.sources) && saved.sources.length > 0
        ? saved.sources
        : [{ url: DEFAULT_YANDEX_URL, name: "Yandex Favorites" }],
    activeSourceUrl: saved.activeSourceUrl || DEFAULT_YANDEX_URL,
    favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
    playlists: Array.isArray(saved.playlists) ? saved.playlists : [],
    recentlyPlayed: Array.isArray(saved.recentlyPlayed) ? saved.recentlyPlayed : [],
    customQueries: saved.customQueries && typeof saved.customQueries === "object" ? saved.customQueries : {},
    customMetaOverrides:
      saved.customMetaOverrides && typeof saved.customMetaOverrides === "object" ? saved.customMetaOverrides : {},
    durations: saved.durations && typeof saved.durations === "object" ? saved.durations : {},
    volume: needsVolumeDefaultReset
      ? 1
      : typeof saved.volume === "number"
      ? Math.max(0, Math.min(1, saved.volume))
      : 1,
    muted: Boolean(saved.muted),
    shuffle: Boolean(saved.shuffle),
    repeatMode: saved.repeatMode === "one" ? "one" : "off",
    lastTrackKey: typeof saved.lastTrackKey === "string" ? saved.lastTrackKey : "",
    lastPosition: typeof saved.lastPosition === "number" && saved.lastPosition >= 0 ? saved.lastPosition : 0,

    // Runtime state
    tracks: [],
    queue: [],
    queueIndex: -1,
    currentTrackId: null,
    pendingResumePosition: 0,
    currentView: "home", // home | songs | favorites | albums | playlists | album-detail | playlist-detail
    selectedAlbumKey: null,
    selectedPlaylistId: null,
    selectedGenreFilter: "All",
    homeMoodFilter: "All",
    albumsArtistFilter: "",
    songsArtistFilter: "",
    searchQuery: "",
    isLoadingLibrary: true,
    syncError: null,
    usingOfflineSnapshot: false,
    needsBackgroundSync: false,
    immersiveOpen: false,
    queueDrawerOpen: false,
    playRequestToken: 0,
    isDraggingScrubber: false,
    draggingTarget: null,
    retryCountForTrack: 0
  };

  function persistState() {
    try {
      localStorage.setItem(
        STATE_KEY,
        JSON.stringify({
          sources: state.sources,
          activeSourceUrl: state.activeSourceUrl,
          favorites: state.favorites,
          playlists: state.playlists,
          recentlyPlayed: state.recentlyPlayed.slice(0, 18),
          customQueries: state.customQueries,
          customMetaOverrides: state.customMetaOverrides,
          durations: state.durations,
          volume: state.volume,
          volumeDefaultVersion: VOLUME_DEFAULT_VERSION,
          muted: state.muted,
          shuffle: state.shuffle,
          repeatMode: state.repeatMode,
          lastTrackKey: state.lastTrackKey,
          lastPosition: state.lastPosition
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  if (needsVolumeDefaultReset) {
    persistState();
  }

  // DOM References
  const el = {
    audio: document.getElementById("audio-player"),
    immersiveCanvas: document.getElementById("immersive-stage-canvas"),
    viewRoot: document.getElementById("view-root"),
    loadingState: document.getElementById("loading-state"),
    loadingCaption: document.getElementById("loading-caption"),
    topbar: document.querySelector(".topbar"),
    topbarTitle: document.getElementById("topbar-title"),
    navCollectionLabel: document.getElementById("nav-collection-label"),
    btnNavBack: document.getElementById("btn-nav-back"),
    btnNavForward: document.getElementById("btn-nav-forward"),
    searchInput: document.getElementById("search-input"),
    mobileSearchInput: document.getElementById("mobile-search-input"),
    searchClearBtn: document.getElementById("search-clear-btn"),
    mobileSearchClearBtn: document.getElementById("mobile-search-clear-btn"),
    badgeAllCount: document.getElementById("badge-all-count"),
    badgeFavCount: document.getElementById("badge-fav-count"),
    badgeAlbumCount: document.getElementById("badge-album-count"),
    sidebarNav: document.getElementById("sidebar-nav"),
    navIndicator: document.getElementById("nav-sliding-indicator"),
    mainStage: document.getElementById("main-stage"),
    contentContainer: document.getElementById("content-container"),
    sidebarPlaylists: document.getElementById("sidebar-playlists"),
    networkStatusPill: document.getElementById("network-status-pill"),
    networkStatusText: document.getElementById("network-status-text"),
    btnResync: document.getElementById("btn-resync"),
    btnOpenStage: document.getElementById("btn-open-stage"),
    btnViewPlaylists: document.getElementById("btn-view-playlists"),
    btnNewPlaylist: document.getElementById("btn-new-playlist"),

    // Bottom Player Bar
    miniProgressTrack: document.getElementById("mini-progress-track"),
    miniProgressFill: document.getElementById("mini-progress-fill"),
    miniExpandTrigger: document.getElementById("mini-expand-trigger"),
    miniArtWrap: document.querySelector(".mini-art-wrap"),
    miniArt: document.getElementById("mini-art"),
    miniMeta: document.querySelector(".mini-meta"),
    miniTitle: document.getElementById("mini-title"),
    miniSubtitle: document.getElementById("mini-subtitle"),
    miniFavBtn: document.getElementById("mini-fav-btn"),
    miniAddPlBtn: document.getElementById("mini-add-pl-btn"),
    miniShuffleBtn: document.getElementById("mini-shuffle-btn"),
    miniPrevBtn: document.getElementById("mini-prev-btn"),
    miniPlayBtn: document.getElementById("mini-play-btn"),
    miniNextBtn: document.getElementById("mini-next-btn"),
    miniRepeatBtn: document.getElementById("mini-repeat-btn"),
    miniScrubber: document.getElementById("mini-scrubber"),
    miniScrubberFill: document.getElementById("mini-scrubber-fill"),
    miniScrubberThumbPos: document.getElementById("mini-scrubber-thumb-pos"),
    miniScrubberThumb: document.getElementById("mini-scrubber-thumb"),
    miniScrubberTooltip: document.getElementById("mini-scrubber-tooltip"),
    miniTimeCurrent: document.getElementById("mini-time-current"),
    miniTimeRemaining: document.getElementById("mini-time-remaining"),
    miniMuteBtn: document.getElementById("mini-mute-btn"),
    miniVolumeControl: document.getElementById("mini-volume-control"),
    miniVolumeSlider: document.getElementById("mini-volume-slider"),
    miniQueueBtn: document.getElementById("mini-queue-btn"),
    miniStageExpandBtn: document.getElementById("mini-stage-expand-btn"),

    // Immersive Stage
    immersiveStage: document.getElementById("immersive-stage"),
    immersiveBody: document.getElementById("immersive-body"),
    stageCloseBtn: document.getElementById("stage-close-btn"),
    stageQueueToggle: document.getElementById("stage-queue-toggle"),
    stageArtworkFrame: document.querySelector(".stage-artwork-frame"),
    stageArt: document.getElementById("stage-art"),
    stageTitleMarquee: document.getElementById("stage-title-marquee"),
    stageTitleTrack: document.getElementById("stage-title-track"),
    stageTitle: document.getElementById("stage-title"),
    stageTitleClone: document.getElementById("stage-title-clone"),
    stageArtist: document.getElementById("stage-artist"),
    stageFavBtn: document.getElementById("stage-fav-btn"),
    stageAddPlaylistBtn: document.getElementById("stage-add-playlist-btn"),
    stageAlbumPill: document.getElementById("stage-album-pill"),
    stageScrubber: document.getElementById("stage-scrubber"),
    stageScrubberBuffer: document.getElementById("stage-scrubber-buffer"),
    stageScrubberFill: document.getElementById("stage-scrubber-fill"),
    stageScrubberThumbPos: document.getElementById("stage-scrubber-thumb-pos"),
    stageScrubberThumb: document.getElementById("stage-scrubber-thumb"),
    stageScrubberTooltip: document.getElementById("stage-scrubber-tooltip"),
    stageTimeCurrent: document.getElementById("stage-time-current"),
    stageTimeRemaining: document.getElementById("stage-time-remaining"),
    stageShuffleBtn: document.getElementById("stage-shuffle-btn"),
    stagePrevBtn: document.getElementById("stage-prev-btn"),
    stagePlayBtn: document.getElementById("stage-play-btn"),
    stageNextBtn: document.getElementById("stage-next-btn"),
    stageRepeatBtn: document.getElementById("stage-repeat-btn"),
    stageVolumeSlider: document.getElementById("stage-volume-slider"),
    stageQueueList: document.getElementById("stage-queue-list"),
    queueCount: document.getElementById("queue-count"),

    // Modal & Toasts
    modalBackdrop: document.getElementById("modal-backdrop"),
    modalTitle: document.getElementById("modal-title"),
    modalBody: document.getElementById("modal-body"),
    modalCloseBtn: document.getElementById("modal-close-btn"),
    toastStack: document.getElementById("toast-stack")
  };

  if (el.navCollectionLabel) {
    el.navCollectionLabel.textContent = COLLECTION_NAV_LABEL;
  }

  // Initialize Stage-only Fluid Engine
  const stageEngine = new window.AmbientStageEngine(el.immersiveCanvas);

  // =========================================================================
  // Toast & Modal Helpers
  // =========================================================================
  function showToast(message) {
    const node = document.createElement("div");
    node.className = "toast";
    node.textContent = message;
    el.toastStack.appendChild(node);
    setTimeout(() => {
      node.style.opacity = "0";
      node.style.transform = "translate3d(0, -8px, 0)";
      node.style.transition = "opacity 0.25s ease, transform 0.25s ease";
      setTimeout(() => node.remove(), 260);
    }, 2800);
  }

  function openModal(title, htmlContent) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = htmlContent;
    el.modalBackdrop.hidden = false;
  }

  function closeModal() {
    el.modalBackdrop.hidden = true;
    el.modalBody.innerHTML = "";
  }

  el.modalCloseBtn.addEventListener("click", closeModal);
  el.modalBackdrop.addEventListener("click", (e) => {
    if (e.target === el.modalBackdrop) closeModal();
  });

  // =========================================================================
  // Helpers: Artwork Fade-In Cache, Optimal Sizing, Network Badge, Scroll
  // =========================================================================
  const loadedImageUrls = new Set();
  const playbackUiWaitState = {
    active: false,
    status: "",
    label: "",
    title: "",
    visible: false,
    since: 0,
    revealTimer: null
  };

  function setPlaybackUiWaitState(active, { status = "", label = "", title = "", immediate = false } = {}) {
    if (!active) {
      if (playbackUiWaitState.revealTimer !== null) {
        clearTimeout(playbackUiWaitState.revealTimer);
        playbackUiWaitState.revealTimer = null;
      }
      if (!playbackUiWaitState.active && !playbackUiWaitState.visible) return;
      playbackUiWaitState.active = false;
      playbackUiWaitState.visible = false;
      playbackUiWaitState.status = "";
      playbackUiWaitState.label = "";
      playbackUiWaitState.title = "";
      playbackUiWaitState.since = 0;
      syncNetworkStatusUI();
      return;
    }

    const wasActive = playbackUiWaitState.active;
    playbackUiWaitState.active = true;
    playbackUiWaitState.status = status;
    playbackUiWaitState.label = label;
    playbackUiWaitState.title = title;
    if (!wasActive) {
      playbackUiWaitState.since = performance.now();
    }

    if (immediate || playbackUiWaitState.visible || performance.now() - playbackUiWaitState.since >= 1500) {
      if (playbackUiWaitState.revealTimer !== null) {
        clearTimeout(playbackUiWaitState.revealTimer);
        playbackUiWaitState.revealTimer = null;
      }
      playbackUiWaitState.visible = true;
      syncNetworkStatusUI();
      return;
    }

    if (playbackUiWaitState.revealTimer === null) {
      const delay = Math.max(50, 1500 - (performance.now() - playbackUiWaitState.since));
      playbackUiWaitState.revealTimer = setTimeout(() => {
        playbackUiWaitState.revealTimer = null;
        if (!playbackUiWaitState.active) return;
        playbackUiWaitState.visible = true;
        syncNetworkStatusUI();
      }, delay);
    }
  }

  function syncNetworkStatusUI() {
    if (!el.networkStatusPill || !el.networkStatusText) return;
    if (playbackUiWaitState.active && playbackUiWaitState.visible) {
      el.networkStatusPill.hidden = false;
      el.networkStatusPill.dataset.status = playbackUiWaitState.status || "buffering";
      el.networkStatusText.textContent = playbackUiWaitState.label || "Buffering…";
      el.networkStatusPill.title = playbackUiWaitState.title || playbackUiWaitState.label || "Playback status";
      return;
    }
    if (state.usingOfflineSnapshot) {
      el.networkStatusPill.hidden = false;
      el.networkStatusPill.dataset.status = "offline-cache";
      el.networkStatusText.textContent = "Offline cache";
      el.networkStatusPill.title = "Showing saved library — tap to retry sync";
      return;
    }
    el.networkStatusPill.hidden = true;
    delete el.networkStatusPill.dataset.status;
  }

  function getDisplayArtworkUrl(rawUrl) {
    if (!rawUrl) return "";
    if (loadedImageUrls.has(rawUrl)) return rawUrl;

    const net = window.MusicAPI && window.MusicAPI.getNetworkProfile
      ? window.MusicAPI.getNetworkProfile()
      : { constrained: false, saveData: false, effectiveType: "4g" };
    if (!net.constrained) return rawUrl;

    let optimized = rawUrl;
    if (/\/\d+x\d+bb\./i.test(optimized)) {
      optimized = optimized.replace(/\/\d+x\d+bb\./i, "/300x300bb.");
    } else if (/\/(?:1000x1000|500x500)-/i.test(optimized)) {
      const targetDim = net.saveData || net.effectiveType === "slow-2g" || net.effectiveType === "2g"
        ? "/250x250-"
        : "/500x500-";
      optimized = optimized.replace(/\/(?:1000x1000|500x500)-/i, targetDim);
    }
    return optimized;
  }

  function isArtworkLoaded(rawUrl) {
    if (!rawUrl) return false;
    return loadedImageUrls.has(rawUrl) || loadedImageUrls.has(getDisplayArtworkUrl(rawUrl));
  }

  function renderArtImgHTML(url, alt = "", extraAttrs = "") {
    const resolvedUrl = getDisplayArtworkUrl(url);
    if (!resolvedUrl) return "";
    const isLoaded = loadedImageUrls.has(resolvedUrl) || loadedImageUrls.has(url);
    const hasDecoding = /\bdecoding\s*=/i.test(extraAttrs);
    const isLazy = /\bloading\s*=\s*["']lazy["']/i.test(extraAttrs);
    const isHighPriority = /\bfetchpriority\s*=\s*["']high["']/i.test(extraAttrs);
    const audioBusy = typeof isAudioTransferBusy === "function" && isAudioTransferBusy();
    const constrained = window.MusicAPI && window.MusicAPI.isConstrainedNetwork && window.MusicAPI.isConstrainedNetwork();
    const lowPriority =
      isLazy && (constrained || audioBusy) && !/\bfetchpriority\s*=/i.test(extraAttrs)
        ? ' fetchpriority="low"'
        : "";
    const srcAttr = !isLoaded && audioBusy && !isHighPriority
      ? `data-deferred-src="${escapeHtml(resolvedUrl)}"`
      : `src="${escapeHtml(resolvedUrl)}"`;
    return `<img class="art-img${isLoaded ? " is-loaded" : ""}" ${srcAttr} alt="${escapeHtml(
      alt
    )}"${hasDecoding ? "" : ' decoding="async"'}${lowPriority} ${extraAttrs} crossorigin="anonymous" />`;
  }

  function hydrateArtworkImages(rootEl) {
    if (!rootEl) return;
    const audioBusy = typeof isAudioTransferBusy === "function" && isAudioTransferBusy();
    rootEl.querySelectorAll("img.art-img").forEach((img) => {
      const wrap = img.parentElement;
      if (!audioBusy && img.dataset.deferredSrc && !img.getAttribute("src")) {
        img.setAttribute("src", img.dataset.deferredSrc);
        delete img.dataset.deferredSrc;
      }
      const src = img.getAttribute("src") || "";
      if (!src) return;

      if (loadedImageUrls.has(src) || (img.complete && img.naturalWidth > 0)) {
        loadedImageUrls.add(src);
        img.classList.add("is-loaded");
        if (wrap) {
          wrap.classList.add("art-loaded");
          wrap.classList.remove("has-art-pending");
        }
        return;
      }

      if (img.dataset.artBound) return;
      img.dataset.artBound = "1";

      const onLoad = () => {
        loadedImageUrls.add(src);
        img.classList.add("is-loaded");
        if (wrap) {
          wrap.classList.add("art-loaded");
          wrap.classList.remove("has-art-pending");
        }
      };

      const onError = () => {
        if (wrap) wrap.classList.remove("has-art-pending");
      };

      img.addEventListener("load", onLoad, { once: true });
      img.addEventListener("error", onError, { once: true });
    });
  }

  function flushDeferredArtworkImages() {
    if (typeof isAudioTransferBusy === "function" && isAudioTransferBusy()) return;
    if (document.querySelector("img.art-img[data-deferred-src]")) {
      hydrateArtworkImages(document);
    }
  }

  function triggerOneShotAnimation(node, className) {
    if (!node) return;
    node.classList.remove(className);
    void node.offsetWidth;
    node.classList.add(className);
    node.addEventListener(
      "animationend",
      (e) => {
        if (e.target === node) node.classList.remove(className);
      },
      { once: true }
    );
  }

  let isTopbarScrolled = false;
  function syncTopbarScrolled() {
    if (!el.topbar || !el.mainStage) return;
    const scrolled = el.mainStage.scrollTop > 8;
    if (scrolled !== isTopbarScrolled) {
      isTopbarScrolled = scrolled;
      el.topbar.classList.toggle("is-scrolled", scrolled);
    }
  }

  if (el.mainStage) {
    el.mainStage.addEventListener("scroll", syncTopbarScrolled, { passive: true });
    syncTopbarScrolled();
  }

  // =========================================================================
  // Helpers: Favorites, Track Lookup, Albums Grouping
  // =========================================================================
  function getTrackFavKey(track) {
    return track.name ? track.name.trim().toLowerCase() : track.id;
  }

  function isFavorite(track) {
    if (!track) return false;
    const key = getTrackFavKey(track);
    return state.favorites.includes(key) || state.favorites.includes(track.id);
  }

  function toggleFavorite(track) {
    if (!track) return;
    const key = getTrackFavKey(track);
    const exists = isFavorite(track);
    const isAdding = !exists;
    if (exists) {
      state.favorites = state.favorites.filter((f) => f !== key && f !== track.id);
    } else {
      state.favorites.push(key);
    }
    persistState();
    updateFavoriteIndicators();
    renderSidebarPlaylists();

    if (track.id === state.currentTrackId) {
      if (isAdding) {
        triggerOneShotAnimation(el.miniFavBtn, "fav-pop");
        triggerOneShotAnimation(el.stageFavBtn, "fav-pop");
      } else {
        el.miniFavBtn?.classList.remove("fav-pop");
        el.stageFavBtn?.classList.remove("fav-pop");
      }
    }

    if (state.currentView === "favorites") {
      renderCurrentView();
    } else {
      document.querySelectorAll(`.fav-btn[data-track-id="${CSS.escape(track.id)}"]`).forEach((btn) => {
        btn.classList.toggle("is-fav", isAdding);
        if (isAdding) {
          triggerOneShotAnimation(btn, "fav-pop");
        } else {
          btn.classList.remove("fav-pop");
        }
      });
    }
  }

  function getTrackById(id) {
    return state.tracks.find((t) => t.id === id) || null;
  }

  function getCurrentTrack() {
    return state.currentTrackId ? getTrackById(state.currentTrackId) : null;
  }

  function getFavoriteTracks() {
    return state.tracks.filter(isFavorite);
  }

  function getTrackDisplayYear(track) {
    if (!track || track.yearConfidence === "unverified") return "";
    return track.year || track.releaseYear || "";
  }

  function getAlbumKey(track) {
    const rawAlbum = track.album || "Single";
    const normAlbum = window.MusicAPI.normalizeAlbumTitle
      ? window.MusicAPI.normalizeAlbumTitle(rawAlbum)
      : rawAlbum;
    const album = (normAlbum || rawAlbum).trim().toLowerCase();
    const rawArtist = track.artist || "Unknown";
    const primaryArtist = window.MusicAPI.extractPrimaryArtist
      ? window.MusicAPI.extractPrimaryArtist(rawArtist)
      : rawArtist;
    const artist = (primaryArtist || rawArtist).trim().toLowerCase();
    return `${album}::${artist}`;
  }

  function isConcreteAlbumName(albumTitle) {
    const norm = String(albumTitle || "").trim().toLowerCase();
    return Boolean(norm && norm !== "single" && norm !== "personal collection" && norm !== "loading album...");
  }

  function getGroupedAlbums() {
    const map = new Map();
    for (const track of state.tracks) {
      const key = getAlbumKey(track);
      const displayAlbum = window.MusicAPI.normalizeAlbumTitle
        ? window.MusicAPI.normalizeAlbumTitle(track.album || "Single") || track.album || "Single"
        : track.album || "Single";
      const rawArtist = track.artist || "Unknown Artist";
      const displayArtist = window.MusicAPI.extractPrimaryArtist
        ? window.MusicAPI.extractPrimaryArtist(rawArtist) || rawArtist
        : rawArtist;
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          title: displayAlbum,
          artist: displayArtist,
          year: "",
          yearConfidence: "unverified",
          genre: track.genre || "",
          artworkUrl: track.artworkUrl || "",
          tracks: []
        };
        map.set(key, group);
      }
      if (!group.artworkUrl && track.artworkUrl) group.artworkUrl = track.artworkUrl;
      const trackYear = getTrackDisplayYear(track);
      if (trackYear) {
        if (!group.year || (track.yearConfidence === "locked" && group.yearConfidence !== "locked")) {
          group.year = trackYear;
          group.yearConfidence = track.yearConfidence || "verified";
        }
      }
      if (!group.genre && track.genre) group.genre = track.genre;
      group.tracks.push(track);
    }
    return Array.from(map.values());
  }

  function artistMatchesName(artistStr, targetArtist) {
    if (!artistStr || !targetArtist) return false;
    const normTarget = targetArtist.trim().toLowerCase();
    const normArtist = artistStr.trim().toLowerCase();
    if (normArtist === normTarget) return true;
    const parts = normArtist.split(/\s*(?:,|&|feat\.?|ft\.?|featuring|x)\s*/i).map((s) => s.trim());
    return parts.includes(normTarget) || normArtist.includes(normTarget);
  }

  function albumMatchesArtist(album, targetArtist) {
    if (!album || !targetArtist) return false;
    if (artistMatchesName(album.artist, targetArtist)) return true;
    return album.tracks.some((t) => artistMatchesName(t.artist, targetArtist));
  }

  function filterTracks(list) {
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album || "").toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q)
    );
  }

  function updateSidebarBadges() {
    el.badgeAllCount.textContent = String(state.tracks.length);
    el.badgeFavCount.textContent = String(getFavoriteTracks().length);
    el.badgeAlbumCount.textContent = String(getGroupedAlbums().length);
  }

  function getUniqueArtworks(tracks, max = 4) {
    const urls = [];
    for (const t of tracks) {
      if (t && t.artworkUrl && !urls.includes(t.artworkUrl)) {
        urls.push(t.artworkUrl);
        if (urls.length >= max) break;
      }
    }
    return urls;
  }

  // =========================================================================
  // 60fps Sliding Indicators (Sidebar Nav + Home Mood Filter Bar)
  // =========================================================================
  let navIndicatorAnim = null;
  let lastNavIndicatorRect = null;
  let lastMiniTrackId = null;

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function getActiveSidebarNavButton() {
    if (!el.sidebarNav) return null;
    if (state.currentView === "playlist-detail" && state.selectedPlaylistId) {
      return el.sidebarNav.querySelector(`.nav-item[data-playlist-id="${CSS.escape(state.selectedPlaylistId)}"]`);
    }
    if (state.currentView === "album-detail" || state.currentView === "playlists") {
      return null;
    }
    return el.sidebarNav.querySelector(`.nav-item[data-view="${CSS.escape(state.currentView)}"]`);
  }

  function triggerNavIconBounce(btn) {
    if (!btn || prefersReducedMotion()) return;
    btn.classList.remove("nav-icon-bounce");
    void btn.offsetWidth;
    btn.classList.add("nav-icon-bounce");
  }

  function updateNavSlidingIndicator({ animate = true, bounceBtn = null } = {}) {
    const indicator = el.navIndicator;
    const nav = el.sidebarNav;
    if (!indicator || !nav) return;

    const activeBtn = getActiveSidebarNavButton();
    if (!activeBtn || nav.offsetParent === null) {
      if (navIndicatorAnim) {
        navIndicatorAnim.cancel();
        navIndicatorAnim = null;
      }
      indicator.style.opacity = "0";
      lastNavIndicatorRect = null;
      return;
    }

    const navRect = nav.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    const target = {
      left: Math.round(btnRect.left - navRect.left),
      top: Math.round(btnRect.top - navRect.top + nav.scrollTop),
      width: Math.round(btnRect.width),
      height: Math.round(btnRect.height)
    };

    indicator.style.width = `${target.width}px`;
    indicator.style.height = `${target.height}px`;
    indicator.style.opacity = "1";

    if (bounceBtn) {
      triggerNavIconBounce(bounceBtn);
    }

    const canAnimate = animate && lastNavIndicatorRect && !prefersReducedMotion() && typeof indicator.animate === "function";
    if (!canAnimate) {
      if (navIndicatorAnim) {
        navIndicatorAnim.cancel();
        navIndicatorAnim = null;
      }
      indicator.style.transform = `translate3d(${target.left}px, ${target.top}px, 0)`;
      lastNavIndicatorRect = target;
      return;
    }

    let startX = lastNavIndicatorRect.left;
    let startY = lastNavIndicatorRect.top;
    if (navIndicatorAnim) {
      try {
        const computed = getComputedStyle(indicator).transform;
        if (computed && computed !== "none") {
          const matrix = new DOMMatrix(computed);
          startX = matrix.m41;
          startY = matrix.m42;
        }
      } catch {
        // Fallback
      }
      navIndicatorAnim.cancel();
      navIndicatorAnim = null;
    }

    const dy = target.top - startY;
    const dx = target.left - startX;
    if (Math.abs(dy) < 1 && Math.abs(dx) < 1) {
      indicator.style.transform = `translate3d(${target.left}px, ${target.top}px, 0)`;
      lastNavIndicatorRect = target;
      return;
    }

    const stretchY = Math.min(1.16, 1 + Math.abs(dy) / 380);
    const shrinkX = Math.max(0.95, 1 - Math.abs(dy) / 900);
    const midX = startX + dx * 0.42;
    const midY = startY + dy * 0.42;

    navIndicatorAnim = indicator.animate(
      [
        { transform: `translate3d(${startX}px, ${startY}px, 0) scale(1, 1)` },
        { offset: 0.32, transform: `translate3d(${midX}px, ${midY}px, 0) scale(${shrinkX}, ${stretchY})` },
        { transform: `translate3d(${target.left}px, ${target.top}px, 0) scale(1, 1)` }
      ],
      {
        duration: 440,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards"
      }
    );

    const animRef = navIndicatorAnim;
    animRef.onfinish = () => {
      if (navIndicatorAnim !== animRef) return;
      indicator.style.transform = `translate3d(${target.left}px, ${target.top}px, 0)`;
      animRef.cancel();
      navIndicatorAnim = null;
    };

    lastNavIndicatorRect = target;
  }

  function buildMiniPlaylistThumbHTML(tracks) {
    const artworks = getUniqueArtworks(tracks, 4);
    if (artworks.length >= 4) {
      return `
        <div class="nav-playlist-collage">
          ${artworks.map((u) => renderArtImgHTML(u, "", 'loading="lazy"')).join("")}
        </div>
      `;
    }
    if (artworks.length >= 1) {
      return renderArtImgHTML(artworks[0], "", 'loading="lazy"');
    }
    return `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
      </svg>
    `;
  }

  function renderSidebarPlaylists() {
    const customRowsHtml =
      state.playlists.length > 0
        ? state.playlists
            .map((pl) => {
              const active = state.currentView === "playlist-detail" && state.selectedPlaylistId === pl.id;
              const plTracks = pl.trackIds
                .map((id) => state.tracks.find((t) => t.id === id || getTrackFavKey(t) === id))
                .filter(Boolean);
              const thumbHtml = buildMiniPlaylistThumbHTML(plTracks);
              return `
                <button class="nav-item nav-playlist-item ${active ? "active" : ""}" data-playlist-id="${escapeHtml(pl.id)}" type="button">
                  <span class="nav-playlist-thumb" aria-hidden="true">${thumbHtml}</span>
                  <span class="nav-playlist-meta">
                    <span class="nav-playlist-name">${escapeHtml(pl.name)}</span>
                    <span class="nav-playlist-sub">${plTracks.length} ${plTracks.length === 1 ? "song" : "songs"} · Playlist</span>
                  </span>
                </button>
              `;
            })
            .join("")
        : '<div class="playlist-empty-hint">Click + to curate custom playlists.</div>';

    el.sidebarPlaylists.innerHTML = customRowsHtml;
    hydrateArtworkImages(el.sidebarPlaylists);

    el.sidebarPlaylists.querySelectorAll("[data-playlist-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedPlaylistId = btn.dataset.playlistId;
        navigateTo("playlist-detail");
      });
    });

    updateNavSlidingIndicator({ animate: false });
  }

  // =========================================================================
  // Local Library Snapshot (Stale-While-Revalidate) & Last Playback Restore
  // =========================================================================
  let librarySyncAbortController = null;
  let lastPositionSavedAt = 0;

  function loadLibrarySnapshot(publicKey) {
    try {
      const raw = localStorage.getItem(LIBRARY_SNAPSHOT_KEY);
      if (!raw) return null;
      const snap = JSON.parse(raw);
      if (!snap || snap.publicKey !== publicKey || !Array.isArray(snap.tracks) || snap.tracks.length === 0) {
        return null;
      }
      return snap;
    } catch {
      return null;
    }
  }

  function saveLibrarySnapshot(publicKey, folderName, tracks) {
    try {
      const savedAt = Date.now();
      const snapshot = {
        publicKey,
        folderName: folderName || "Yandex Music Vault",
        savedAt,
        tracks: tracks.map((t) => ({
          id: t.id,
          publicKey: t.publicKey,
          path: t.path || "",
          name: t.name,
          mimeType: t.mimeType || "audio/mpeg",
          size: t.size || 0,
          streamUrl: t.streamUrl || "",
          streamFetchedAt: t.streamFetchedAt || 0,
          folderName: folderName || "Yandex Music Vault",
          savedAt
        }))
      };
      localStorage.setItem(LIBRARY_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
  }

  function buildTrackFromRawItem(item) {
    const parsed = window.MusicAPI.parseTrackFilename(item.name);
    const savedDuration = state.durations[item.name];
    const ov = state.customMetaOverrides[item.name] || null;
    if (ov && ov.year && window.MusicAPI.isValidReleaseYear(ov.year) && !window.MusicAPI.getLockedYear(item)) {
      window.MusicAPI.setLockedYear(item, ov.year);
    }

    const track = {
      id: item.id || `${item.publicKey}::${item.path || item.name}`,
      publicKey: item.publicKey,
      path: item.path || "",
      name: item.name,
      mimeType: item.mimeType || "audio/mpeg",
      size: item.size || 0,
      streamUrl: item.streamUrl || "",
      streamFetchedAt: item.streamUrl ? item.streamFetchedAt || Date.now() : 0,
      parsed,
      title: window.MusicAPI.cleanDisplayTitle ? window.MusicAPI.cleanDisplayTitle(parsed.title) : parsed.title,
      artist: parsed.artist || "Unknown Artist",
      album: "Loading album...",
      artworkUrl: "",
      year: "",
      releaseYear: "",
      yearSource: "none",
      yearConfidence: "unverified",
      genre: "",
      fileDurationSec: savedDuration || 0,
      durationSec: savedDuration || item.durationSec || 0,
      versionTag: parsed.versionTag,
      customSearchQuery: state.customQueries[item.name] || "",
      customGenre: ov && ov.genre ? ov.genre : "",
      metadataLoaded: false
    };

    const cachedHit = window.MusicAPI.peekCachedTrackMetadata
      ? window.MusicAPI.peekCachedTrackMetadata(track)
      : null;
    if (cachedHit && cachedHit.resolved) {
      const r = cachedHit.resolved;
      track.title = r.title || parsed.title;
      track.artist = r.artist || parsed.artist;
      track.album =
        (window.MusicAPI.normalizeAlbumTitle
          ? window.MusicAPI.normalizeAlbumTitle(r.album || "Single")
          : r.album) ||
        r.album ||
        "Single";
      track.artworkUrl = r.artworkUrl || "";
      track.year = r.year || r.releaseYear || "";
      track.releaseYear = track.year;
      track.yearSource = r.yearSource || "none";
      track.yearConfidence = r.yearConfidence || "unverified";
      track.yearCandidates = Array.isArray(r.yearCandidates) ? r.yearCandidates : [];
      track.genreRaw = r.genreRaw || "";
      track.itunesGenres = Array.isArray(r.itunesGenres) ? r.itunesGenres : [];
      track.deezerGenres = Array.isArray(r.deezerGenres) ? r.deezerGenres : [];
      track.genre = r.genre || "";
      track.genreOrder = r.genreOrder || 999;
      if (!track.durationSec && r.durationSec) {
        track.durationSec = r.durationSec;
      }
      applyManualTrackOverrides(track);
      track.metadataLoaded = true;
    }

    return track;
  }

  function saveLastPlaybackState(forcePersist = false) {
    const current = getCurrentTrack();
    if (!current) return;
    const now = Date.now();
    if (!forcePersist && now - lastPositionSavedAt < 5000) return;
    lastPositionSavedAt = now;

    state.lastTrackKey = getTrackFavKey(current);
    if (el.audio.getAttribute("src")) {
      const pos = Number.isFinite(el.audio.currentTime) ? Math.floor(el.audio.currentTime) : 0;
      state.lastPosition = el.audio.ended ? 0 : Math.max(0, pos);
    } else {
      state.lastPosition = Math.max(0, Math.floor(state.pendingResumePosition || 0));
    }
    persistState();
  }

  function restoreLastPlayedTrack() {
    if (state.currentTrackId || !state.lastTrackKey || state.tracks.length === 0) return;
    const matched = state.tracks.find(
      (t) => getTrackFavKey(t) === state.lastTrackKey || t.id === state.lastTrackKey
    );
    if (!matched) return;

    state.currentTrackId = matched.id;
    buildQueueFromList(state.tracks, matched.id);
    const savedPos = Math.max(0, Number(state.lastPosition) || 0);
    if (matched.durationSec > 0) {
      const remaining = matched.durationSec - savedPos;
      state.pendingResumePosition =
        remaining < 20 ? 0 : Math.min(savedPos, Math.max(0, matched.durationSec - 1));
    } else {
      state.pendingResumePosition = savedPos;
    }

    updateTimeAndProgressUI({ instant: true });
    syncNowPlayingMetadataUI();
    highlightActiveTrackRow();
    renderStageQueue();

    if (matched.artworkUrl) {
      stageEngine.updateFromArtwork(getDisplayArtworkUrl(matched.artworkUrl));
    }
  }

  function mergeFreshTracksIntoState(freshRawTracks) {
    const existingById = new Map(state.tracks.map((t) => [t.id, t]));
    const existingByName = new Map(state.tracks.map((t) => [t.name, t]));
    let structureChanged = freshRawTracks.length !== state.tracks.length;

    const merged = freshRawTracks.map((rawItem, idx) => {
      const prev = existingById.get(rawItem.id) || existingByName.get(rawItem.name);
      if (prev) {
        if (!structureChanged && state.tracks[idx] && state.tracks[idx].id !== prev.id) {
          structureChanged = true;
        }
        prev.publicKey = rawItem.publicKey;
        prev.path = rawItem.path || prev.path;
        prev.mimeType = rawItem.mimeType || prev.mimeType;
        prev.size = rawItem.size || prev.size;
        if (rawItem.streamUrl) {
          prev.streamUrl = rawItem.streamUrl;
          prev.streamFetchedAt = rawItem.streamFetchedAt || Date.now();
        }
        return prev;
      }
      structureChanged = true;
      return buildTrackFromRawItem(rawItem);
    });

    state.tracks = merged;

    if (structureChanged && state.queue.length > 0) {
      const mergedById = new Map(merged.map((t) => [t.id, t]));
      const curId = state.currentTrackId;
      const nextQueue = state.queue.map((q) => mergedById.get(q.id)).filter(Boolean);
      const qSet = new Set(nextQueue.map((q) => q.id));
      for (const t of merged) {
        if (!qSet.has(t.id)) nextQueue.push(t);
      }
      state.queue = nextQueue;
      state.queueIndex = curId ? state.queue.findIndex((t) => t.id === curId) : -1;
    }

    return structureChanged;
  }

  // =========================================================================
  // Yandex Disk Sync & Automatic Official Album Resolution
  // =========================================================================
  async function revalidateLibraryInBackground({ forceMetadataRefresh = false, userInitiated = false } = {}) {
    if (librarySyncAbortController) {
      librarySyncAbortController.abort();
    }
    const controller = new AbortController();
    librarySyncAbortController = controller;
    el.btnResync.classList.add("spinning");

    try {
      if (!userInitiated && state.tracks.length > 0 && isAudioTransferBusy()) {
        await waitWhileAudioLoading(controller.signal);
        if (controller.signal.aborted) return;
      }

      const result = await window.MusicAPI.fetchYandexFolder(state.activeSourceUrl, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      saveLibrarySnapshot(state.activeSourceUrl, result.folderName, result.tracks);

      const srcObj = state.sources.find((s) => s.url === state.activeSourceUrl);
      if (srcObj && result.folderName && srcObj.name === "Yandex Favorites") {
        srcObj.name = `Yandex · ${result.folderName}`;
        persistState();
      }

      const structureChanged = mergeFreshTracksIntoState(result.tracks);
      state.syncError = null;
      state.usingOfflineSnapshot = false;
      state.needsBackgroundSync = false;
      syncNetworkStatusUI();

      restoreLastPlayedTrack();

      if (structureChanged || forceMetadataRefresh) {
        updateSidebarBadges();
        renderSidebarPlaylists();
        renderCurrentView();
        renderStageQueue();
      }

      const needsHydration = forceMetadataRefresh || state.tracks.some((t) => !t.metadataLoaded);
      if (needsHydration && state.tracks.length > 0) {
        await waitWhileAudioLoading(controller.signal);
        if (controller.signal.aborted) return;
        await hydrateTracksMetadata(state.tracks, forceMetadataRefresh);
      }
      if (userInitiated) {
        showToast("Library synced with Yandex Disk");
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      state.needsBackgroundSync = true;
      if (state.tracks.length > 0) {
        const wasOfflineBadgeShown = state.usingOfflineSnapshot;
        state.usingOfflineSnapshot = true;
        syncNetworkStatusUI();
        if (userInitiated || !wasOfflineBadgeShown) {
          showToast("Showing cached library — weak connection");
        }
      }
    } finally {
      if (librarySyncAbortController === controller) {
        librarySyncAbortController = null;
        el.btnResync.classList.remove("spinning");
      }
    }
  }

  async function loadLibrary({ forceMetadataRefresh = false } = {}) {
    if (librarySyncAbortController) {
      librarySyncAbortController.abort();
      librarySyncAbortController = null;
    }

    // If tracks are already visible on screen (e.g. user clicked Resync), revalidate seamlessly
    if (state.tracks.length > 0) {
      await revalidateLibraryInBackground({ forceMetadataRefresh, userInitiated: true });
      return;
    }

    const snapshot = loadLibrarySnapshot(state.activeSourceUrl);
    if (snapshot) {
      const cachedTracks = snapshot.tracks.map(buildTrackFromRawItem);
      propagateAlbumAndArtistMetadata(cachedTracks);
      state.tracks = cachedTracks;
      state.isLoadingLibrary = false;
      state.syncError = null;
      state.usingOfflineSnapshot = false;

      const srcObj = state.sources.find((s) => s.url === state.activeSourceUrl);
      if (srcObj && snapshot.folderName && srcObj.name === "Yandex Favorites") {
        srcObj.name = `Yandex · ${snapshot.folderName}`;
        persistState();
      }

      el.loadingState.hidden = true;
      el.viewRoot.hidden = false;
      updateSidebarBadges();
      renderSidebarPlaylists();
      renderCurrentView();
      restoreLastPlayedTrack();
      requestAnimationFrame(() => updateNavSlidingIndicator({ animate: false }));

      // Revalidate latest folder contents in background while user browses/listens immediately
      revalidateLibraryInBackground({ forceMetadataRefresh });
      return;
    }

    state.isLoadingLibrary = true;
    state.syncError = null;
    const controller = new AbortController();
    librarySyncAbortController = controller;
    el.btnResync.classList.add("spinning");
    el.loadingState.hidden = false;
    el.viewRoot.hidden = true;
    el.loadingCaption.textContent = "Connecting to Yandex Disk & loading your songs...";

    try {
      const result = await window.MusicAPI.fetchYandexFolder(state.activeSourceUrl, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      saveLibrarySnapshot(state.activeSourceUrl, result.folderName, result.tracks);
      const tracks = result.tracks.map(buildTrackFromRawItem);
      propagateAlbumAndArtistMetadata(tracks);

      state.tracks = tracks;
      state.isLoadingLibrary = false;
      state.usingOfflineSnapshot = false;
      state.needsBackgroundSync = false;
      syncNetworkStatusUI();

      const srcObj = state.sources.find((s) => s.url === state.activeSourceUrl);
      if (srcObj && result.folderName && srcObj.name === "Yandex Favorites") {
        srcObj.name = `Yandex · ${result.folderName}`;
        persistState();
      }

      el.loadingState.hidden = true;
      el.viewRoot.hidden = false;
      updateSidebarBadges();
      renderSidebarPlaylists();
      renderCurrentView();
      restoreLastPlayedTrack();
      requestAnimationFrame(() => updateNavSlidingIndicator({ animate: false }));

      if (tracks.length > 0) {
        await hydrateTracksMetadata(tracks, forceMetadataRefresh);
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      state.isLoadingLibrary = false;
      state.needsBackgroundSync = true;
      state.syncError = err.message || "Could not connect to Yandex Disk";
      el.loadingState.hidden = true;
      el.viewRoot.hidden = false;
      renderCurrentView();
      showToast("Unable to load Yandex Disk folder. Check link or network.");
    } finally {
      if (librarySyncAbortController === controller) {
        librarySyncAbortController = null;
        el.btnResync.classList.remove("spinning");
      }
    }
  }

  function applyManualTrackOverrides(track) {
    if (track.title && window.MusicAPI.cleanDisplayTitle) {
      track.title = window.MusicAPI.cleanDisplayTitle(track.title);
    }
    if (track.album && window.MusicAPI.normalizeAlbumTitle) {
      track.album = window.MusicAPI.normalizeAlbumTitle(track.album) || track.album;
    }
    const classified = window.MusicAPI.resolveGenreGroup({
      rawName: track.name,
      title: track.title,
      artist: track.artist,
      album: track.album || "",
      genreRaw: track.genreRaw || track.genre || "",
      itunesGenres: track.itunesGenres || [],
      deezerGenres: track.deezerGenres || []
    });
    track.genre = classified.genre;
    track.genreOrder = classified.genreOrder;

    const lockedYear = window.MusicAPI.getLockedYear(track);
    if (lockedYear) {
      track.year = lockedYear;
      track.releaseYear = lockedYear;
      track.yearSource = "manual";
      track.yearConfidence = "locked";
    } else if (classified.overrideYear && window.MusicAPI.isValidReleaseYear(classified.overrideYear)) {
      track.year = classified.overrideYear;
      track.releaseYear = classified.overrideYear;
      track.yearSource = "override";
      track.yearConfidence = "locked";
    } else if (track.yearConfidence === "unverified") {
      track.year = "";
      track.releaseYear = "";
    }

    const ov = state.customMetaOverrides[track.name];
    if (ov && ov.genre) {
      track.genre = window.MusicAPI.normalizeGenre(ov.genre);
    }
  }

  function propagateAlbumAndArtistMetadata(tracks) {
    const albumYearInfo = new Map();

    for (const t of tracks) {
      if (!isConcreteAlbumName(t.album)) continue;
      if (t.yearConfidence !== "locked" && t.yearConfidence !== "verified") continue;
      const y = getTrackDisplayYear(t);
      if (!y) continue;
      const albKey = getAlbumKey(t);
      const prev = albumYearInfo.get(albKey);
      if (!prev || (t.yearConfidence === "locked" && prev.yearConfidence !== "locked")) {
        albumYearInfo.set(albKey, { year: y, yearSource: t.yearSource || "verified" });
      }
    }

    for (const t of tracks) {
      if (t.yearConfidence === "unverified" && isConcreteAlbumName(t.album)) {
        const info = albumYearInfo.get(getAlbumKey(t));
        if (info && info.year) {
          t.year = info.year;
          t.releaseYear = info.year;
          t.yearSource = info.yearSource;
          t.yearConfidence = "verified";
        }
      }
      applyManualTrackOverrides(t);
    }
  }

  function patchArtSlot(container, artworkUrl, altText, metadataLoaded) {
    if (!container) return;
    if (artworkUrl) {
      const displayUrl = getDisplayArtworkUrl(artworkUrl);
      const existingImg = container.querySelector("img.art-img");
      if (!existingImg || existingImg.getAttribute("src") !== displayUrl) {
        const isCached = isArtworkLoaded(artworkUrl);
        container.classList.toggle("art-loaded", isCached);
        container.classList.toggle("has-art-pending", !isCached);
        const placeholder = container.querySelector(".art-fallback-icon");
        if (placeholder) placeholder.remove();
        const overlay = container.querySelector(".quick-pick-art-overlay");
        if (overlay) {
          if (existingImg) existingImg.remove();
          container.insertAdjacentHTML("afterbegin", renderArtImgHTML(artworkUrl, altText, 'loading="lazy"'));
        } else {
          container.innerHTML = renderArtImgHTML(artworkUrl, altText, 'loading="lazy"');
        }
        hydrateArtworkImages(container);
      }
    } else if (metadataLoaded) {
      container.classList.remove("has-art-pending");
    }
  }

  function patchTrackRowsInPlace(tracks) {
    for (const t of tracks) {
      const idEsc = CSS.escape(t.id);
      const row = document.querySelector(`.track-row[data-track-id="${idEsc}"]`);
      if (row) {
        patchArtSlot(row.querySelector(".track-art-cell"), t.artworkUrl, t.album, t.metadataLoaded);

        const titleEl = row.querySelector(".track-title");
        if (titleEl && titleEl.textContent !== t.title) titleEl.textContent = t.title;

        const artistEl = row.querySelector(".track-artist");
        if (artistEl && artistEl.textContent !== t.artist) artistEl.textContent = t.artist;

        const albumEl = row.querySelector(".track-album-name");
        if (albumEl) albumEl.textContent = t.album || "Single";

        const metaEl = row.querySelector(".track-album-meta");
        if (metaEl) {
          metaEl.textContent = [getTrackDisplayYear(t), t.genre].filter(Boolean).join(" · ");
        }

        const durEl = row.querySelector(".track-duration");
        if (durEl) durEl.textContent = t.durationSec ? formatTime(t.durationSec) : "—";
      }

      document.querySelectorAll(`.quick-pick-item[data-track-id="${idEsc}"]`).forEach((qp) => {
        patchArtSlot(qp.querySelector(".quick-pick-art"), t.artworkUrl, t.album, t.metadataLoaded);
        const qpTitle = qp.querySelector(".quick-pick-title");
        if (qpTitle && qpTitle.textContent !== t.title) qpTitle.textContent = t.title;
        const qpSub = qp.querySelector(".quick-pick-sub");
        if (qpSub) {
          const subParts = [t.artist];
          if (t.durationSec) subParts.push(formatTime(t.durationSec));
          else if (t.album && t.album !== "Loading album...") subParts.push(t.album);
          qpSub.textContent = subParts.join(" · ");
        }
      });
    }
  }

  function commitFinalHydratedView() {
    const mainStage = el.mainStage;
    const scrollPos = mainStage ? mainStage.scrollTop : 0;
    const isInteracting = Boolean(
      el.viewRoot.querySelector(".track-row:hover, .album-card:hover, .quick-pick-item:hover, .playlist-hub-card:hover")
    );

    const applyUpdate = () => {
      const curScroll = mainStage ? mainStage.scrollTop : scrollPos;
      renderCurrentView();
      if (mainStage) mainStage.scrollTop = curScroll;
      syncNowPlayingMetadataUI();
      renderSidebarPlaylists();
    };

    if (isInteracting) {
      el.viewRoot.addEventListener("mouseleave", applyUpdate, { once: true });
    } else {
      applyUpdate();
    }
  }

  const audioTransferWaiters = new Set();

  function isAudioTransferBusy() {
    if (document.body.classList.contains("audio-loading")) return true;
    if (typeof playbackSession === "undefined") return false;
    return (
      playbackSession.wantsToPlay &&
      (playbackSession.phase === "checking-cache" ||
        playbackSession.phase === "resolving-url" ||
        playbackSession.phase === "native-buffering" ||
        playbackSession.phase === "chunk-downloading" ||
        playbackSession.phase === "waiting-offline")
    );
  }

  function notifyAudioTransferWaiters() {
    if (isAudioTransferBusy()) return;
    flushDeferredArtworkImages();
    for (const notify of Array.from(audioTransferWaiters)) {
      notify();
    }
  }

  function waitWhileAudioLoading(signal = null) {
    if (!isAudioTransferBusy()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        audioTransferWaiters.delete(checkClear);
        el.audio.removeEventListener("playing", checkClear);
        el.audio.removeEventListener("pause", checkClear);
        el.audio.removeEventListener("error", checkClear);
        if (signal) signal.removeEventListener("abort", done);
        resolve();
      };
      const checkClear = () => {
        if ((signal && signal.aborted) || !isAudioTransferBusy()) {
          done();
        }
      };
      if (signal) {
        if (signal.aborted) {
          done();
          return;
        }
        signal.addEventListener("abort", done, { once: true });
      }
      audioTransferWaiters.add(checkClear);
      const pollTimer = setInterval(checkClear, 400);
      el.audio.addEventListener("playing", checkClear);
      el.audio.addEventListener("pause", checkClear);
      el.audio.addEventListener("error", checkClear);
    });
  }

  let metadataHydrationSerial = 0;

  async function hydrateTracksMetadata(tracks, forceRefresh) {
    const targetTracks = forceRefresh ? tracks : tracks.filter((t) => !t.metadataLoaded);
    if (targetTracks.length === 0) return;

    const mySerial = ++metadataHydrationSerial;
    let firstArtworkSeeded = Boolean(state.currentTrackId && getCurrentTrack() && getCurrentTrack().artworkUrl);

    for (let i = 0; i < targetTracks.length; ) {
      if (mySerial !== metadataHydrationSerial) return;

      await waitWhileAudioLoading();
      if (mySerial !== metadataHydrationSerial) return;

      const net = window.MusicAPI.getNetworkProfile();
      const batchSize =
        net.offline || net.saveData || net.effectiveType === "slow-2g" || net.effectiveType === "2g"
          ? 1
          : net.effectiveType === "3g"
          ? 2
          : 4;

      const batch = targetTracks.slice(i, i + batchSize);
      i += batch.length;

      await Promise.all(
        batch.map(async (track) => {
          try {
            const { parsed, resolved } = await window.MusicAPI.resolveTrackMetadata(track, {
              forceRefresh
            });
            track.title = resolved.title || parsed.title;
            track.artist = resolved.artist || parsed.artist;
            track.album =
              (window.MusicAPI.normalizeAlbumTitle
                ? window.MusicAPI.normalizeAlbumTitle(resolved.album || "Single")
                : resolved.album) ||
              resolved.album ||
              "Single";
            track.artworkUrl = resolved.artworkUrl || "";
            track.year = resolved.year || resolved.releaseYear || "";
            track.releaseYear = track.year;
            track.yearSource = resolved.yearSource || "none";
            track.yearConfidence = resolved.yearConfidence || "unverified";
            track.yearCandidates = Array.isArray(resolved.yearCandidates) ? resolved.yearCandidates : [];
            track.genreRaw = resolved.genreRaw || "";
            track.itunesGenres = Array.isArray(resolved.itunesGenres) ? resolved.itunesGenres : [];
            track.deezerGenres = Array.isArray(resolved.deezerGenres) ? resolved.deezerGenres : [];
            track.genre = resolved.genre || "";
            track.genreOrder = resolved.genreOrder || 999;
            if (!track.durationSec && resolved.durationSec) {
              track.durationSec = resolved.durationSec;
            }
            applyManualTrackOverrides(track);
            track.metadataLoaded = true;

            if (
              track.id === state.currentTrackId &&
              !el.audio.getAttribute("src") &&
              typeof playbackSession !== "undefined" &&
              !playbackSession.wantsToPlay &&
              track.durationSec > 0 &&
              state.pendingResumePosition > 0 &&
              track.durationSec - state.pendingResumePosition < 20
            ) {
              state.pendingResumePosition = 0;
              state.lastPosition = 0;
              persistState();
              updateTimeAndProgressUI({ instant: true });
            }

            if (!firstArtworkSeeded && track.artworkUrl) {
              firstArtworkSeeded = true;
              stageEngine.updateFromArtwork(getDisplayArtworkUrl(track.artworkUrl));
            }
          } catch {
            track.album = "Personal Collection";
            track.metadataLoaded = true;
          }
        })
      );

      if (mySerial !== metadataHydrationSerial) return;
      patchTrackRowsInPlace(batch);
      updateSidebarBadges();
      syncNowPlayingMetadataUI();

      if (net.constrained && i < targetTracks.length) {
        await new Promise((r) => setTimeout(r, 280));
      }
    }

    if (mySerial !== metadataHydrationSerial) return;
    propagateAlbumAndArtistMetadata(tracks);
    patchTrackRowsInPlace(tracks);
    updateSidebarBadges();
    commitFinalHydratedView();
  }

  // =========================================================================
  // Audio Playback Engine & Queue Helpers
  // =========================================================================
  function buildQueueFromList(list, startTrackId) {
    const ordered = list.slice();
    const idx = ordered.findIndex((t) => t.id === startTrackId);
    if (state.shuffle) {
      const chosen = idx >= 0 ? ordered[idx] : ordered[0];
      const rest = ordered.filter((t) => t.id !== chosen.id);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      state.queue = [chosen, ...rest];
      state.queueIndex = 0;
    } else {
      state.queue = ordered;
      state.queueIndex = idx >= 0 ? idx : 0;
    }
  }

  function playNextInQueue(track) {
    if (!track) return;
    if (!state.currentTrackId || state.queue.length === 0) {
      playTrack(track);
      return;
    }
    if (track.id === state.currentTrackId) {
      showToast(`"${track.title}" is currently playing`);
      return;
    }
    const existingIdx = state.queue.findIndex((t) => t.id === track.id);
    if (existingIdx >= 0) {
      state.queue.splice(existingIdx, 1);
      if (existingIdx < state.queueIndex) {
        state.queueIndex -= 1;
      }
    }
    const insertAt = Math.min(state.queue.length, Math.max(0, state.queueIndex + 1));
    state.queue.splice(insertAt, 0, track);
    renderStageQueue();
    showToast(`Playing next: ${track.title}`);
  }

  function addToQueue(track) {
    if (!track) return;
    if (!state.currentTrackId || state.queue.length === 0) {
      playTrack(track);
      return;
    }
    if (!state.queue.some((t) => t.id === track.id)) {
      state.queue.push(track);
    }
    renderStageQueue();
    showToast(`Added to queue: ${track.title}`);
  }

  const audioDiagnostics = {
    history: [],
    lastMeasuredKbps: 0,
    chunkSizeBytes: 192 * 1024,
    bytesReceived: 0,
    totalBytes: 0,
    streamMode: "range",
    chunkRetries: 0
  };

  function diagLog(event, detail = {}, level = "info") {
    const entry = {
      time: new Date().toISOString(),
      event,
      ...detail
    };
    audioDiagnostics.history.push(entry);
    if (audioDiagnostics.history.length > 40) {
      audioDiagnostics.history.shift();
    }
    const fn = level === "warn" ? console.warn : console.info;
    try {
      fn("[AudioEngine]", event, detail);
    } catch {}
  }

  function isYandexCorsBlocked() {
    try {
      const until = Number(sessionStorage.getItem(YANDEX_CORS_BLOCKED_KEY) || "0");
      if (until > Date.now()) return true;
      if (until > 0) sessionStorage.removeItem(YANDEX_CORS_BLOCKED_KEY);
    } catch {}
    return false;
  }

  function markYandexCorsBlocked(reason = "") {
    const expiresAt = Date.now() + YANDEX_CORS_BLOCK_TTL_MS;
    try {
      sessionStorage.setItem(YANDEX_CORS_BLOCKED_KEY, String(expiresAt));
    } catch {}
    diagLog("cors-blocked-flag-set", { ttlMinutes: 30, reason }, "warn");
  }

  function updateSnapshotStreamUrl(track) {
    if (!track || !track.streamUrl) return;
    try {
      const raw = localStorage.getItem(LIBRARY_SNAPSHOT_KEY);
      if (!raw) return;
      const snap = JSON.parse(raw);
      if (!snap || !Array.isArray(snap.tracks)) return;
      const hit = snap.tracks.find((item) => item.id === track.id || item.name === track.name);
      if (hit) {
        hit.streamUrl = track.streamUrl;
        hit.streamFetchedAt = track.streamFetchedAt || Date.now();
        localStorage.setItem(LIBRARY_SNAPSHOT_KEY, JSON.stringify(snap));
      }
    } catch {}
  }

  function isTrackStreamFresh(track) {
    return Boolean(
      track &&
        track.streamUrl &&
        track.streamFetchedAt &&
        Date.now() - track.streamFetchedAt < STREAM_MAX_AGE_MS
    );
  }

  // Local Audio Cache Manager (Cache Storage + localStorage LRU, with 2-track memory fallback)
  const memoryAudioCache = new Map();

  function getAudioCacheKey(track) {
    if (!track || !track.id) return "";
    return `https://vault-audio-cache.local/${encodeURIComponent(track.id)}?size=${Number(track.size) || 0}`;
  }

  function loadAudioCacheLru() {
    try {
      const raw = localStorage.getItem(AUDIO_CACHE_LRU_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveAudioCacheLru(entries) {
    try {
      localStorage.setItem(AUDIO_CACHE_LRU_KEY, JSON.stringify(entries));
    } catch {}
  }

  async function computeAudioCacheBudgetBytes(existingLruBytes = 0) {
    try {
      if (navigator.storage && typeof navigator.storage.estimate === "function") {
        const est = await navigator.storage.estimate();
        if (est && typeof est.quota === "number" && est.quota > 0) {
          const remainingNow = Math.max(0, est.quota - (est.usage || 0));
          const halfQuota = Math.floor((remainingNow + existingLruBytes) * 0.5);
          return Math.min(AUDIO_CACHE_MAX_BYTES, Math.max(0, halfQuota));
        }
      }
    } catch {}
    return 128 * 1024 * 1024;
  }

  function evictMemoryAudioCacheIfNeeded(preserveKey = "", activePlayedUrl = "") {
    while (memoryAudioCache.size > 2) {
      let oldestKey = null;
      let oldestTime = Infinity;
      for (const [k, item] of memoryAudioCache.entries()) {
        if (k === preserveKey) continue;
        if (item.blobUrl && item.blobUrl === activePlayedUrl) continue;
        if (item.lastAccessedAt < oldestTime) {
          oldestTime = item.lastAccessedAt;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const evicted = memoryAudioCache.get(oldestKey);
      memoryAudioCache.delete(oldestKey);
      if (evicted && evicted.blobUrl) {
        try {
          URL.revokeObjectURL(evicted.blobUrl);
        } catch {}
      }
    }
  }

  async function getCachedAudioForTrack(track) {
    const key = getAudioCacheKey(track);
    if (!key) return null;

    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        const match = await cache.match(key);
        if (match) {
          const blob = await match.blob();
          const expectedSize = Number(track.size) || 0;
          if (blob && blob.size > 0 && (expectedSize === 0 || blob.size === expectedSize)) {
            const entries = loadAudioCacheLru();
            const now = Date.now();
            const idx = entries.findIndex((e) => e.key === key);
            if (idx >= 0) {
              entries[idx].lastAccessedAt = now;
            } else {
              entries.push({
                key,
                trackId: track.id,
                size: blob.size,
                mimeType: blob.type || track.mimeType || "audio/mpeg",
                lastAccessedAt: now
              });
            }
            saveAudioCacheLru(entries);
            return {
              source: "cache-storage",
              key,
              blob,
              blobUrl: URL.createObjectURL(blob),
              size: blob.size,
              isMemoryManaged: false
            };
          }
          await cache.delete(key);
          saveAudioCacheLru(loadAudioCacheLru().filter((e) => e.key !== key));
        }
      } catch {
        // Fallback to in-memory LRU below
      }
    }

    const memHit = memoryAudioCache.get(key);
    if (memHit && memHit.blobUrl) {
      memHit.lastAccessedAt = Date.now();
      return {
        source: "memory-cache",
        key,
        blobUrl: memHit.blobUrl,
        size: memHit.size || 0,
        isMemoryManaged: true
      };
    }
    return null;
  }

  async function putCachedAudioForTrack(track, blob, activeMemoryUrl = "") {
    const key = getAudioCacheKey(track);
    if (!key || !blob || blob.size <= 0) return { key, blobUrl: null, isMemoryManaged: false };

    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        let entries = loadAudioCacheLru().filter((e) => e.key !== key);
        const existingBytes = entries.reduce((sum, e) => sum + (e.size || 0), 0);
        const budget = await computeAudioCacheBudgetBytes(existingBytes + blob.size);

        if (blob.size <= budget) {
          entries.sort((a, b) => (a.lastAccessedAt || 0) - (b.lastAccessedAt || 0));
          let totalBytes = existingBytes + blob.size;
          while (totalBytes > budget && entries.length > 0) {
            const victim = entries.shift();
            totalBytes -= victim.size || 0;
            try {
              await cache.delete(victim.key);
            } catch {}
          }

          const resp = new Response(blob, {
            headers: {
              "Content-Type": blob.type || track.mimeType || "audio/mpeg",
              "Content-Length": String(blob.size)
            }
          });
          await cache.put(key, resp);
          entries.push({
            key,
            trackId: track.id,
            size: blob.size,
            mimeType: blob.type || track.mimeType || "audio/mpeg",
            lastAccessedAt: Date.now()
          });
          saveAudioCacheLru(entries);
          diagLog("cache-stored", { storage: "cache-storage", track: track.title, bytes: blob.size });
          return { key, blobUrl: null, isMemoryManaged: false };
        }
      } catch {
        // Fall back to bounded memory cache
      }
    }

    const existingMem = memoryAudioCache.get(key);
    if (existingMem && existingMem.blobUrl) {
      existingMem.lastAccessedAt = Date.now();
      return { key, blobUrl: existingMem.blobUrl, isMemoryManaged: true };
    }
    const blobUrl = URL.createObjectURL(blob);
    memoryAudioCache.set(key, {
      key,
      blobUrl,
      size: blob.size,
      mimeType: blob.type || track.mimeType || "audio/mpeg",
      lastAccessedAt: Date.now()
    });
    evictMemoryAudioCacheIfNeeded(key, activeMemoryUrl);
    diagLog("cache-stored", { storage: "memory-lru", track: track.title, bytes: blob.size });
    return { key, blobUrl, isMemoryManaged: true };
  }

  async function deleteCachedAudioForTrack(track) {
    const key = getAudioCacheKey(track);
    if (!key) return;
    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        await cache.delete(key);
      } catch {}
    }
    saveAudioCacheLru(loadAudioCacheLru().filter((e) => e.key !== key));
    const memHit = memoryAudioCache.get(key);
    if (memHit) {
      memoryAudioCache.delete(key);
      if (memHit.blobUrl) {
        try {
          URL.revokeObjectURL(memHit.blobUrl);
        } catch {}
      }
    }
  }

  // Unified Weak-4G Playback Session & Engine State
  const playbackSession = {
    token: 0,
    track: null,
    mode: "idle", // idle | cache | native | native-patient | chunked
    phase: "idle", // idle | checking-cache | resolving-url | native-buffering | chunk-downloading | waiting-offline | waiting-gesture | playing | paused | error
    wantsToPlay: false,
    internalPausing: false,
    isSwitchingSource: false,
    waitingForUserGesture: false,
    weakSessionDetected: false,
    abortController: null,
    activeSeekOnReadyListener: null,
    activeTempBlobUrl: null,
    activeTempBlobIsMemoryLru: false,
    nativeMonitorTimer: null,
    safetyBufferTarget: 3,
    nativeStallCount: 0,
    lastNativeProgressAt: 0,
    lastNativeBufferedEnd: 0,
    lastObservedAudioTime: 0,
    nativeErrorRetryCount: 0,
    blobDecodeFailCount: 0,
    stablePlayStartedAt: 0,
    stablePlayAccumMs: 0,
    fullyLoaded: false
  };

  let audioUnlocked = false;
  let isPrimingAudio = false;
  let prefetchAbortController = null;
  let prefetchTargetTrackId = null;
  let prefetchStatus = "idle"; // idle | running | done
  let prefetchBytesReceived = 0;
  let prefetchTotalBytes = 0;

  function revokeActiveTempBlobUrl() {
    if (playbackSession.activeTempBlobUrl && !playbackSession.activeTempBlobIsMemoryLru) {
      try {
        URL.revokeObjectURL(playbackSession.activeTempBlobUrl);
      } catch {}
    }
    playbackSession.activeTempBlobUrl = null;
    playbackSession.activeTempBlobIsMemoryLru = false;
  }

  function clearActiveSeekListener() {
    if (playbackSession.activeSeekOnReadyListener) {
      el.audio.removeEventListener("loadedmetadata", playbackSession.activeSeekOnReadyListener);
      playbackSession.activeSeekOnReadyListener = null;
    }
  }

  function stopNativeMonitor() {
    if (playbackSession.nativeMonitorTimer !== null) {
      clearInterval(playbackSession.nativeMonitorTimer);
      playbackSession.nativeMonitorTimer = null;
    }
  }

  function resetCurrentStablePlayClock() {
    playbackSession.stablePlayStartedAt = 0;
    playbackSession.stablePlayAccumMs = 0;
  }

  function getStablePlayElapsedMs() {
    let total = playbackSession.stablePlayAccumMs || 0;
    if (playbackSession.phase === "playing" && playbackSession.stablePlayStartedAt > 0) {
      total += performance.now() - playbackSession.stablePlayStartedAt;
    }
    return total;
  }

  function cancelActivePrefetch(reason = "") {
    if (prefetchAbortController) {
      prefetchAbortController.abort();
      prefetchAbortController = null;
      if (reason) {
        diagLog("prefetch-cancelled", { reason, targetTrackId: prefetchTargetTrackId });
      }
    }
    prefetchTargetTrackId = null;
    prefetchStatus = "idle";
    prefetchBytesReceived = 0;
    prefetchTotalBytes = 0;
  }

  function abortCurrentPlaybackRequests() {
    stopNativeMonitor();
    if (playbackSession.abortController) {
      playbackSession.abortController.abort();
      playbackSession.abortController = null;
    }
  }

  function clearAudioElementSource() {
    clearActiveSeekListener();
    playbackSession.isSwitchingSource = true;
    try {
      if (el.audio.getAttribute("src")) {
        el.audio.pause();
        el.audio.removeAttribute("src");
        el.audio.load();
      }
    } finally {
      playbackSession.isSwitchingSource = false;
    }
    revokeActiveTempBlobUrl();
  }

  function unlockAudioElementOnce() {
    if (audioUnlocked) return;
    if (playbackSession.wantsToPlay || el.audio.getAttribute("src")) {
      audioUnlocked = true;
      return;
    }
    isPrimingAudio = true;
    const prevMuted = el.audio.muted;
    try {
      el.audio.muted = true;
      el.audio.src = SILENT_WAV_DATA_URI;
      const p = el.audio.play();
      const finishPrime = (ok) => {
        if (ok) audioUnlocked = true;
        if (!playbackSession.wantsToPlay && el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) {
          playbackSession.isSwitchingSource = true;
          try {
            el.audio.pause();
            el.audio.removeAttribute("src");
            el.audio.load();
          } finally {
            playbackSession.isSwitchingSource = false;
          }
          el.audio.muted = prevMuted;
        }
        isPrimingAudio = false;
      };
      if (p && typeof p.then === "function") {
        p.then(() => finishPrime(true), () => finishPrime(false));
      } else {
        finishPrime(true);
      }
    } catch {
      el.audio.muted = prevMuted;
      isPrimingAudio = false;
    }
  }

  (function attachFirstInteractionAudioUnlock() {
    const onFirstGesture = () => {
      unlockAudioElementOnce();
      if (audioUnlocked) {
        document.removeEventListener("pointerdown", onFirstGesture, true);
        document.removeEventListener("keydown", onFirstGesture, true);
      }
    };
    document.addEventListener("pointerdown", onFirstGesture, true);
    document.addEventListener("keydown", onFirstGesture, true);
  })();

  function getBufferedRangeEnd(audio) {
    if (!audio || !audio.buffered || audio.buffered.length === 0) return 0;
    let maxEnd = 0;
    for (let i = 0; i < audio.buffered.length; i++) {
      const end = audio.buffered.end(i);
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  function getBufferedAheadSec(audio, pos) {
    if (!audio || !audio.buffered || audio.buffered.length === 0) return 0;
    for (let i = 0; i < audio.buffered.length; i++) {
      const start = audio.buffered.start(i);
      const end = audio.buffered.end(i);
      if (pos >= start - 0.15 && pos <= end + 0.05) {
        return Math.max(0, end - pos);
      }
    }
    return 0;
  }

  function isBufferedToEnd(audio) {
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return false;
    if (!audio.buffered || audio.buffered.length === 0) return false;
    return getBufferedRangeEnd(audio) >= audio.duration - 0.35;
  }

  function setBufferBarProgress(ratio) {
    if (!el.stageScrubberBuffer) return;
    const clamped = Math.min(1, Math.max(0, Number(ratio) || 0));
    el.stageScrubberBuffer.style.setProperty("--buffer", clamped.toFixed(4));
  }

  function updateBufferBarFromAudioElement() {
    if (playbackSession.mode === "chunked") return;
    const dur =
      Number.isFinite(el.audio.duration) && el.audio.duration > 0
        ? el.audio.duration
        : (playbackSession.track && playbackSession.track.durationSec) || 0;
    if (dur <= 0 || !el.audio.buffered || el.audio.buffered.length === 0) return;
    setBufferBarProgress(getBufferedRangeEnd(el.audio) / dur);
  }

  function waitAbortedSafe(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const t = setTimeout(() => {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      }
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  function waitUntilOnlineAndResumable(signal = null) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      let settled = false;
      const cleanup = () => {
        window.removeEventListener("online", onOnline);
        clearInterval(pollTimer);
        if (signal) signal.removeEventListener("abort", onAbort);
      };
      const done = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onOnline = () => {
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          done();
        }
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException("Aborted", "AbortError"));
      };

      // Lightweight 5s poll because navigator.onLine is unreliable on mobile networks
      const pollTimer = setInterval(() => {
        if (signal && signal.aborted) {
          onAbort();
          return;
        }
        done();
      }, 5000);

      window.addEventListener("online", onOnline);
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async function obtainFreshStreamUrlPatiently(track, signal, onWaitStateChange = null) {
    const backoffSchedule = [800, 1600, 3200, 6000, 8000];
    let round = 0;

    while (!signal || !signal.aborted) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (onWaitStateChange) {
          onWaitStateChange("waiting-network", "Waiting for network…", "Waiting for mobile data connection");
        }
        await waitUntilOnlineAndResumable(signal);
        continue;
      }

      try {
        const freshUrl = await window.MusicAPI.getFreshStreamUrl(track.publicKey, track.path, {
          retries: 3,
          timeoutMs: 15000,
          backoffMs: [800, 1600, 3200, 6000],
          signal
        });
        track.streamUrl = freshUrl;
        track.streamFetchedAt = Date.now();
        updateSnapshotStreamUrl(track);
        return freshUrl;
      } catch (err) {
        if (err && err.name === "AbortError") throw err;
        if (err && err.isTerminal) throw err;

        round += 1;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          if (onWaitStateChange) {
            onWaitStateChange("waiting-network", "Waiting for network…", "Offline — waiting to resume");
          }
          await waitUntilOnlineAndResumable(signal);
          continue;
        }

        const baseDelay = backoffSchedule[Math.min(round - 1, backoffSchedule.length - 1)];
        const delay = Math.round(baseDelay * (0.85 + Math.random() * 0.3));
        diagLog("url-refresh-retry", { round, delayMs: delay, reason: err && err.message });
        if (onWaitStateChange) {
          onWaitStateChange("waiting-network", "Waiting for network…", "Reconnecting to Yandex Disk…");
        }
        await waitAbortedSafe(delay, signal);
      }
    }
    throw new DOMException("Aborted", "AbortError");
  }

  async function verifyYandexApiReachable(track, signal) {
    try {
      const freshHref = await window.MusicAPI.getFreshStreamUrl(track.publicKey, track.path, {
        retries: 0,
        timeoutMs: 7000,
        signal
      });
      if (freshHref) {
        track.streamUrl = freshHref;
        track.streamFetchedAt = Date.now();
        updateSnapshotStreamUrl(track);
        return freshHref;
      }
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
    }
    return null;
  }

  async function downloadTrackViaChunks({
    track,
    signal,
    initialUrl,
    onProgress,
    onStatus,
    diagPrefix = "chunked"
  }) {
    const expectedSize = Number(track.size) || 0;
    const BACKOFF_MS = [800, 1600, 3200, 6000, 8000];
    let currentUrl = initialUrl;
    let chunks = [];
    let bytesReceived = 0;
    let chunkSizeBytes = 192 * 1024;
    let streamMode = "range";
    let consecutiveErrors = 0;
    let totalRetries = 0;
    let firstFetchSucceeded = false;

    const refreshUrlNow = async () => {
      if (onStatus) onStatus("waiting-network", "Waiting for network…", "Refreshing audio stream URL…");
      currentUrl = await obtainFreshStreamUrlPatiently(track, signal, onStatus);
      return currentUrl;
    };

    if (!currentUrl || !isTrackStreamFresh(track)) {
      await refreshUrlNow();
    }

    while (!signal || !signal.aborted) {
      if (expectedSize > 0 && bytesReceived >= expectedSize) {
        break;
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        diagLog(`${diagPrefix}-offline-pause`, { offset: bytesReceived, expectedSize });
        if (onStatus) onStatus("waiting-network", "Waiting for network…", "Paused while offline — resumes automatically");
        await waitUntilOnlineAndResumable(signal);
        continue;
      }

      if (streamMode === "single-stream") {
        chunks = [];
        bytesReceived = 0;
      }

      const start = bytesReceived;
      const end =
        streamMode === "range"
          ? expectedSize > 0
            ? Math.min(expectedSize - 1, start + chunkSizeBytes - 1)
            : start + chunkSizeBytes - 1
          : 0;

      const attemptController = new AbortController();
      let idleTimer = null;
      let idleTimedOut = false;

      const resetIdleTimer = () => {
        if (idleTimer !== null) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          idleTimedOut = true;
          attemptController.abort();
        }, 15000);
      };

      const onParentAbort = () => attemptController.abort();
      if (signal) signal.addEventListener("abort", onParentAbort, { once: true });

      try {
        resetIdleTimer();
        const fetchOpts =
          streamMode === "range"
            ? {
                referrerPolicy: "no-referrer",
                headers: { Range: `bytes=${start}-${end}` },
                signal: attemptController.signal
              }
            : {
                referrerPolicy: "no-referrer",
                signal: attemptController.signal
              };

        const res = await fetch(currentUrl, fetchOpts);

        if (res.status === 403 || res.status === 404 || res.status === 410) {
          clearTimeout(idleTimer);
          diagLog(`${diagPrefix}-url-expired`, { status: res.status, offset: bytesReceived });
          consecutiveErrors = 0;
          await refreshUrlNow();
          continue;
        }

        if (res.status === 416) {
          clearTimeout(idleTimer);
          if (expectedSize > 0 && bytesReceived >= expectedSize) {
            break;
          }
          throw new Error("HTTP 416 Range Not Satisfiable");
        }

        if (!res.ok) {
          clearTimeout(idleTimer);
          throw new Error(`HTTP ${res.status}`);
        }

        if (streamMode === "range") {
          if (start > 0 && res.status === 200) {
            diagLog(`${diagPrefix}-range-ignored-200`, { start }, "warn");
            streamMode = "single-stream";
            chunks = [];
            bytesReceived = 0;
          } else if (start === 0 && res.status === 200 && expectedSize > 0 && end < expectedSize - 1) {
            diagLog(`${diagPrefix}-full-stream-200`, { expectedSize });
            streamMode = "single-stream";
          }
        }

        firstFetchSucceeded = true;

        if (!res.body || typeof res.body.getReader !== "function") {
          const buf = await res.arrayBuffer();
          clearTimeout(idleTimer);
          const u8 = new Uint8Array(buf);
          if (u8.byteLength > 0) {
            chunks.push(u8);
            bytesReceived += u8.byteLength;
            if (onProgress) {
              onProgress({
                bytesReceived,
                expectedSize,
                bps: audioDiagnostics.lastMeasuredKbps * 125,
                chunkSizeBytes,
                streamMode,
                retries: totalRetries
              });
            }
          }
          consecutiveErrors = 0;
          if (streamMode === "single-stream" || expectedSize === 0) break;
          continue;
        }

        const reader = res.body.getReader();
        let chunkBytes = 0;
        const chunkStartedAt = performance.now();

        while (true) {
          const { value, done } = await reader.read();
          if (value && value.byteLength > 0) {
            resetIdleTimer();
            chunks.push(value);
            bytesReceived += value.byteLength;
            chunkBytes += value.byteLength;
            const elapsedSec = Math.max(0.05, (performance.now() - chunkStartedAt) / 1000);
            const liveBps = chunkBytes / elapsedSec;
            if (onProgress) {
              onProgress({
                bytesReceived,
                expectedSize,
                bps: liveBps,
                chunkSizeBytes,
                streamMode,
                retries: totalRetries
              });
            }
          }
          if (done) break;
        }

        clearTimeout(idleTimer);
        consecutiveErrors = 0;

        if (chunkBytes > 0 && streamMode === "range") {
          const chunkSec = Math.max(0.05, (performance.now() - chunkStartedAt) / 1000);
          const bps = chunkBytes / chunkSec;
          if (chunkSec < 4 || chunkSec > 8) {
            const target = Math.round((bps * 6) / 16384) * 16384;
            chunkSizeBytes = Math.max(64 * 1024, Math.min(512 * 1024, target));
          }
          const kbps = Math.round((bps * 8) / 1000);
          diagLog(`${diagPrefix}-chunk-complete`, {
            bytesReceived,
            expectedSize,
            kbps,
            chunkKB: Math.round(chunkSizeBytes / 1024),
            retries: totalRetries
          });
        }

        if (streamMode === "single-stream") {
          if (expectedSize === 0 || bytesReceived >= expectedSize) {
            break;
          }
          chunks = [];
          bytesReceived = 0;
          throw new Error(`Truncated single stream (${bytesReceived}/${expectedSize})`);
        } else if (expectedSize === 0 && chunkBytes < chunkSizeBytes) {
          break;
        }
      } catch (err) {
        clearTimeout(idleTimer);
        if (signal && signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        if (err && err.isTerminal) {
          throw err;
        }

        if (
          !firstFetchSucceeded &&
          bytesReceived === 0 &&
          err &&
          err.name === "TypeError" &&
          typeof navigator !== "undefined" &&
          navigator.onLine !== false
        ) {
          const apiWorking = await verifyYandexApiReachable(track, signal);
          if (apiWorking) {
            markYandexCorsBlocked(err.message || "Range fetch TypeError while API reachable");
            const corsErr = new Error("Yandex CDN CORS blocked Range fetch");
            corsErr.isCorsBlocked = true;
            throw corsErr;
          }
        }

        const reason = idleTimedOut ? "No byte received for 15s" : (err && err.message) || "Chunk error";

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          diagLog(`${diagPrefix}-offline-wait`, { offset: bytesReceived, retries: totalRetries, reason });
          if (onStatus) onStatus("waiting-network", "Waiting for network…", "Offline — waiting to resume");
          await waitUntilOnlineAndResumable(signal);
          continue;
        }

        consecutiveErrors += 1;
        totalRetries += 1;

        if (consecutiveErrors >= 3) {
          consecutiveErrors = 0;
          diagLog(`${diagPrefix}-refresh-after-3-errors`, { offset: bytesReceived, retries: totalRetries });
          await refreshUrlNow();
          continue;
        }

        const baseDelay = BACKOFF_MS[Math.min(totalRetries - 1, BACKOFF_MS.length - 1)];
        const jitterDelay = Math.round(baseDelay * (0.85 + Math.random() * 0.3));
        diagLog(`${diagPrefix}-chunk-retry`, {
          retry: totalRetries,
          offset: bytesReceived,
          delayMs: jitterDelay,
          reason
        });
        if (onStatus) {
          const pct = expectedSize > 0 ? Math.min(99, Math.round((bytesReceived / expectedSize) * 100)) : null;
          onStatus(
            "buffering",
            pct !== null ? `Buffering ${pct}%` : "Waiting for network…",
            `Retrying chunk at offset ${bytesReceived} (${reason})`
          );
        }
        await waitAbortedSafe(jitterDelay, signal);
      } finally {
        if (idleTimer !== null) clearTimeout(idleTimer);
        if (signal) signal.removeEventListener("abort", onParentAbort);
      }
    }

    if (signal && signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const blob = new Blob(chunks, { type: track.mimeType || "audio/mpeg" });
    if (expectedSize > 0 && blob.size !== expectedSize) {
      throw new Error(`Downloaded size mismatch: expected ${expectedSize}, got ${blob.size}`);
    }
    return {
      blob,
      size: blob.size,
      totalRetries
    };
  }

  function updateDiagnosticsSnapshot({ bytesReceived, expectedSize, bps, chunkSizeBytes, streamMode, retries }) {
    if (Number.isFinite(bps) && bps > 0) {
      audioDiagnostics.lastMeasuredKbps = Math.round((bps * 8) / 1000);
    }
    audioDiagnostics.chunkSizeBytes = chunkSizeBytes || audioDiagnostics.chunkSizeBytes;
    audioDiagnostics.bytesReceived = bytesReceived || 0;
    audioDiagnostics.totalBytes = expectedSize || 0;
    audioDiagnostics.streamMode = streamMode || "range";
    audioDiagnostics.chunkRetries = retries || 0;
  }

  function canRunNextTrackPrefetch() {
    if (!playbackSession.wantsToPlay || !playbackSession.track) return null;
    if (playbackSession.phase !== "playing") return null;
    if (state.repeatMode === "one") return null;

    const net = window.MusicAPI.getNetworkProfile();
    if (net.saveData || net.offline) return null;
    if (!(playbackSession.weakSessionDetected || net.constrained)) return null;
    if (isYandexCorsBlocked()) return null;

    const nextIdx = state.queueIndex + 1;
    if (nextIdx < 0 || nextIdx >= state.queue.length) return null;
    const nextTrack = state.queue[nextIdx];
    if (!nextTrack || nextTrack.id === playbackSession.track.id) return null;

    const stableLongEnough =
      playbackSession.fullyLoaded ||
      isBufferedToEnd(el.audio) ||
      getStablePlayElapsedMs() >= 20000;
    if (!stableLongEnough) return null;

    return nextTrack;
  }

  async function maybeStartNextTrackPrefetch() {
    const nextTrack = canRunNextTrackPrefetch();
    if (!nextTrack) return;
    if (prefetchTargetTrackId === nextTrack.id && (prefetchStatus === "running" || prefetchStatus === "done")) {
      return;
    }

    const alreadyCached = await getCachedAudioForTrack(nextTrack);
    if (alreadyCached) {
      if (alreadyCached.blobUrl && !alreadyCached.isMemoryManaged) {
        try {
          URL.revokeObjectURL(alreadyCached.blobUrl);
        } catch {}
      }
      return;
    }

    if (canRunNextTrackPrefetch()?.id !== nextTrack.id) return;

    cancelActivePrefetch();
    const controller = new AbortController();
    prefetchAbortController = controller;
    prefetchTargetTrackId = nextTrack.id;
    prefetchStatus = "running";
    prefetchBytesReceived = 0;
    prefetchTotalBytes = Number(nextTrack.size) || 0;

    diagLog("prefetch-start", { track: nextTrack.title, size: prefetchTotalBytes });

    try {
      const result = await downloadTrackViaChunks({
        track: nextTrack,
        signal: controller.signal,
        initialUrl: nextTrack.streamUrl || "",
        diagPrefix: "prefetch",
        onProgress: ({ bytesReceived, expectedSize }) => {
          prefetchBytesReceived = bytesReceived;
          prefetchTotalBytes = expectedSize;
        }
      });
      if (controller.signal.aborted) return;

      const activeMemUrl =
        playbackSession.activeTempBlobIsMemoryLru && playbackSession.activeTempBlobUrl
          ? playbackSession.activeTempBlobUrl
          : "";
      await putCachedAudioForTrack(nextTrack, result.blob, activeMemUrl);
      prefetchStatus = "done";
      diagLog("prefetch-done", { track: nextTrack.title, bytes: result.size });
    } catch (err) {
      if (err && err.name === "AbortError") return;
      prefetchStatus = "idle";
      diagLog("prefetch-stopped", { track: nextTrack.title, reason: err && err.message });
    } finally {
      if (prefetchAbortController === controller) {
        prefetchAbortController = null;
      }
    }
  }

  function syncPrefetchWithQueue() {
    const nextTrack = canRunNextTrackPrefetch();
    if (!nextTrack || (prefetchTargetTrackId && prefetchTargetTrackId !== nextTrack.id)) {
      cancelActivePrefetch("queue-changed");
    }
    if (nextTrack) {
      maybeStartNextTrackPrefetch();
    }
  }

  async function attemptAudioPlay(session) {
    if (!session || session.token !== state.playRequestToken || !session.wantsToPlay) return false;
    try {
      const playPromise = el.audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        await playPromise;
      }
      audioUnlocked = true;
      session.waitingForUserGesture = false;
      return true;
    } catch (err) {
      if (session.token !== state.playRequestToken) return false;
      if (err && err.name === "AbortError") return false;
      if (err && err.name === "NotAllowedError") {
        diagLog("autoplay-gesture-required", { track: session.track && session.track.title });
        session.waitingForUserGesture = true;
        session.phase = "waiting-gesture";
        document.body.classList.remove("audio-loading", "audio-playing");
        stageEngine.setPlaying(false);
        highlightActiveTrackRow();
        setPlaybackUiWaitState(true, {
          status: "tap-to-play",
          label: "Tap Play to start",
          title: "Browser requires another tap to start audio — your buffered audio is kept",
          immediate: true
        });
        notifyAudioTransferWaiters();
        showToast("Tap Play to start audio");
        return false;
      }
      throw err;
    }
  }

  function attachAudioSourceElement(srcUrl, resumeAt = 0, sessionToken = playbackSession.token) {
    clearActiveSeekListener();
    playbackSession.isSwitchingSource = true;
    try {
      el.audio.preload = "auto";
      el.audio.referrerPolicy = "no-referrer";
      el.audio.src = srcUrl;
      el.audio.load();
    } finally {
      playbackSession.isSwitchingSource = false;
    }

    if (resumeAt > 0) {
      state.pendingResumePosition = resumeAt;
      const seekOnReady = () => {
        if (playbackSession.activeSeekOnReadyListener === seekOnReady) {
          playbackSession.activeSeekOnReadyListener = null;
        }
        el.audio.removeEventListener("loadedmetadata", seekOnReady);
        if (sessionToken !== state.playRequestToken) return;
        try {
          const dur = Number.isFinite(el.audio.duration) && el.audio.duration > 0 ? el.audio.duration : 0;
          const clamped = dur > 0 ? Math.min(resumeAt, Math.max(0, dur - 0.25)) : resumeAt;
          el.audio.currentTime = clamped;
          playbackSession.lastObservedAudioTime = clamped;
          playbackSession.lastNativeProgressAt = performance.now();
          state.pendingResumePosition = 0;
          updateTimeAndProgressUI({ instant: true });
        } catch {}
      };
      playbackSession.activeSeekOnReadyListener = seekOnReady;
      el.audio.addEventListener("loadedmetadata", seekOnReady);
    } else {
      state.pendingResumePosition = 0;
    }
  }

  function handleTerminalPlaybackError(session, message) {
    if (!session || session.token !== state.playRequestToken) return;
    stopNativeMonitor();
    session.wantsToPlay = false;
    session.phase = "error";
    document.body.classList.remove("audio-loading", "audio-playing");
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();
    setPlaybackUiWaitState(false);
    notifyAudioTransferWaiters();
    showToast(message);
  }

  async function runChunkedResumableDownloadAndPlay(track, session, { skipCorsFlagCheck = false } = {}) {
    if (session.token !== state.playRequestToken || !session.wantsToPlay) return;
    const signal = session.abortController.signal;

    clearAudioElementSource();
    stopNativeMonitor();

    session.mode = "chunked";
    session.phase = "chunk-downloading";
    session.weakSessionDetected = true;
    session.fullyLoaded = false;
    resetCurrentStablePlayClock();
    document.body.classList.add("audio-loading");
    document.body.classList.remove("audio-playing");
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();
    setBufferBarProgress(0);
    setPlaybackUiWaitState(true, {
      status: "buffering",
      label: "Buffering 0%",
      title: "Downloading resilient audio chunks"
    });

    diagLog("mode-select", { mode: "chunked", track: track.title, resumeAt: state.pendingResumePosition || 0 });

    try {
      const result = await downloadTrackViaChunks({
        track,
        signal,
        initialUrl: track.streamUrl || "",
        diagPrefix: "chunked",
        onProgress: (info) => {
          if (session.token !== state.playRequestToken) return;
          if (session.phase === "waiting-offline" || session.phase === "resolving-url") {
            session.phase = "chunk-downloading";
          }
          updateDiagnosticsSnapshot(info);
          const ratio = info.expectedSize > 0 ? Math.min(1, info.bytesReceived / info.expectedSize) : 0;
          setBufferBarProgress(ratio);
          const pct = info.expectedSize > 0 ? Math.min(99, Math.round(ratio * 100)) : null;
          setPlaybackUiWaitState(true, {
            status: "buffering",
            label: pct !== null ? `Buffering ${pct}%` : "Buffering…",
            title:
              audioDiagnostics.lastMeasuredKbps > 0
                ? `Downloading chunks (${audioDiagnostics.lastMeasuredKbps} kbps)`
                : "Downloading resilient audio chunks"
          });
        },
        onStatus: (status, label, title) => {
          if (session.token !== state.playRequestToken) return;
          if (status === "waiting-network") {
            session.phase = "waiting-offline";
          } else {
            session.phase = "chunk-downloading";
          }
          setPlaybackUiWaitState(true, { status, label, title });
        }
      });

      if (session.token !== state.playRequestToken || !session.wantsToPlay) return;

      const stored = await putCachedAudioForTrack(track, result.blob);
      if (session.token !== state.playRequestToken || !session.wantsToPlay) return;

      const playbackUrl = stored.blobUrl || URL.createObjectURL(result.blob);
      revokeActiveTempBlobUrl();
      session.activeTempBlobUrl = playbackUrl;
      session.activeTempBlobIsMemoryLru = Boolean(stored.isMemoryManaged);
      session.fullyLoaded = true;
      setBufferBarProgress(1);

      const resumePos = state.pendingResumePosition || 0;
      attachAudioSourceElement(playbackUrl, resumePos, session.token);

      if (el.audio.readyState >= 1 && resumePos > 0) {
        clearActiveSeekListener();
        const dur = Number.isFinite(el.audio.duration) && el.audio.duration > 0 ? el.audio.duration : 0;
        el.audio.currentTime = dur > 0 ? Math.min(resumePos, Math.max(0, dur - 0.25)) : resumePos;
        state.pendingResumePosition = 0;
      }

      await attemptAudioPlay(session);
    } catch (err) {
      if (session.token !== state.playRequestToken) return;
      if (err && err.name === "AbortError") return;

      if (err && err.isCorsBlocked && !skipCorsFlagCheck) {
        await runNativeBufferedPlayback(track, session, { patientOnly: true });
        return;
      }

      if (err && err.isTerminal) {
        handleTerminalPlaybackError(session, "This song is no longer available on Yandex Disk.");
        return;
      }

      diagLog("chunked-unexpected-retry", { reason: err && err.message }, "warn");
      await waitAbortedSafe(1500, signal);
      if (session.token === state.playRequestToken && session.wantsToPlay) {
        await runChunkedResumableDownloadAndPlay(track, session, { skipCorsFlagCheck });
      }
    }
  }

  async function runNativeBufferedPlayback(track, session, { patientOnly = false } = {}) {
    if (session.token !== state.playRequestToken || !session.wantsToPlay) return;
    const signal = session.abortController.signal;

    const usePatientNative = patientOnly || isYandexCorsBlocked();
    session.mode = usePatientNative ? "native-patient" : "native";
    session.phase = "native-buffering";
    session.fullyLoaded = false;
    session.lastNativeProgressAt = performance.now();
    session.lastNativeBufferedEnd = 0;
    session.lastObservedAudioTime = state.pendingResumePosition || 0;

    const isConstrainedNow = window.MusicAPI.isConstrainedNetwork() || session.weakSessionDetected;
    if (session.nativeStallCount === 0) {
      session.safetyBufferTarget = isConstrainedNow ? 8 : 3;
    }

    diagLog("mode-select", {
      mode: session.mode,
      track: track.title,
      safetyBufferSec: session.safetyBufferTarget,
      constrained: isConstrainedNow
    });

    document.body.classList.add("audio-loading");
    document.body.classList.remove("audio-playing");
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();

    if (!isTrackStreamFresh(track)) {
      session.phase = "resolving-url";
      setPlaybackUiWaitState(true, {
        status: "buffering",
        label: "Buffering…",
        title: "Connecting to Yandex Disk audio stream"
      });
      await obtainFreshStreamUrlPatiently(track, signal, (status, label, title) => {
        setPlaybackUiWaitState(true, { status, label, title });
      });
      if (session.token !== state.playRequestToken || !session.wantsToPlay) return;
      session.phase = "native-buffering";
      session.lastNativeProgressAt = performance.now();
    }

    attachAudioSourceElement(track.streamUrl, state.pendingResumePosition || 0, session.token);

    let switchingToFallback = false;
    let tryingPlayCall = false;

    const tickMonitor = async () => {
      if (switchingToFallback || session.token !== state.playRequestToken || !session.wantsToPlay) return;

      const curPos = Number.isFinite(el.audio.currentTime)
        ? Math.max(el.audio.currentTime, state.pendingResumePosition || 0)
        : state.pendingResumePosition || 0;
      const bufferedEnd = getBufferedRangeEnd(el.audio);
      const bufferedAhead = getBufferedAheadSec(el.audio, el.audio.currentTime || 0);
      const dur =
        Number.isFinite(el.audio.duration) && el.audio.duration > 0
          ? el.audio.duration
          : track.durationSec || 0;
      const bufferedComplete = isBufferedToEnd(el.audio);
      if (bufferedComplete) session.fullyLoaded = true;

      if (
        bufferedEnd > session.lastNativeBufferedEnd + 0.01 ||
        Math.abs((el.audio.currentTime || 0) - session.lastObservedAudioTime) >= 0.05
      ) {
        session.lastNativeBufferedEnd = Math.max(session.lastNativeBufferedEnd, bufferedEnd);
        session.lastObservedAudioTime = el.audio.currentTime || session.lastObservedAudioTime;
        session.lastNativeProgressAt = performance.now();
        if (dur > 0) setBufferBarProgress(bufferedEnd / dur);
      }

      if (session.phase === "playing") {
        maybeStartNextTrackPrefetch();
        return;
      }

      if (session.phase !== "native-buffering" && session.phase !== "waiting-offline") return;

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        session.phase = "waiting-offline";
        session.lastNativeProgressAt = performance.now();
        setPlaybackUiWaitState(true, {
          status: "waiting-network",
          label: "Waiting for network…",
          title: "Device offline — waiting for connection"
        });
        return;
      }

      if (session.phase === "waiting-offline") {
        session.phase = "native-buffering";
        session.lastNativeProgressAt = performance.now();
      }

      const remainingDur = dur > 0 ? Math.max(0.25, dur - curPos - 0.25) : session.safetyBufferTarget;
      const effectiveTarget = Math.min(session.safetyBufferTarget, remainingDur);
      const pct = effectiveTarget > 0 ? Math.min(99, Math.round((bufferedAhead / effectiveTarget) * 100)) : 0;

      if (bufferedAhead >= effectiveTarget || bufferedComplete) {
        if (!tryingPlayCall && el.audio.paused) {
          tryingPlayCall = true;
          try {
            await attemptAudioPlay(session);
          } finally {
            tryingPlayCall = false;
          }
        }
        return;
      }

      setPlaybackUiWaitState(true, {
        status: "buffering",
        label: bufferedAhead > 0 ? `Buffering ${pct}%` : "Buffering…",
        title: `Pre-buffering ${bufferedAhead.toFixed(1)}s / ${effectiveTarget.toFixed(0)}s`
      });

      const zeroProgressElapsedMs = performance.now() - session.lastNativeProgressAt;
      const zeroProgressCutoffMs =
        session.mode === "native-patient"
          ? 20000
          : window.MusicAPI.isConstrainedNetwork() || session.weakSessionDetected
          ? 5000
          : 8000;

      if (zeroProgressElapsedMs >= zeroProgressCutoffMs) {
        switchingToFallback = true;
        stopNativeMonitor();
        const resumeAt =
          el.audio.currentTime > 0 ? el.audio.currentTime : state.pendingResumePosition || 0;
        state.pendingResumePosition = resumeAt;
        session.weakSessionDetected = true;
        cancelActivePrefetch("native-zero-progress");

        if (session.mode === "native-patient") {
          diagLog("native-patient-refresh", {
            reason: "no-progress-20s",
            zeroProgressMs: Math.round(zeroProgressElapsedMs),
            resumeAt
          });
          track.streamFetchedAt = 0;
          await runNativeBufferedPlayback(track, session, { patientOnly: true });
        } else {
          diagLog("switch-to-chunked", {
            reason: "native-zero-progress",
            zeroProgressMs: Math.round(zeroProgressElapsedMs),
            resumeAt
          });
          await runChunkedResumableDownloadAndPlay(track, session);
        }
      }
    };

    stopNativeMonitor();
    playbackSession.nativeMonitorTimer = setInterval(tickMonitor, 350);
    tickMonitor();
  }

  async function startTrackPlayback(track, contextList = null, { resumeAt = 0 } = {}) {
    if (!track) return;

    if (isPrimingAudio) {
      isPrimingAudio = false;
    }

    if (contextList && contextList.length > 0) {
      buildQueueFromList(contextList, track.id);
    } else if (state.queue.length === 0) {
      buildQueueFromList(state.tracks, track.id);
    } else {
      const idx = state.queue.findIndex((t) => t.id === track.id);
      if (idx >= 0) {
        state.queueIndex = idx;
      } else {
        buildQueueFromList(state.tracks, track.id);
      }
    }

    cancelActivePrefetch("track-switch");
    abortCurrentPlaybackRequests();
    const controller = new AbortController();
    const token = ++state.playRequestToken;

    playbackSession.token = token;
    playbackSession.track = track;
    playbackSession.mode = "idle";
    playbackSession.phase = "checking-cache";
    playbackSession.wantsToPlay = true;
    playbackSession.internalPausing = false;
    playbackSession.waitingForUserGesture = false;
    playbackSession.abortController = controller;
    playbackSession.safetyBufferTarget =
      window.MusicAPI.isConstrainedNetwork() || playbackSession.weakSessionDetected ? 8 : 3;
    playbackSession.nativeStallCount = 0;
    playbackSession.lastNativeProgressAt = performance.now();
    playbackSession.lastNativeBufferedEnd = 0;
    playbackSession.lastObservedAudioTime = Math.max(0, resumeAt || 0);
    playbackSession.nativeErrorRetryCount = 0;
    playbackSession.blobDecodeFailCount = 0;
    playbackSession.fullyLoaded = false;
    resetCurrentStablePlayClock();

    state.currentTrackId = track.id;
    state.pendingResumePosition = Math.max(0, resumeAt || 0);
    state.retryCountForTrack = 0;

    clearAudioElementSource();

    const recentKey = getTrackFavKey(track);
    state.recentlyPlayed = [
      recentKey,
      ...state.recentlyPlayed.filter((k) => k !== recentKey && k !== track.id)
    ].slice(0, 18);
    state.lastTrackKey = recentKey;
    state.lastPosition = Math.max(0, Math.floor(resumeAt || 0));
    persistState();
    if (state.currentView === "home") {
      refreshHomeMoodBarInPlace();
    }

    document.body.classList.add("audio-loading");
    document.body.classList.remove("audio-playing");
    setBufferBarProgress(0);
    setPlaybackUiWaitState(true, {
      status: "buffering",
      label: "Buffering…",
      title: "Preparing playback"
    });
    updateTimeAndProgressUI({ instant: true });
    syncNowPlayingMetadataUI();
    highlightActiveTrackRow();
    renderStageQueue();
    stageEngine.updateFromArtwork(getDisplayArtworkUrl(track.artworkUrl));

    try {
      const cached = await getCachedAudioForTrack(track);
      if (token !== state.playRequestToken || !playbackSession.wantsToPlay) {
        if (cached && cached.blobUrl && !cached.isMemoryManaged) {
          try {
            URL.revokeObjectURL(cached.blobUrl);
          } catch {}
        }
        return;
      }

      if (cached && cached.blobUrl) {
        playbackSession.mode = "cache";
        playbackSession.phase = "cache";
        playbackSession.fullyLoaded = true;
        revokeActiveTempBlobUrl();
        playbackSession.activeTempBlobUrl = cached.blobUrl;
        playbackSession.activeTempBlobIsMemoryLru = Boolean(cached.isMemoryManaged);
        setBufferBarProgress(1);
        setPlaybackUiWaitState(false);

        diagLog("mode-select", {
          mode: "cache",
          source: cached.source,
          track: track.title,
          bytes: cached.size
        });

        attachAudioSourceElement(cached.blobUrl, state.pendingResumePosition || 0, token);
        await attemptAudioPlay(playbackSession);
        return;
      }

      await runNativeBufferedPlayback(track, playbackSession);
    } catch (err) {
      if (token !== state.playRequestToken) return;
      if (err && err.name === "AbortError") return;

      if (err && err.isTerminal) {
        handleTerminalPlaybackError(playbackSession, "This song is no longer available on Yandex Disk.");
        return;
      }

      diagLog("play-unexpected-recover", { reason: err && err.message }, "warn");
      playbackSession.weakSessionDetected = true;
      await waitAbortedSafe(1200, controller.signal).catch(() => {});
      if (token === state.playRequestToken && playbackSession.wantsToPlay) {
        await runChunkedResumableDownloadAndPlay(track, playbackSession);
      }
    }
  }

  function playTrack(track, contextList = null, options = {}) {
    return startTrackPlayback(track, contextList, options);
  }

  function cancelPendingPlayback() {
    playbackSession.wantsToPlay = false;
    playbackSession.waitingForUserGesture = false;
    playbackSession.phase = "paused";
    state.playRequestToken += 1;
    cancelActivePrefetch("user-cancelled-loading");
    abortCurrentPlaybackRequests();
    clearActiveSeekListener();
    playbackSession.isSwitchingSource = true;
    try {
      el.audio.pause();
      if (playbackSession.mode !== "cache") {
        el.audio.removeAttribute("src");
        el.audio.load();
      }
    } finally {
      playbackSession.isSwitchingSource = false;
    }
    document.body.classList.remove("audio-loading", "audio-playing");
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();
    setPlaybackUiWaitState(false);
    notifyAudioTransferWaiters();
    saveLastPlaybackState(true);
  }

  function togglePlayPause() {
    unlockAudioElementOnce();
    const current = getCurrentTrack();
    if (!current) {
      const list = filterTracks(state.tracks);
      if (list.length > 0) {
        playTrack(list[0], list);
      }
      return;
    }

    if (playbackSession.waitingForUserGesture) {
      playbackSession.waitingForUserGesture = false;
      playbackSession.wantsToPlay = true;
      setPlaybackUiWaitState(false);
      if (el.audio.getAttribute("src")) {
        playbackSession.phase = playbackSession.mode === "cache" ? "playing" : "native-buffering";
        document.body.classList.add("audio-loading");
        attemptAudioPlay(playbackSession).catch(() => {
          playTrack(current, null, {
            resumeAt: el.audio.currentTime || state.pendingResumePosition || 0
          });
        });
      } else {
        playTrack(current, null, { resumeAt: state.pendingResumePosition || 0 });
      }
      return;
    }

    if (isAudioTransferBusy() && playbackSession.wantsToPlay) {
      cancelPendingPlayback();
      return;
    }

    if (el.audio.paused) {
      if (!el.audio.getAttribute("src") || playbackSession.track?.id !== current.id) {
        const resumePos = state.pendingResumePosition || 0;
        playTrack(current, null, { resumeAt: resumePos });
        return;
      }
      playbackSession.wantsToPlay = true;
      playbackSession.lastNativeProgressAt = performance.now();
      if (playbackSession.mode === "native" || playbackSession.mode === "native-patient") {
        playbackSession.phase = "native-buffering";
        document.body.classList.add("audio-loading");
        runNativeBufferedPlayback(current, playbackSession, {
          patientOnly: playbackSession.mode === "native-patient"
        });
      } else {
        attemptAudioPlay(playbackSession).catch(() => {
          playTrack(current, null, {
            resumeAt: el.audio.currentTime || state.pendingResumePosition || 0
          });
        });
      }
    } else {
      playbackSession.wantsToPlay = false;
      playbackSession.phase = "paused";
      resetCurrentStablePlayClock();
      stopNativeMonitor();
      cancelActivePrefetch("user-paused");
      setPlaybackUiWaitState(false);
      el.audio.pause();
    }
  }

  function playNext(autoTriggered = false) {
    if (state.queue.length === 0) {
      if (state.tracks.length > 0) playTrack(state.tracks[0], state.tracks);
      return;
    }

    if (autoTriggered && state.repeatMode === "one") {
      el.audio.currentTime = 0;
      playbackSession.wantsToPlay = true;
      resetCurrentStablePlayClock();
      attemptAudioPlay(playbackSession).catch(() => {
        const cur = getCurrentTrack();
        if (cur) playTrack(cur, null, { resumeAt: 0 });
      });
      return;
    }

    let nextIdx = state.queueIndex + 1;
    if (nextIdx >= state.queue.length) {
      if (!autoTriggered) {
        nextIdx = 0;
      } else {
        playbackSession.wantsToPlay = false;
        playbackSession.phase = "idle";
        stopNativeMonitor();
        document.body.classList.remove("audio-playing", "audio-loading");
        stageEngine.setPlaying(false);
        highlightActiveTrackRow();
        setPlaybackUiWaitState(false);
        notifyAudioTransferWaiters();
        return;
      }
    }

    state.queueIndex = nextIdx;
    playTrack(state.queue[nextIdx]);
  }

  function playPrev() {
    if (el.audio.currentTime > 3) {
      el.audio.currentTime = 0;
      return;
    }
    if (state.queue.length === 0) return;
    let prevIdx = state.queueIndex - 1;
    if (prevIdx < 0) prevIdx = state.queue.length - 1;
    state.queueIndex = prevIdx;
    playTrack(state.queue[prevIdx]);
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    persistState();
    updateTransportModeButtons();
    const current = getCurrentTrack();
    if (current && state.tracks.length > 0) {
      buildQueueFromList(state.tracks, current.id);
      renderStageQueue();
    }
    syncPrefetchWithQueue();
  }

  function cycleRepeat() {
    state.repeatMode = state.repeatMode === "one" ? "off" : "one";
    persistState();
    updateTransportModeButtons();
    syncPrefetchWithQueue();
  }

  function updateTransportModeButtons() {
    const isRepeatOn = state.repeatMode === "one";
    const repeatTitle = isRepeatOn ? "Repeat Current Song (On)" : "Repeat Current Song";

    el.stageShuffleBtn.classList.toggle("active-mode", state.shuffle);
    el.stageRepeatBtn.classList.toggle("active-mode", isRepeatOn);
    el.stageRepeatBtn.title = repeatTitle;

    if (el.miniShuffleBtn) {
      el.miniShuffleBtn.classList.toggle("active-mode", state.shuffle);
    }
    if (el.miniRepeatBtn) {
      el.miniRepeatBtn.classList.toggle("active-mode", isRepeatOn);
      el.miniRepeatBtn.title = repeatTitle;
    }
  }

  let volumeTweenRaf = null;
  let volumeDisplayValue = state.muted ? 0 : state.volume;

  function cancelVolumeTween() {
    if (volumeTweenRaf !== null) {
      cancelAnimationFrame(volumeTweenRaf);
      volumeTweenRaf = null;
    }
  }

  function easeAppleOut(t) {
    const inv = 1 - t;
    return 1 - inv * inv * inv;
  }

  function syncVolumeSliderFill(displayVolOverride = null) {
    const effective =
      displayVolOverride !== null
        ? Math.max(0, Math.min(1, Number(displayVolOverride)))
        : state.muted
        ? 0
        : state.volume;
    volumeDisplayValue = effective;
    const volStr = effective.toFixed(4);
    if (el.miniVolumeSlider) el.miniVolumeSlider.style.setProperty("--vol", volStr);
    if (el.stageVolumeSlider) el.stageVolumeSlider.style.setProperty("--vol", volStr);
  }

  function applyVisualVolume(val) {
    const clamped = Math.max(0, Math.min(1, Number(val)));
    if (el.miniVolumeSlider) el.miniVolumeSlider.value = String(clamped);
    if (el.stageVolumeSlider) el.stageVolumeSlider.value = String(clamped);
    syncVolumeSliderFill(clamped);
  }

  function animateVolumeTransition(fromVol, toVol) {
    cancelVolumeTween();
    const start = Math.max(0, Math.min(1, Number(fromVol)));
    const end = Math.max(0, Math.min(1, Number(toVol)));
    if (prefersReducedMotion() || Math.abs(end - start) < 0.002) {
      el.audio.volume = end;
      applyVisualVolume(end);
      return;
    }
    const durationMs = 220;
    const startTime = performance.now();
    const step = (now) => {
      const raw = Math.min(1, (now - startTime) / durationMs);
      const current = start + (end - start) * easeAppleOut(raw);
      el.audio.volume = Math.max(0, Math.min(1, current));
      applyVisualVolume(current);
      if (raw < 1) {
        volumeTweenRaf = requestAnimationFrame(step);
      } else {
        volumeTweenRaf = null;
        el.audio.volume = end;
        applyVisualVolume(end);
      }
    };
    volumeTweenRaf = requestAnimationFrame(step);
  }

  function setVolume(val) {
    cancelVolumeTween();
    const v = Math.max(0, Math.min(1, Number(val)));
    state.volume = v;
    if (v > 0 && state.muted) state.muted = false;
    const target = state.muted ? 0 : v;
    el.audio.volume = target;
    applyVisualVolume(target);
    document.body.classList.toggle("audio-muted", state.muted || v === 0);
    persistState();
  }

  function toggleMute() {
    const fromVol = volumeDisplayValue;
    const isEffectivelyMuted = state.muted || state.volume === 0;
    if (isEffectivelyMuted) {
      state.muted = false;
      if (state.volume <= 0) state.volume = 1;
    } else {
      state.muted = true;
    }
    const toVol = state.muted ? 0 : state.volume;
    document.body.classList.toggle("audio-muted", state.muted || state.volume === 0);
    persistState();
    animateVolumeTransition(fromVol, toVol);
  }

  const initDisplayVolume = state.muted ? 0 : state.volume;
  el.audio.volume = initDisplayVolume;
  applyVisualVolume(initDisplayVolume);
  document.body.classList.toggle("audio-muted", state.muted || state.volume === 0);
  updateTransportModeButtons();

  el.audio.addEventListener("playing", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    playbackSession.phase = "playing";
    playbackSession.waitingForUserGesture = false;
    playbackSession.lastNativeProgressAt = performance.now();
    playbackSession.lastObservedAudioTime = el.audio.currentTime || 0;
    playbackSession.nativeErrorRetryCount = 0;
    if (!playbackSession.stablePlayStartedAt) {
      playbackSession.stablePlayStartedAt = performance.now();
    }
    if (!playbackSession.activeSeekOnReadyListener) {
      state.pendingResumePosition = 0;
    }
    document.body.classList.remove("audio-loading");
    document.body.classList.add("audio-playing");
    setPlaybackUiWaitState(false);
    notifyAudioTransferWaiters();
    stageEngine.setPlaying(true);
    highlightActiveTrackRow();
    maybeStartNextTrackPrefetch();
  });

  el.audio.addEventListener("pause", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    if (playbackSession.isSwitchingSource || playbackSession.internalPausing) return;

    if (playbackSession.stablePlayStartedAt > 0) {
      playbackSession.stablePlayAccumMs += performance.now() - playbackSession.stablePlayStartedAt;
      playbackSession.stablePlayStartedAt = 0;
    }

    document.body.classList.remove("audio-loading", "audio-playing");
    if (!el.audio.error && !el.audio.ended) {
      playbackSession.wantsToPlay = false;
      playbackSession.phase = "paused";
      stopNativeMonitor();
      cancelActivePrefetch("audio-paused");
      setPlaybackUiWaitState(false);
    }
    notifyAudioTransferWaiters();
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();
    saveLastPlaybackState(true);
  });

  el.audio.addEventListener("waiting", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    if (
      playbackSession.isSwitchingSource ||
      playbackSession.internalPausing ||
      !playbackSession.wantsToPlay ||
      playbackSession.mode === "cache" ||
      playbackSession.mode === "chunked"
    ) {
      return;
    }

    playbackSession.weakSessionDetected = true;
    playbackSession.nativeStallCount += 1;
    const escalationSchedule = [8, 16, 24, 30];
    playbackSession.safetyBufferTarget =
      escalationSchedule[Math.min(playbackSession.nativeStallCount - 1, escalationSchedule.length - 1)];
    resetCurrentStablePlayClock();
    cancelActivePrefetch("current-track-waiting");

    diagLog("native-waiting-escalate", {
      stallCount: playbackSession.nativeStallCount,
      nextSafetyBufferSec: playbackSession.safetyBufferTarget,
      currentTime: el.audio.currentTime || 0
    });

    playbackSession.phase = "native-buffering";
    playbackSession.lastNativeProgressAt = performance.now();
    document.body.classList.add("audio-loading");
    document.body.classList.remove("audio-playing");
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();

    playbackSession.internalPausing = true;
    try {
      if (!el.audio.paused) el.audio.pause();
    } finally {
      playbackSession.internalPausing = false;
    }
  });

  el.audio.addEventListener("stalled", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    if (playbackSession.isSwitchingSource || !playbackSession.wantsToPlay) return;
    if (playbackSession.mode === "native" || playbackSession.mode === "native-patient") {
      diagLog("native-stalled-event", { bufferedAhead: getBufferedAheadSec(el.audio, el.audio.currentTime || 0) });
    }
  });

  el.audio.addEventListener("canplay", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    if (playbackSession.mode === "cache" || playbackSession.mode === "chunked" || isBufferedToEnd(el.audio)) {
      document.body.classList.remove("audio-loading");
    }
  });

  el.audio.addEventListener("loadedmetadata", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    const track = getCurrentTrack();
    if (track && Number.isFinite(el.audio.duration) && el.audio.duration > 0) {
      const dur = Math.round(el.audio.duration);
      track.fileDurationSec = dur;
      track.durationSec = dur;
      state.durations[track.name] = dur;
      persistState();
      const durCell = document.querySelector(`.track-duration[data-track-id="${CSS.escape(track.id)}"]`);
      if (durCell) durCell.textContent = formatTime(dur);

      if (track.yearConfidence === "unverified" && window.MusicAPI.reverifyYearWithDuration) {
        const verified = window.MusicAPI.reverifyYearWithDuration(track, dur);
        if (verified && verified.year) {
          track.year = verified.year;
          track.releaseYear = verified.year;
          track.yearConfidence = verified.yearConfidence;
          track.yearSource = verified.yearSource;
          patchTrackRowsInPlace([track]);
          syncNowPlayingMetadataUI();
        }
      }
    }
    updateBufferBarFromAudioElement();
    updateTimeAndProgressUI();
  });

  el.audio.addEventListener("timeupdate", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    const cur = el.audio.currentTime || 0;
    if (Math.abs(cur - playbackSession.lastObservedAudioTime) >= 0.05) {
      playbackSession.lastObservedAudioTime = cur;
      playbackSession.lastNativeProgressAt = performance.now();
    }
    if (playbackSession.phase === "playing") {
      maybeStartNextTrackPrefetch();
    }
    saveLastPlaybackState(false);
    if (!state.isDraggingScrubber) {
      updateTimeAndProgressUI();
    }
  });

  el.audio.addEventListener("progress", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    const end = getBufferedRangeEnd(el.audio);
    if (end > playbackSession.lastNativeBufferedEnd + 0.01) {
      playbackSession.lastNativeBufferedEnd = end;
      playbackSession.lastNativeProgressAt = performance.now();
    }
    updateBufferBarFromAudioElement();
  });

  el.audio.addEventListener("ended", () => {
    if (isPrimingAudio || el.audio.getAttribute("src") === SILENT_WAV_DATA_URI) return;
    resetCurrentStablePlayClock();
    stopNativeMonitor();
    saveLastPlaybackState(true);
    playNext(true);
  });

  el.audio.addEventListener("error", async () => {
    if (
      isPrimingAudio ||
      el.audio.getAttribute("src") === SILENT_WAV_DATA_URI ||
      playbackSession.isSwitchingSource
    ) {
      return;
    }
    const track = getCurrentTrack();
    const session = playbackSession;
    const token = session.token;
    if (!track || !session.wantsToPlay) {
      stopNativeMonitor();
      document.body.classList.remove("audio-loading", "audio-playing");
      stageEngine.setPlaying(false);
      highlightActiveTrackRow();
      setPlaybackUiWaitState(false);
      notifyAudioTransferWaiters();
      return;
    }

    stopNativeMonitor();
    resetCurrentStablePlayClock();
    cancelActivePrefetch("audio-element-error");

    const savedTime =
      el.audio.currentTime > 0 ? el.audio.currentTime : state.pendingResumePosition || 0;
    state.pendingResumePosition = savedTime;

    if (session.mode === "cache" || session.mode === "chunked") {
      session.blobDecodeFailCount += 1;
      diagLog("blob-decode-failed", { mode: session.mode, attempts: session.blobDecodeFailCount }, "warn");
      await deleteCachedAudioForTrack(track);
      revokeActiveTempBlobUrl();
      if (session.token !== state.playRequestToken || !session.wantsToPlay) return;
      if (session.blobDecodeFailCount >= 2) {
        handleTerminalPlaybackError(session, `Audio format unsupported or file corrupted for "${track.title}".`);
        return;
      }
      track.streamFetchedAt = 0;
      await runChunkedResumableDownloadAndPlay(track, session, {
        skipCorsFlagCheck: session.blobDecodeFailCount > 0
      });
      return;
    }

    session.weakSessionDetected = true;
    session.nativeErrorRetryCount += 1;
    const backoffMs = Math.min(8000, 800 * Math.pow(2, Math.min(3, session.nativeErrorRetryCount - 1)));
    const jitteredDelay = Math.round(backoffMs * (0.85 + Math.random() * 0.3));
    diagLog(
      "native-error-recover",
      {
        retry: session.nativeErrorRetryCount,
        delayMs: jitteredDelay,
        savedTime,
        code: el.audio.error ? el.audio.error.code : null
      },
      "warn"
    );

    document.body.classList.add("audio-loading");
    document.body.classList.remove("audio-playing");
    stageEngine.setPlaying(false);
    highlightActiveTrackRow();
    setPlaybackUiWaitState(true, {
      status: "waiting-network",
      label: "Waiting for network…",
      title: "Refreshing Yandex Disk audio stream"
    });

    try {
      const signal = session.abortController ? session.abortController.signal : null;
      await waitAbortedSafe(jitteredDelay, signal);
      if (token !== state.playRequestToken || !session.wantsToPlay) return;
      await obtainFreshStreamUrlPatiently(track, signal, (status, label, title) => {
        setPlaybackUiWaitState(true, { status, label, title });
      });
      if (token !== state.playRequestToken || !session.wantsToPlay) return;
      await runNativeBufferedPlayback(track, session, {
        patientOnly: session.mode === "native-patient"
      });
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (err && err.isTerminal) {
        handleTerminalPlaybackError(session, "This song is no longer available on Yandex Disk.");
      }
    }
  });

  function getActivePlaybackTimeInfo() {
    if (el.audio.getAttribute("src") && Number.isFinite(el.audio.duration) && el.audio.duration > 0) {
      const current = state.pendingResumePosition > 0 ? state.pendingResumePosition : el.audio.currentTime || 0;
      return { current, duration: el.audio.duration };
    }
    const track = getCurrentTrack();
    const duration = track && track.durationSec > 0 ? track.durationSec : 0;
    const current = duration > 0 ? Math.min(state.pendingResumePosition || 0, duration) : state.pendingResumePosition || 0;
    return { current, duration };
  }

  function updateTimeAndProgressUI({ instant = false } = {}) {
    const { current, duration } = getActivePlaybackTimeInfo();
    const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;
    const ratioStr = ratio.toFixed(5);
    const pctRounded = String(Math.round(ratio * 100));
    const curStr = formatTime(current);
    const remStr = duration > 0 ? `-${formatTime(Math.max(0, duration - current))}` : "-0:00";
    const totalStr = duration > 0 ? formatTime(duration) : "0:00";
    const valueText = `${curStr} of ${totalStr}`;

    const instantTargets = instant
      ? [el.miniProgressFill, el.miniScrubber, el.stageScrubber].filter(Boolean)
      : [];
    if (instantTargets.length > 0) {
      instantTargets.forEach((node) => node.classList.add("scrub-instant"));
    }

    if (el.miniProgressFill) el.miniProgressFill.style.setProperty("--progress", ratioStr);
    if (el.miniScrubber) {
      el.miniScrubber.style.setProperty("--progress", ratioStr);
      el.miniScrubber.setAttribute("aria-valuenow", pctRounded);
      el.miniScrubber.setAttribute("aria-valuetext", valueText);
    }
    if (el.miniTimeCurrent) el.miniTimeCurrent.textContent = curStr;
    if (el.miniTimeRemaining) el.miniTimeRemaining.textContent = totalStr;

    if (el.stageScrubber) {
      el.stageScrubber.style.setProperty("--progress", ratioStr);
      el.stageScrubber.setAttribute("aria-valuenow", pctRounded);
      el.stageScrubber.setAttribute("aria-valuetext", valueText);
    }

    el.stageTimeCurrent.textContent = curStr;
    el.stageTimeRemaining.textContent = remStr;

    if (instantTargets.length > 0) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          instantTargets.forEach((node) => node.classList.remove("scrub-instant"));
        });
      });
    }
  }

  function seekToSeconds(targetSec) {
    const { current, duration } = getActivePlaybackTimeInfo();
    if (duration <= 0) return;
    const clamped = Math.min(duration, Math.max(0, targetSec));
    if (Math.abs(clamped - current) >= 10) {
      cancelActivePrefetch("strong-seek");
    }

    if (
      playbackSession.mode !== "chunked" &&
      el.audio.getAttribute("src") &&
      Number.isFinite(el.audio.duration) &&
      el.audio.duration > 0
    ) {
      el.audio.currentTime = clamped;
      playbackSession.lastObservedAudioTime = clamped;
      playbackSession.lastNativeProgressAt = performance.now();
      if (
        (playbackSession.mode === "native" || playbackSession.mode === "native-patient") &&
        playbackSession.wantsToPlay &&
        !isBufferedToEnd(el.audio) &&
        getBufferedAheadSec(el.audio, clamped) < 1
      ) {
        playbackSession.phase = "native-buffering";
        document.body.classList.add("audio-loading");
        document.body.classList.remove("audio-playing");
        playbackSession.internalPausing = true;
        try {
          if (!el.audio.paused) el.audio.pause();
        } finally {
          playbackSession.internalPausing = false;
        }
      }
    } else if (getCurrentTrack()) {
      state.pendingResumePosition = clamped;
      saveLastPlaybackState(true);
    }
    updateTimeAndProgressUI({ instant: true });
  }

  function seekRelative(deltaSec) {
    const { current, duration } = getActivePlaybackTimeInfo();
    if (duration <= 0) return;
    seekToSeconds(current + deltaSec);
  }

  function seekByClientX(element, clientX) {
    const { duration } = getActivePlaybackTimeInfo();
    if (duration <= 0) return;
    const rect = element.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    seekToSeconds(ratio * duration);
  }

  function updateScrubberTooltip(scrubberEl, tooltipEl, clientX) {
    if (!scrubberEl || !tooltipEl) return;
    const { duration } = getActivePlaybackTimeInfo();
    if (duration <= 0) {
      tooltipEl.classList.remove("visible");
      return;
    }
    const rect = scrubberEl.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const px = Math.min(Math.max(24, ratio * rect.width), Math.max(24, rect.width - 24));
    tooltipEl.textContent = formatTime(ratio * duration);
    tooltipEl.style.left = `${px}px`;
    tooltipEl.classList.add("visible");
  }

  function bindScrubberDrag(scrubberEl, tooltipEl) {
    if (!scrubberEl) return;
    scrubberEl.addEventListener("pointerdown", (e) => {
      state.isDraggingScrubber = true;
      state.draggingTarget = scrubberEl;
      scrubberEl.classList.add("dragging");
      scrubberEl.setPointerCapture(e.pointerId);
      seekByClientX(scrubberEl, e.clientX);
      updateScrubberTooltip(scrubberEl, tooltipEl, e.clientX);
    });
    scrubberEl.addEventListener("pointermove", (e) => {
      updateScrubberTooltip(scrubberEl, tooltipEl, e.clientX);
      if (!state.isDraggingScrubber || state.draggingTarget !== scrubberEl) return;
      seekByClientX(scrubberEl, e.clientX);
    });
    scrubberEl.addEventListener("pointerleave", () => {
      if (tooltipEl && !state.isDraggingScrubber) {
        tooltipEl.classList.remove("visible");
      }
    });
    const finish = () => {
      if (!state.isDraggingScrubber || state.draggingTarget !== scrubberEl) return;
      state.isDraggingScrubber = false;
      state.draggingTarget = null;
      scrubberEl.classList.remove("dragging");
      if (tooltipEl) tooltipEl.classList.remove("visible");
    };
    scrubberEl.addEventListener("pointerup", finish);
    scrubberEl.addEventListener("pointercancel", finish);
    scrubberEl.addEventListener("keydown", (e) => {
      const { duration } = getActivePlaybackTimeInfo();
      if (duration <= 0) return;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        seekRelative(5);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        seekRelative(-5);
      } else if (e.key === "Home") {
        e.preventDefault();
        e.stopPropagation();
        seekToSeconds(0);
      } else if (e.key === "End") {
        e.preventDefault();
        e.stopPropagation();
        seekToSeconds(duration);
      }
    });
  }

  el.miniProgressTrack.addEventListener("click", (e) => {
    e.stopPropagation();
    seekByClientX(el.miniProgressTrack, e.clientX);
  });

  bindScrubberDrag(el.stageScrubber, el.stageScrubberTooltip);
  bindScrubberDrag(el.miniScrubber, el.miniScrubberTooltip);

  // =========================================================================
  // Sync Now Playing UI + Media Session
  // =========================================================================
  function updateFavoriteIndicators() {
    const current = getCurrentTrack();
    const fav = current ? isFavorite(current) : false;
    el.miniFavBtn.classList.toggle("is-fav", fav);
    el.stageFavBtn.classList.toggle("is-fav", fav);
    updateSidebarBadges();
  }

  function updatePersistentCoverImg(imgEl, wrapEl, newUrl, altText, outgoingClass, animateSwap) {
    if (!imgEl || !wrapEl) return;
    const prevSrc = imgEl.getAttribute("src") || "";
    const displayUrl = getDisplayArtworkUrl(newUrl);

    if (!displayUrl) {
      wrapEl.classList.remove("has-image", "art-loaded", "has-art-pending");
      imgEl.classList.remove("is-loaded");
      imgEl.removeAttribute("src");
      imgEl.onload = null;
      imgEl.onerror = null;
      return;
    }

    if (prevSrc === displayUrl && wrapEl.classList.contains("has-image")) {
      return;
    }

    if (animateSwap && prevSrc && wrapEl.classList.contains("has-image")) {
      const outgoing = imgEl.cloneNode(false);
      outgoing.className = outgoingClass;
      outgoing.removeAttribute("id");
      wrapEl.appendChild(outgoing);
      requestAnimationFrame(() => {
        outgoing.classList.add("is-fading-out");
      });
      setTimeout(() => {
        if (outgoing.parentNode) outgoing.remove();
      }, 340);
    }

    const alreadyLoaded = loadedImageUrls.has(displayUrl) || loadedImageUrls.has(newUrl);
    wrapEl.classList.add("has-image");
    wrapEl.classList.toggle("art-loaded", alreadyLoaded);
    imgEl.classList.toggle("is-loaded", alreadyLoaded);
    imgEl.alt = altText;

    imgEl.onload = () => {
      if (imgEl.getAttribute("src") !== displayUrl) return;
      loadedImageUrls.add(displayUrl);
      imgEl.classList.add("is-loaded");
      wrapEl.classList.add("art-loaded");
    };
    imgEl.onerror = () => {
      if (imgEl.getAttribute("src") !== displayUrl) return;
      wrapEl.classList.add("art-loaded");
    };

    imgEl.src = displayUrl;
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      loadedImageUrls.add(displayUrl);
      imgEl.classList.add("is-loaded");
      wrapEl.classList.add("art-loaded");
    }
  }

  let stageTitleMarqueeAnim = null;
  let stageTitleMarqueeMaskAnim = null;
  let stageTitleMarqueeMeta = null;
  let stageTitleMarqueeFadeOutAnim = null;
  let isStageTitleHovered = false;
  let stageOpenSerial = 0;
  let stageOpenTransitionCleanup = null;
  let stageCloseCleanupTimer = null;
  let stageTitleSwapSerial = 0;
  let marqueeRateTweenRaf = null;
  let marqueeDoubleRafId1 = null;
  let marqueeDoubleRafId2 = null;

  function supportsMarqueeMaskProperty() {
    return typeof CSS !== "undefined" && typeof CSS.registerProperty === "function";
  }

  function getStageCssScale() {
    if (!el.immersiveStage) return 1;
    const layoutW = el.immersiveStage.clientWidth;
    if (layoutW > 0) {
      const rect = el.immersiveStage.getBoundingClientRect();
      if (rect && rect.width > 0) {
        return rect.width / layoutW;
      }
    }
    try {
      const t = getComputedStyle(el.immersiveStage).transform;
      if (t && t !== "none" && typeof DOMMatrixReadOnly !== "undefined") {
        const m = new DOMMatrixReadOnly(t);
        const s = Math.hypot(m.a, m.b);
        if (Number.isFinite(s) && s > 0.05) return s;
      }
    } catch {
      // Fallback to unit scale
    }
    return 1;
  }

  function cancelMarqueeRateTween() {
    if (marqueeRateTweenRaf !== null) {
      cancelAnimationFrame(marqueeRateTweenRaf);
      marqueeRateTweenRaf = null;
    }
  }

  function cancelPendingMarqueeMeasure() {
    if (marqueeDoubleRafId1 !== null) {
      cancelAnimationFrame(marqueeDoubleRafId1);
      marqueeDoubleRafId1 = null;
    }
    if (marqueeDoubleRafId2 !== null) {
      cancelAnimationFrame(marqueeDoubleRafId2);
      marqueeDoubleRafId2 = null;
    }
  }

  function syncMarqueeMaskWithTrack() {
    if (!stageTitleMarqueeAnim || !stageTitleMarqueeMaskAnim) return;
    try {
      const rate = stageTitleMarqueeAnim.playbackRate;
      if (
        rate !== 0 &&
        stageTitleMarqueeAnim.playState === "running" &&
        stageTitleMarqueeMaskAnim.playState === "running" &&
        stageTitleMarqueeAnim.startTime != null
      ) {
        stageTitleMarqueeMaskAnim.startTime = stageTitleMarqueeAnim.startTime;
      } else if (stageTitleMarqueeAnim.currentTime != null) {
        stageTitleMarqueeMaskAnim.currentTime = stageTitleMarqueeAnim.currentTime;
      }
    } catch {}
  }

  function setStageMarqueePlaybackRate(rate) {
    if (stageTitleMarqueeAnim) {
      try {
        if (stageTitleMarqueeMaskAnim && stageTitleMarqueeAnim.currentTime != null) {
          stageTitleMarqueeMaskAnim.currentTime = stageTitleMarqueeAnim.currentTime;
        }
        stageTitleMarqueeAnim.playbackRate = rate;
      } catch {}
    }
    if (stageTitleMarqueeMaskAnim) {
      try {
        stageTitleMarqueeMaskAnim.playbackRate = rate;
        syncMarqueeMaskWithTrack();
      } catch {}
    }
  }

  function tweenStageMarqueeRate(targetRate, durationMs = 320) {
    cancelMarqueeRateTween();
    if (!stageTitleMarqueeAnim) return;
    const startRate = Number.isFinite(stageTitleMarqueeAnim.playbackRate)
      ? stageTitleMarqueeAnim.playbackRate
      : targetRate;
    if (Math.abs(startRate - targetRate) < 0.005) {
      setStageMarqueePlaybackRate(targetRate);
      return;
    }
    const startTime = performance.now();
    const step = (now) => {
      if (!stageTitleMarqueeAnim || !state.immersiveOpen || prefersReducedMotion()) {
        marqueeRateTweenRaf = null;
        return;
      }
      const raw = Math.min(1, Math.max(0, (now - startTime) / durationMs));
      const eased = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      const rate = startRate + (targetRate - startRate) * eased;
      setStageMarqueePlaybackRate(rate);
      if (raw < 1) {
        marqueeRateTweenRaf = requestAnimationFrame(step);
      } else {
        marqueeRateTweenRaf = null;
        setStageMarqueePlaybackRate(targetRate);
      }
    };
    marqueeRateTweenRaf = requestAnimationFrame(step);
  }

  function syncMarqueeVisibilityState() {
    if (!stageTitleMarqueeAnim) return;
    if (document.hidden || !state.immersiveOpen || prefersReducedMotion()) {
      try {
        stageTitleMarqueeAnim.pause();
        if (stageTitleMarqueeMaskAnim) {
          if (stageTitleMarqueeAnim.currentTime != null) {
            stageTitleMarqueeMaskAnim.currentTime = stageTitleMarqueeAnim.currentTime;
          }
          stageTitleMarqueeMaskAnim.pause();
        }
      } catch {}
      return;
    }
    try {
      const targetRate = isStageTitleHovered ? 0 : 1;
      stageTitleMarqueeAnim.playbackRate = targetRate;
      stageTitleMarqueeAnim.play();
      if (stageTitleMarqueeMaskAnim) {
        stageTitleMarqueeMaskAnim.playbackRate = targetRate;
        if (stageTitleMarqueeAnim.currentTime != null) {
          stageTitleMarqueeMaskAnim.currentTime = stageTitleMarqueeAnim.currentTime;
        }
        stageTitleMarqueeMaskAnim.play();
        syncMarqueeMaskWithTrack();
      }
    } catch {}
  }

  function stopStageTitleMarqueeAnimation() {
    cancelMarqueeRateTween();
    cancelPendingMarqueeMeasure();
    if (stageTitleMarqueeAnim) {
      try {
        stageTitleMarqueeAnim.cancel();
      } catch {
        // Ignore
      }
      stageTitleMarqueeAnim = null;
    }
    if (stageTitleMarqueeMaskAnim) {
      try {
        stageTitleMarqueeMaskAnim.cancel();
      } catch {
        // Ignore
      }
      stageTitleMarqueeMaskAnim = null;
    }
    stageTitleMarqueeMeta = null;
    if (el.stageTitleTrack) {
      el.stageTitleTrack.style.transform = "";
    }
    if (el.stageTitleMarquee) {
      el.stageTitleMarquee.style.removeProperty("--marquee-left-fade");
    }
  }

  function measureStageTitleGeometry() {
    const marqueeEl = el.stageTitleMarquee;
    const trackEl = el.stageTitleTrack;
    const primaryEl = el.stageTitle;
    const cloneEl = el.stageTitleClone;
    if (!marqueeEl || !trackEl || !primaryEl || !cloneEl) return null;

    const titleText = primaryEl.textContent || "";
    const stageScale = getStageCssScale();
    const containerRect = marqueeEl.getBoundingClientRect();
    const primaryRect = primaryEl.getBoundingClientRect();
    const containerWidth = containerRect.width / stageScale;
    const primaryWidth = primaryRect.width / stageScale;
    if (!containerWidth || !primaryWidth) return null;

    const overflowPx = primaryWidth - containerWidth;
    if (overflowPx <= 2) {
      return {
        titleText,
        overflowing: false,
        containerWidth,
        primaryWidth,
        loopDistance: primaryWidth,
        stageScale
      };
    }

    const prevCloneDisplay = cloneEl.style.display;
    const cloneWasHidden = prevCloneDisplay === "none" || getComputedStyle(cloneEl).display === "none";
    if (cloneWasHidden) {
      cloneEl.style.display = "inline-block";
    }

    const primaryRectAfter = primaryEl.getBoundingClientRect();
    const cloneRect = cloneEl.getBoundingClientRect();
    const trackStyle = getComputedStyle(trackEl);
    const marqueeStyle = getComputedStyle(marqueeEl);
    const cssGap =
      parseFloat(trackStyle.columnGap || marqueeStyle.getPropertyValue("--marquee-gap")) || 56;
    const measuredDelta = (cloneRect.left - primaryRectAfter.left) / stageScale;
    const loopDistance = measuredDelta > primaryWidth ? measuredDelta : primaryWidth + cssGap;

    if (cloneWasHidden) {
      cloneEl.style.display = prevCloneDisplay;
    }

    return {
      titleText,
      overflowing: true,
      containerWidth,
      primaryWidth,
      loopDistance,
      stageScale,
      cssGap
    };
  }

  function scheduleDoubleRafMarqueeSync({ resetAnimation = false } = {}) {
    cancelPendingMarqueeMeasure();
    marqueeDoubleRafId1 = requestAnimationFrame(() => {
      marqueeDoubleRafId1 = null;
      marqueeDoubleRafId2 = requestAnimationFrame(() => {
        marqueeDoubleRafId2 = null;
        syncStageTitleMarquee({ resetAnimation });
      });
    });
  }

  function syncStageTitleMarquee({ resetAnimation = false } = {}) {
    const marqueeEl = el.stageTitleMarquee;
    const trackEl = el.stageTitleTrack;
    const primaryEl = el.stageTitle;
    const cloneEl = el.stageTitleClone;
    if (!marqueeEl || !trackEl || !primaryEl || !cloneEl) return;

    const titleText = primaryEl.textContent || "";
    cloneEl.textContent = titleText;

    if (prefersReducedMotion()) {
      stopStageTitleMarqueeAnimation();
      cloneEl.style.display = "none";
      marqueeEl.classList.remove("is-marquee");
      return;
    }

    if (!state.immersiveOpen) {
      if (stageCloseCleanupTimer !== null) {
        return;
      }
      stopStageTitleMarqueeAnimation();
      cloneEl.style.display = "none";
      marqueeEl.classList.remove("is-marquee");
      return;
    }

    const geom = measureStageTitleGeometry();
    if (!geom) return;

    if (!geom.overflowing) {
      stopStageTitleMarqueeAnimation();
      cloneEl.style.display = "none";
      marqueeEl.classList.remove("is-marquee");
      return;
    }

    const { primaryWidth, loopDistance } = geom;
    cloneEl.style.display = "inline-block";
    marqueeEl.classList.add("is-marquee");

    let preservedProgress = 0;
    if (!resetAnimation && stageTitleMarqueeAnim && stageTitleMarqueeMeta) {
      const sameTitle = stageTitleMarqueeMeta.titleText === titleText;
      const distDiff = Math.abs(stageTitleMarqueeMeta.loopDistance - loopDistance);
      if (sameTitle && distDiff <= 0.5) {
        syncMarqueeVisibilityState();
        return;
      }
      if (sameTitle && stageTitleMarqueeMeta.totalDurationMs > 0) {
        const curTime = Number(stageTitleMarqueeAnim.currentTime) || 0;
        const oldDur = stageTitleMarqueeMeta.totalDurationMs;
        preservedProgress = (((curTime % oldDur) + oldDur) % oldDur) / oldDur;
      }
    }

    if (typeof trackEl.animate !== "function") return;

    stopStageTitleMarqueeAnimation();

    const HOLD_SEC = 2.4;
    const TA_NOM = 0.9;
    const TD_NOM = 1.0;
    const BASE_SPEED = 38;
    const MAX_SPEED = 46;
    const TARGET_MAX_LOOP_SEC = 25;

    let speed = BASE_SPEED;
    const baseLoopSec = HOLD_SEC + 0.5 * (TA_NOM + TD_NOM) + loopDistance / BASE_SPEED;
    if (baseLoopSec > TARGET_MAX_LOOP_SEC) {
      const budgetForLoopDist = Math.max(1, TARGET_MAX_LOOP_SEC - HOLD_SEC - 0.5 * (TA_NOM + TD_NOM));
      speed = Math.min(MAX_SPEED, Math.max(BASE_SPEED, loopDistance / budgetForLoopDist));
    }

    let ta = TA_NOM;
    let td = TD_NOM;
    const nominalRampDist = speed * 0.5 * (ta + td);
    let distA;
    let distLinear;
    let distD;
    let tLinear;

    if (nominalRampDist > loopDistance) {
      const ratio = loopDistance / Math.max(0.001, nominalRampDist);
      ta = TA_NOM * ratio;
      td = TD_NOM * ratio;
      distA = 0.5 * speed * ta;
      distLinear = 0;
      distD = Math.max(0, loopDistance - distA);
      tLinear = 0;
    } else {
      distA = 0.5 * speed * ta;
      distD = 0.5 * speed * td;
      distLinear = Math.max(0, loopDistance - distA - distD);
      tLinear = distLinear / speed;
    }

    const totalDurationSec = HOLD_SEC + ta + tLinear + td;
    const totalDurationMs = totalDurationSec * 1000;
    const o1 = HOLD_SEC / totalDurationSec;
    const o2 = (HOLD_SEC + ta) / totalDurationSec;
    const o3 = (HOLD_SEC + ta + tLinear) / totalDurationSec;
    const hasLinearCruise = tLinear > 0.0005 && o3 - o2 > 0.0001;

    // Exact inverse interpolation matching the 4-phase track motion profile
    const timeForDisplacement = (rawD) => {
      const d = Math.max(0, Math.min(loopDistance, rawD));
      if (d <= 0) return HOLD_SEC;
      if (distA > 0 && d <= distA) {
        return HOLD_SEC + ta * Math.sqrt(d / distA);
      }
      if (distLinear > 0 && d <= distA + distLinear) {
        return HOLD_SEC + ta + (d - distA) / speed;
      }
      if (distD > 0) {
        const rem = Math.max(0, loopDistance - d);
        return HOLD_SEC + ta + tLinear + td * (1 - Math.sqrt(rem / distD));
      }
      return totalDurationSec;
    };

    const trackKeyframes = [
      { offset: 0, transform: "translate3d(0px, 0, 0)", easing: "linear" },
      { offset: o1, transform: "translate3d(0px, 0, 0)", easing: "cubic-bezier(0.333, 0, 0.667, 0.333)" }
    ];
    if (hasLinearCruise) {
      trackKeyframes.push(
        { offset: o2, transform: `translate3d(${-distA}px, 0, 0)`, easing: "linear" },
        {
          offset: o3,
          transform: `translate3d(${-(distA + distLinear)}px, 0, 0)`,
          easing: "cubic-bezier(0.333, 0.667, 0.667, 1)"
        }
      );
    } else {
      trackKeyframes.push({
        offset: o2,
        transform: `translate3d(${-distA}px, 0, 0)`,
        easing: "cubic-bezier(0.333, 0.667, 0.667, 1)"
      });
    }
    trackKeyframes.push({ offset: 1, transform: `translate3d(${-loopDistance}px, 0, 0)` });

    stageTitleMarqueeMeta = {
      titleText,
      loopDistance,
      totalDurationMs
    };

    marqueeEl.style.setProperty("--marquee-left-fade", "0px");
    stageTitleMarqueeAnim = trackEl.animate(trackKeyframes, {
      duration: totalDurationMs,
      iterations: Infinity
    });

    if (supportsMarqueeMaskProperty() && typeof marqueeEl.animate === "function") {
      const marqueeStyle = getComputedStyle(marqueeEl);
      const fadeSize = marqueeStyle.getPropertyValue("--marquee-fade-size").trim() || "20px";
      const fadePx = Math.max(1, parseFloat(fadeSize) || 20);
      const gapWidth = Math.max(0, loopDistance - primaryWidth);

      const dFadeInEnd = Math.min(fadePx, Math.max(4, primaryWidth * 0.45));
      const nominalOutStart = primaryWidth + 2;
      const nominalOutEnd = loopDistance - fadePx - 6;

      let dFadeOutStart;
      let dFadeOutEnd;
      if (nominalOutEnd - nominalOutStart >= 4) {
        dFadeOutStart = nominalOutStart;
        dFadeOutEnd = nominalOutEnd;
      } else {
        const safeCeil = Math.max(dFadeInEnd + 4, loopDistance - Math.min(fadePx, gapWidth * 0.4) - 2);
        const safeFloor = Math.max(dFadeInEnd + 2, primaryWidth + Math.min(2, gapWidth * 0.1));
        dFadeOutEnd = Math.min(loopDistance - 1, safeCeil);
        dFadeOutStart = Math.min(dFadeOutEnd - 2, safeFloor);
      }

      const tHoldEnd = HOLD_SEC;
      const tFadeInEnd = Math.max(tHoldEnd + 0.001, timeForDisplacement(dFadeInEnd));
      const tFadeOutStart = Math.max(tFadeInEnd + 0.001, timeForDisplacement(dFadeOutStart));
      const tFadeOutEnd = Math.min(
        totalDurationSec - 0.001,
        Math.max(tFadeOutStart + 0.001, timeForDisplacement(dFadeOutEnd))
      );

      const maskKeyframes = [
        { offset: 0, "--marquee-left-fade": "0px", easing: "linear" },
        { offset: tHoldEnd / totalDurationSec, "--marquee-left-fade": "0px", easing: "ease-out" },
        { offset: tFadeInEnd / totalDurationSec, "--marquee-left-fade": fadeSize, easing: "linear" },
        { offset: tFadeOutStart / totalDurationSec, "--marquee-left-fade": fadeSize, easing: "ease-in-out" },
        { offset: tFadeOutEnd / totalDurationSec, "--marquee-left-fade": "0px", easing: "linear" },
        { offset: 1, "--marquee-left-fade": "0px" }
      ];

      stageTitleMarqueeMaskAnim = marqueeEl.animate(maskKeyframes, {
        duration: totalDurationMs,
        iterations: Infinity
      });
    }

    const targetRate = isStageTitleHovered ? 0 : 1;
    stageTitleMarqueeAnim.playbackRate = targetRate;
    if (stageTitleMarqueeMaskAnim) {
      stageTitleMarqueeMaskAnim.playbackRate = targetRate;
    }

    if (preservedProgress > 0) {
      const startTimeOffsetMs = preservedProgress * totalDurationMs;
      stageTitleMarqueeAnim.currentTime = startTimeOffsetMs;
      if (stageTitleMarqueeMaskAnim) {
        stageTitleMarqueeMaskAnim.currentTime = startTimeOffsetMs;
      }
    } else {
      const tlNow =
        document.timeline && typeof document.timeline.currentTime === "number"
          ? document.timeline.currentTime
          : null;
      if (tlNow !== null && targetRate > 0) {
        stageTitleMarqueeAnim.startTime = tlNow;
        if (stageTitleMarqueeMaskAnim) {
          stageTitleMarqueeMaskAnim.startTime = tlNow;
        }
      } else {
        stageTitleMarqueeAnim.currentTime = 0;
        if (stageTitleMarqueeMaskAnim) {
          stageTitleMarqueeMaskAnim.currentTime = 0;
        }
      }
    }

    syncMarqueeMaskWithTrack();
    syncMarqueeVisibilityState();
  }

  function transitionStageTitleText(nextTitle) {
    const trackEl = el.stageTitleTrack;
    const primaryEl = el.stageTitle;
    const cloneEl = el.stageTitleClone;
    if (!primaryEl) return;

    const currentTitle = primaryEl.textContent || "";
    if (currentTitle === nextTitle) {
      if (cloneEl) cloneEl.textContent = nextTitle;
      return;
    }

    const serial = ++stageTitleSwapSerial;
    cancelMarqueeRateTween();
    cancelPendingMarqueeMeasure();
    if (stageTitleMarqueeFadeOutAnim) {
      try {
        stageTitleMarqueeFadeOutAnim.cancel();
      } catch {}
      stageTitleMarqueeFadeOutAnim = null;
    }

    const canAnimateFade =
      state.immersiveOpen &&
      !prefersReducedMotion() &&
      trackEl &&
      typeof trackEl.animate === "function";

    if (!canAnimateFade) {
      primaryEl.textContent = nextTitle;
      if (cloneEl) cloneEl.textContent = nextTitle;
      if (trackEl) trackEl.style.opacity = "";
      if (state.immersiveOpen) {
        syncStageTitleMarquee({ resetAnimation: true });
      }
      return;
    }

    // Pause in place during fade-out so text does not jump back to 0px before disappearing
    if (stageTitleMarqueeAnim) {
      try {
        stageTitleMarqueeAnim.pause();
      } catch {}
    }
    if (stageTitleMarqueeMaskAnim) {
      try {
        if (stageTitleMarqueeAnim && stageTitleMarqueeAnim.currentTime != null) {
          stageTitleMarqueeMaskAnim.currentTime = stageTitleMarqueeAnim.currentTime;
        }
        stageTitleMarqueeMaskAnim.pause();
      } catch {}
    }

    const fadeOutAnim = trackEl.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 95,
      easing: "ease-out",
      fill: "forwards"
    });
    stageTitleMarqueeFadeOutAnim = fadeOutAnim;

    const applyNewTitleAndFadeIn = () => {
      if (serial !== stageTitleSwapSerial) return;
      stageTitleMarqueeFadeOutAnim = null;
      trackEl.style.opacity = "0";
      try {
        fadeOutAnim.cancel();
      } catch {}

      stopStageTitleMarqueeAnimation();
      primaryEl.textContent = nextTitle;
      if (cloneEl) cloneEl.textContent = nextTitle;

      if (state.immersiveOpen) {
        syncStageTitleMarquee({ resetAnimation: true });
      }

      const runFadeIn = () => {
        if (serial !== stageTitleSwapSerial || !state.immersiveOpen) {
          trackEl.style.opacity = "";
          return;
        }
        const fadeInAnim = trackEl.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 105,
          easing: "ease-in",
          fill: "forwards"
        });
        stageTitleMarqueeFadeOutAnim = fadeInAnim;
        const finishSwap = () => {
          if (serial !== stageTitleSwapSerial) return;
          stageTitleMarqueeFadeOutAnim = null;
          trackEl.style.opacity = "";
          try {
            fadeInAnim.cancel();
          } catch {}
        };
        if (fadeInAnim.finished) {
          fadeInAnim.finished.then(finishSwap, finishSwap);
        } else {
          setTimeout(finishSwap, 110);
        }
      };

      requestAnimationFrame(runFadeIn);
    };

    if (fadeOutAnim.finished) {
      fadeOutAnim.finished.then(applyNewTitleAndFadeIn, applyNewTitleAndFadeIn);
    } else {
      setTimeout(applyNewTitleAndFadeIn, 100);
    }
  }

  function syncNowPlayingMetadataUI() {
    const track = getCurrentTrack();
    if (!track) {
      lastMiniTrackId = null;
      el.miniTitle.textContent = "Not Playing";
      el.miniSubtitle.textContent = "Select a song to start listening";
      updatePersistentCoverImg(el.miniArt, el.miniArtWrap, "", "", "mini-art-outgoing", false);
      updatePersistentCoverImg(el.stageArt, el.stageArtworkFrame, "", "", "mini-art-outgoing", false);
      transitionStageTitleText("Choose a Song");
      el.stageArtist.textContent = "Your Personal Cloud Collection";
      el.stageAlbumPill.textContent = "Now Playing";
      updateFavoriteIndicators();
      return;
    }

    const trackChanged = track.id !== lastMiniTrackId;
    lastMiniTrackId = track.id;

    const subtitle = track.album ? `${track.artist} — ${track.album}` : track.artist;
    el.miniTitle.textContent = track.title;
    el.miniSubtitle.textContent = subtitle;
    if (trackChanged) {
      triggerOneShotAnimation(el.miniMeta, "mini-swap-text");
    }

    transitionStageTitleText(track.title);
    el.stageArtist.textContent = track.artist;
    const stageYear = getTrackDisplayYear(track);
    el.stageAlbumPill.textContent =
      (track.album || "Single") + (stageYear ? ` · ${stageYear}` : "");

    const coverAlt = `${track.album || track.title} cover`;
    updatePersistentCoverImg(el.miniArt, el.miniArtWrap, track.artworkUrl, coverAlt, "mini-art-outgoing", trackChanged);
    updatePersistentCoverImg(
      el.stageArt,
      el.stageArtworkFrame,
      track.artworkUrl,
      coverAlt,
      "mini-art-outgoing",
      false
    );

    document.title = `${track.title} · ${track.artist} — Music`;
    updateFavoriteIndicators();

    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album || "Music Vault",
          artwork: track.artworkUrl
            ? [{ src: track.artworkUrl, sizes: "600x600", type: "image/jpeg" }]
            : []
        });
        navigator.mediaSession.setActionHandler("play", () => togglePlayPause());
        navigator.mediaSession.setActionHandler("pause", () => togglePlayPause());
        navigator.mediaSession.setActionHandler("previoustrack", () => playPrev());
        navigator.mediaSession.setActionHandler("nexttrack", () => playNext(false));
      } catch {
        // Ignore unsupported mediaSession actions
      }
    }
  }

  function highlightActiveTrackRow() {
    const isPlaying = !el.audio.paused;
    document.querySelectorAll(".track-row[data-track-id], .quick-pick-item[data-track-id]").forEach((row) => {
      const active = row.dataset.trackId === state.currentTrackId;
      row.classList.toggle("active", active);
      row.classList.toggle("is-playing", active && isPlaying);
    });
    document.querySelectorAll(".queue-item[data-track-id]").forEach((row) => {
      row.classList.toggle("active", row.dataset.trackId === state.currentTrackId);
    });
  }

  // =========================================================================
  // Immersive Stage Open / Close & Queue
  // =========================================================================
  function openImmersiveStage() {
    const alreadyOpen = state.immersiveOpen;
    const openToken = ++stageOpenSerial;
    if (stageCloseCleanupTimer !== null) {
      clearTimeout(stageCloseCleanupTimer);
      stageCloseCleanupTimer = null;
    }
    if (stageOpenTransitionCleanup) {
      stageOpenTransitionCleanup();
      stageOpenTransitionCleanup = null;
    }

    state.immersiveOpen = true;
    el.immersiveStage.classList.add("open");
    el.immersiveStage.setAttribute("aria-hidden", "false");
    stageEngine.setImmersiveOpen(true);
    renderStageQueue();

    if (alreadyOpen) {
      scheduleDoubleRafMarqueeSync({ resetAnimation: false });
      return;
    }

    // Initialize marquee immediately on frame 0 so right-edge mask and clone appear before slide-up begins
    if (el.stageTitleMarquee) {
      el.stageTitleMarquee.style.setProperty("--marquee-left-fade", "0px");
    }
    syncStageTitleMarquee({ resetAnimation: true });

    const fontsPromise =
      document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve();

    const transitionPromise = prefersReducedMotion()
      ? Promise.resolve()
      : new Promise((resolve) => {
          let settled = false;
          const finishTransition = () => {
            if (settled) return;
            settled = true;
            clearTimeout(fallbackTimer);
            el.immersiveStage.removeEventListener("transitionend", onEnd);
            if (stageOpenTransitionCleanup === finishTransition) {
              stageOpenTransitionCleanup = null;
            }
            resolve();
          };
          const onEnd = (e) => {
            if (e.target === el.immersiveStage && (e.propertyName === "transform" || e.propertyName === "opacity")) {
              finishTransition();
            }
          };
          const fallbackTimer = setTimeout(finishTransition, 580);
          stageOpenTransitionCleanup = finishTransition;
          el.immersiveStage.addEventListener("transitionend", onEnd);
        });

    Promise.all([fontsPromise, transitionPromise]).then(() => {
      if (openToken !== stageOpenSerial || !state.immersiveOpen) return;
      const geom = measureStageTitleGeometry();
      if (!geom) return;
      const hasMeta = Boolean(stageTitleMarqueeMeta);
      const changedDist =
        geom.overflowing &&
        (!hasMeta ||
          stageTitleMarqueeMeta.titleText !== geom.titleText ||
          Math.abs(stageTitleMarqueeMeta.loopDistance - geom.loopDistance) > 0.5);
      const changedOverflow =
        (!geom.overflowing && Boolean(el.stageTitleMarquee?.classList.contains("is-marquee"))) ||
        (geom.overflowing && !el.stageTitleMarquee?.classList.contains("is-marquee"));
      if (changedDist || changedOverflow) {
        syncStageTitleMarquee({ resetAnimation: false });
      }
    });
  }

  function closeImmersiveStage() {
    const closeToken = ++stageOpenSerial;
    stageTitleSwapSerial += 1;
    if (stageCloseCleanupTimer !== null) {
      clearTimeout(stageCloseCleanupTimer);
      stageCloseCleanupTimer = null;
    }
    if (stageOpenTransitionCleanup) {
      stageOpenTransitionCleanup();
      stageOpenTransitionCleanup = null;
    }
    if (stageTitleMarqueeFadeOutAnim) {
      try {
        stageTitleMarqueeFadeOutAnim.cancel();
      } catch {}
      stageTitleMarqueeFadeOutAnim = null;
    }
    if (el.stageTitleTrack) {
      el.stageTitleTrack.style.opacity = "";
    }

    state.immersiveOpen = false;
    isStageTitleHovered = false;
    cancelMarqueeRateTween();
    cancelPendingMarqueeMeasure();

    if (stageTitleMarqueeAnim) {
      try {
        stageTitleMarqueeAnim.pause();
      } catch {}
    }
    if (stageTitleMarqueeMaskAnim) {
      try {
        if (stageTitleMarqueeAnim && stageTitleMarqueeAnim.currentTime != null) {
          stageTitleMarqueeMaskAnim.currentTime = stageTitleMarqueeAnim.currentTime;
        }
        stageTitleMarqueeMaskAnim.pause();
      } catch {}
    }

    el.immersiveStage.classList.remove("open");
    el.immersiveStage.setAttribute("aria-hidden", "true");
    stageEngine.setImmersiveOpen(false);

    const cleanupDelayMs = prefersReducedMotion() ? 0 : 460;
    stageCloseCleanupTimer = setTimeout(() => {
      stageCloseCleanupTimer = null;
      if (closeToken !== stageOpenSerial || state.immersiveOpen) return;
      stopStageTitleMarqueeAnimation();
      if (el.stageTitleClone) el.stageTitleClone.style.display = "none";
      if (el.stageTitleMarquee) el.stageTitleMarquee.classList.remove("is-marquee");
    }, cleanupDelayMs);
  }

  function renderQueueItemHTML(t, active) {
    const artHtml = t.artworkUrl
      ? renderArtImgHTML(t.artworkUrl, "", 'loading="lazy"')
      : `<div style="width:42px;height:42px;border-radius:8px;background:rgba(255,255,255,0.1);flex-shrink:0;"></div>`;
    return `
      <button class="queue-item ${active ? "active" : ""}" data-track-id="${escapeHtml(t.id)}" type="button">
        ${artHtml}
        <div class="queue-item-meta">
          <span class="queue-item-title">${escapeHtml(t.title)}</span>
          <span class="queue-item-sub">${escapeHtml(t.artist)} · ${escapeHtml(t.album || "Single")}</span>
        </div>
      </button>
    `;
  }

  function renderStageQueue() {
    const q = state.queue.length > 0 ? state.queue : state.tracks;
    const current = getCurrentTrack();
    let curIdx = current ? q.findIndex((t) => t.id === current.id) : -1;
    if (curIdx < 0 && state.queueIndex >= 0 && state.queueIndex < q.length) {
      curIdx = state.queueIndex;
    }

    const nowPlayingTrack = curIdx >= 0 ? q[curIdx] : null;
    const upcoming = curIdx >= 0 ? q.slice(curIdx + 1) : q;

    el.queueCount.textContent = `${upcoming.length} ${upcoming.length === 1 ? "song" : "songs"} next`;

    let html = "";
    if (nowPlayingTrack) {
      html += `<div class="queue-section-label">Now Playing</div>`;
      html += renderQueueItemHTML(nowPlayingTrack, true);
    }

    html += `<div class="queue-section-label">Playing Next</div>`;
    if (upcoming.length > 0) {
      html += upcoming.map((t) => renderQueueItemHTML(t, false)).join("");
    } else {
      html += `<div class="playlist-empty-hint">End of queue</div>`;
    }

    el.stageQueueList.innerHTML = html;
    hydrateArtworkImages(el.stageQueueList);

    el.stageQueueList.querySelectorAll(".queue-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const track = getTrackById(btn.dataset.trackId);
        if (track) playTrack(track);
      });
    });
  }

  // =========================================================================
  // View Rendering & History Stack
  // =========================================================================
  const navHistory = [
    {
      view: "home",
      selectedAlbumKey: null,
      selectedPlaylistId: null,
      selectedGenreFilter: "All",
      albumsArtistFilter: "",
      songsArtistFilter: ""
    }
  ];
  let navHistoryIndex = 0;

  function captureNavSnapshot() {
    return {
      view: state.currentView,
      selectedAlbumKey: state.selectedAlbumKey,
      selectedPlaylistId: state.selectedPlaylistId,
      selectedGenreFilter: state.selectedGenreFilter,
      albumsArtistFilter: state.albumsArtistFilter,
      songsArtistFilter: state.songsArtistFilter
    };
  }

  function snapshotsEqual(a, b) {
    return (
      a &&
      b &&
      a.view === b.view &&
      a.selectedAlbumKey === b.selectedAlbumKey &&
      a.selectedPlaylistId === b.selectedPlaylistId &&
      a.selectedGenreFilter === b.selectedGenreFilter &&
      a.albumsArtistFilter === b.albumsArtistFilter &&
      a.songsArtistFilter === b.songsArtistFilter
    );
  }

  function updateHistoryButtons() {
    if (el.btnNavBack) el.btnNavBack.disabled = navHistoryIndex <= 0;
    if (el.btnNavForward) el.btnNavForward.disabled = navHistoryIndex >= navHistory.length - 1;
  }

  function applyNavSnapshot(snap) {
    if (!snap) return;
    state.selectedAlbumKey = snap.selectedAlbumKey || null;
    state.selectedPlaylistId = snap.selectedPlaylistId || null;
    state.selectedGenreFilter = snap.selectedGenreFilter || "All";
    state.albumsArtistFilter = snap.albumsArtistFilter || "";
    state.songsArtistFilter = snap.songsArtistFilter || "";
    navigateTo(snap.view, {
      keepAlbumsFilter: true,
      keepSongsArtistFilter: true,
      skipHistory: true
    });
  }

  function goBackHistory() {
    if (navHistoryIndex <= 0) return;
    navHistoryIndex -= 1;
    applyNavSnapshot(navHistory[navHistoryIndex]);
    updateHistoryButtons();
  }

  function goForwardHistory() {
    if (navHistoryIndex >= navHistory.length - 1) return;
    navHistoryIndex += 1;
    applyNavSnapshot(navHistory[navHistoryIndex]);
    updateHistoryButtons();
  }

  function navigateTo(
    view,
    { keepAlbumsFilter = false, keepSongsArtistFilter = false, skipHistory = false } = {}
  ) {
    state.currentView = view;
    if (view === "albums" && !keepAlbumsFilter) {
      state.albumsArtistFilter = "";
    }
    if (view === "songs" && !keepSongsArtistFilter) {
      state.songsArtistFilter = "";
    }
    document.querySelectorAll(".nav-item[data-view], .mobile-tab[data-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === view);
    });
    document.querySelectorAll(".nav-item[data-playlist-id]").forEach((btn) => {
      btn.classList.toggle("active", view === "playlist-detail" && btn.dataset.playlistId === state.selectedPlaylistId);
    });

    if (!skipHistory) {
      const snap = captureNavSnapshot();
      const currentSnap = navHistory[navHistoryIndex];
      if (!snapshotsEqual(currentSnap, snap)) {
        navHistory.splice(navHistoryIndex + 1);
        navHistory.push(snap);
        navHistoryIndex = navHistory.length - 1;
      }
    }
    updateHistoryButtons();

    const activeBtn = getActiveSidebarNavButton();
    updateNavSlidingIndicator({ animate: true, bounceBtn: activeBtn });

    renderCurrentView();
    const mainStage = el.mainStage || document.getElementById("main-stage");
    if (mainStage) {
      mainStage.scrollTop = 0;
      syncTopbarScrolled();
    }
  }

  function renderTrackRowsHTML(tracks, { playlistId = null } = {}) {
    if (tracks.length === 0) {
      return `
        <div class="empty-state">
          <h3>No matching songs</h3>
          <p>Try a different search term or check your Yandex Disk library.</p>
        </div>
      `;
    }

    const isPlaying = !el.audio.paused;

    return `
      <div class="track-list">
        ${tracks
          .map((t, idx) => {
            const active = t.id === state.currentTrackId;
            const fav = isFavorite(t);
            const isCached = Boolean(t.artworkUrl && isArtworkLoaded(t.artworkUrl));
            const artCellClass = t.artworkUrl
              ? isCached
                ? "art-loaded"
                : "has-art-pending"
              : t.metadataLoaded
              ? ""
              : "has-art-pending";
            const artHtml = t.artworkUrl
              ? renderArtImgHTML(t.artworkUrl, t.album, 'loading="lazy"')
              : `<div style="width:100%;height:100%;display:grid;place-items:center;color:rgba(255,255,255,0.35);"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></div>`;

            const versionBadge = t.versionTag
              ? `<span class="version-pill">${escapeHtml(t.versionTag)}</span>`
              : "";

            const durText = t.durationSec ? formatTime(t.durationSec) : "—";

            return `
              <div class="track-row ${active ? "active" : ""} ${active && isPlaying ? "is-playing" : ""}" data-track-id="${escapeHtml(t.id)}" role="button" tabindex="0">
                <div class="track-index-cell">
                  <span class="track-index-num">${idx + 1}</span>
                  <span class="track-index-play" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>
                  </span>
                  <span class="track-eq" aria-hidden="true"><span></span><span></span><span></span></span>
                </div>

                <div class="track-art-cell ${artCellClass}">${artHtml}</div>

                <div class="track-main-cell">
                  <div class="track-title-line">
                    <span class="track-title">${escapeHtml(t.title)}</span>
                    ${versionBadge}
                  </div>
                  <span class="track-artist">${escapeHtml(t.artist)}</span>
                </div>

                <div class="track-album-cell">
                  <span class="track-album-name">${escapeHtml(t.album || "Single")}</span>
                  <span class="track-album-meta">${escapeHtml(
                    [getTrackDisplayYear(t), t.genre].filter(Boolean).join(" · ")
                  )}</span>
                </div>

                <div class="track-actions-cell">
                  <button class="fav-btn ${fav ? "is-fav" : ""}" data-action="fav" data-track-id="${escapeHtml(t.id)}" type="button" title="Toggle Favorite" aria-label="Toggle Favorite">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M12 20.5s-7.5-4.7-9.4-9.2C1.2 7.9 3.6 4.5 7.2 4.5c2 0 3.7 1 4.8 2.6 1.1-1.6 2.8-2.6 4.8-2.6 3.6 0 6 3.4 4.6 6.8-1.9 4.5-9.4 9.2-9.4 9.2z" />
                    </svg>
                  </button>
                  <button class="icon-btn subtle" data-action="more" data-track-id="${escapeHtml(t.id)}" ${
                    playlistId ? `data-playlist-remove="${escapeHtml(playlistId)}"` : ""
                  } type="button" title="Options" aria-label="Track Options">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="5" cy="12" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="19" cy="12" r="1.8" />
                    </svg>
                  </button>
                  <span class="track-duration" data-track-id="${escapeHtml(t.id)}">${durText}</span>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function getGenreTilesData(tracks) {
    const groups = new Map();
    for (const g of window.MusicAPI.GENRE_GROUPS) {
      groups.set(g, { genre: g, count: 0, artworks: [], artists: [] });
    }
    for (const t of tracks) {
      const g = t.genre && groups.has(t.genre) ? t.genre : "";
      if (!g) continue;
      const entry = groups.get(g);
      entry.count += 1;
      if (t.artworkUrl && entry.artworks.length < 4 && !entry.artworks.includes(t.artworkUrl)) {
        entry.artworks.push(t.artworkUrl);
      }
      const artist = (t.artist || "").trim();
      if (
        artist &&
        artist.toLowerCase() !== "unknown artist" &&
        entry.artists.length < 3 &&
        !entry.artists.includes(artist)
      ) {
        entry.artists.push(artist);
      }
    }
    return Array.from(groups.values()).filter((item) => item.count > 0);
  }

  function renderGenreTilesHTML(tiles) {
    if (!tiles || tiles.length === 0) return "";
    return `
      <div class="genre-grid genre-rail-mobile">
        ${tiles
          .map((item) => {
            const covers = item.artworks.slice(0, 4);
            const coverCount = covers.length;
            const artistsSummary = item.artists.join(" · ");
            const collageHtml =
              coverCount === 0
                ? `<div class="genre-tile-thumb is-empty" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" opacity="0.35"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></div>`
                : covers
                    .map((url) => {
                      const isCached = isArtworkLoaded(url);
                      return `<div class="genre-tile-thumb ${isCached ? "art-loaded" : "has-art-pending"}">${renderArtImgHTML(
                        url,
                        "",
                        'loading="lazy"'
                      )}</div>`;
                    })
                    .join("");
            return `
              <button class="genre-tile" data-genre="${escapeHtml(item.genre)}" type="button">
                <div class="genre-tile-info">
                  <div class="genre-tile-head">
                    <span class="genre-tile-name">${escapeHtml(item.genre)}</span>
                    ${
                      artistsSummary
                        ? `<span class="genre-tile-artists">${escapeHtml(artistsSummary)}</span>`
                        : ""
                    }
                  </div>
                  <div class="genre-tile-footer">
                    <span class="genre-tile-count">${item.count} ${item.count === 1 ? "song" : "songs"}</span>
                    <span class="genre-tile-arrow" aria-hidden="true">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="9 6 15 12 9 18"/>
                      </svg>
                    </span>
                  </div>
                </div>
                <div class="genre-tile-stage" aria-hidden="true">
                  <div class="genre-tile-collage count-${coverCount}">${collageHtml}</div>
                </div>
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderAlbumCardsHTML(albums) {
    return `
      <div class="album-grid">
        ${albums
          .map((alb) => {
            const isCached = Boolean(alb.artworkUrl && isArtworkLoaded(alb.artworkUrl));
            const coverClass = alb.artworkUrl ? (isCached ? "art-loaded" : "has-art-pending") : "";
            const artHtml = alb.artworkUrl
              ? renderArtImgHTML(alb.artworkUrl, alb.title, 'loading="lazy"')
              : `<div style="width:100%;height:100%;display:grid;place-items:center;color:rgba(255,255,255,0.3);"><svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></div>`;
            return `
              <div class="album-card" data-album-key="${escapeHtml(alb.key)}" role="button" tabindex="0">
                <div class="album-card-cover ${coverClass}">
                  ${artHtml}
                  <button class="album-card-play" data-play-album="${escapeHtml(alb.key)}" type="button" aria-label="Play Album">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>
                  </button>
                </div>
                <div class="album-card-title">${escapeHtml(alb.title)}</div>
                <div class="album-card-sub">${escapeHtml(alb.artist)}${alb.year ? ` · ${escapeHtml(alb.year)}` : ""}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function bindTrackListInteractions(container, contextTracks) {
    container.querySelectorAll(".track-row").forEach((row) => {
      const trackId = row.dataset.trackId;
      const playRow = () => {
        const track = getTrackById(trackId);
        if (track) playTrack(track, contextTracks);
      };

      row.addEventListener("click", (e) => {
        const favBtn = e.target.closest('[data-action="fav"]');
        if (favBtn) {
          e.stopPropagation();
          const t = getTrackById(favBtn.dataset.trackId);
          if (t) toggleFavorite(t);
          return;
        }
        const moreBtn = e.target.closest('[data-action="more"]');
        if (moreBtn) {
          e.stopPropagation();
          const t = getTrackById(moreBtn.dataset.trackId);
          if (t) openTrackOptionsModal(t, moreBtn.dataset.playlistRemove || null);
          return;
        }
        playRow();
      });

      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          playRow();
        }
      });
    });

    container.querySelectorAll(".album-card").forEach((card) => {
      const key = card.dataset.albumKey;
      card.addEventListener("click", (e) => {
        const playBtn = e.target.closest("[data-play-album]");
        const alb = getGroupedAlbums().find((a) => a.key === key);
        if (!alb) return;
        if (playBtn) {
          e.stopPropagation();
          if (alb.tracks.length > 0) playTrack(alb.tracks[0], alb.tracks);
          return;
        }
        state.selectedAlbumKey = key;
        navigateTo("album-detail");
      });
    });
  }

  function getRecentlyPlayedTracks(pool) {
    if (!Array.isArray(state.recentlyPlayed) || state.recentlyPlayed.length === 0) return [];
    const result = [];
    const seen = new Set();
    for (const key of state.recentlyPlayed) {
      const found = pool.find((t) => getTrackFavKey(t) === key || t.id === key);
      if (found && !seen.has(found.id)) {
        seen.add(found.id);
        result.push(found);
      }
    }
    return result;
  }

  function getHomeMoodPills(filteredAll) {
    const recentCount = getRecentlyPlayedTracks(filteredAll).length;
    const genreCounts = new Map();
    for (const t of filteredAll) {
      if (!t.genre) continue;
      genreCounts.set(t.genre, (genreCounts.get(t.genre) || 0) + 1);
    }

    const pills = [{ key: "All", label: "All", count: null }];
    if (recentCount > 0) {
      pills.push({ key: "Recently Played", label: "Recently Played", count: recentCount });
    }
    for (const g of window.MusicAPI.GENRE_GROUPS) {
      const c = genreCounts.get(g) || 0;
      if (c > 0) {
        pills.push({ key: g, label: g, count: c });
      }
    }

    if (!pills.some((p) => p.key === state.homeMoodFilter)) {
      state.homeMoodFilter = "All";
    }
    return pills;
  }

  function renderHomeMoodBarHTML(filteredAll) {
    const pills = getHomeMoodPills(filteredAll);
    return `
      <div class="mood-bar-wrap">
        <div class="mood-bar" id="home-mood-bar" role="tablist" aria-label="Mood and Genre Filters">
          ${pills
            .map(
              (p) => `
            <button class="mood-chip ${state.homeMoodFilter === p.key ? "active" : ""}" data-home-mood="${escapeHtml(
                p.key
              )}" type="button" role="tab" aria-selected="${state.homeMoodFilter === p.key ? "true" : "false"}">
              <span>${escapeHtml(p.label)}</span>
              ${p.count !== null ? `<span class="mood-chip-count">${p.count}</span>` : ""}
            </button>
          `
            )
            .join("")}
        </div>
      </div>
    `;
  }

  function bindMoodChipClick(btn) {
    if (!btn || btn.dataset.moodBound) return;
    btn.dataset.moodBound = "1";
    btn.addEventListener("click", () => {
      const nextMood = btn.dataset.homeMood || "All";
      if (state.homeMoodFilter === nextMood) return;

      const moodBar = document.getElementById("home-mood-bar");
      state.homeMoodFilter = nextMood;

      if (state.searchQuery.trim() && filterTracks(state.tracks).length === 0) {
        handleSearch("");
        return;
      }

      if (moodBar) {
        moodBar.querySelectorAll(".mood-chip").forEach((chip) => {
          const isSel = chip.dataset.homeMood === nextMood;
          chip.classList.toggle("active", isSel);
          chip.setAttribute("aria-selected", isSel ? "true" : "false");
        });
        btn.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
        renderHomeSectionsOnly();
      } else {
        renderCurrentView();
      }
    });
  }

  function createMoodChipElement(pill) {
    const btn = document.createElement("button");
    btn.className = `mood-chip${state.homeMoodFilter === pill.key ? " active" : ""}`;
    btn.dataset.homeMood = pill.key;
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", state.homeMoodFilter === pill.key ? "true" : "false");

    const labelSpan = document.createElement("span");
    labelSpan.textContent = pill.label;
    btn.appendChild(labelSpan);

    if (pill.count !== null) {
      const countSpan = document.createElement("span");
      countSpan.className = "mood-chip-count";
      countSpan.textContent = String(pill.count);
      btn.appendChild(countSpan);
    }

    bindMoodChipClick(btn);
    return btn;
  }

  function bindHomeMoodChips(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll("[data-home-mood]").forEach(bindMoodChipClick);
  }

  function refreshHomeMoodBarInPlace() {
    if (state.currentView !== "home") return;
    const moodBar = document.getElementById("home-mood-bar");
    if (!moodBar) return;

    const filteredAll = filterTracks(state.tracks);
    const pills = getHomeMoodPills(filteredAll);
    const validKeys = new Set(pills.map((p) => p.key));

    const existingByKey = new Map();
    moodBar.querySelectorAll(".mood-chip[data-home-mood]").forEach((chip) => {
      const key = chip.dataset.homeMood;
      if (!validKeys.has(key)) {
        chip.remove();
      } else {
        existingByKey.set(key, chip);
      }
    });

    let anchor = null;
    for (const pill of pills) {
      let chip = existingByKey.get(pill.key);
      if (chip) {
        const isSel = state.homeMoodFilter === pill.key;
        chip.classList.toggle("active", isSel);
        chip.setAttribute("aria-selected", isSel ? "true" : "false");

        let countSpan = chip.querySelector(".mood-chip-count");
        if (pill.count !== null) {
          const countText = String(pill.count);
          if (!countSpan) {
            countSpan = document.createElement("span");
            countSpan.className = "mood-chip-count";
            countSpan.textContent = countText;
            chip.appendChild(countSpan);
          } else if (countSpan.textContent !== countText) {
            countSpan.textContent = countText;
          }
        } else if (countSpan) {
          countSpan.remove();
        }

        if (!anchor) {
          if (moodBar.firstElementChild !== chip) moodBar.prepend(chip);
        } else if (anchor.nextElementSibling !== chip) {
          anchor.after(chip);
        }
      } else {
        chip = createMoodChipElement(pill);
        if (!anchor) {
          moodBar.prepend(chip);
        } else {
          anchor.after(chip);
        }
      }
      anchor = chip;
    }
  }

  function renderQuickPicksHTML(tracks) {
    if (!tracks || tracks.length === 0) {
      return `
        <div class="empty-state">
          <h3>No matching songs</h3>
          <p>Try picking another mood filter or clearing your search.</p>
        </div>
      `;
    }

    const isPlaying = !el.audio.paused;
    const rowsCount = Math.min(4, Math.max(1, tracks.length));

    return `
      <div class="quick-picks-grid" data-carousel-track="quick-picks" style="grid-template-rows: repeat(${rowsCount}, minmax(0, 1fr));">
        ${tracks
          .map((t) => {
            const active = t.id === state.currentTrackId;
            const fav = isFavorite(t);
            const isCached = Boolean(t.artworkUrl && isArtworkLoaded(t.artworkUrl));
            const artClass = t.artworkUrl
              ? isCached
                ? "art-loaded"
                : "has-art-pending"
              : t.metadataLoaded
              ? ""
              : "has-art-pending";
            const artHtml = t.artworkUrl
              ? renderArtImgHTML(t.artworkUrl, t.album, 'loading="lazy"')
              : `<div class="art-fallback-icon" style="width:100%;height:100%;display:grid;place-items:center;color:rgba(255,255,255,0.34);"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></div>`;
            const versionBadge = t.versionTag ? `<span class="version-pill">${escapeHtml(t.versionTag)}</span>` : "";
            const subParts = [t.artist];
            if (t.durationSec) subParts.push(formatTime(t.durationSec));
            else if (t.album && t.album !== "Loading album...") subParts.push(t.album);

            return `
              <div class="quick-pick-item ${active ? "active" : ""} ${
              active && isPlaying ? "is-playing" : ""
            }" data-track-id="${escapeHtml(t.id)}" role="button" tabindex="0">
                <div class="quick-pick-art ${artClass}">
                  ${artHtml}
                  <div class="quick-pick-art-overlay" aria-hidden="true">
                    <svg class="qp-play-glyph" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z" /></svg>
                    <span class="qp-eq"><span></span><span></span><span></span></span>
                  </div>
                </div>
                <div class="quick-pick-meta">
                  <div class="quick-pick-title-line">
                    <span class="quick-pick-title">${escapeHtml(t.title)}</span>
                    ${versionBadge}
                  </div>
                  <span class="quick-pick-sub">${escapeHtml(subParts.join(" · "))}</span>
                </div>
                <div class="quick-pick-actions">
                  <button class="fav-btn ${fav ? "is-fav" : ""}" data-action="fav" data-track-id="${escapeHtml(
              t.id
            )}" type="button" title="Toggle Favorite" aria-label="Toggle Favorite">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M12 20.5s-7.5-4.7-9.4-9.2C1.2 7.9 3.6 4.5 7.2 4.5c2 0 3.7 1 4.8 2.6 1.1-1.6 2.8-2.6 4.8-2.6 3.6 0 6 3.4 4.6 6.8-1.9 4.5-9.4 9.2-9.4 9.2z" />
                    </svg>
                  </button>
                  <button class="icon-btn subtle quick-pick-more" data-action="more" data-track-id="${escapeHtml(
              t.id
            )}" type="button" title="Options" aria-label="Track Options">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="5" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="12" cy="19" r="1.8" />
                    </svg>
                  </button>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderHomeAlbumsCarouselHTML(albums) {
    return `
      <div class="album-carousel" data-carousel-track="albums">
        ${albums
          .map((alb) => {
            const isCached = Boolean(alb.artworkUrl && isArtworkLoaded(alb.artworkUrl));
            const coverClass = alb.artworkUrl ? (isCached ? "art-loaded" : "has-art-pending") : "";
            const artHtml = alb.artworkUrl
              ? renderArtImgHTML(alb.artworkUrl, alb.title, 'loading="lazy"')
              : `<div style="width:100%;height:100%;display:grid;place-items:center;color:rgba(255,255,255,0.3);"><svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></div>`;
            return `
              <div class="album-card" data-album-key="${escapeHtml(alb.key)}" role="button" tabindex="0">
                <div class="album-card-cover ${coverClass}">
                  ${artHtml}
                  <button class="album-card-play" data-play-album="${escapeHtml(alb.key)}" type="button" aria-label="Play Album">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>
                  </button>
                </div>
                <div class="album-card-title">${escapeHtml(alb.title)}</div>
                <div class="album-card-sub">${escapeHtml(alb.artist)}${alb.year ? ` · ${escapeHtml(alb.year)}` : ""}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function syncCarouselArrowStates(name, rootEl = el.viewRoot) {
    if (!rootEl) return;
    const track = rootEl.querySelector(`[data-carousel-track="${CSS.escape(name)}"]`);
    const prevBtn = rootEl.querySelector(`[data-carousel-prev="${CSS.escape(name)}"]`);
    const nextBtn = rootEl.querySelector(`[data-carousel-next="${CSS.escape(name)}"]`);
    if (!track || !prevBtn || !nextBtn) return;

    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    prevBtn.disabled = track.scrollLeft <= 4;
    nextBtn.disabled = maxScroll <= 4 || track.scrollLeft >= maxScroll - 4;
  }

  function bindCarouselControls(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll("[data-carousel-track]").forEach((track) => {
      const name = track.dataset.carouselTrack;
      const sync = () => syncCarouselArrowStates(name, rootEl);
      track.addEventListener("scroll", sync, { passive: true });
      sync();
    });

    rootEl.querySelectorAll("[data-carousel-prev], [data-carousel-next]").forEach((btn) => {
      const isPrev = btn.hasAttribute("data-carousel-prev");
      const name = isPrev ? btn.dataset.carouselPrev : btn.dataset.carouselNext;
      btn.addEventListener("click", () => {
        const track = rootEl.querySelector(`[data-carousel-track="${CSS.escape(name)}"]`);
        if (!track) return;
        const cs = getComputedStyle(track);
        const gap = parseFloat(cs.columnGap || cs.gap || "18") || 0;
        const padLeft = parseFloat(cs.paddingLeft || "0") || 0;
        const padRight = parseFloat(cs.paddingRight || "0") || 0;
        const firstItem = track.firstElementChild;
        const itemWidth = firstItem ? firstItem.getBoundingClientRect().width : 0;
        const visibleWidth = Math.max(1, track.clientWidth - padLeft - padRight);
        let step;
        if (itemWidth > 0) {
          const unit = itemWidth + gap;
          const visibleCols = Math.max(1, Math.floor((visibleWidth + gap + 2) / unit));
          step = Math.round(visibleCols * unit);
        } else {
          step = Math.max(240, Math.round(visibleWidth * 0.82));
        }
        track.scrollBy({ left: isPrev ? -step : step, behavior: "smooth" });
      });
    });
  }

  function buildHomeSectionsData(filteredAll) {
    let moodPool = filteredAll;
    if (state.homeMoodFilter === "Recently Played") {
      moodPool = getRecentlyPlayedTracks(filteredAll);
    } else if (state.homeMoodFilter !== "All") {
      moodPool = filteredAll
        .filter((t) => t.genre === state.homeMoodFilter)
        .slice()
        .sort((a, b) => (a.genreOrder || 999) - (b.genreOrder || 999));
    }

    const quickPickTracks = moodPool.slice(0, 24);
    const genreTiles = getGenreTilesData(filteredAll);

    const searchLower = state.searchQuery.trim().toLowerCase();
    const homeAlbums = getGroupedAlbums()
      .filter((a) => {
        if (
          state.homeMoodFilter !== "All" &&
          state.homeMoodFilter !== "Recently Played"
        ) {
          if (!a.tracks.some((t) => t.genre === state.homeMoodFilter)) return false;
        }
        if (!searchLower) return true;
        return (
          a.title.toLowerCase().includes(searchLower) ||
          a.artist.toLowerCase().includes(searchLower)
        );
      })
      .sort((a, b) => {
        const aFeatured = Number(albumMatchesArtist(a, HOME_FEATURED_ARTIST));
        const bFeatured = Number(albumMatchesArtist(b, HOME_FEATURED_ARTIST));
        if (bFeatured !== aFeatured) return bFeatured - aFeatured;
        const aConcrete = Number(isConcreteAlbumName(a.title) && Boolean(a.artworkUrl));
        const bConcrete = Number(isConcreteAlbumName(b.title) && Boolean(b.artworkUrl));
        if (bConcrete !== aConcrete) return bConcrete - aConcrete;
        return b.tracks.length - a.tracks.length;
      });

    const searchBannerHtml = searchLower
      ? `
        <div class="home-search-strip">
          <span>Showing <strong>${filteredAll.length}</strong> ${
          filteredAll.length === 1 ? "song" : "songs"
        } for "${escapeHtml(state.searchQuery.trim())}"</span>
          <button class="section-link" id="home-strip-clear-search" type="button">Clear</button>
        </div>
      `
      : "";

    const quickEyebrow =
      state.homeMoodFilter === "All"
        ? "Start Radio From a Song"
        : `Filtered · ${state.homeMoodFilter}`;

    const quickPicksSection = `
      <section class="home-section">
        <div class="section-header${quickPickTracks.length > 0 ? " section-header-stacked" : ""}">
          <div class="section-header-left">
            <span class="section-eyebrow">${escapeHtml(quickEyebrow)}</span>
            <h2 class="section-title">Quick Picks</h2>
          </div>
          <div class="section-header-right">
            ${
              quickPickTracks.length > 0
                ? `
                <button class="section-pill-btn primary" id="home-quick-play" type="button">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>
                  <span>Play all</span>
                </button>
                <button class="section-pill-btn" id="home-shuffle-all" type="button" title="Shuffle Mix">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>
                  <span>Shuffle</span>
                </button>`
                : ""
            }
            <div class="carousel-nav-group">
              <button class="carousel-btn" data-carousel-prev="quick-picks" type="button" aria-label="Scroll Quick Picks Left" disabled>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              </button>
              <button class="carousel-btn" data-carousel-next="quick-picks" type="button" aria-label="Scroll Quick Picks Right" disabled>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
              </button>
            </div>
            <button class="section-link" id="link-see-all-songs" type="button">See All (${moodPool.length}) ›</button>
          </div>
        </div>
        ${renderQuickPicksHTML(quickPickTracks)}
      </section>
    `;

    const albumsSection =
      homeAlbums.length > 0
        ? `
      <section class="home-section">
        <div class="section-header">
          <div class="section-header-left">
            <span class="section-eyebrow">Official Releases</span>
            <h2 class="section-title">Featured Albums</h2>
          </div>
          <div class="section-header-right">
            <div class="carousel-nav-group">
              <button class="carousel-btn" data-carousel-prev="albums" type="button" aria-label="Scroll Albums Left" disabled>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              </button>
              <button class="carousel-btn" data-carousel-next="albums" type="button" aria-label="Scroll Albums Right" disabled>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
              </button>
            </div>
            <button class="section-link" id="link-see-all-albums" type="button">See All (${homeAlbums.length}) ›</button>
          </div>
        </div>
        ${renderHomeAlbumsCarouselHTML(homeAlbums.slice(0, 14))}
      </section>
    `
        : "";

    const browseByGenreSection =
      genreTiles.length > 0
        ? `
      <section class="home-section">
        <div class="section-header">
          <div class="section-header-left">
            <span class="section-eyebrow">Curated Categories</span>
            <h2 class="section-title">Explore by Genre</h2>
          </div>
          <div class="section-header-right">
            <button class="section-link" id="link-browse-genres-all" type="button">All Genres (${filteredAll.length}) ›</button>
          </div>
        </div>
        ${renderGenreTilesHTML(genreTiles)}
      </section>
    `
        : "";

    return {
      moodPool,
      quickPickTracks,
      html: `
        ${searchBannerHtml}
        ${quickPicksSection}
        ${albumsSection}
        ${browseByGenreSection}
      `
    };
  }

  function bindHomeSectionsInteractions(hostEl, moodPool, quickPickTracks) {
    if (!hostEl) return;

    document.getElementById("home-strip-clear-search")?.addEventListener("click", () => {
      handleSearch("");
    });

    document.getElementById("home-shuffle-all")?.addEventListener("click", () => {
      if (moodPool.length === 0) return;
      state.shuffle = true;
      persistState();
      updateTransportModeButtons();
      const pick = moodPool[Math.floor(Math.random() * moodPool.length)];
      playTrack(pick, moodPool);
    });

    document.getElementById("home-quick-play")?.addEventListener("click", () => {
      if (quickPickTracks.length > 0) {
        playTrack(quickPickTracks[0], moodPool);
      }
    });

    hostEl.querySelectorAll(".quick-pick-item[data-track-id]").forEach((row) => {
      const trackId = row.dataset.trackId;
      const playRow = () => {
        const t = getTrackById(trackId);
        if (t) playTrack(t, moodPool);
      };

      row.addEventListener("click", (e) => {
        const favBtn = e.target.closest('[data-action="fav"]');
        if (favBtn) {
          e.stopPropagation();
          const t = getTrackById(favBtn.dataset.trackId);
          if (t) toggleFavorite(t);
          return;
        }
        const moreBtn = e.target.closest('[data-action="more"]');
        if (moreBtn) {
          e.stopPropagation();
          const t = getTrackById(moreBtn.dataset.trackId);
          if (t) openTrackOptionsModal(t);
          return;
        }
        playRow();
      });

      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          playRow();
        }
      });
    });

    document.getElementById("link-see-all-songs")?.addEventListener("click", () => {
      if (state.homeMoodFilter !== "All" && state.homeMoodFilter !== "Recently Played") {
        state.selectedGenreFilter = state.homeMoodFilter;
      }
      navigateTo("songs");
    });

    document.getElementById("link-browse-genres-all")?.addEventListener("click", () => {
      state.selectedGenreFilter = "All";
      navigateTo("songs");
    });

    document.getElementById("link-see-all-albums")?.addEventListener("click", () => {
      state.albumsArtistFilter = "";
      navigateTo("albums");
    });

    hostEl.querySelectorAll(".genre-tile[data-genre]").forEach((tile) => {
      tile.addEventListener("click", () => {
        state.selectedGenreFilter = tile.dataset.genre || "All";
        navigateTo("songs");
      });
    });

    bindCarouselControls(hostEl);
    bindTrackListInteractions(hostEl, moodPool);
  }

  function renderHomeSectionsOnly() {
    const hostEl = document.getElementById("home-sections-host");
    if (!hostEl) {
      renderCurrentView();
      return;
    }

    const filteredAll = filterTracks(state.tracks);
    const { moodPool, quickPickTracks, html } = buildHomeSectionsData(filteredAll);

    hostEl.innerHTML = html;
    hydrateArtworkImages(hostEl);
    bindHomeSectionsInteractions(hostEl, moodPool, quickPickTracks);
  }

  function renderCurrentView() {
    renderCurrentViewBody();
    hydrateArtworkImages(el.viewRoot);
  }

  function renderCurrentViewBody() {
    if (state.isLoadingLibrary) return;

    if (state.syncError && state.tracks.length === 0) {
      el.topbarTitle.textContent = "Connection Issue";
      el.viewRoot.innerHTML = `
        <div class="empty-state">
          <h3>Unable to reach Yandex Disk</h3>
          <p>${escapeHtml(state.syncError)}</p>
          <button class="pill-btn" id="retry-sync-btn" type="button">Retry Sync</button>
        </div>
      `;
      document.getElementById("retry-sync-btn")?.addEventListener("click", () => loadLibrary());
      return;
    }

    const filteredAll = filterTracks(state.tracks);

    if (state.currentView === "home") {
      el.topbarTitle.textContent = "Home";

      if (filteredAll.length === 0 && state.searchQuery.trim()) {
        el.viewRoot.innerHTML = `
          ${renderHomeMoodBarHTML(state.tracks)}
          <div class="empty-state">
            <h3>No matches for "${escapeHtml(state.searchQuery.trim())}"</h3>
            <p>Try searching a different song title, artist, or album.</p>
            <button class="pill-btn" id="home-clear-search-btn" type="button">Clear Search</button>
          </div>
        `;
        document.getElementById("home-clear-search-btn")?.addEventListener("click", () => {
          handleSearch("");
        });
        bindHomeMoodChips(el.viewRoot);
        return;
      }

      const moodBarHtml = renderHomeMoodBarHTML(filteredAll);
      const { moodPool, quickPickTracks, html } = buildHomeSectionsData(filteredAll);

      el.viewRoot.innerHTML = `
        ${moodBarHtml}
        <div id="home-sections-host">${html}</div>
      `;

      bindHomeMoodChips(el.viewRoot);
      const hostEl = document.getElementById("home-sections-host");
      bindHomeSectionsInteractions(hostEl, moodPool, quickPickTracks);
      return;
    }

    if (state.currentView === "songs") {
      el.topbarTitle.textContent = state.songsArtistFilter ? state.songsArtistFilter : "All Songs";
      const artistFiltered = state.songsArtistFilter
        ? filteredAll.filter((t) => artistMatchesName(t.artist, state.songsArtistFilter))
        : filteredAll;
      const availableSet = new Set(artistFiltered.map((t) => (t.genre || "").trim()).filter(Boolean));
      const genres = window.MusicAPI.GENRE_GROUPS.filter((g) => availableSet.has(g));
      if (state.selectedGenreFilter !== "All" && !genres.includes(state.selectedGenreFilter)) {
        state.selectedGenreFilter = "All";
      }
      const visibleSongs =
        state.selectedGenreFilter === "All"
          ? artistFiltered
          : artistFiltered
              .filter((t) => t.genre === state.selectedGenreFilter)
              .slice()
              .sort((a, b) => (a.genreOrder || 999) - (b.genreOrder || 999));

      const artistFilterChipHtml = state.songsArtistFilter
        ? `
          <button class="filter-chip" id="clear-songs-artist-filter" type="button" title="Clear artist filter">
            <span>${escapeHtml(state.songsArtistFilter)}</span>
            <span aria-hidden="true">✕</span>
          </button>
        `
        : "";

      const genreChipsHtml =
        genres.length > 0 || state.songsArtistFilter
          ? `
        <div class="genre-chips-bar" role="tablist" aria-label="Filter by Genre">
          ${artistFilterChipHtml}
          ${["All", ...genres]
            .map(
              (g) => `
            <button class="genre-chip ${state.selectedGenreFilter === g ? "active" : ""}" data-genre-chip="${escapeHtml(
                g
              )}" type="button">${escapeHtml(g)}</button>
          `
            )
            .join("")}
        </div>
      `
          : "";

      el.viewRoot.innerHTML = `
        <div class="view-banner">
          <div class="view-banner-main">
            <div>
              <h1 class="view-banner-title">${
                state.songsArtistFilter ? escapeHtml(state.songsArtistFilter) : "All Songs"
              }</h1>
              <p class="view-banner-sub">${visibleSongs.length} ${
                visibleSongs.length === 1 ? "song" : "songs"
              } from Yandex Disk · Automatic album artwork</p>
            </div>
          </div>
          <div class="view-banner-actions">
            <button class="circle-action-btn primary" id="songs-play-all" type="button">Play</button>
            <button class="circle-action-btn secondary" id="songs-shuffle-all" type="button">Shuffle</button>
          </div>
        </div>
        ${genreChipsHtml}
        ${renderTrackRowsHTML(visibleSongs)}
      `;
      document.getElementById("clear-songs-artist-filter")?.addEventListener("click", () => {
        state.songsArtistFilter = "";
        renderCurrentView();
      });
      el.viewRoot.querySelectorAll("[data-genre-chip]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.selectedGenreFilter = btn.dataset.genreChip;
          renderCurrentView();
        });
      });
      document.getElementById("songs-play-all")?.addEventListener("click", () => {
        if (visibleSongs.length > 0) playTrack(visibleSongs[0], visibleSongs);
      });
      document.getElementById("songs-shuffle-all")?.addEventListener("click", () => {
        if (visibleSongs.length === 0) return;
        state.shuffle = true;
        persistState();
        updateTransportModeButtons();
        playTrack(visibleSongs[Math.floor(Math.random() * visibleSongs.length)], visibleSongs);
      });
      bindTrackListInteractions(el.viewRoot, visibleSongs);
      return;
    }

    if (state.currentView === "favorites") {
      el.topbarTitle.textContent = "Favorites";
      const favs = filterTracks(getFavoriteTracks());
      el.viewRoot.innerHTML = `
        <div class="view-banner">
          <div class="view-banner-main">
            <div class="view-banner-cover">
              <svg width="46" height="46" viewBox="0 0 24 24" fill="var(--apple-red)"><path d="M12 20.5s-7.5-4.7-9.4-9.2C1.2 7.9 3.6 4.5 7.2 4.5c2 0 3.7 1 4.8 2.6 1.1-1.6 2.8-2.6 4.8-2.6 3.6 0 6 3.4 4.6 6.8-1.9 4.5-9.4 9.2-9.4 9.2z"/></svg>
            </div>
            <div>
              <h1 class="view-banner-title">Favorite Songs</h1>
              <p class="view-banner-sub">${favs.length} saved ${favs.length === 1 ? "song" : "songs"} · Stored in your browser</p>
            </div>
          </div>
          ${
            favs.length > 0
              ? `
            <div class="view-banner-actions">
              <button class="circle-action-btn primary" id="fav-play-all" type="button">Play Favorites</button>
              <button class="circle-action-btn secondary" id="fav-shuffle-all" type="button">Shuffle</button>
            </div>
          `
              : ""
          }
        </div>
        ${
          favs.length > 0
            ? renderTrackRowsHTML(favs)
            : `
          <div class="empty-state">
            <h3>Your Favorites list is empty</h3>
            <p>Tap the heart icon next to any song to keep your favorite tracks right here.</p>
            <button class="pill-btn" id="fav-browse-btn" type="button">Browse All Songs</button>
          </div>
        `
        }
      `;

      document.getElementById("fav-browse-btn")?.addEventListener("click", () => navigateTo("songs"));
      document.getElementById("fav-play-all")?.addEventListener("click", () => {
        if (favs.length > 0) playTrack(favs[0], favs);
      });
      document.getElementById("fav-shuffle-all")?.addEventListener("click", () => {
        if (favs.length === 0) return;
        state.shuffle = true;
        persistState();
        updateTransportModeButtons();
        playTrack(favs[Math.floor(Math.random() * favs.length)], favs);
      });
      bindTrackListInteractions(el.viewRoot, favs);
      return;
    }

    if (state.currentView === "albums") {
      el.topbarTitle.textContent = "Albums";
      const allAlbums = getGroupedAlbums();
      const albums = allAlbums.filter((a) => {
        if (state.albumsArtistFilter && !albumMatchesArtist(a, state.albumsArtistFilter)) {
          return false;
        }
        return !state.searchQuery.trim()
          ? true
          : a.title.toLowerCase().includes(state.searchQuery.toLowerCase()) ||
            a.artist.toLowerCase().includes(state.searchQuery.toLowerCase());
      });
      const filterChipHtml = state.albumsArtistFilter
        ? `
        <div class="genre-chips-bar">
          <button class="filter-chip" id="clear-artist-filter" type="button" title="Clear artist filter">
            <span>${escapeHtml(state.albumsArtistFilter)}</span>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      `
        : "";

      el.viewRoot.innerHTML = `
        <div class="view-banner">
          <div class="view-banner-main">
            <div>
              <h1 class="view-banner-title">Albums</h1>
              <p class="view-banner-sub">${albums.length} official releases automatically matched from your track titles</p>
            </div>
          </div>
        </div>
        ${filterChipHtml}
        ${
          albums.length > 0
            ? renderAlbumCardsHTML(albums)
            : `<div class="empty-state"><h3>No matching albums</h3><p>Try clearing your search or artist filter.</p></div>`
        }
      `;
      document.getElementById("clear-artist-filter")?.addEventListener("click", () => {
        state.albumsArtistFilter = "";
        renderCurrentView();
      });
      bindTrackListInteractions(el.viewRoot, filteredAll);
      return;
    }

    if (state.currentView === "playlists") {
      el.topbarTitle.textContent = "Playlists";
      const searchLower = state.searchQuery.trim().toLowerCase();
      const visiblePlaylists = state.playlists.filter(
        (pl) => !searchLower || pl.name.toLowerCase().includes(searchLower)
      );

      const customCardsHtml = visiblePlaylists
        .map((pl) => {
          const plTracks = pl.trackIds
            .map((id) => state.tracks.find((t) => t.id === id || getTrackFavKey(t) === id))
            .filter(Boolean);
          const arts = getUniqueArtworks(plTracks, 4);
          let coverHtml = `<div style="width:100%;height:100%;display:grid;place-items:center;color:rgba(255,255,255,0.34);"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/></svg></div>`;
          if (arts.length >= 4) {
            coverHtml = `
              <div class="playlist-hub-collage">
                ${arts.map((u) => `<div>${renderArtImgHTML(u, pl.name, 'loading="lazy"')}</div>`).join("")}
              </div>
            `;
          } else if (arts.length >= 1) {
            coverHtml = renderArtImgHTML(arts[0], pl.name, 'loading="lazy"');
          }

          return `
            <div class="playlist-hub-card" data-hub-pl="${escapeHtml(pl.id)}" role="button" tabindex="0">
              <div class="playlist-hub-cover ${arts.length === 1 ? (isArtworkLoaded(arts[0]) ? "art-loaded" : "has-art-pending") : ""}">
                ${coverHtml}
                ${
                  plTracks.length > 0
                    ? `<button class="album-card-play" data-hub-play-pl="${escapeHtml(pl.id)}" type="button" aria-label="Play ${escapeHtml(pl.name)}">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>
                      </button>`
                    : ""
                }
              </div>
              <div class="album-card-title">${escapeHtml(pl.name)}</div>
              <div class="album-card-sub">${plTracks.length} ${plTracks.length === 1 ? "song" : "songs"} · Playlist</div>
            </div>
          `;
        })
        .join("");

      const emptyPlaylistsHtml =
        state.playlists.length === 0
          ? `
          <div class="empty-state empty-state-playlists">
            <h3>No playlists yet</h3>
            <p>Create custom playlists to organize your favorite tracks and moods.</p>
          </div>
        `
          : `
          <div class="empty-state">
            <h3>No matching playlists</h3>
            <p>Try searching a different playlist name.</p>
          </div>
        `;

      el.viewRoot.innerHTML = `
        <div class="view-banner">
          <div class="view-banner-main">
            <div>
              <h1 class="view-banner-title">Playlists</h1>
              <p class="view-banner-sub">${state.playlists.length} custom ${
                state.playlists.length === 1 ? "playlist" : "playlists"
              } · Personal mixes</p>
            </div>
          </div>
          <div class="view-banner-actions single-action">
            <button class="circle-action-btn primary" id="hub-new-playlist-btn" type="button">+ New Playlist</button>
          </div>
        </div>
        ${
          visiblePlaylists.length > 0
            ? `<div class="playlists-hub-grid">${customCardsHtml}</div>`
            : emptyPlaylistsHtml
        }
      `;

      document.getElementById("hub-new-playlist-btn")?.addEventListener("click", () => {
        openNewPlaylistModal(null);
      });

      el.viewRoot.querySelectorAll("[data-hub-pl]").forEach((card) => {
        const plId = card.dataset.hubPl;
        card.addEventListener("click", (e) => {
          const playBtn = e.target.closest("[data-hub-play-pl]");
          if (playBtn) {
            e.stopPropagation();
            const pl = state.playlists.find((p) => p.id === plId);
            if (!pl) return;
            const plTracks = pl.trackIds
              .map((id) => state.tracks.find((t) => t.id === id || getTrackFavKey(t) === id))
              .filter(Boolean);
            if (plTracks.length > 0) playTrack(plTracks[0], plTracks);
            return;
          }
          state.selectedPlaylistId = plId;
          navigateTo("playlist-detail");
        });
      });
      return;
    }

    if (state.currentView === "album-detail") {
      const album = getGroupedAlbums().find((a) => a.key === state.selectedAlbumKey);
      if (!album) {
        navigateTo("albums");
        return;
      }
      el.topbarTitle.textContent = album.title;
      const isAlbArtCached = Boolean(album.artworkUrl && isArtworkLoaded(album.artworkUrl));
      const albCoverClass = album.artworkUrl ? (isAlbArtCached ? "art-loaded" : "has-art-pending") : "";
      const artHtml = album.artworkUrl
        ? renderArtImgHTML(album.artworkUrl, album.title)
        : "";
      el.viewRoot.innerHTML = `
        <button class="pill-btn subtle detail-back-btn" id="back-to-albums" type="button">‹ All Albums</button>
        <div class="view-banner detail-banner">
          <div class="view-banner-main">
            <div class="view-banner-cover ${albCoverClass}">${artHtml}</div>
            <div>
              <h1 class="view-banner-title">${escapeHtml(album.title)}</h1>
              <p class="view-banner-sub">${escapeHtml(album.artist)}${
                album.year ? ` · ${escapeHtml(album.year)}` : ""
              }${album.genre ? ` · ${escapeHtml(album.genre)}` : ""} · ${album.tracks.length} ${
                album.tracks.length === 1 ? "song" : "songs"
              }</p>
            </div>
          </div>
          <div class="view-banner-actions">
            <button class="circle-action-btn primary" id="alb-play" type="button">Play</button>
            <button class="circle-action-btn secondary" id="alb-shuffle" type="button">Shuffle</button>
          </div>
        </div>
        ${renderTrackRowsHTML(album.tracks)}
      `;
      document.getElementById("back-to-albums")?.addEventListener("click", () => navigateTo("albums"));
      document.getElementById("alb-play")?.addEventListener("click", () => {
        if (album.tracks.length > 0) playTrack(album.tracks[0], album.tracks);
      });
      document.getElementById("alb-shuffle")?.addEventListener("click", () => {
        if (album.tracks.length === 0) return;
        state.shuffle = true;
        persistState();
        updateTransportModeButtons();
        playTrack(album.tracks[Math.floor(Math.random() * album.tracks.length)], album.tracks);
      });
      bindTrackListInteractions(el.viewRoot, album.tracks);
      return;
    }

    if (state.currentView === "playlist-detail") {
      const playlist = state.playlists.find((p) => p.id === state.selectedPlaylistId);
      if (!playlist) {
        navigateTo("home");
        return;
      }
      el.topbarTitle.textContent = playlist.name;
      const plTracks = playlist.trackIds
        .map((id) => state.tracks.find((t) => t.id === id || getTrackFavKey(t) === id))
        .filter(Boolean);

      const plArts = getUniqueArtworks(plTracks, 4);
      const firstArt = plArts[0] || "";
      const isPlArtCached = Boolean(firstArt && isArtworkLoaded(firstArt));
      const plCoverClass = plArts.length === 1 ? (isPlArtCached ? "art-loaded" : "has-art-pending") : "";
      const plCoverHtml =
        plArts.length >= 4
          ? `<div class="playlist-hub-collage">${plArts.map((u) => `<div>${renderArtImgHTML(u, playlist.name)}</div>`).join("")}</div>`
          : firstArt
          ? renderArtImgHTML(firstArt, playlist.name)
          : `<svg width="42" height="42" viewBox="0 0 24 24" fill="rgba(255,255,255,0.75)"><path d="M9 18V5l12-2v13"/></svg>`;
      el.viewRoot.innerHTML = `
        <button class="pill-btn subtle detail-back-btn" id="back-to-playlists" type="button">‹ Playlists</button>
        <div class="view-banner detail-banner">
          <div class="view-banner-main">
            <div class="view-banner-cover ${plCoverClass}">
              ${plCoverHtml}
            </div>
            <div>
              <h1 class="view-banner-title">${escapeHtml(playlist.name)}</h1>
              <p class="view-banner-sub">${plTracks.length} ${plTracks.length === 1 ? "song" : "songs"} · Personal Playlist</p>
            </div>
          </div>
          <div class="view-banner-actions${plTracks.length === 0 ? " single-action" : ""}">
            ${
              plTracks.length > 0
                ? `<button class="circle-action-btn primary" id="pl-play" type="button">Play</button>`
                : ""
            }
            <button class="circle-action-btn secondary" id="pl-delete" type="button">Delete Playlist</button>
          </div>
        </div>
        ${
          plTracks.length > 0
            ? renderTrackRowsHTML(plTracks, { playlistId: playlist.id })
            : `<div class="empty-state"><h3>Empty Playlist</h3><p>Click the ••• button on any song to add it to "${escapeHtml(playlist.name)}".</p></div>`
        }
      `;
      document.getElementById("back-to-playlists")?.addEventListener("click", () => navigateTo("playlists"));
      document.getElementById("pl-play")?.addEventListener("click", () => {
        if (plTracks.length > 0) playTrack(plTracks[0], plTracks);
      });
      document.getElementById("pl-delete")?.addEventListener("click", () => {
        state.playlists = state.playlists.filter((p) => p.id !== playlist.id);
        persistState();
        renderSidebarPlaylists();
        navigateTo(window.innerWidth <= 780 ? "playlists" : "home");
      });
      bindTrackListInteractions(el.viewRoot, plTracks);
    }
  }

  // =========================================================================
  // Modals: Playlists, Track Options & Album Fixer
  // =========================================================================
  function openNewPlaylistModal(initialTrackToAdd = null) {
    openModal(
      "New Playlist",
      `
        <div>
          <label class="modal-label" for="playlist-name-input">Playlist Name</label>
          <input class="modal-input" id="playlist-name-input" type="text" placeholder="e.g. Midnight Drive" maxlength="60" />
        </div>
        <div class="modal-actions">
          <button class="pill-btn subtle" id="pl-cancel-btn" type="button">Cancel</button>
          <button class="pill-btn" id="pl-create-btn" type="button">Create Playlist</button>
        </div>
      `
    );

    const input = document.getElementById("playlist-name-input");
    input.focus();

    const submit = () => {
      const name = input.value.trim();
      if (!name) return;
      const pl = {
        id: "pl_" + Date.now().toString(36),
        name,
        trackIds: initialTrackToAdd ? [initialTrackToAdd.id] : []
      };
      state.playlists.push(pl);
      persistState();
      renderSidebarPlaylists();
      if (state.currentView === "playlists") renderCurrentView();
      closeModal();
    };

    document.getElementById("pl-cancel-btn").addEventListener("click", closeModal);
    document.getElementById("pl-create-btn").addEventListener("click", submit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submit();
    });
  }

  function openAddToPlaylistModal(track) {
    if (!track) return;
    const listHtml = state.playlists
      .map(
        (pl) => `
      <button class="playlist-pick-btn" data-pick-pl="${escapeHtml(pl.id)}" type="button">
        <span>${escapeHtml(pl.name)}</span>
        <span class="nav-badge">${pl.trackIds.length}</span>
      </button>
    `
      )
      .join("");

    openModal(
      "Add to Playlist",
      `
        <p class="modal-hint">Save <strong>${escapeHtml(track.title)}</strong> to a personal playlist.</p>
        <div class="playlist-picker-list">
          ${listHtml || '<p class="modal-hint">No playlists created yet.</p>'}
        </div>
        <div class="modal-actions">
          <button class="pill-btn" id="pick-new-pl-btn" type="button">+ Create New Playlist</button>
        </div>
      `
    );

    el.modalBody.querySelectorAll("[data-pick-pl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pl = state.playlists.find((p) => p.id === btn.dataset.pickPl);
        if (!pl) return;
        if (!pl.trackIds.includes(track.id)) {
          pl.trackIds.push(track.id);
          persistState();
          renderSidebarPlaylists();
          if (state.currentView === "playlists") renderCurrentView();
        }
        closeModal();
      });
    });

    document.getElementById("pick-new-pl-btn").addEventListener("click", () => {
      openNewPlaylistModal(track);
    });
  }

  function openTrackOptionsModal(track, playlistRemoveId = null) {
    const fav = isFavorite(track);
    const dispYear = getTrackDisplayYear(track);
    const confLabel =
      track.yearConfidence === "locked"
        ? `Locked (${escapeHtml(track.yearSource || "manual")})`
        : track.yearConfidence === "verified"
        ? `Verified (${escapeHtml(track.yearSource || "api")})`
        : "Unverified (auto omitted — enter manually to lock)";

    openModal(
      track.title,
      `
        <p class="modal-hint">
          <strong>File:</strong> ${escapeHtml(track.name)}<br/>
          <strong>Matched Album:</strong> ${escapeHtml(track.album || "Single")}${
            dispYear ? ` (${escapeHtml(dispYear)})` : ""
          }<br/>
          <strong>Year Status:</strong> ${confLabel}
        </p>
        <div class="playlist-picker-list">
          <button class="playlist-pick-btn" id="opt-play-next-btn" type="button">
            <span>Play Next</span>
            <span>⏭</span>
          </button>
          <button class="playlist-pick-btn" id="opt-add-queue-btn" type="button">
            <span>Add to Queue</span>
            <span>≡</span>
          </button>
          <button class="playlist-pick-btn" id="opt-fav-btn" type="button">
            <span>${fav ? "Remove from Favorites" : "Add to Favorites"}</span>
            <span>${fav ? "♥" : "♡"}</span>
          </button>
          <button class="playlist-pick-btn" id="opt-pl-btn" type="button">
            <span>Add to Playlist</span>
            <span>+</span>
          </button>
          ${
            playlistRemoveId
              ? `<button class="playlist-pick-btn" id="opt-pl-remove-btn" type="button" style="color:var(--apple-red);">
                  <span>Remove from This Playlist</span>
                  <span>✕</span>
                </button>`
              : ""
          }
        </div>
        <div style="margin-top:6px;">
          <label class="modal-label" for="opt-rematch-input">Re-match Official Album (search query)</label>
          <div style="display:flex;gap:8px;">
            <input class="modal-input" id="opt-rematch-input" type="text" value="${escapeHtml(
              state.customQueries[track.name] || `${track.artist} ${track.title}`
            )}" />
            <button class="pill-btn" id="opt-rematch-btn" type="button">Match</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 110px;gap:10px;">
          <div>
            <label class="modal-label" for="opt-genre-input">Genre</label>
            <select class="modal-input" id="opt-genre-input">
              ${window.MusicAPI.GENRE_GROUPS.map(
                (g) =>
                  `<option value="${escapeHtml(g)}" ${
                    track.genre === g ? "selected" : ""
                  }>${escapeHtml(g)}</option>`
              ).join("")}
            </select>
          </div>
          <div>
            <label class="modal-label" for="opt-year-input">Year</label>
            <input class="modal-input" id="opt-year-input" type="text" maxlength="4" placeholder="YYYY" value="${escapeHtml(
              dispYear
            )}" />
          </div>
        </div>
        <div class="modal-actions">
          <button class="pill-btn subtle" id="opt-save-meta-btn" type="button">Save Genre & Year</button>
        </div>
      `
    );

    document.getElementById("opt-play-next-btn").addEventListener("click", () => {
      playNextInQueue(track);
      closeModal();
    });

    document.getElementById("opt-add-queue-btn").addEventListener("click", () => {
      addToQueue(track);
      closeModal();
    });

    document.getElementById("opt-fav-btn").addEventListener("click", () => {
      toggleFavorite(track);
      closeModal();
    });

    document.getElementById("opt-pl-btn").addEventListener("click", () => {
      openAddToPlaylistModal(track);
    });

    document.getElementById("opt-pl-remove-btn")?.addEventListener("click", () => {
      const pl = state.playlists.find((p) => p.id === playlistRemoveId);
      if (pl) {
        pl.trackIds = pl.trackIds.filter((id) => id !== track.id);
        persistState();
        renderSidebarPlaylists();
        renderCurrentView();
      }
      closeModal();
    });

    document.getElementById("opt-save-meta-btn")?.addEventListener("click", () => {
      const rawGenre = document.getElementById("opt-genre-input").value.trim();
      const rawYear = document.getElementById("opt-year-input").value.trim();
      if (rawYear && !window.MusicAPI.isValidReleaseYear(rawYear)) {
        showToast("Enter a valid 4-digit year (1950–current) or leave blank.");
        return;
      }

      const normGenre = window.MusicAPI.normalizeGenre(rawGenre);
      state.customMetaOverrides[track.name] = { genre: normGenre };
      track.genre = normGenre;

      const savedLockedYear = window.MusicAPI.setLockedYear(track, rawYear);
      if (savedLockedYear) {
        track.year = savedLockedYear;
        track.releaseYear = savedLockedYear;
        track.yearSource = "manual";
        track.yearConfidence = "locked";
      } else {
        track.year = "";
        track.releaseYear = "";
        track.yearSource = "none";
        track.yearConfidence = "unverified";
        applyManualTrackOverrides(track);
      }

      persistState();
      patchTrackRowsInPlace([track]);
      renderCurrentView();
      syncNowPlayingMetadataUI();
      closeModal();
      showToast(savedLockedYear ? `Locked release year: ${savedLockedYear}` : "Saved genre metadata");
    });

    document.getElementById("opt-rematch-btn").addEventListener("click", async () => {
      const q = document.getElementById("opt-rematch-input").value.trim();
      if (!q) return;
      state.customQueries[track.name] = q;
      track.customSearchQuery = q;
      persistState();
      closeModal();
      showToast("Matching album...");
      try {
        const { resolved } = await window.MusicAPI.resolveTrackMetadata(track, { forceRefresh: true });
        track.title = resolved.title;
        track.artist = resolved.artist;
        track.album =
          (window.MusicAPI.normalizeAlbumTitle
            ? window.MusicAPI.normalizeAlbumTitle(resolved.album || "Single")
            : resolved.album) ||
          resolved.album ||
          "Single";
        track.artworkUrl = resolved.artworkUrl;
        track.year = resolved.year || resolved.releaseYear || "";
        track.releaseYear = track.year;
        track.yearSource = resolved.yearSource || "none";
        track.yearConfidence = resolved.yearConfidence || "unverified";
        track.yearCandidates = Array.isArray(resolved.yearCandidates) ? resolved.yearCandidates : [];
        track.genreRaw = resolved.genreRaw || "";
        track.itunesGenres = Array.isArray(resolved.itunesGenres) ? resolved.itunesGenres : [];
        track.deezerGenres = Array.isArray(resolved.deezerGenres) ? resolved.deezerGenres : [];
        track.genre = resolved.genre;
        applyManualTrackOverrides(track);
        renderCurrentView();
        syncNowPlayingMetadataUI();
        if (track.id === state.currentTrackId && track.artworkUrl) {
          stageEngine.updateFromArtwork(getDisplayArtworkUrl(track.artworkUrl));
        }
        showToast(`Matched album: ${resolved.album}`);
      } catch {
        showToast("No better album match found.");
      }
    });
  }

  // =========================================================================
  // Global Event Bindings & Keyboard Shortcuts
  // =========================================================================
  document.querySelectorAll(".nav-item[data-view], .mobile-tab[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.dataset.view));
  });

  if (el.btnViewPlaylists) {
    el.btnViewPlaylists.addEventListener("click", () => navigateTo("playlists"));
  }
  if (el.btnNavBack) el.btnNavBack.addEventListener("click", goBackHistory);
  if (el.btnNavForward) el.btnNavForward.addEventListener("click", goForwardHistory);

  const syncSearchClearButtons = (val) => {
    const hasQuery = Boolean(val);
    if (el.searchClearBtn) el.searchClearBtn.hidden = !hasQuery;
    if (el.mobileSearchClearBtn) el.mobileSearchClearBtn.hidden = !hasQuery;
  };

  let searchDebounceTimer = null;
  const handleSearch = (val, { immediate = false } = {}) => {
    state.searchQuery = val;
    if (el.searchInput.value !== val) el.searchInput.value = val;
    if (el.mobileSearchInput.value !== val) el.mobileSearchInput.value = val;
    syncSearchClearButtons(val);

    if (searchDebounceTimer !== null) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }

    if (immediate || !val) {
      renderCurrentView();
      return;
    }

    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      renderCurrentView();
    }, 120);
  };

  el.searchInput.addEventListener("input", (e) => handleSearch(e.target.value));
  el.mobileSearchInput.addEventListener("input", (e) => handleSearch(e.target.value));
  el.searchClearBtn?.addEventListener("click", () => {
    handleSearch("", { immediate: true });
    el.searchInput.focus();
  });
  el.mobileSearchClearBtn?.addEventListener("click", () => {
    handleSearch("", { immediate: true });
    el.mobileSearchInput.focus();
  });

  el.networkStatusPill?.addEventListener("click", () => {
    if (playbackSession.waitingForUserGesture) {
      togglePlayPause();
      return;
    }
    if (state.usingOfflineSnapshot) {
      loadLibrary({ forceMetadataRefresh: false });
    }
  });

  el.btnResync.addEventListener("click", () => loadLibrary({ forceMetadataRefresh: false }));
  el.btnNewPlaylist.addEventListener("click", () => openNewPlaylistModal(null));

  el.btnOpenStage.addEventListener("click", openImmersiveStage);
  el.miniExpandTrigger.addEventListener("click", openImmersiveStage);
  el.miniStageExpandBtn.addEventListener("click", openImmersiveStage);
  el.miniQueueBtn?.addEventListener("click", () => {
    state.queueDrawerOpen = true;
    el.immersiveBody.classList.add("show-queue");
    el.stageQueueToggle.classList.add("active-mode");
    openImmersiveStage();
  });
  el.stageCloseBtn.addEventListener("click", closeImmersiveStage);

  el.stageQueueToggle.addEventListener("click", () => {
    state.queueDrawerOpen = !state.queueDrawerOpen;
    el.immersiveBody.classList.toggle("show-queue", state.queueDrawerOpen);
    el.stageQueueToggle.classList.toggle("active-mode", state.queueDrawerOpen);
    scheduleMarqueeSync();
  });

  // Mobile swipe-down to dismiss Immersive Stage
  (() => {
    const headerOrArt = el.immersiveStage;
    if (!headerOrArt) return;
    let startY = 0;
    let tracking = false;
    headerOrArt.addEventListener(
      "touchstart",
      (e) => {
        if (!state.immersiveOpen || e.touches.length !== 1) return;
        const target = e.target;
        if (target.closest(".stage-scrubber, .volume-slider, .queue-list")) return;
        startY = e.touches[0].clientY;
        tracking = true;
      },
      { passive: true }
    );
    headerOrArt.addEventListener(
      "touchend",
      (e) => {
        if (!tracking || !e.changedTouches.length) return;
        tracking = false;
        const dy = e.changedTouches[0].clientY - startY;
        if (dy > 95) closeImmersiveStage();
      },
      { passive: true }
    );
  })();

  el.miniPlayBtn.addEventListener("click", togglePlayPause);
  el.stagePlayBtn.addEventListener("click", togglePlayPause);
  el.miniNextBtn.addEventListener("click", () => playNext(false));
  el.stageNextBtn.addEventListener("click", () => playNext(false));
  el.miniPrevBtn.addEventListener("click", playPrev);
  el.stagePrevBtn.addEventListener("click", playPrev);

  el.miniFavBtn.addEventListener("click", () => {
    const t = getCurrentTrack();
    if (t) toggleFavorite(t);
  });
  el.miniAddPlBtn?.addEventListener("click", () => {
    const t = getCurrentTrack();
    if (t) openAddToPlaylistModal(t);
    else showToast("Select a song first to add to a playlist.");
  });
  el.stageFavBtn.addEventListener("click", () => {
    const t = getCurrentTrack();
    if (t) toggleFavorite(t);
  });
  el.stageAddPlaylistBtn.addEventListener("click", () => {
    const t = getCurrentTrack();
    if (t) openAddToPlaylistModal(t);
  });

  el.stageShuffleBtn.addEventListener("click", toggleShuffle);
  el.stageRepeatBtn.addEventListener("click", cycleRepeat);
  if (el.miniShuffleBtn) el.miniShuffleBtn.addEventListener("click", toggleShuffle);
  if (el.miniRepeatBtn) el.miniRepeatBtn.addEventListener("click", cycleRepeat);
  el.miniMuteBtn.addEventListener("click", toggleMute);
  el.miniVolumeSlider.addEventListener("input", (e) => setVolume(e.target.value));
  el.stageVolumeSlider.addEventListener("input", (e) => setVolume(e.target.value));

  el.miniVolumeControl?.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      const base = state.muted ? 0 : state.volume;
      setVolume(Math.max(0, Math.min(1, base + delta)));
    },
    { passive: false }
  );

  [el.miniVolumeSlider, el.stageVolumeSlider].forEach((slider) => {
    if (!slider) return;
    slider.addEventListener("pointerdown", () => slider.classList.add("dragging"));
    const clearDrag = () => slider.classList.remove("dragging");
    slider.addEventListener("pointerup", clearDrag);
    slider.addEventListener("pointercancel", clearDrag);
    slider.addEventListener("blur", clearDrag);
  });

  document.addEventListener("keydown", (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (e.key === "/" && !inInput) {
      e.preventDefault();
      if (window.innerWidth <= 780 && el.mobileSearchInput) {
        el.mobileSearchInput.focus();
      } else {
        el.searchInput.focus();
      }
      return;
    }

    if (e.key === "Escape") {
      if (!el.modalBackdrop.hidden) {
        closeModal();
      } else if (state.immersiveOpen) {
        closeImmersiveStage();
      } else if (inInput && state.searchQuery) {
        handleSearch("", { immediate: true });
        document.activeElement.blur();
      }
      return;
    }

    if (inInput) return;

    if (e.code === "Space") {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key.toLowerCase() === "f") {
      e.preventDefault();
      if (state.immersiveOpen) closeImmersiveStage();
      else openImmersiveStage();
    } else if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      toggleMute();
    } else if (e.key === "ArrowRight") {
      seekRelative(5);
    } else if (e.key === "ArrowLeft") {
      seekRelative(-5);
    } else if (e.key === "Home") {
      const { duration } = getActivePlaybackTimeInfo();
      if (duration > 0) {
        e.preventDefault();
        seekToSeconds(0);
      }
    } else if (e.key === "End") {
      const { duration } = getActivePlaybackTimeInfo();
      if (duration > 0) {
        e.preventDefault();
        seekToSeconds(duration);
      }
    }
  });

  if (el.stageTitleMarquee) {
    el.stageTitleMarquee.addEventListener("pointerenter", (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      isStageTitleHovered = true;
      tweenStageMarqueeRate(0, 320);
    });
    el.stageTitleMarquee.addEventListener("pointerleave", (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      isStageTitleHovered = false;
      if (state.immersiveOpen && !prefersReducedMotion()) {
        tweenStageMarqueeRate(1, 320);
      }
    });
  }

  let marqueeResizeRaf = null;
  const scheduleMarqueeSync = () => {
    if (marqueeResizeRaf !== null) cancelAnimationFrame(marqueeResizeRaf);
    marqueeResizeRaf = requestAnimationFrame(() => {
      marqueeResizeRaf = null;
      scheduleDoubleRafMarqueeSync({ resetAnimation: false });
    });
  };
  if (typeof ResizeObserver !== "undefined" && el.stageTitleMarquee) {
    const marqueeRo = new ResizeObserver(scheduleMarqueeSync);
    marqueeRo.observe(el.stageTitleMarquee);
  }
  document.addEventListener("visibilitychange", () => {
    syncMarqueeVisibilityState();
  });
  window.addEventListener("resize", () => {
    updateNavSlidingIndicator({ animate: false });
    scheduleMarqueeSync();
    if (el.viewRoot) {
      el.viewRoot.querySelectorAll("[data-carousel-track]").forEach((t) => {
        syncCarouselArrowStates(t.dataset.carouselTrack, el.viewRoot);
      });
    }
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      updateNavSlidingIndicator({ animate: false });
      scheduleMarqueeSync();
    });
  }
  if (window.matchMedia) {
    const reducedMotionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reducedMotionMql.addEventListener) {
      reducedMotionMql.addEventListener("change", () => syncStageTitleMarquee({ resetAnimation: true }));
    }
  }

  window.__reportYears = function () {
    const rows = state.tracks.map((t) => ({
      title: t.title,
      artist: t.artist,
      year: getTrackDisplayYear(t) || "",
      yearSource: t.yearSource || "none",
      yearConfidence: t.yearConfidence || "unverified"
    }));
    console.table(rows);
    return rows;
  };

  window.__audioDiag = function () {
    const cur = getCurrentTrack();
    const bufferedRanges = [];
    if (el.audio.buffered) {
      for (let i = 0; i < el.audio.buffered.length; i++) {
        bufferedRanges.push([
          Number(el.audio.buffered.start(i).toFixed(2)),
          Number(el.audio.buffered.end(i).toFixed(2))
        ]);
      }
    }
    const corsBlockedUntil = (() => {
      try {
        return Number(sessionStorage.getItem(YANDEX_CORS_BLOCKED_KEY) || "0");
      } catch {
        return 0;
      }
    })();
    const lruEntries = loadAudioCacheLru();
    const snapshot = {
      track: cur
        ? {
            id: cur.id,
            title: cur.title,
            size: cur.size,
            mimeType: cur.mimeType,
            durationSec: cur.durationSec,
            hasFreshStreamUrl: isTrackStreamFresh(cur)
          }
        : null,
      mode: playbackSession.mode,
      phase: playbackSession.phase,
      wantsToPlay: playbackSession.wantsToPlay,
      audioUnlocked,
      waitingForUserGesture: playbackSession.waitingForUserGesture,
      weakSessionDetected: playbackSession.weakSessionDetected,
      yandexCorsBlocked: {
        blocked: corsBlockedUntil > Date.now(),
        expiresInSec: corsBlockedUntil > Date.now() ? Math.round((corsBlockedUntil - Date.now()) / 1000) : 0
      },
      network: window.MusicAPI.getNetworkProfile(),
      audioElement: {
        paused: el.audio.paused,
        readyState: el.audio.readyState,
        networkState: el.audio.networkState,
        currentTime: Number((el.audio.currentTime || 0).toFixed(2)),
        pendingResumePosition: Number((state.pendingResumePosition || 0).toFixed(2)),
        duration: Number.isFinite(el.audio.duration) ? Number(el.audio.duration.toFixed(2)) : 0,
        bufferedAheadSec: Number(getBufferedAheadSec(el.audio, el.audio.currentTime || 0).toFixed(2)),
        bufferedRanges,
        hasSrc: Boolean(el.audio.getAttribute("src")),
        isBlobSrc: Boolean(el.audio.getAttribute("src")?.startsWith("blob:"))
      },
      native: {
        safetyBufferTargetSec: playbackSession.safetyBufferTarget,
        stallCount: playbackSession.nativeStallCount,
        zeroProgressMs: Math.round(performance.now() - playbackSession.lastNativeProgressAt),
        errorRetries: playbackSession.nativeErrorRetryCount
      },
      chunked: {
        streamMode: audioDiagnostics.streamMode,
        bytesReceived: audioDiagnostics.bytesReceived,
        totalBytes: audioDiagnostics.totalBytes,
        percent:
          audioDiagnostics.totalBytes > 0
            ? Number(((audioDiagnostics.bytesReceived / audioDiagnostics.totalBytes) * 100).toFixed(1))
            : 0,
        chunkSizeBytes: audioDiagnostics.chunkSizeBytes,
        lastMeasuredKbps: audioDiagnostics.lastMeasuredKbps,
        chunkRetries: audioDiagnostics.chunkRetries
      },
      cache: {
        cacheStorageEntries: lruEntries.length,
        cacheStorageBytes: lruEntries.reduce((sum, e) => sum + (e.size || 0), 0),
        memoryLruEntries: memoryAudioCache.size
      },
      prefetch: {
        targetTrackId: prefetchTargetTrackId,
        status: prefetchStatus,
        bytesReceived: prefetchBytesReceived,
        totalBytes: prefetchTotalBytes
      },
      recentEvents: audioDiagnostics.history.slice(-15)
    };
    console.log("[AudioEngine] __audioDiag:", snapshot);
    return snapshot;
  };

  window.addEventListener("online", () => {
    if (state.needsBackgroundSync || (state.tracks.length === 0 && state.syncError)) {
      if (state.tracks.length === 0) {
        loadLibrary({ forceMetadataRefresh: false });
      } else {
        revalidateLibraryInBackground({ forceMetadataRefresh: false });
      }
    }
    if (
      playbackSession.wantsToPlay &&
      (playbackSession.phase === "waiting-offline" || el.audio.error || (el.audio.paused && !playbackSession.internalPausing))
    ) {
      const cur = getCurrentTrack();
      if (
        cur &&
        (playbackSession.mode === "native" || playbackSession.mode === "native-patient") &&
        !playbackSession.waitingForUserGesture
      ) {
        if (el.audio.getAttribute("src") && !el.audio.error && playbackSession.nativeMonitorTimer !== null) {
          playbackSession.phase = "native-buffering";
          playbackSession.lastNativeProgressAt = performance.now();
          diagLog("online-resume-existing-native", { track: cur.title });
        } else if (el.audio.paused) {
          runNativeBufferedPlayback(cur, playbackSession, {
            patientOnly: playbackSession.mode === "native-patient"
          });
        }
      }
    }
  });

  window.addEventListener("pagehide", () => {
    saveLastPlaybackState(true);
  });

  if (navigator.connection && navigator.connection.addEventListener) {
    navigator.connection.addEventListener("change", () => {
      const net = window.MusicAPI.getNetworkProfile();
      if (net.saveData) {
        cancelActivePrefetch("save-data-enabled");
      }
      syncNetworkStatusUI();
    });
  }

  // Boot Application
  updateHistoryButtons();
  updateNavSlidingIndicator({ animate: false });
  loadLibrary();
})();
