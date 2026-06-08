import * as THREE from "three";

// ---------------------------------------------------------------------------
// DOM, constants, and shared state
// ---------------------------------------------------------------------------

const app = document.querySelector("#app");
const sceneRoot = document.querySelector("#scene-root");
const video = document.querySelector("#webcam");
const webcamPanel = document.querySelector(".webcam-panel");
const cameraMessage = document.querySelector("#camera-message");
const gestureButtons = Array.from(document.querySelectorAll("[data-gesture]"));
const hud = {
  input: document.querySelector("#hud-input"),
  gesture: document.querySelector("#hud-gesture"),
  school: document.querySelector("#hud-school"),
  camera: document.querySelector("#hud-camera"),
  hand: document.querySelector("#hud-hand"),
};

const TAU = Math.PI * 2;
const FISH_COUNT = 700;
const RING_FISH_COUNT = 220;
const FAR_FISH_COUNT = 72;
const DUST_COUNT = 520;
const FISH_VISUAL_SCALE = 1.7;
const FAR_FISH_VISUAL_SCALE = 1.25;
const SETTINGS = {
  centerRadius: 3.5,
  dispersedRadius: 11.4,
  clusterRadius: 1.85,
  minCameraDistance: 4.8,
  defaultCameraDistance: 8.2,
  maxCameraDistance: 18,
  cameraLerp: 0.06,
};

const state = {
  gesture: "NO HAND",
  cameraGesture: "NO HAND",
  manualGesture: "NO HAND",
  school: "CALM",
  inputSource: "IDLE",
  hasHand: false,
  pointerPressing: false,
  pointerLastSeen: -Infinity,
  pointerX: 0.5,
  pointerY: 0.5,
  openScore: 0,
  fistScore: 0,
  dispersedBlend: 0,
  clusterBlend: 0,
  orbitAngle: -0.38,
  orbitVelocity: 0,
  cameraDistance: SETTINGS.defaultCameraDistance,
  cameraHeight: 1.55,
  handAngle: 0,
  previousHandAngle: null,
};

const schoolCenter = new THREE.Vector3();
const defaultCenter = new THREE.Vector3();
const fistTarget3D = new THREE.Vector3();
const pointerTarget3D = new THREE.Vector3();
const tempVec = new THREE.Vector3();
const tempVecB = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempQuatB = new THREE.Quaternion();
const tempMatrix = new THREE.Matrix4();
const forward = new THREE.Vector3(0, 0, 1);
const localUp = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------
// Three.js scene, camera, renderer, fog, and lighting
// ---------------------------------------------------------------------------

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x031629, 0.044);

const camera = new THREE.PerspectiveCamera(47, window.innerWidth / window.innerHeight, 0.1, 90);
camera.position.set(0, 2.2, SETTINGS.defaultCameraDistance);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
sceneRoot.appendChild(renderer.domElement);

const clock = new THREE.Clock();

for (const button of gestureButtons) {
  button.addEventListener("click", () => setManualGesture(button.dataset.gesture));
}

renderer.domElement.addEventListener("pointermove", setPointerFromEvent);
renderer.domElement.addEventListener("pointerdown", (event) => {
  setPointerFromEvent(event);
  state.pointerPressing = true;
});
window.addEventListener("pointerup", () => {
  state.pointerPressing = false;
});
renderer.domElement.addEventListener("pointerleave", () => {
  state.pointerPressing = false;
});

scene.add(new THREE.HemisphereLight(0xc6f8ff, 0x020711, 2.25));

const keyLight = new THREE.DirectionalLight(0xd8fbff, 3.1);
keyLight.position.set(-3, 7, 5);
scene.add(keyLight);

const rimLight = new THREE.PointLight(0x98ecff, 54, 20, 1.5);
rimLight.position.set(0, 2.2, 1.5);
scene.add(rimLight);

const coreGlow = new THREE.PointLight(0xe8fdff, 38, 10, 2.0);
scene.add(coreGlow);

const feedbackGroup = new THREE.Group();
scene.add(feedbackGroup);

const gatherShell = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1, 2),
  new THREE.MeshBasicMaterial({
    color: 0xbef7ff,
    transparent: true,
    opacity: 0,
    wireframe: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }),
);
feedbackGroup.add(gatherShell);

const pulseRings = Array.from({ length: 3 }, (_, index) => {
  const material = new THREE.MeshBasicMaterial({
    color: index === 1 ? 0x8defff : 0xd2fbff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.006 + index * 0.002, 8, 148), material);
  ring.rotation.set(index * 0.75, index * 0.42, index * 0.58);
  feedbackGroup.add(ring);
  return ring;
});

// ---------------------------------------------------------------------------
// Water particles and stylized sardine geometry
// ---------------------------------------------------------------------------

const dustGeometry = new THREE.BufferGeometry();
const dustPositions = new Float32Array(DUST_COUNT * 3);
const dustPhases = new Float32Array(DUST_COUNT);
for (let i = 0; i < DUST_COUNT; i += 1) {
  const i3 = i * 3;
  dustPositions[i3] = randomRange(-18, 18);
  dustPositions[i3 + 1] = randomRange(-10, 10);
  dustPositions[i3 + 2] = randomRange(-18, 11);
  dustPhases[i] = Math.random() * TAU;
}
dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));

const dust = new THREE.Points(
  dustGeometry,
  new THREE.PointsMaterial({
    color: 0x7bdfff,
    size: 0.028,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }),
);
scene.add(dust);

function createSardineGeometry() {
  // Local forward is +Z. The shape is a simplified low-poly body plus tail fin.
  const vertices = [
    0, 0.028, 0.19,
    -0.055, 0.018, 0.055,
    0, 0.052, 0.025,
    0.055, 0.018, 0.055,
    -0.066, -0.012, -0.06,
    0, 0.038, -0.07,
    0.066, -0.012, -0.06,
    0, -0.035, 0.005,
    -0.018, 0, -0.165,
    0.018, 0, -0.165,
    0, 0.064, -0.035,
    -0.086, 0.02, -0.225,
    0.086, 0.02, -0.225,
    0, -0.018, -0.195,
  ];
  const indices = [
    0, 1, 2, 0, 2, 3, 0, 3, 7, 0, 7, 1,
    1, 4, 5, 1, 5, 2, 2, 5, 6, 2, 6, 3,
    3, 6, 7, 7, 4, 1, 4, 8, 5, 5, 9, 6,
    4, 8, 13, 4, 13, 7, 7, 13, 9, 7, 9, 6,
    8, 11, 13, 9, 13, 12, 8, 5, 10, 9, 10, 5,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const swimUniforms = {
  uTime: { value: 0 },
};

function addSardineSwim(material, strength = 1) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = swimUniforms.uTime;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
      attribute float swimPhase;
      attribute float swimAmp;
      uniform float uTime;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `vec3 transformed = vec3(position);
      float tailMask = smoothstep(0.02, 0.225, -transformed.z);
      float bodyMask = smoothstep(-0.12, 0.16, -transformed.z);
      float swimWave = sin(uTime * 8.2 + swimPhase + transformed.z * 12.0);
      float counterWave = cos(uTime * 7.4 + swimPhase * 1.17 + transformed.z * 8.0);
      transformed.x += swimWave * swimAmp * ${strength.toFixed(2)} * (0.022 * bodyMask + 0.105 * tailMask);
      transformed.y += counterWave * swimAmp * ${strength.toFixed(2)} * 0.014 * tailMask;`,
    );
  };
}

const fishGeometry = createSardineGeometry();
const swimPhases = new Float32Array(FISH_COUNT + RING_FISH_COUNT);
const swimAmps = new Float32Array(FISH_COUNT + RING_FISH_COUNT);
for (let i = 0; i < swimPhases.length; i += 1) {
  swimPhases[i] = Math.random() * TAU;
  swimAmps[i] = randomRange(0.68, 1.24);
}
fishGeometry.setAttribute("swimPhase", new THREE.InstancedBufferAttribute(swimPhases, 1));
fishGeometry.setAttribute("swimAmp", new THREE.InstancedBufferAttribute(swimAmps, 1));

const fishMaterial = new THREE.MeshToonMaterial({
  color: 0xf2fdff,
  emissive: 0x49dff7,
  emissiveIntensity: 0.7,
});
addSardineSwim(fishMaterial, 1);
const fishMesh = new THREE.InstancedMesh(fishGeometry, fishMaterial, FISH_COUNT + RING_FISH_COUNT);
fishMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
fishMesh.frustumCulled = false;
scene.add(fishMesh);

const farFishMaterial = new THREE.MeshToonMaterial({
  color: 0x4aa9c4,
  emissive: 0x0c6c89,
  emissiveIntensity: 0.18,
  transparent: true,
  opacity: 0.36,
  depthWrite: false,
});
addSardineSwim(farFishMaterial, 0.65);
const farFishMesh = new THREE.InstancedMesh(fishGeometry, farFishMaterial, FAR_FISH_COUNT);
farFishMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
farFishMesh.frustumCulled = false;
scene.add(farFishMesh);

// ---------------------------------------------------------------------------
// Fish agent data initialization
// ---------------------------------------------------------------------------

const fish = [];
const farFish = [];

for (let i = 0; i < FISH_COUNT; i += 1) {
  const seed = randomUnitVector();
  const radius = Math.cbrt(Math.random()) * SETTINGS.centerRadius;
  const angle = Math.random() * TAU;
  const color = new THREE.Color().setHSL(
    randomRange(0.51, 0.57),
    randomRange(0.36, 0.58),
    randomRange(0.68, 0.9),
  );

  fish.push({
    type: "core",
    x: seed.x * radius,
    y: seed.y * radius * 0.72,
    z: seed.z * radius,
    vx: Math.cos(angle) * 0.55,
    vy: randomRange(-0.12, 0.12),
    vz: Math.sin(angle) * 0.55,
    seedX: seed.x,
    seedY: seed.y,
    seedZ: seed.z,
    phase: Math.random() * TAU,
    group: i % 6,
    scale: randomRange(0.9, 1.55),
    speedBias: randomRange(0.85, 1.22),
    driftSpeed: randomRange(0.72, 1.38),
    scatterBias: randomRange(0.78, 1.42),
    gatherSpin: randomRange(0.8, 1.45),
    gatherRadius: randomRange(0.68, 1.36),
  });

  fishMesh.setColorAt(i, color);
}

for (let i = 0; i < RING_FISH_COUNT; i += 1) {
  const index = FISH_COUNT + i;
  const ring = i % 2;
  const angle = (i / RING_FISH_COUNT) * TAU * 2 + Math.random() * 0.22;
  const radius = ring === 0 ? randomRange(5.0, 6.1) : randomRange(6.8, 8.1);
  const color = new THREE.Color().setHSL(
    randomRange(0.52, 0.59),
    randomRange(0.42, 0.68),
    randomRange(0.64, 0.84),
  );

  fish.push({
    type: "ring",
    x: Math.cos(angle) * radius,
    y: randomRange(-0.8, 0.8),
    z: Math.sin(angle) * radius,
    vx: -Math.sin(angle) * 0.9,
    vy: randomRange(-0.06, 0.06),
    vz: Math.cos(angle) * 0.9,
    ring,
    ringAngle: angle,
    ringRadius: radius,
    phase: Math.random() * TAU,
    scale: randomRange(0.86, 1.34),
    speedBias: randomRange(0.88, 1.18),
    driftSpeed: randomRange(0.72, 1.28),
    scatterBias: randomRange(0.84, 1.34),
    gatherSpin: randomRange(0.74, 1.28),
    gatherRadius: randomRange(0.78, 1.28),
  });

  fishMesh.setColorAt(index, color);
}
fishMesh.instanceColor.needsUpdate = true;

for (let i = 0; i < FAR_FISH_COUNT; i += 1) {
  farFish.push({
    x: randomRange(-20, 20),
    y: randomRange(-6.5, 7.5),
    z: randomRange(-24, -8),
    vx: randomRange(-0.09, 0.1),
    vy: randomRange(-0.012, 0.012),
    vz: randomRange(-0.02, 0.035),
    scale: randomRange(1.5, 2.8),
    phase: Math.random() * TAU,
  });
}

// ---------------------------------------------------------------------------
// Boids update logic
// ---------------------------------------------------------------------------

function updateCoreFish(agent, index, delta, elapsed) {
  const dispersed = state.dispersedBlend;
  const clustered = state.clusterBlend;
  const calm = Math.max(0, 1 - dispersed - clustered * 0.55);
  const schoolRadius =
    SETTINGS.centerRadius * calm +
    SETTINGS.dispersedRadius * dispersed +
    SETTINGS.clusterRadius * clustered;

  const laneAngle = (agent.group / 6) * TAU + elapsed * (0.16 + agent.group * 0.011);
  const scatterAngle = laneAngle + agent.phase * 0.28 + elapsed * agent.driftSpeed * 0.1;
  const laneRadius = SETTINGS.dispersedRadius * (0.42 + agent.group * 0.07) * agent.scatterBias;
  const streamX = Math.cos(laneAngle) * laneRadius;
  const streamZ = Math.sin(laneAngle) * laneRadius;
  const wave = Math.sin(elapsed * 0.7 + agent.phase);

  let targetX = schoolCenter.x + agent.seedX * schoolRadius + streamX * dispersed * 0.95 + Math.sin(scatterAngle * 1.7 + elapsed * agent.driftSpeed) * dispersed * 0.9 + wave * 0.34;
  let targetY = schoolCenter.y + agent.seedY * schoolRadius * 0.72 + Math.sin(elapsed * 0.52 + agent.phase * 1.7) * (0.45 + dispersed * 1.45);
  let targetZ = schoolCenter.z + agent.seedZ * schoolRadius + streamZ * dispersed * 0.95 + Math.cos(scatterAngle * 1.35 + elapsed * agent.driftSpeed) * dispersed * 0.9 + Math.cos(elapsed * 0.58 + agent.phase) * 0.34;

  if (clustered > 0.001) {
    const gatherAngle = elapsed * (1.45 + agent.gatherSpin * 1.25) + agent.phase;
    const gatherRadius = SETTINGS.clusterRadius * (0.38 + agent.gatherRadius * 0.48);
    const pulse = Math.sin(elapsed * agent.driftSpeed * 2.3 + agent.phase) * gatherRadius * 0.26;
    const clusterX = schoolCenter.x + Math.cos(gatherAngle) * (gatherRadius + pulse) + agent.seedX * 0.28;
    const clusterY = schoolCenter.y + Math.sin(gatherAngle * 1.32 + agent.phase * 0.11) * gatherRadius * 0.42 + agent.seedY * 0.22;
    const clusterZ = schoolCenter.z + Math.sin(gatherAngle) * (gatherRadius * 0.78 + pulse * 0.2) + agent.seedZ * 0.28;
    targetX = lerp(targetX, clusterX, clustered);
    targetY = lerp(targetY, clusterY, clustered);
    targetZ = lerp(targetZ, clusterZ, clustered);
  }

  let ax = (targetX - agent.x) * (0.17 + clustered * 0.9 + dispersed * 0.02);
  let ay = (targetY - agent.y) * (0.13 + clustered * 0.62);
  let az = (targetZ - agent.z) * (0.17 + clustered * 0.9 + dispersed * 0.02);

  let avgVx = 0;
  let avgVy = 0;
  let avgVz = 0;
  let avgX = 0;
  let avgY = 0;
  let avgZ = 0;
  let neighbors = 0;
  const neighborDistance = 1.18 + dispersed * 0.5;
  const neighborDistanceSq = neighborDistance * neighborDistance;
  const separationDistanceSq = (0.36 + clustered * 0.18) ** 2;
  const stride = 3;
  const offset = index % stride;

  for (let j = offset; j < FISH_COUNT; j += stride) {
    if (j === index) continue;
    const other = fish[j];
    const dx = agent.x - other.x;
    const dy = agent.y - other.y;
    const dz = agent.z - other.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < 0.0001 || distSq > neighborDistanceSq) continue;

    if (distSq < separationDistanceSq) {
      const push = (separationDistanceSq - distSq) / separationDistanceSq;
      ax += dx * push * (0.52 + clustered * 0.5);
      ay += dy * push * (0.42 + clustered * 0.36);
      az += dz * push * (0.52 + clustered * 0.5);
    }

    avgVx += other.vx;
    avgVy += other.vy;
    avgVz += other.vz;
    avgX += other.x;
    avgY += other.y;
    avgZ += other.z;
    neighbors += 1;
  }

  if (neighbors > 0) {
    const inv = 1 / neighbors;
    avgVx *= inv;
    avgVy *= inv;
    avgVz *= inv;
    avgX *= inv;
    avgY *= inv;
    avgZ *= inv;
    ax += (avgVx - agent.vx) * (0.22 + clustered * 0.08);
    ay += (avgVy - agent.vy) * 0.16;
    az += (avgVz - agent.vz) * (0.22 + clustered * 0.08);
    ax += (avgX - agent.x) * 0.012;
    ay += (avgY - agent.y) * 0.008;
    az += (avgZ - agent.z) * 0.012;
  }

  ax += Math.sin(elapsed * 0.9 + agent.phase) * (0.075 + dispersed * 0.12);
  ay += Math.cos(elapsed * 0.74 + agent.phase) * 0.035;
  az += Math.cos(elapsed * 0.82 + agent.phase * 1.3) * (0.075 + dispersed * 0.12);

  agent.vx += ax * delta;
  agent.vy += ay * delta;
  agent.vz += az * delta;

  const maxSpeed = (0.9 + dispersed * 0.82 + clustered * 1.58) * agent.speedBias;
  const minSpeed = (0.22 + clustered * 0.56) * agent.speedBias;
  clampAgentSpeed(agent, minSpeed, maxSpeed);

  agent.x += agent.vx * delta;
  agent.y += agent.vy * delta;
  agent.z += agent.vz * delta;
}

// ---------------------------------------------------------------------------
// Outer ring fish logic
// ---------------------------------------------------------------------------

function updateRingFish(agent, delta, elapsed) {
  const dispersed = state.dispersedBlend;
  const clustered = state.clusterBlend;
  const ringDirection = agent.ring === 0 ? 1 : -1;
  const baseSpeed = (agent.ring === 0 ? 0.28 : 0.19) + clustered * 0.42;
  const swirl = Math.sin(elapsed * 0.55 + agent.phase) * 0.018;
  agent.ringAngle += (baseSpeed + swirl) * ringDirection * delta;

  const loose = 1 + dispersed * 0.86 - clustered * 0.28;
  const radiusNoise = Math.sin(agent.ringAngle * 2.1 + agent.phase + elapsed * agent.driftSpeed) * (0.35 + dispersed * 1.12 + clustered * 0.18);
  const radius = agent.ringRadius * loose + radiusNoise;
  const tilt = agent.ring === 0 ? 0.34 : -0.27;
  const x = schoolCenter.x + Math.cos(agent.ringAngle) * radius;
  const z = schoolCenter.z + Math.sin(agent.ringAngle) * radius * (0.84 + dispersed * 0.08);
  const y = schoolCenter.y + Math.sin(agent.ringAngle * 1.7 + agent.phase) * (0.52 + dispersed * 0.55) + Math.cos(agent.ringAngle) * tilt;

  const tangentX = -Math.sin(agent.ringAngle) * ringDirection;
  const tangentZ = Math.cos(agent.ringAngle) * ringDirection;
  const pull = 0.58 + clustered * 0.72;

  agent.vx += ((x - agent.x) * pull + tangentX * (0.58 + clustered * 0.72)) * delta;
  agent.vy += (y - agent.y) * (0.36 + dispersed * 0.08) * delta;
  agent.vz += ((z - agent.z) * pull + tangentZ * (0.58 + clustered * 0.72)) * delta;

  clampAgentSpeed(agent, 0.3 + clustered * 0.42, (1.05 + dispersed * 0.5 + clustered * 1.25) * agent.speedBias);

  agent.x += agent.vx * delta;
  agent.y += agent.vy * delta;
  agent.z += agent.vz * delta;
}

function updateFish(delta, elapsed) {
  for (let i = 0; i < fish.length; i += 1) {
    const agent = fish[i];
    if (agent.type === "core") updateCoreFish(agent, i, delta, elapsed);
    else updateRingFish(agent, delta, elapsed);
    writeFishMatrix(fishMesh, agent, i, elapsed, FISH_VISUAL_SCALE, 1);
  }
  fishMesh.instanceMatrix.needsUpdate = true;
}

function updateFarFish(delta, elapsed) {
  for (let i = 0; i < farFish.length; i += 1) {
    const agent = farFish[i];
    agent.x += agent.vx * delta;
    agent.y += agent.vy * delta + Math.sin(elapsed * 0.28 + agent.phase) * 0.0015;
    agent.z += agent.vz * delta;

    if (agent.x > 22) agent.x = -22;
    if (agent.x < -22) agent.x = 22;
    if (agent.z > 2) agent.z = -24;

    writeFishMatrix(farFishMesh, agent, i, elapsed, FAR_FISH_VISUAL_SCALE, 0.55);
  }
  farFishMesh.instanceMatrix.needsUpdate = true;
}

function writeFishMatrix(mesh, agent, index, elapsed, visualScale, poseAmount) {
  tempVec.set(agent.vx, agent.vy, agent.vz);
  if (tempVec.lengthSq() < 0.0001) tempVec.set(0, 0, 1);
  const speed = tempVec.length();
  tempVec.normalize();
  tempQuat.setFromUnitVectors(forward, tempVec);

  const swim = Math.sin(elapsed * (5.6 + speed * 1.35) + agent.phase);
  const swimB = Math.cos(elapsed * (4.8 + speed * 1.08) + agent.phase * 1.37);
  tempQuatB.setFromAxisAngle(localUp, swim * 0.1 * poseAmount);
  tempQuat.multiply(tempQuatB);
  tempQuatB.setFromAxisAngle(forward, swimB * 0.13 * poseAmount);
  tempQuat.multiply(tempQuatB);

  const stretch = 1 + Math.abs(swim) * 0.035 * poseAmount;
  const baseScale = agent.scale * visualScale;
  tempVecB.set(baseScale * (1 - stretch * 0.16), baseScale * (1 + stretch * 0.08), baseScale * (1 + stretch * 0.18));
  tempMatrix.compose(tempVec.set(agent.x, agent.y, agent.z), tempQuat, tempVecB);
  mesh.setMatrixAt(index, tempMatrix);
}

function clampAgentSpeed(agent, minSpeed, maxSpeed) {
  const speedSq = agent.vx * agent.vx + agent.vy * agent.vy + agent.vz * agent.vz;
  if (speedSq < 0.0001) {
    agent.vx = randomRange(-0.2, 0.2);
    agent.vy = randomRange(-0.06, 0.06);
    agent.vz = randomRange(0.2, 0.4);
    return;
  }
  const speed = Math.sqrt(speedSq);
  const target = Math.min(maxSpeed, Math.max(minSpeed, speed));
  const scale = target / speed;
  agent.vx *= scale;
  agent.vy *= scale;
  agent.vz *= scale;
}

// ---------------------------------------------------------------------------
// MediaPipe setup
// ---------------------------------------------------------------------------

async function setupMediaPipe() {
  webcamPanel.classList.add("is-waiting");

  if (!window.Hands) {
    cameraMessage.textContent = "MediaPipe Hands did not load. Pointer controls are active.";
    webcamPanel.classList.add("is-error");
    state.cameraGesture = "NO HAND";
    return;
  }

  try {
    const hands = new window.Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.62,
      minTrackingConfidence: 0.62,
    });

    hands.onResults(onHandResults);

    if (window.Camera) {
      const mpCamera = new window.Camera(video, {
        width: 320,
        height: 240,
        onFrame: async () => {
          await hands.send({ image: video });
        },
      });
      await mpCamera.start();
    } else {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          facingMode: "user",
        },
        audio: false,
      });
      video.srcObject = stream;
      await video.play();

      let busy = false;
      const sendFrame = async () => {
        if (!busy && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          busy = true;
          try {
            await hands.send({ image: video });
          } finally {
            busy = false;
          }
        }
        window.requestAnimationFrame(sendFrame);
      };
      window.requestAnimationFrame(sendFrame);
    }

    webcamPanel.classList.remove("is-waiting");
    cameraMessage.textContent = "";
  } catch (error) {
    console.warn("Camera setup failed:", error);
    cameraMessage.textContent = "Camera unavailable. Pointer controls are active.";
    webcamPanel.classList.add("is-error");
  }
}

function onHandResults(results) {
  const landmarks = results.multiHandLandmarks?.[0];
  state.hasHand = Boolean(landmarks);

  if (!landmarks) {
    state.cameraGesture = "NO HAND";
    state.openScore = lerp(state.openScore, 0, 0.16);
    state.fistScore = lerp(state.fistScore, 0, 0.16);
    state.previousHandAngle = null;
    return;
  }

  detectGesture(landmarks);
}

// ---------------------------------------------------------------------------
// Gesture detection
// ---------------------------------------------------------------------------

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
  const fistRaw = fingers.filter((amount) => amount < 0.28).length / 4;

  state.openScore = lerp(state.openScore, clamp01(openRaw), 0.23);
  state.fistScore = lerp(state.fistScore, clamp01(fistRaw), 0.23);

  if (state.openScore > 0.7 && state.openScore > state.fistScore + 0.16) {
    state.cameraGesture = "OPEN PALM";
  } else if (state.fistScore > 0.66 && state.fistScore > state.openScore + 0.1) {
    state.cameraGesture = "FIST";
  } else if (state.openScore < 0.34 && state.fistScore < 0.34) {
    state.cameraGesture = "NO HAND";
  }

  const palmAngle = Math.atan2(pinkyMcp.y - indexMcp.y, pinkyMcp.x - indexMcp.x);
  if (state.previousHandAngle !== null) {
    const delta = shortestAngle(palmAngle - state.previousHandAngle);
    if (Math.abs(delta) < 0.5) state.orbitVelocity += delta * 1.8;
  }
  state.previousHandAngle = palmAngle;
  state.handAngle = lerpAngle(state.handAngle, palmAngle, 0.18);

  const mirroredX = 1 - palmCenter.x;
  fistTarget3D.set(
    (mirroredX - 0.5) * 9.0,
    (0.52 - palmCenter.y) * 5.8,
    (0.5 - palmCenter.y) * 1.2,
  );
}

function fingerOpenAmount(landmarks, tipIndex, pipIndex, palmCenter, palmSize) {
  const tip = landmarks[tipIndex];
  const pip = landmarks[pipIndex];
  const tipDistance = distance2D(tip, palmCenter) / Math.max(0.001, palmSize);
  const jointDistance = distance2D(pip, palmCenter) / Math.max(0.001, palmSize);
  const verticalLift = (pip.y - tip.y) * 1.4;
  return clamp01((tipDistance - jointDistance) * 2.8 + verticalLift + 0.22);
}

// ---------------------------------------------------------------------------
// Camera control and state blending
// ---------------------------------------------------------------------------

function updateInteractionState(delta, elapsed) {
  resolveActiveGesture(elapsed);

  const openTarget = state.gesture === "OPEN PALM" ? 1 : 0;
  const clusterTarget = state.gesture === "FIST" ? 1 : 0;

  state.dispersedBlend = damp(state.dispersedBlend, openTarget, openTarget ? 2.0 : 2.8, delta);
  state.clusterBlend = damp(state.clusterBlend, clusterTarget, clusterTarget ? 4.2 : 2.6, delta);

  defaultCenter.set(
    Math.sin(elapsed * 0.19) * 0.44,
    Math.sin(elapsed * 0.23) * 0.22,
    Math.cos(elapsed * 0.17) * 0.38,
  );

  if (state.gesture === "FIST") {
    const pointerFresh = elapsed - state.pointerLastSeen < 3.5;
    const target = state.hasHand ? fistTarget3D : pointerFresh ? pointerTarget3D : defaultCenter;
    schoolCenter.lerp(target, 0.06);
  } else {
    schoolCenter.lerp(defaultCenter, 0.018);
  }

  coreGlow.position.copy(schoolCenter);
  rimLight.position.set(schoolCenter.x - 2.6, schoolCenter.y + 2.8, schoolCenter.z + 3.2);

  if (state.gesture === "OPEN PALM") state.school = "DISPERSED";
  else if (state.gesture === "FIST") state.school = "CLUSTERED";
  else state.school = "CALM";
}

function resolveActiveGesture(elapsed) {
  const pointerFresh = elapsed - state.pointerLastSeen < 3.5;

  if (state.hasHand) {
    state.gesture = state.cameraGesture;
    state.inputSource = "CAMERA";
    return;
  }

  if (pointerFresh && state.pointerPressing) {
    state.gesture = "FIST";
    state.inputSource = "POINTER";
    return;
  }

  state.gesture = state.manualGesture;
  state.inputSource = pointerFresh ? "POINTER" : state.manualGesture === "NO HAND" ? "IDLE" : "MANUAL";
}

function updateCamera(delta, elapsed) {
  state.orbitVelocity *= Math.pow(0.08, delta);
  state.orbitAngle += state.orbitVelocity * delta;
  state.orbitAngle += Math.sin(elapsed * 0.08) * delta * 0.018;

  let targetDistance = SETTINGS.defaultCameraDistance;
  let distanceRate = SETTINGS.cameraLerp;

  if (state.gesture === "OPEN PALM") {
    targetDistance = SETTINGS.minCameraDistance;
    distanceRate = 0.1; // fast then slow: simple ease-out lerp toward the minimum distance.
  } else if (state.gesture === "FIST") {
    targetDistance = SETTINGS.maxCameraDistance;
    distanceRate = 0.018 + state.clusterBlend * 0.062; // ease-in: starts gentle, then pulls back faster.
  }

  state.cameraDistance = lerp(state.cameraDistance, targetDistance, distanceRate);
  state.cameraDistance = Math.max(SETTINGS.minCameraDistance, state.cameraDistance);
  state.cameraHeight = lerp(
    state.cameraHeight,
    1.4 + state.dispersedBlend * 0.45 + state.clusterBlend * 1.25,
    0.045,
  );

  const orbitX = Math.sin(state.orbitAngle) * state.cameraDistance;
  const orbitZ = Math.cos(state.orbitAngle) * state.cameraDistance;
  camera.position.set(schoolCenter.x + orbitX, schoolCenter.y + state.cameraHeight, schoolCenter.z + orbitZ);
  camera.lookAt(schoolCenter.x, schoolCenter.y + 0.2, schoolCenter.z);
}

function updateFeedback(elapsed) {
  swimUniforms.uTime.value = elapsed;
  feedbackGroup.position.copy(schoolCenter);

  const clusterPulse = 0.5 + Math.sin(elapsed * 4.6) * 0.5;
  const scatterPulse = 0.5 + Math.sin(elapsed * 2.2) * 0.5;
  const feedbackAlpha = Math.max(state.dispersedBlend, state.clusterBlend);

  gatherShell.scale.setScalar(SETTINGS.clusterRadius * (1.16 + clusterPulse * 0.06));
  gatherShell.rotation.y += 0.004 + state.clusterBlend * 0.012;
  gatherShell.rotation.x += 0.002;
  gatherShell.material.opacity = state.clusterBlend * (0.11 + clusterPulse * 0.06);

  for (let i = 0; i < pulseRings.length; i += 1) {
    const ring = pulseRings[i];
    const phase = elapsed * (0.24 + i * 0.035) + i * 1.7;
    const baseScale = 2.65 + i * 1.32 + state.dispersedBlend * (1.6 + i * 0.7) - state.clusterBlend * 0.74;
    const rippleScale = baseScale * (1 + scatterPulse * 0.035 + i * 0.015);
    ring.scale.setScalar(Math.max(0.6, rippleScale));
    ring.rotation.x = Math.sin(phase) * 0.42 + i * 0.45;
    ring.rotation.y = Math.cos(phase * 0.8) * 0.5 + i * 0.28;
    ring.rotation.z += 0.002 + state.dispersedBlend * 0.004;
    ring.material.opacity = feedbackAlpha * (0.026 + state.dispersedBlend * 0.055 + state.clusterBlend * 0.032);
  }

  fishMaterial.emissiveIntensity = 0.72 + state.dispersedBlend * 0.22 + state.clusterBlend * 0.42;
  farFishMaterial.opacity = 0.34 + state.dispersedBlend * 0.1;
}

// ---------------------------------------------------------------------------
// Animation loop
// ---------------------------------------------------------------------------

function animate() {
  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.033);
  const elapsed = clock.elapsedTime;

  updateInteractionState(delta, elapsed);
  updateFeedback(elapsed);
  updateCamera(delta, elapsed);
  updateDust(elapsed);
  updateFish(delta, elapsed);
  updateFarFish(delta, elapsed);
  updateHud();

  renderer.render(scene, camera);

  if (!window.__sardineAppStarted) {
    window.__sardineAppStarted = true;
    window.__sardineFallbackStop?.();
  }
}

function updateDust(elapsed) {
  for (let i = 0; i < DUST_COUNT; i += 1) {
    const i3 = i * 3;
    dustPositions[i3] += Math.sin(elapsed * 0.13 + dustPhases[i]) * 0.0009;
    dustPositions[i3 + 1] += Math.cos(elapsed * 0.11 + dustPhases[i]) * 0.00055;
    if (dustPositions[i3] > 18) dustPositions[i3] = -18;
    if (dustPositions[i3] < -18) dustPositions[i3] = 18;
  }
  dustGeometry.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Manual input controls
// ---------------------------------------------------------------------------

function setManualGesture(gesture) {
  state.manualGesture = gesture;

  for (const button of gestureButtons) {
    const isActive = button.dataset.gesture === gesture;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  }
}

function setPointerFromEvent(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  state.pointerX = clamp01((event.clientX - rect.left) / Math.max(1, rect.width));
  state.pointerY = clamp01((event.clientY - rect.top) / Math.max(1, rect.height));
  state.pointerLastSeen = clock.elapsedTime;
  pointerTarget3D.set(
    (state.pointerX - 0.5) * 9.0,
    (0.52 - state.pointerY) * 5.8,
    (0.5 - state.pointerY) * 1.2,
  );
}

// ---------------------------------------------------------------------------
// Resize handling and HUD update
// ---------------------------------------------------------------------------

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

function updateHud() {
  app.dataset.mode = state.gesture.toLowerCase().replace(/\s+/g, "-");
  hud.input.textContent = state.inputSource;
  hud.gesture.textContent = state.gesture;
  hud.school.textContent = state.school;
  hud.camera.textContent = state.cameraDistance.toFixed(1);
  hud.hand.textContent = state.hasHand ? "DETECTED" : "SEARCHING";
}

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function randomUnitVector() {
  const z = randomRange(-1, 1);
  const theta = Math.random() * TAU;
  const r = Math.sqrt(1 - z * z);
  return { x: r * Math.cos(theta), y: z, z: r * Math.sin(theta) };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function damp(current, target, lambda, delta) {
  return lerp(current, target, 1 - Math.exp(-lambda * delta));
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

function shortestAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function lerpAngle(a, b, t) {
  return a + shortestAngle(b - a) * t;
}

// Initialize static matrices before first render, then start all systems.
for (let i = 0; i < fish.length; i += 1) writeFishMatrix(fishMesh, fish[i], i, 0, FISH_VISUAL_SCALE, 1);
fishMesh.instanceMatrix.needsUpdate = true;
updateFarFish(0, 0);
setupMediaPipe();
animate();
