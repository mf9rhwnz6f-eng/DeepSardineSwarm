(() => {
  const START_DELAY = 900;
  const FISH_COUNT = 420;
  const FAR_FISH_COUNT = 90;
  const HAND_LOST_AFTER = 0.45;
  const TAU = Math.PI * 2;

  window.setTimeout(() => {
    if (window.__sardineAppStarted || window.__sardineFallbackStarted) return;
    startFallbackSwarm();
  }, START_DELAY);

  function startFallbackSwarm() {
    const root = document.querySelector("#scene-root");
    if (!root) return;

    window.__sardineFallbackStarted = true;

    const canvas = document.createElement("canvas");
    canvas.dataset.fallbackSwarm = "true";
    root.appendChild(canvas);

    const ctx = canvas.getContext("2d");
    const buttons = Array.from(document.querySelectorAll("[data-gesture]"));
    const app = document.querySelector("#app");
    const video = document.querySelector("#webcam");
    const webcamPanel = document.querySelector(".webcam-panel");
    const cameraMessage = document.querySelector("#camera-message");
    const hud = {
      input: document.querySelector("#hud-input"),
      gesture: document.querySelector("#hud-gesture"),
      school: document.querySelector("#hud-school"),
      camera: document.querySelector("#hud-camera"),
      hand: document.querySelector("#hud-hand"),
    };

    const state = {
      gesture: "NO HAND",
      cameraGesture: "NO HAND",
      manualGesture: "NO HAND",
      inputSource: "LOCAL",
      hasHand: false,
      handLastSeen: -Infinity,
      handX: 0,
      handY: 0,
      openScore: 0,
      fistScore: 0,
      pointerPressing: false,
      pointerX: 0,
      pointerY: 0,
      centerX: 0,
      centerY: 0,
      schoolX: 0,
      schoolY: 0,
      targetX: 0,
      targetY: 0,
      width: 1,
      height: 1,
      dpr: 1,
      lastTime: performance.now(),
    };

    const fish = [];
    let rafId = 0;
    let handFrameId = 0;
    let handBusy = false;
    let cameraStream = null;

    function resize() {
      state.width = window.innerWidth;
      state.height = window.innerHeight;
      state.dpr = Math.min(window.devicePixelRatio || 1, 2);
      state.centerX = state.width * 0.5;
      state.centerY = state.height * 0.5;
      state.pointerX = state.pointerX || state.centerX;
      state.pointerY = state.pointerY || state.centerY;
      state.handX = state.handX || state.centerX;
      state.handY = state.handY || state.centerY;
      state.schoolX = state.schoolX || state.centerX;
      state.schoolY = state.schoolY || state.centerY;
      state.targetX = state.targetX || state.centerX;
      state.targetY = state.targetY || state.centerY;

      canvas.width = Math.max(1, Math.floor(state.width * state.dpr));
      canvas.height = Math.max(1, Math.floor(state.height * state.dpr));
      canvas.style.width = `${state.width}px`;
      canvas.style.height = `${state.height}px`;
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    }

    function resetFish() {
      fish.length = 0;
      const baseRadius = Math.min(state.width, state.height) * 0.24;

      for (let i = 0; i < FISH_COUNT + FAR_FISH_COUNT; i += 1) {
        const far = i >= FISH_COUNT;
        const angle = Math.random() * TAU;
        const radius = far ? randomRange(baseRadius * 0.85, baseRadius * 1.9) : Math.sqrt(Math.random()) * baseRadius;
        const depth = far ? randomRange(0.26, 0.48) : randomRange(0.72, 1.18);
        fish.push({
          far,
          x: state.centerX + Math.cos(angle) * radius * randomRange(0.8, 1.35),
          y: state.centerY + Math.sin(angle) * radius * randomRange(0.45, 0.8),
          vx: Math.cos(angle + Math.PI * 0.5) * randomRange(18, 48),
          vy: Math.sin(angle + Math.PI * 0.5) * randomRange(10, 26),
          seedAngle: angle,
          seedRadius: radius,
          scatterAngle: angle + randomRange(-0.9, 0.9),
          scatterRadius: randomRange(0.72, 1.48),
          scatterAspect: randomRange(0.62, 1.34),
          wanderSpeed: randomRange(0.42, 1.25),
          gatherSpeed: randomRange(0.82, 1.42),
          gatherRadius: randomRange(0.72, 1.38),
          phase: Math.random() * TAU,
          size: randomRange(4.8, 8.8) * depth,
          depth,
        });
      }
    }

    function setManualGesture(gesture) {
      state.manualGesture = gesture;
      for (const button of buttons) {
        const active = button.dataset.gesture === gesture;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      }
    }

    function updatePointer(event) {
      const rect = canvas.getBoundingClientRect();
      state.pointerX = event.clientX - rect.left;
      state.pointerY = event.clientY - rect.top;
    }

    async function setupHandTracking() {
      if (!video || !webcamPanel || !cameraMessage) return;
      webcamPanel.classList.add("is-waiting");
      cameraMessage.textContent = "Starting camera for hand gestures.";

      if (!window.Hands) {
        cameraMessage.textContent = "MediaPipe Hands did not load. Open this page with network access, or use pointer controls.";
        webcamPanel.classList.remove("is-waiting");
        webcamPanel.classList.add("is-error");
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        cameraMessage.textContent = "Camera API unavailable. Use http://localhost or https to enable hand gestures.";
        webcamPanel.classList.remove("is-waiting");
        webcamPanel.classList.add("is-error");
        return;
      }

      try {
        const hands = new window.Hands({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
        });

        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 1,
          minDetectionConfidence: 0.6,
          minTrackingConfidence: 0.6,
        });
        hands.onResults(onHandResults);

        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 320 },
            height: { ideal: 240 },
            facingMode: "user",
          },
          audio: false,
        });

        video.srcObject = cameraStream;
        await video.play();

        webcamPanel.classList.remove("is-waiting", "is-error");
        cameraMessage.textContent = "";

        const sendFrame = async () => {
          if (!window.__sardineFallbackStarted) return;
          if (!handBusy && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            handBusy = true;
            try {
              await hands.send({ image: video });
            } catch (error) {
              console.warn("Hand tracking frame failed:", error);
            } finally {
              handBusy = false;
            }
          }
          handFrameId = window.requestAnimationFrame(sendFrame);
        };
        handFrameId = window.requestAnimationFrame(sendFrame);
      } catch (error) {
        console.warn("Fallback camera setup failed:", error);
        cameraMessage.textContent = "Camera permission blocked or unavailable. Use http://localhost and allow camera access.";
        webcamPanel.classList.remove("is-waiting");
        webcamPanel.classList.add("is-error");
      }
    }

    function onHandResults(results) {
      const landmarks = results.multiHandLandmarks?.[0];
      if (!landmarks) {
        state.cameraGesture = "NO HAND";
        state.openScore = lerp(state.openScore, 0, 0.16);
        state.fistScore = lerp(state.fistScore, 0, 0.16);
        return;
      }

      state.handLastSeen = performance.now() / 1000;
      detectGesture(landmarks);
    }

    function detectGesture(landmarks) {
      const wrist = landmarks[0];
      const indexMcp = landmarks[5];
      const pinkyMcp = landmarks[17];
      const palmCenter = averageLandmarks([landmarks[0], landmarks[5], landmarks[9], landmarks[13], landmarks[17]]);
      const palmSize = distance2D(wrist, landmarks[9]) + distance2D(indexMcp, pinkyMcp);

      const fingers = [
        fingerOpenAmount(landmarks, 8, 6, palmCenter, palmSize),
        fingerOpenAmount(landmarks, 12, 10, palmCenter, palmSize),
        fingerOpenAmount(landmarks, 16, 14, palmCenter, palmSize),
        fingerOpenAmount(landmarks, 20, 18, palmCenter, palmSize),
      ];

      const thumbSpread = distance2D(landmarks[4], landmarks[9]) / Math.max(0.001, palmSize);
      const openRaw = fingers.filter((amount) => amount > 0.52).length / 4 + clamp01((thumbSpread - 0.28) / 0.24) * 0.22;
      const fistRaw = fingers.filter((amount) => amount < 0.3).length / 4;

      state.openScore = lerp(state.openScore, clamp01(openRaw), 0.25);
      state.fistScore = lerp(state.fistScore, clamp01(fistRaw), 0.25);

      if (state.openScore > 0.66 && state.openScore > state.fistScore + 0.12) {
        state.cameraGesture = "OPEN PALM";
      } else if (state.fistScore > 0.62 && state.fistScore > state.openScore + 0.08) {
        state.cameraGesture = "FIST";
      } else if (state.openScore < 0.38 && state.fistScore < 0.38) {
        state.cameraGesture = "NO HAND";
      }

      state.handX = clamp01(1 - palmCenter.x) * state.width;
      state.handY = clamp01(palmCenter.y) * state.height;
    }

    function fingerOpenAmount(landmarks, tipIndex, pipIndex, palmCenter, palmSize) {
      const tip = landmarks[tipIndex];
      const pip = landmarks[pipIndex];
      const tipDistance = distance2D(tip, palmCenter) / Math.max(0.001, palmSize);
      const jointDistance = distance2D(pip, palmCenter) / Math.max(0.001, palmSize);
      const verticalLift = (pip.y - tip.y) * 1.4;
      return clamp01((tipDistance - jointDistance) * 2.8 + verticalLift + 0.22);
    }

    function resolveGesture(elapsed, delta) {
      const handFresh = elapsed - state.handLastSeen < HAND_LOST_AFTER;
      state.hasHand = handFresh;

      if (handFresh) {
        state.gesture = state.cameraGesture;
        state.inputSource = "CAMERA";
        state.targetX = state.handX;
        state.targetY = state.handY;
      } else if (state.pointerPressing) {
        state.gesture = "FIST";
        state.inputSource = "POINTER";
        state.targetX = state.pointerX;
        state.targetY = state.pointerY;
      } else {
        state.gesture = state.manualGesture;
        state.inputSource = state.manualGesture === "NO HAND" ? "LOCAL" : "MANUAL";
        state.targetX = state.centerX;
        state.targetY = state.centerY;
      }

      const followRate = handFresh ? 7.4 : state.pointerPressing ? 8.5 : 1.4;
      state.schoolX = lerp(state.schoolX, state.targetX, 1 - Math.exp(-followRate * delta));
      state.schoolY = lerp(state.schoolY, state.targetY, 1 - Math.exp(-followRate * delta));

      if (app) app.dataset.mode = state.gesture.toLowerCase().replace(/\s+/g, "-");
      if (hud.input) hud.input.textContent = state.inputSource;
      if (hud.gesture) hud.gesture.textContent = state.gesture;
      if (hud.school) hud.school.textContent = state.gesture === "OPEN PALM" ? "DISPERSED" : state.gesture === "FIST" ? "CLUSTERED" : "CALM";
      if (hud.camera) hud.camera.textContent = handFresh ? "HAND" : "2D";
      if (hud.hand) hud.hand.textContent = handFresh ? "DETECTED" : "SEARCHING";
    }

    function tick(now) {
      const delta = Math.min(0.033, (now - state.lastTime) / 1000 || 0.016);
      const elapsed = now / 1000;
      state.lastTime = now;
      resolveGesture(elapsed, delta);
      updateFish(delta, elapsed);
      draw(elapsed);
      rafId = window.requestAnimationFrame(tick);
    }

    function updateFish(delta, elapsed) {
      const scatter = state.gesture === "OPEN PALM" ? 1 : 0;
      const gather = state.gesture === "FIST" ? 1 : 0;
      const calm = 1 - Math.max(scatter, gather);
      const orbit = elapsed * 0.26;
      const screenMin = Math.min(state.width, state.height);
      const maxRadius = screenMin * (scatter ? 0.66 : 0.23);
      const centerX = state.schoolX;
      const centerY = state.schoolY;

      for (let i = 0; i < fish.length; i += 1) {
        const f = fish[i];
        const phase = f.seedAngle + orbit * (f.far ? 0.35 : 1);
        const scatterPhase = f.scatterAngle + elapsed * f.wanderSpeed * (f.far ? 0.18 : 0.28);
        const scatterRadiusX = Math.min(state.width * 0.48, maxRadius * (0.4 + f.depth * 0.62) * f.scatterRadius);
        const scatterRadiusY = Math.min(state.height * 0.42, maxRadius * (0.2 + f.depth * 0.38) * f.scatterAspect);
        const wanderX = Math.sin(elapsed * f.wanderSpeed + f.phase) * (28 + scatter * 76) * f.depth;
        const wanderY = Math.cos(elapsed * f.wanderSpeed * 0.82 + f.phase * 1.7) * (18 + scatter * 54) * f.depth;

        const gatherPhase = f.seedAngle + elapsed * (1.55 + f.gatherSpeed * 1.75) * (f.far ? 0.62 : 1);
        const gatherRadius = screenMin * (f.far ? 0.052 : 0.036) * f.gatherRadius * (0.8 + f.depth * 0.46);
        const gatherPulse = Math.sin(elapsed * f.wanderSpeed * 2.6 + f.phase) * gatherRadius * 0.34;
        const gatherX = centerX + Math.cos(gatherPhase) * (gatherRadius + gatherPulse);
        const gatherY = centerY + Math.sin(gatherPhase * 1.28 + f.phase * 0.08) * (gatherRadius * 0.62 + gatherPulse * 0.22);

        const calmRadius = maxRadius * (0.34 + f.depth * 0.52);
        const scatterX = centerX + Math.cos(scatterPhase) * scatterRadiusX + wanderX;
        const scatterY = centerY + Math.sin(scatterPhase * 1.23 + f.phase * 0.12) * scatterRadiusY + wanderY;
        const calmX = centerX + Math.cos(phase) * calmRadius + Math.sin(elapsed * 0.7 + f.phase) * 22 * f.depth * calm;
        const calmY = centerY + Math.sin(phase * 1.35) * calmRadius * 0.52 + Math.cos(elapsed * 0.6 + f.phase) * 16 * f.depth;

        const targetX = gather
          ? gatherX
          : scatter
            ? scatterX
            : calmX;
        const targetY = gather
          ? gatherY
          : scatter
            ? scatterY
            : calmY;

        const dx = targetX - f.x;
        const dy = targetY - f.y;
        const tangent = (gather ? gatherPhase : scatter ? scatterPhase : phase) + Math.PI * 0.5;
        const pull = gather ? 8.4 : scatter ? 1.35 : 1.9;
        const tangentBoost = gather ? 158 : scatter ? 72 : 48;
        const ax = dx * pull + Math.cos(tangent) * tangentBoost * f.depth;
        const ay = dy * (pull * 0.9) + Math.sin(tangent) * (tangentBoost * 0.58) * f.depth;

        f.vx += ax * delta;
        f.vy += ay * delta;
        const drag = Math.pow(gather ? 0.08 : 0.022, delta);
        f.vx *= drag;
        f.vy *= drag;

        const speed = Math.hypot(f.vx, f.vy) || 1;
        const limit = (f.far ? 58 : 118) + scatter * 92 + gather * 138;
        if (speed > limit) {
          f.vx = (f.vx / speed) * limit;
          f.vy = (f.vy / speed) * limit;
        }

        f.x += f.vx * delta;
        f.y += f.vy * delta;
      }
    }

    function draw(elapsed) {
      ctx.clearRect(0, 0, state.width, state.height);

      const glow = ctx.createRadialGradient(state.schoolX, state.schoolY, 0, state.schoolX, state.schoolY, Math.min(state.width, state.height) * 0.45);
      glow.addColorStop(0, "rgba(132, 231, 255, 0.08)");
      glow.addColorStop(1, "rgba(132, 231, 255, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, state.width, state.height);

      fish.sort((a, b) => a.depth - b.depth);
      for (const f of fish) drawFish(f, elapsed);
    }

    function drawFish(f, elapsed) {
      const speed = Math.hypot(f.vx, f.vy);
      const angle = speed > 1 ? Math.atan2(f.vy, f.vx) : f.seedAngle;
      const swim = Math.sin(elapsed * (8.2 + f.depth * 2.4) + f.phase);
      const tail = swim * f.size * 1.15;
      const s = f.size;
      const alpha = f.far ? 0.28 : 0.72;

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(angle + swim * 0.06);
      ctx.scale(1 + Math.abs(swim) * 0.035, 1 - Math.abs(swim) * 0.018);

      ctx.fillStyle = `rgba(214, 251, 255, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(s * 2.4, 0);
      ctx.bezierCurveTo(s * 1.1, -s * 0.86, -s * 1.4, -s * 0.68, -s * 2.25, 0);
      ctx.bezierCurveTo(-s * 1.4, s * 0.68, s * 1.1, s * 0.86, s * 2.4, 0);
      ctx.fill();

      ctx.fillStyle = `rgba(95, 222, 246, ${alpha * 0.72})`;
      ctx.beginPath();
      ctx.moveTo(-s * 2.0, 0);
      ctx.lineTo(-s * 3.18, -s * 0.82 + tail);
      ctx.lineTo(-s * 2.82, 0);
      ctx.lineTo(-s * 3.18, s * 0.82 + tail);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.62})`;
      ctx.lineWidth = Math.max(1, s * 0.1);
      ctx.beginPath();
      ctx.moveTo(s * 1.75, -s * 0.08);
      ctx.quadraticCurveTo(0, -s * 0.34, -s * 1.5, -s * 0.14);
      ctx.stroke();

      ctx.fillStyle = `rgba(4, 23, 35, ${alpha * 0.72})`;
      ctx.beginPath();
      ctx.arc(s * 1.55, -s * 0.15, Math.max(0.9, s * 0.13), 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    function stopFallback() {
      window.cancelAnimationFrame(rafId);
      window.cancelAnimationFrame(handFrameId);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointermove", updatePointer);
      canvas.removeEventListener("pointerdown", onPointerDown);
      cameraStream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
      canvas.remove();
      window.__sardineFallbackStarted = false;
    }

    function onResize() {
      resize();
      resetFish();
    }

    function onPointerDown(event) {
      updatePointer(event);
      state.pointerPressing = true;
    }

    function onPointerUp() {
      state.pointerPressing = false;
    }

    for (const button of buttons) {
      button.addEventListener("click", () => setManualGesture(button.dataset.gesture || "NO HAND"));
    }
    canvas.addEventListener("pointermove", updatePointer);
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("resize", onResize);

    window.__sardineFallbackStop = stopFallback;
    resize();
    resetFish();
    setManualGesture("NO HAND");
    setupHandTracking();
    rafId = window.requestAnimationFrame(tick);
  }

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp01(value) {
    return Math.min(1, Math.max(0, value));
  }

  function distance2D(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function averageLandmarks(points) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const point of points) {
      x += point.x;
      y += point.y;
      z += point.z || 0;
    }
    const inv = 1 / points.length;
    return { x: x * inv, y: y * inv, z: z * inv };
  }
})();
