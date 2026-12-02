import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  computeAlignmentTelemetry,
  computeRenderProfile,
  computeSunFrame,
  TRACKER_PIVOT_WORLD_Y,
  VISUAL_SUN_ORBIT_DIST,
  type AlignmentStatus,
} from '../lib/solarKinematics';

export interface TrackerTelemetrySnapshot {
  azimuthDeg: number;
  panelElevationDeg: number;
  sunAzimuthDeg: number;
  sunAltitudeDeg: number;
  alignmentErrorDeg: number;
  status: AlignmentStatus;
  sunHighlighted: boolean;
  sunLabelPos: { xPct: number; yPct: number } | null;
}

export interface SolarTracker3DProps {
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
  onUnavailable?: () => void;
  onReady?: () => void;
  onTelemetryChange?: (telemetry: TrackerTelemetrySnapshot) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createSolarCellTextures(size: 512 | 1024, maxAnisotropy: number) {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const reliefCanvas = document.createElement('canvas');
  reliefCanvas.width = size;
  reliefCanvas.height = size;
  const rCtx = reliefCanvas.getContext('2d');

  const scale = size / 1024;

  if (ctx && rCtx) {
    // Deep EVA encapsulated backsheet seam base
    ctx.fillStyle = '#051120';
    ctx.fillRect(0, 0, size, size);

    // Higher roughness (~0.62) in seams, smoother (~0.18) on monocrystalline cells
    rCtx.fillStyle = '#9e9e9e';
    rCtx.fillRect(0, 0, size, size);

    const cols = 6;
    const rows = 10;
    const pad = Math.round(18 * scale);
    const gap = Math.max(3, Math.round(8 * scale));
    const cellW = (size - pad * 2 - gap * (cols - 1)) / cols;
    const cellH = (size - pad * 2 - gap * (rows - 1)) / rows;
    const chamfer = Math.max(3, Math.round(8 * scale));

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const x = pad + c * (cellW + gap);
        const y = pad + r * (cellH + gap);

        // Deterministic subtle silicon wafer crystal tone variation
        const seed = ((r * 13 + c * 7) % 11) / 10;
        const hue = 212 + seed * 6;
        const topL = 13 + seed * 3.0;
        const midL = 19 + seed * 4.0;
        const botL = 9 + seed * 2.2;

        const cellGrad = ctx.createLinearGradient(x, y, x + cellW, y + cellH);
        cellGrad.addColorStop(0, `hsl(${hue}, 74%, ${topL}%)`);
        cellGrad.addColorStop(0.52, `hsl(${hue + 2}, 72%, ${midL}%)`);
        cellGrad.addColorStop(1, `hsl(${hue - 2}, 78%, ${botL}%)`);

        // Chamfered octagon wafer path
        ctx.beginPath();
        ctx.moveTo(x + chamfer, y);
        ctx.lineTo(x + cellW - chamfer, y);
        ctx.lineTo(x + cellW, y + chamfer);
        ctx.lineTo(x + cellW, y + cellH - chamfer);
        ctx.lineTo(x + cellW - chamfer, y + cellH);
        ctx.lineTo(x + chamfer, y + cellH);
        ctx.lineTo(x, y + cellH - chamfer);
        ctx.lineTo(x, y + chamfer);
        ctx.closePath();
        ctx.fillStyle = cellGrad;
        ctx.fill();

        // Matching wafer relief mask (smooth glassy wafer face)
        rCtx.beginPath();
        rCtx.moveTo(x + chamfer, y);
        rCtx.lineTo(x + cellW - chamfer, y);
        rCtx.lineTo(x + cellW, y + chamfer);
        rCtx.lineTo(x + cellW, y + cellH - chamfer);
        rCtx.lineTo(x + cellW - chamfer, y + cellH);
        rCtx.lineTo(x + chamfer, y + cellH);
        rCtx.lineTo(x, y + cellH - chamfer);
        rCtx.lineTo(x, y + chamfer);
        rCtx.closePath();
        rCtx.fillStyle = '#363636';
        rCtx.fill();

        // Exposed bright backsheet diamond cutouts at wafer corners
        ctx.fillStyle = 'rgba(182, 219, 240, 0.78)';
        for (const [cx, cy] of [
          [x, y],
          [x + cellW, y],
          [x, y + cellH],
          [x + cellW, y + cellH],
        ]) {
          ctx.beginPath();
          ctx.arc(cx, cy, chamfer * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }

        // Ultra-fine horizontal silver collector fingers
        ctx.strokeStyle = 'rgba(188, 229, 255, 0.2)';
        ctx.lineWidth = Math.max(0.7, 1.1 * scale);
        const fingerCount = 8;
        for (let f = 1; f <= fingerCount; f += 1) {
          const fy = y + (cellH * f) / (fingerCount + 1);
          ctx.beginPath();
          ctx.moveTo(x + 2 * scale, fy);
          ctx.lineTo(x + cellW - 2 * scale, fy);
          ctx.stroke();
        }

        // Crisp dual vertical silver busbars + specular trace in relief map
        const barW = Math.max(1.2, 2.2 * scale);
        ctx.fillStyle = 'rgba(224, 241, 252, 0.8)';
        ctx.fillRect(x + cellW * 0.31 - barW * 0.5, y + 1, barW, cellH - 2);
        ctx.fillRect(x + cellW * 0.69 - barW * 0.5, y + 1, barW, cellH - 2);

        rCtx.fillStyle = '#1c1c1c';
        rCtx.fillRect(x + cellW * 0.31 - barW * 0.5, y + 1, barW, cellH - 2);
        rCtx.fillRect(x + cellW * 0.69 - barW * 0.5, y + 1, barW, cellH - 2);
      }
    }

    // Subtle copper-gold collector bus trace along outer perimeter seam
    ctx.strokeStyle = 'rgba(232, 184, 102, 0.32)';
    ctx.lineWidth = Math.max(1.5, 3 * scale);
    ctx.strokeRect(7 * scale, 7 * scale, size - 14 * scale, size - 14 * scale);
  }

  const anisotropy = Math.min(8, Math.max(1, maxAnisotropy));

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = anisotropy;
  colorMap.needsUpdate = true;

  const reliefMap = new THREE.CanvasTexture(reliefCanvas);
  reliefMap.anisotropy = anisotropy;
  reliefMap.needsUpdate = true;

  return { colorMap, reliefMap };
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7c7c7c';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const lum = 104 + ((y * 37) % 44);
      ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(2, 8, 16, 0.74)');
    grad.addColorStop(0.55, 'rgba(3, 11, 22, 0.36)');
    grad.addColorStop(1, 'rgba(3, 11, 22, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createSunGlowTexture(inner = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 2, 128, 128, 128);
    if (inner) {
      grad.addColorStop(0, 'rgba(255, 252, 228, 1)');
      grad.addColorStop(0.24, 'rgba(255, 220, 124, 0.88)');
      grad.addColorStop(0.55, 'rgba(246, 166, 56, 0.34)');
      grad.addColorStop(1, 'rgba(240, 130, 32, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 212, 118, 0.56)');
      grad.addColorStop(0.38, 'rgba(245, 146, 48, 0.22)');
      grad.addColorStop(0.72, 'rgba(220, 108, 30, 0.06)');
      grad.addColorStop(1, 'rgba(220, 108, 30, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createSolarPlasmaShader(octaves: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uHighlight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalPos;
      varying vec3 vObjPos;
      varying vec3 vViewDir;

      void main() {
        vObjPos = normalize(position);
        vNormalPos = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHighlight;
      varying vec3 vNormalPos;
      varying vec3 vObjPos;
      varying vec3 vViewDir;

      float hash3(vec3 p) {
        p = fract(p * vec3(443.8975, 397.2973, 491.1871));
        p += dot(p, p.yxz + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);

        float n000 = hash3(i + vec3(0.0, 0.0, 0.0));
        float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
        float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
        float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
        float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
        float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
        float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
        float n111 = hash3(i + vec3(1.0, 1.0, 1.0));

        float nx00 = mix(n000, n100, f.x);
        float nx10 = mix(n010, n110, f.x);
        float nx01 = mix(n001, n101, f.x);
        float nx11 = mix(n011, n111, f.x);

        float nxy0 = mix(nx00, nx10, f.y);
        float nxy1 = mix(nx01, nx11, f.y);
        return mix(nxy0, nxy1, f.z);
      }

      float fbm(vec3 p) {
        float sum = 0.0;
        float amp = 0.5;
        for (int i = 0; i < ${octaves}; i++) {
          sum += amp * noise3(p);
          p = p * 2.08 + vec3(1.7, -1.3, 0.9);
          amp *= 0.5;
        }
        return sum;
      }

      void main() {
        vec3 flowCoord = vObjPos * 4.2 + vec3(uTime * 0.24, -uTime * 0.16, uTime * 0.19);
        float gran = fbm(flowCoord);
        float detail = fbm(vObjPos * 8.6 - vec3(uTime * 0.34, uTime * 0.21, 0.0));
        float plasma = clamp(gran * 0.68 + detail * 0.38, 0.0, 1.0);

        float ndv = clamp(dot(normalize(vNormalPos), normalize(vViewDir)), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.2);

        vec3 deepAmber = vec3(0.86, 0.38, 0.07);
        vec3 solarGold = vec3(1.0, 0.74, 0.23);
        vec3 hotCore = vec3(1.0, 0.96, 0.80);

        vec3 col = mix(deepAmber, solarGold, smoothstep(0.24, 0.68, plasma));
        col = mix(col, hotCore, smoothstep(0.62, 0.95, plasma + ndv * 0.22));
        col += vec3(1.0, 0.82, 0.42) * rim * (0.48 + uHighlight * 0.36);
        col *= (1.04 + uHighlight * 0.16);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createSunlightRayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0.09 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // vUv.y = 1 near Sun apex, 0 toward solar panel
        float along = smoothstep(0.02, 0.55, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
        float edge = sin(vUv.x * 3.14159265);
        float alpha = pow(max(0.0, edge), 1.6) * along * uOpacity;
        vec3 col = mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.95, 0.78), vUv.y);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export default function SolarTracker3D({
  onInteractionStart,
  onInteractionEnd,
  onUnavailable,
  onReady,
  onTelemetryChange,
}: SolarTracker3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({
    onInteractionStart,
    onInteractionEnd,
    onUnavailable,
    onReady,
    onTelemetryChange,
  });
  callbacksRef.current = {
    onInteractionStart,
    onInteractionEnd,
    onUnavailable,
    onReady,
    onTelemetryChange,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) {
      callbacksRef.current.onUnavailable?.();
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL();
    const coarseQuery = window.matchMedia('(pointer: coarse)');
    const computeCurrentProfile = () =>
      computeRenderProfile({
        isSoftwareGl,
        isCoarsePointer: coarseQuery.matches,
        devicePixelRatio: window.devicePixelRatio || 1,
        viewportWidth: window.innerWidth,
        hardwareConcurrency: navigator.hardwareConcurrency,
      });

    let profile = computeCurrentProfile();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: profile.antialias,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      callbacksRef.current.onUnavailable?.();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(profile.pixelRatio);
    renderer.shadowMap.enabled = profile.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    const width = Math.max(240, container.clientWidth || 520);
    const height = Math.max(240, container.clientHeight || 460);
    renderer.setSize(width, height, false);
    renderer.domElement.className = 'solar-tracker-3d-canvas';
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D Dual Axis Solar Tracker model');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x061322, 0.04);

    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    if (!isSoftwareGl) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
      scene.environment = envRenderTarget.texture;
      roomEnv.dispose();
      pmremGenerator.dispose();
    }

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    const baseCameraPos = new THREE.Vector3(2.34, 1.58, 5.42);
    camera.position.copy(baseCameraPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.54, 0);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.65;
    controls.minPolarAngle = 0.36;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.update();

    // Coordinated lighting rig: warm tracking Sun key targeting panel + cool sky/ground + cyan rim
    const hemiLight = new THREE.HemisphereLight(0x7ae2ff, 0x091625, isSoftwareGl ? 1.24 : 0.9);
    scene.add(hemiLight);

    const sunKeyLight = new THREE.DirectionalLight(0xffd796, isSoftwareGl ? 2.9 : 2.75);
    sunKeyLight.castShadow = profile.shadows;
    sunKeyLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    sunKeyLight.shadow.camera.near = 0.5;
    sunKeyLight.shadow.camera.far = 20;
    sunKeyLight.shadow.camera.left = -2.6;
    sunKeyLight.shadow.camera.right = 2.6;
    sunKeyLight.shadow.camera.top = 2.6;
    sunKeyLight.shadow.camera.bottom = -2.6;
    sunKeyLight.shadow.bias = -0.0005;
    sunKeyLight.shadow.normalBias = 0.02;
    sunKeyLight.target.position.set(0, TRACKER_PIVOT_WORLD_Y, 0);
    scene.add(sunKeyLight.target);
    scene.add(sunKeyLight);

    const rimLight = new THREE.DirectionalLight(0x49d4ff, isSoftwareGl ? 1.18 : 0.92);
    rimLight.position.set(-4.2, 2.6, -3.5);
    scene.add(rimLight);

    if (isSoftwareGl) {
      const fillLight = new THREE.DirectionalLight(0xa3dcff, 0.72);
      fillLight.position.set(1.8, 1.4, 3.8);
      scene.add(fillLight);
    }

    // Ground & calibration platform (bottom-center grounded at floorY = -1.05)
    const floorY = -1.05;
    const trackerRoot = new THREE.Group();
    trackerRoot.position.y = floorY;
    scene.add(trackerRoot);

    // Materials library
    const brushedMetalTex = createBrushedMetalTexture();
    const darkAnodizedMat = new THREE.MeshStandardMaterial({
      color: 0x152434,
      metalness: 0.72,
      roughness: 0.44,
    });
    const mattePolymerMat = new THREE.MeshStandardMaterial({
      color: 0x0b1521,
      metalness: 0.25,
      roughness: 0.72,
    });
    const brushedAluminumMat = new THREE.MeshStandardMaterial({
      color: 0xc2d5e6,
      metalness: 0.88,
      roughness: 0.26,
      roughnessMap: brushedMetalTex,
      bumpMap: brushedMetalTex,
      bumpScale: 0.004,
    });
    const solarGoldMat = new THREE.MeshStandardMaterial({
      color: 0xf1b65a,
      metalness: 0.9,
      roughness: 0.22,
    });
    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xe6f0fa,
      metalness: 0.95,
      roughness: 0.14,
    });

    const { colorMap: cellTexture, reliefMap: cellReliefTexture } = createSolarCellTextures(
      profile.cellTextureSize,
      renderer.capabilities.getMaxAnisotropy(),
    );
    const cellSurfaceMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: cellTexture,
      roughnessMap: cellReliefTexture,
      bumpMap: cellReliefTexture,
      bumpScale: 0.0035,
      roughness: 0.34,
      metalness: 0.32,
    });
    const temperedGlassMat = profile.shadows
      ? new THREE.MeshPhysicalMaterial({
          color: 0x9fe4ff,
          metalness: 0.04,
          roughness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.35,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xa8e8ff,
          metalness: 0.12,
          roughness: 0.06,
          transparent: true,
          opacity: 0.13,
          depthWrite: false,
        });
    const glassEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x7fd8f5,
      metalness: 0.18,
      roughness: 0.15,
      transparent: true,
      opacity: 0.42,
    });
    const sensorHousingMat = new THREE.MeshStandardMaterial({
      color: 0x0d1722,
      metalness: 0.42,
      roughness: 0.64,
    });
    const sensorDomeMat = new THREE.MeshStandardMaterial({
      color: 0xffb84d,
      emissive: 0x6a3b06,
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.18,
    });

    // Soft radial contact shadow plane
    const contactTexture = createContactShadowTexture();
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTexture,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), contactMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.015;
    trackerRoot.add(contactShadow);

    // Calibration floor ring + inner azimuth reference arc + 36 instanced degree ticks
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x4ed7ff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.155, 64), outerRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.022;
    trackerRoot.add(outerRing);

    const innerScaleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 0.858, 48),
      new THREE.MeshBasicMaterial({
        color: 0xffcb74,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    innerScaleRing.rotation.x = -Math.PI / 2;
    innerScaleRing.position.y = 0.021;
    trackerRoot.add(innerScaleRing);

    const tickGeo = new THREE.BoxGeometry(0.016, 0.008, 0.065);
    const tickMat = new THREE.MeshBasicMaterial({
      color: 0xffcb74,
      transparent: true,
      opacity: 0.52,
    });
    const tickCount = 36;
    const ticks = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
    const tickDummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i += 1) {
      const theta = (i / tickCount) * Math.PI * 2;
      const r = 1.05;
      tickDummy.position.set(Math.sin(theta) * r, 0.026, Math.cos(theta) * r);
      tickDummy.rotation.set(0, theta, 0);
      tickDummy.scale.set(1, 1, i % 3 === 0 ? 1.45 : 0.75);
      tickDummy.updateMatrix();
      ticks.setMatrixAt(i, tickDummy.matrix);
    }
    ticks.instanceMatrix.needsUpdate = true;
    ticks.computeBoundingSphere();
    trackerRoot.add(ticks);

    // Stationary Stepped Plinth (LatheGeometry) + anchor flange bolts
    const plinthPoints = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.77, 0),
      new THREE.Vector2(0.75, 0.08),
      new THREE.Vector2(0.64, 0.12),
      new THREE.Vector2(0.57, 0.22),
      new THREE.Vector2(0.33, 0.25),
      new THREE.Vector2(0.31, 0.36),
      new THREE.Vector2(0, 0.36),
    ];
    const plinthMesh = new THREE.Mesh(new THREE.LatheGeometry(plinthPoints, 48), darkAnodizedMat);
    plinthMesh.castShadow = profile.shadows;
    plinthMesh.receiveShadow = profile.shadows;
    trackerRoot.add(plinthMesh);

    const plinthGoldCollar = new THREE.Mesh(new THREE.TorusGeometry(0.59, 0.02, 16, 48), solarGoldMat);
    plinthGoldCollar.rotation.x = Math.PI / 2;
    plinthGoldCollar.position.y = 0.145;
    trackerRoot.add(plinthGoldCollar);

    // 8 Stainless base anchor bolts around plinth flange
    const boltGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.036, 6);
    const anchorBolts = new THREE.InstancedMesh(boltGeo, stainlessMat, 8);
    for (let i = 0; i < 8; i += 1) {
      const theta = (i / 8) * Math.PI * 2 + Math.PI / 8;
      tickDummy.position.set(Math.cos(theta) * 0.69, 0.092, Math.sin(theta) * 0.69);
      tickDummy.rotation.set(0, theta, 0);
      tickDummy.scale.set(1, 1, 1);
      tickDummy.updateMatrix();
      anchorBolts.setMatrixAt(i, tickDummy.matrix);
    }
    anchorBolts.instanceMatrix.needsUpdate = true;
    anchorBolts.computeBoundingSphere();
    trackerRoot.add(anchorBolts);

    // Azimuth Pivot Group (Y-axis rotation at y = 0.36 -> world -0.69)
    const azimuthPivot = new THREE.Group();
    azimuthPivot.position.y = 0.36;
    trackerRoot.add(azimuthPivot);

    const slewRing = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.365, 0.088, 36), solarGoldMat);
    slewRing.position.y = 0.044;
    slewRing.castShadow = profile.shadows;
    azimuthPivot.add(slewRing);

    const slewRaceCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.382, 0.382, 0.026, 36), brushedAluminumMat);
    slewRaceCollar.position.y = 0.044;
    azimuthPivot.add(slewRaceCollar);

    const riserColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.225, 0.56, 28), darkAnodizedMat);
    riserColumn.position.y = 0.36;
    riserColumn.castShadow = profile.shadows;
    azimuthPivot.add(riserColumn);

    const riserCollar = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.015, 12, 32), brushedAluminumMat);
    riserCollar.rotation.x = Math.PI / 2;
    riserCollar.position.y = 0.22;
    azimuthPivot.add(riserCollar);

    // Azimuth drive motor assembly (barrel + coupling + end cap)
    const motorCan = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.23, 24), brushedAluminumMat);
    motorCan.rotation.z = Math.PI / 2;
    motorCan.position.set(0.21, 0.27, 0);
    motorCan.castShadow = profile.shadows;
    azimuthPivot.add(motorCan);

    const motorEndCap = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.105, 0.04, 24), darkAnodizedMat);
    motorEndCap.rotation.z = Math.PI / 2;
    motorEndCap.position.set(0.335, 0.27, 0);
    azimuthPivot.add(motorEndCap);

    const motorCoupling = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 16), solarGoldMat);
    motorCoupling.position.set(0.17, 0.14, 0);
    azimuthPivot.add(motorCoupling);

    // Flex power conduit loop running cleanly from riser junction into yoke hub
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.15, 0.26, 0.07),
      new THREE.Vector3(-0.34, 0.42, 0.16),
      new THREE.Vector3(-0.38, 0.72, 0.12),
      new THREE.Vector3(-0.24, 0.63, 0.04),
    ]);
    const conduitCable = new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 24, 0.016, 8, false), mattePolymerMat);
    azimuthPivot.add(conduitCable);

    // Twin chamfered yoke arms (ExtrudeGeometry) + crossbar
    const yokeShape = new THREE.Shape();
    yokeShape.moveTo(-0.078, 0);
    yokeShape.lineTo(0.078, 0);
    yokeShape.lineTo(0.056, 0.62);
    yokeShape.lineTo(-0.056, 0.62);
    yokeShape.closePath();

    const yokeGeo = new THREE.ExtrudeGeometry(yokeShape, {
      depth: 0.072,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2,
    });
    yokeGeo.center();

    const yokeCrossbar = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.092, 0.145), darkAnodizedMat);
    yokeCrossbar.position.y = 0.61;
    yokeCrossbar.castShadow = profile.shadows;
    azimuthPivot.add(yokeCrossbar);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(yokeGeo, brushedAluminumMat);
      arm.position.set(side * 0.52, 0.94, 0);
      arm.rotation.y = Math.PI / 2;
      arm.castShadow = profile.shadows;
      azimuthPivot.add(arm);

      const bearingCap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.092, 20), solarGoldMat);
      bearingCap.rotation.z = Math.PI / 2;
      bearingCap.position.set(side * 0.57, 1.21, 0);
      azimuthPivot.add(bearingCap);

      const axleBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 12), stainlessMat);
      axleBolt.rotation.z = Math.PI / 2;
      axleBolt.position.set(side * 0.622, 1.21, 0);
      azimuthPivot.add(axleBolt);
    }

    // Actuator base clevis & telescoping cylinder (zero detachment / zero clipping across elevation range)
    const actuatorAnchor = new THREE.Object3D();
    actuatorAnchor.position.set(0, 0.44, -0.17);
    azimuthPivot.add(actuatorAnchor);

    const anchorLug = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.08), brushedAluminumMat);
    anchorLug.position.copy(actuatorAnchor.position);
    azimuthPivot.add(anchorLug);

    const barrelLength = 0.4;
    const pistonLength = 0.38;

    const actuatorBarrelGroup = new THREE.Group();
    const actuatorBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.04, barrelLength, 16),
      darkAnodizedMat,
    );
    actuatorBarrel.geometry.translate(0, barrelLength / 2, 0);
    actuatorBarrel.geometry.rotateX(Math.PI / 2);
    actuatorBarrelGroup.add(actuatorBarrel);

    const actuatorGlandCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.038, 16),
      solarGoldMat,
    );
    actuatorGlandCollar.geometry.rotateX(Math.PI / 2);
    actuatorGlandCollar.position.z = barrelLength - 0.015;
    actuatorBarrelGroup.add(actuatorGlandCollar);
    azimuthPivot.add(actuatorBarrelGroup);

    const actuatorPiston = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, pistonLength, 16),
      stainlessMat,
    );
    actuatorPiston.geometry.translate(0, pistonLength / 2, 0);
    actuatorPiston.geometry.rotateX(Math.PI / 2);
    azimuthPivot.add(actuatorPiston);

    // Elevation Pivot Group (X-axis rotation at world y = floorY + 0.36 + 1.21 = +0.52)
    const elevationPivot = new THREE.Group();
    elevationPivot.position.set(0, 1.21, 0);
    azimuthPivot.add(elevationPivot);

    const axleShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.2, 20), stainlessMat);
    axleShaft.rotation.z = Math.PI / 2;
    elevationPivot.add(axleShaft);

    // Rear H-frame panel cradle & twin longitudinal sub-rails
    const cradleBar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.056, 0.56), darkAnodizedMat);
    cradleBar.position.set(0, 0.032, 0);
    elevationPivot.add(cradleBar);

    for (const xSign of [-1, 1]) {
      const subRail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.96), brushedAluminumMat);
      subRail.position.set(xSign * 0.44, 0.052, 0);
      elevationPivot.add(subRail);

      for (const zSign of [-1, 1]) {
        const clampFoot = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.028, 0.055), solarGoldMat);
        clampFoot.position.set(xSign * 0.44, 0.068, zSign * 0.42);
        elevationPivot.add(clampFoot);
      }
    }

    const panelClevis = new THREE.Object3D();
    panelClevis.position.set(0, -0.02, -0.34);
    elevationPivot.add(panelClevis);

    const clevisLug = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.065, 0.07), solarGoldMat);
    clevisLug.position.copy(panelClevis.position);
    elevationPivot.add(clevisLug);

    // Photovoltaic Panel Assembly
    const panelWidth = 1.98;
    const panelDepth = 1.24;
    const panelThickness = 0.058;
    const panelGroup = new THREE.Group();
    panelGroup.position.set(0, 0.088, 0);
    elevationPivot.add(panelGroup);

    // Brushed anodized aluminium perimeter frame rails + corner gussets + fasteners
    const railH = new THREE.Mesh(
      new THREE.BoxGeometry(panelWidth + 0.076, panelThickness, 0.052),
      brushedAluminumMat,
    );
    for (const zSign of [-1, 1]) {
      const rail = railH.clone();
      rail.position.z = zSign * (panelDepth / 2 + 0.013);
      rail.castShadow = profile.shadows;
      panelGroup.add(rail);
    }
    const railV = new THREE.Mesh(
      new THREE.BoxGeometry(0.052, panelThickness, panelDepth + 0.076),
      brushedAluminumMat,
    );
    for (const xSign of [-1, 1]) {
      const rail = railV.clone();
      rail.position.x = xSign * (panelWidth / 2 + 0.013);
      rail.castShadow = profile.shadows;
      panelGroup.add(rail);
    }

    const cornerCapGeo = new THREE.BoxGeometry(0.072, panelThickness + 0.008, 0.072);
    const cornerBoltGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.012, 8);
    for (const xSign of [-1, 1]) {
      for (const zSign of [-1, 1]) {
        const cap = new THREE.Mesh(cornerCapGeo, darkAnodizedMat);
        cap.position.set(xSign * (panelWidth / 2 + 0.013), 0, zSign * (panelDepth / 2 + 0.013));
        panelGroup.add(cap);

        const fastener = new THREE.Mesh(cornerBoltGeo, stainlessMat);
        fastener.position.set(
          xSign * (panelWidth / 2 + 0.013),
          panelThickness / 2 + 0.008,
          zSign * (panelDepth / 2 + 0.013),
        );
        panelGroup.add(fastener);
      }
    }

    // Back sheet, rear junction box, active monocrystalline cell array & tempered glass
    const backSheet = new THREE.Mesh(
      new THREE.BoxGeometry(panelWidth, 0.026, panelDepth),
      darkAnodizedMat,
    );
    backSheet.castShadow = profile.shadows;
    backSheet.receiveShadow = profile.shadows;
    panelGroup.add(backSheet);

    const junctionBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.042, 0.16), mattePolymerMat);
    junctionBox.position.set(0, -0.026, -0.18);
    panelGroup.add(junctionBox);

    const cellArray = new THREE.Mesh(
      new THREE.PlaneGeometry(panelWidth - 0.03, panelDepth - 0.03),
      cellSurfaceMat,
    );
    cellArray.rotation.x = -Math.PI / 2;
    cellArray.position.y = 0.016;
    cellArray.receiveShadow = profile.shadows;
    panelGroup.add(cellArray);

    const temperedGlassRim = new THREE.Mesh(
      new THREE.BoxGeometry(panelWidth - 0.004, 0.008, panelDepth - 0.004),
      glassEdgeMat,
    );
    temperedGlassRim.position.y = 0.022;
    panelGroup.add(temperedGlassRim);

    const temperedGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(panelWidth - 0.012, panelDepth - 0.012),
      temperedGlassMat,
    );
    temperedGlass.rotation.x = -Math.PI / 2;
    temperedGlass.position.y = 0.028;
    temperedGlass.renderOrder = 2;
    panelGroup.add(temperedGlass);

    // 4-Quadrant Optical LDR Sensor Module (top-right edge of panel)
    const sensorMount = new THREE.Group();
    sensorMount.position.set(panelWidth * 0.42, 0.034, -panelDepth * 0.38);
    panelGroup.add(sensorMount);

    const sensorBase = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.024, 20), sensorHousingMat);
    sensorMount.add(sensorBase);

    const sensorCollar = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.005, 8, 24), solarGoldMat);
    sensorCollar.rotation.x = Math.PI / 2;
    sensorCollar.position.y = 0.01;
    sensorMount.add(sensorCollar);

    const baffleWallA = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.038, 0.006), sensorHousingMat);
    baffleWallA.position.y = 0.024;
    const baffleWallB = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.038, 0.088), sensorHousingMat);
    baffleWallB.position.y = 0.024;
    sensorMount.add(baffleWallA, baffleWallB);

    const domeGeo = new THREE.SphereGeometry(0.011, 10, 8);
    for (const [sx, sz] of [
      [-0.02, -0.02],
      [0.02, -0.02],
      [-0.02, 0.02],
      [0.02, 0.02],
    ]) {
      const dome = new THREE.Mesh(domeGeo, sensorDomeMat);
      dome.position.set(sx, 0.014, sz);
      sensorMount.add(dome);
    }

    // Subtle symbolic solar energy flow pulses along collector conduit (GPU / mid+ tier only)
    const energyCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.96, -0.18),
      new THREE.Vector3(-0.18, 0.72, -0.08),
      new THREE.Vector3(-0.28, 0.56, 0.06),
      new THREE.Vector3(-0.16, 0.32, 0.04),
      new THREE.Vector3(0, 0.08, 0),
    ]);
    let energyPulses: THREE.InstancedMesh | null = null;
    const energyPulseCount = 7;
    if (profile.enableEnergyPulses) {
      const pulseGeo = new THREE.SphereGeometry(0.013, 8, 8);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: 0xffd26e,
        transparent: true,
        opacity: 0.85,
      });
      energyPulses = new THREE.InstancedMesh(pulseGeo, pulseMat, energyPulseCount);
      energyPulses.frustumCulled = false;
      azimuthPivot.add(energyPulses);
    }

    // Cinematic 3D Sun + Procedural GLSL Shader + Multi-Layer Corona + Prominence Arcs + Sky Trajectory
    const sunGroup = new THREE.Group();
    scene.add(sunGroup);

    const sunPlasmaMaterial = createSolarPlasmaShader(profile.detailTier === 'lite' ? 3 : 4);
    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, profile.detailTier === 'lite' ? 24 : 36, profile.detailTier === 'lite' ? 24 : 36),
      sunPlasmaMaterial,
    );
    sunGroup.add(sunOrb);

    const sunHitProxy = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 12, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    sunGroup.add(sunHitProxy);

    const sunInnerGlowTex = createSunGlowTexture(true);
    const sunOuterGlowTex = createSunGlowTexture(false);

    const sunInnerCorona = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sunInnerGlowTex,
        color: 0xffd378,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sunInnerCorona.scale.set(0.76, 0.76, 1);
    sunGroup.add(sunInnerCorona);

    const sunOuterCorona = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sunOuterGlowTex,
        color: 0xf49434,
        transparent: true,
        opacity: 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sunOuterCorona.scale.set(1.48, 1.48, 1);
    sunGroup.add(sunOuterCorona);

    const prominenceGroup = new THREE.Group();
    if (profile.detailTier !== 'lite') {
      const promMat = new THREE.MeshBasicMaterial({
        color: 0xffcb66,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const promArc1 = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.007, 8, 36, Math.PI * 0.9), promMat);
      promArc1.rotation.set(0.45, 0.25, 0.8);
      const promArc2 = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.005, 8, 36, Math.PI * 0.7), promMat);
      promArc2.rotation.set(-0.6, 1.1, -0.5);
      prominenceGroup.add(promArc1, promArc2);
      sunGroup.add(prominenceGroup);
    }

    // Coordinated subtle sunlight shafts from Sun toward panel (skipped on software GL & low-end mobile)
    let sunRayGroup: THREE.Group | null = null;
    let sunRayMat: THREE.ShaderMaterial | null = null;
    if (profile.enableSunRays) {
      sunRayGroup = new THREE.Group();
      sunRayMat = createSunlightRayMaterial();
      const bladeGeo = new THREE.PlaneGeometry(0.44, 1.72, 1, 1);
      bladeGeo.translate(0, -0.92, 0);
      for (let i = 0; i < 3; i += 1) {
        const blade = new THREE.Mesh(bladeGeo, sunRayMat);
        blade.rotation.y = (i * Math.PI) / 3;
        sunRayGroup.add(blade);
      }
      scene.add(sunRayGroup);
    }



    // Optional light atmospheric motes (skipped on low-tier mobile & software GL)
    let motesMesh: THREE.InstancedMesh | null = null;
    const moteCount = 30;
    const moteSeeds: { x: number; y: number; z: number; speed: number; offset: number }[] = [];
    if (profile.enableDriftParticles) {
      const moteGeo = new THREE.SphereGeometry(0.014, 6, 6);
      const moteMat = new THREE.MeshBasicMaterial({
        color: 0x9cecff,
        transparent: true,
        opacity: 0.48,
      });
      motesMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
      motesMesh.frustumCulled = false;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < moteCount; i += 1) {
        const seed = {
          x: (Math.random() - 0.5) * 4.4,
          y: -0.7 + Math.random() * 2.7,
          z: (Math.random() - 0.5) * 3.8,
          speed: 0.35 + Math.random() * 0.55,
          offset: Math.random() * Math.PI * 2,
        };
        moteSeeds.push(seed);
        dummy.position.set(seed.x, seed.y, seed.z);
        dummy.updateMatrix();
        motesMesh.setMatrixAt(i, dummy.matrix);
      }
      motesMesh.instanceMatrix.needsUpdate = true;
      scene.add(motesMesh);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Track interaction, hover raycast, and simulation kinematics separately from camera drag
    let userDragging = false;
    let userHasInteracted = false;
    let sunHovered = false;
    let sunTapped = false;
    let sunHighlightLevel = 0;
    let sunPhase = 0.65;
    let currentAzimuth = 0.55;
    let currentElevation = 0.68;
    let elapsed = 0;
    let lastTimestamp = performance.now();
    let lastTelemetryEmit = 0;
    let lastTelemetryKey = '';
    let frameHandle = 0;
    let disposed = false;
    let isVisible = document.visibilityState === 'visible';
    let isInViewport = true;

    const handleControlStart = () => {
      userDragging = true;
      userHasInteracted = true;
      callbacksRef.current.onInteractionStart?.();
    };
    const handleControlEnd = () => {
      userDragging = false;
      callbacksRef.current.onInteractionEnd?.();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('end', handleControlEnd);

    // Lightweight throttled raycasting strictly against sunHitProxy
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const sunInteractables = [sunHitProxy];
    let lastRaycastTime = 0;
    let pointerDownPos: { x: number; y: number } | null = null;

    const testSunHit = (clientX: number, clientY: number): boolean => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      return raycaster.intersectObjects(sunInteractables, false).length > 0;
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const now = performance.now();
      if (now - lastRaycastTime < 45) return;
      lastRaycastTime = now;
      const hit = testSunHit(event.clientX, event.clientY);
      if (hit !== sunHovered) {
        sunHovered = hit;
        renderer.domElement.style.cursor = hit ? 'pointer' : userDragging ? 'grabbing' : 'grab';
      }
    };

    const handlePointerLeave = () => {
      sunHovered = false;
      renderer.domElement.style.cursor = userDragging ? 'grabbing' : 'grab';
    };

    const handlePointerDown = (event: PointerEvent) => {
      pointerDownPos = { x: event.clientX, y: event.clientY };
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!pointerDownPos) return;
      const moveDist = Math.hypot(event.clientX - pointerDownPos.x, event.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (moveDist < 8) {
        const hit = testSunHit(event.clientX, event.clientY);
        sunTapped = hit ? !sunTapped : false;
        lastTelemetryKey = '';
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown, { passive: true });
    renderer.domElement.addEventListener('pointerup', handlePointerUp, { passive: true });

    // Pre-allocate scratch vectors outside tick() for zero-GC transforms
    const moteDummy = new THREE.Object3D();
    const pulseDummy = new THREE.Object3D();
    const _worldAnchor = new THREE.Vector3();
    const _worldClevis = new THREE.Vector3();
    const _localClevis = new THREE.Vector3();
    const _panelPivotPos = new THREE.Vector3(0, TRACKER_PIVOT_WORLD_Y, 0);
    const _rayDir = new THREE.Vector3();
    const _upAxis = new THREE.Vector3(0, -1, 0);
    const _projectedSun = new THREE.Vector3();
    const _pulsePos = new THREE.Vector3();

    const updateLinkageZeroGC = () => {
      azimuthPivot.updateMatrixWorld(true);
      actuatorAnchor.getWorldPosition(_worldAnchor);
      panelClevis.getWorldPosition(_worldClevis);
      _localClevis.copy(_worldClevis);
      azimuthPivot.worldToLocal(_localClevis);

      actuatorBarrelGroup.position.copy(actuatorAnchor.position);
      actuatorBarrelGroup.lookAt(_worldClevis);

      actuatorPiston.position.copy(_localClevis);
      actuatorPiston.lookAt(_worldAnchor);
    };

    const updateSunlightRaysZeroGC = (visualSun: { x: number; y: number; z: number }) => {
      if (!sunRayGroup) return;
      sunRayGroup.position.set(visualSun.x, visualSun.y, visualSun.z);
      _rayDir.subVectors(_panelPivotPos, sunRayGroup.position).normalize();
      sunRayGroup.quaternion.setFromUnitVectors(_upAxis, _rayDir);
    };

    const emitTelemetryIfNeeded = (
      now: number,
      sunWorldPos: { x: number; y: number; z: number },
      highlighted: boolean,
    ) => {
      if (!callbacksRef.current.onTelemetryChange) return;
      if (now - lastTelemetryEmit < 160 && lastTelemetryKey !== '') return;

      const metrics = computeAlignmentTelemetry(
        sunWorldPos,
        currentAzimuth,
        currentElevation,
        TRACKER_PIVOT_WORLD_Y,
      );

      let sunLabelPos: { xPct: number; yPct: number } | null = null;
      if (highlighted) {
        _projectedSun.copy(sunGroup.position).project(camera);
        const xPct = Math.max(18, Math.min(82, ((_projectedSun.x + 1) * 0.5) * 100));
        const yPct = Math.max(18, Math.min(68, ((1 - _projectedSun.y) * 0.5) * 100));
        sunLabelPos = { xPct: Math.round(xPct), yPct: Math.round(yPct) };
      }

      const nextKey = `${metrics.azimuthDeg}|${metrics.panelElevationDeg}|${metrics.sunAzimuthDeg}|${metrics.sunAltitudeDeg}|${metrics.status}|${highlighted ? 1 : 0}|${sunLabelPos?.xPct ?? ''},${sunLabelPos?.yPct ?? ''}`;
      if (nextKey === lastTelemetryKey) return;

      lastTelemetryEmit = now;
      lastTelemetryKey = nextKey;
      callbacksRef.current.onTelemetryChange({
        azimuthDeg: metrics.azimuthDeg,
        panelElevationDeg: metrics.panelElevationDeg,
        sunAzimuthDeg: metrics.sunAzimuthDeg,
        sunAltitudeDeg: metrics.sunAltitudeDeg,
        alignmentErrorDeg: metrics.alignmentErrorDeg,
        status: metrics.status,
        sunHighlighted: highlighted,
        sunLabelPos,
      });
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameHandle = window.setTimeout(cb, 150);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameHandle = window.setTimeout(poll, 10);
        } else {
          if (sync) gl.deleteSync(sync);
          frameHandle = window.setTimeout(cb, 150);
        }
      };
      frameHandle = window.setTimeout(poll, 10);
    };

    const tick = (now = performance.now()) => {
      if (disposed || !isVisible || !isInViewport) return;

      const dt = Math.min(0.06, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      elapsed += dt;
      sunPhase += dt * 0.36;

      // Single unified source of truth for Sun position, light, rays & target angles
      const frame = computeSunFrame(sunPhase, TRACKER_PIVOT_WORLD_Y, VISUAL_SUN_ORBIT_DIST);
      sunGroup.position.set(frame.visualSunPos.x, frame.visualSunPos.y, frame.visualSunPos.z);
      sunKeyLight.position.set(frame.sunDirection.x * 8.5, TRACKER_PIVOT_WORLD_Y + frame.sunDirection.y * 8.5, frame.sunDirection.z * 8.5);
      updateSunlightRaysZeroGC(frame.visualSunPos);

      currentAzimuth = THREE.MathUtils.damp(currentAzimuth, frame.azimuthRad, 3.4, dt);
      currentElevation = THREE.MathUtils.damp(currentElevation, frame.elevationRad, 3.4, dt);
      azimuthPivot.rotation.y = currentAzimuth;
      elevationPivot.rotation.x = currentElevation;
      updateLinkageZeroGC();

      // Sun plasma & corona animation + hover/tap emphasis
      const highlighted = sunHovered || sunTapped;
      sunHighlightLevel = THREE.MathUtils.damp(sunHighlightLevel, highlighted ? 1 : 0, 6.0, dt);
      sunPlasmaMaterial.uniforms.uTime.value = elapsed;
      sunPlasmaMaterial.uniforms.uHighlight.value = sunHighlightLevel;

      const innerScale = 0.76 + sunHighlightLevel * 0.16 + Math.sin(elapsed * 2.1) * 0.025;
      const outerScale = 1.48 + sunHighlightLevel * 0.28 + Math.cos(elapsed * 1.6) * 0.04;
      sunInnerCorona.scale.set(innerScale, innerScale, 1);
      sunOuterCorona.scale.set(outerScale, outerScale, 1);
      (sunInnerCorona.material as THREE.SpriteMaterial).opacity = 0.82 + sunHighlightLevel * 0.14;
      (sunOuterCorona.material as THREE.SpriteMaterial).opacity = 0.44 + sunHighlightLevel * 0.16;

      if (prominenceGroup.children.length > 0) {
        prominenceGroup.rotation.z = elapsed * 0.28;
        prominenceGroup.rotation.y = elapsed * 0.18;
      }
      if (sunRayMat) {
        sunRayMat.uniforms.uOpacity.value = 0.085 + sunHighlightLevel * 0.05;
      }

      // Subtle symbolic energy flow along internal conduit when panel aligns closely
      if (energyPulses) {
        const telemetryNow = computeAlignmentTelemetry(
          frame.sunWorldPos,
          currentAzimuth,
          currentElevation,
          TRACKER_PIVOT_WORLD_Y,
        );
        const alignedScale = telemetryNow.alignmentErrorDeg <= 10 ? 1 : 0.4;
        for (let i = 0; i < energyPulseCount; i += 1) {
          const t = (elapsed * 0.34 + i / energyPulseCount) % 1;
          energyCurve.getPointAt(t, _pulsePos);
          pulseDummy.position.copy(_pulsePos);
          const fade = Math.sin(t * Math.PI) * alignedScale;
          pulseDummy.scale.setScalar(Math.max(0.01, fade));
          pulseDummy.updateMatrix();
          energyPulses.setMatrixAt(i, pulseDummy.matrix);
        }
        energyPulses.instanceMatrix.needsUpdate = true;
      }

      // Subtle atmospheric camera drift until user inspects via OrbitControls
      if (!userDragging && !userHasInteracted) {
        camera.position.x = baseCameraPos.x + Math.sin(elapsed * 0.4) * 0.22;
        camera.position.y = baseCameraPos.y + Math.cos(elapsed * 0.3) * 0.09;
        camera.position.z = baseCameraPos.z + Math.cos(elapsed * 0.4) * 0.14;
      }

      if (motesMesh) {
        for (let i = 0; i < moteCount; i += 1) {
          const s = moteSeeds[i];
          moteDummy.position.set(
            s.x + Math.sin(elapsed * s.speed + s.offset) * 0.08,
            s.y + Math.cos(elapsed * s.speed * 0.8 + s.offset) * 0.09,
            s.z,
          );
          moteDummy.updateMatrix();
          motesMesh.setMatrixAt(i, moteDummy.matrix);
        }
        motesMesh.instanceMatrix.needsUpdate = true;
      }

      controls.update();
      renderer.render(scene, camera);
      emitTelemetryIfNeeded(now, frame.sunWorldPos, highlighted);

      if (profile.paceWithAfterDraw) {
        afterDraw(() => {
          if (!disposed) tick(performance.now());
        });
      } else {
        frameHandle = window.requestAnimationFrame(tick);
      }
    };

    const startLoop = (skipImmediateRender = false) => {
      if (disposed || frameHandle || !isVisible || !isInViewport) return;
      lastTimestamp = performance.now();
      if (profile.paceWithAfterDraw) {
        if (!skipImmediateRender) {
          renderer.render(scene, camera);
        }
        afterDraw(() => {
          frameHandle = 0;
          if (!disposed && isVisible && isInViewport) {
            tick(performance.now());
          }
        });
      } else {
        frameHandle = window.requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (frameHandle) {
        window.cancelAnimationFrame(frameHandle);
        window.clearTimeout(frameHandle);
        frameHandle = 0;
      }
    };

    // Initial synchronized frame render + readiness + telemetry
    const initFrame = computeSunFrame(sunPhase, TRACKER_PIVOT_WORLD_Y, VISUAL_SUN_ORBIT_DIST);
    sunGroup.position.set(initFrame.visualSunPos.x, initFrame.visualSunPos.y, initFrame.visualSunPos.z);
    sunKeyLight.position.set(
      initFrame.sunDirection.x * 8.5,
      TRACKER_PIVOT_WORLD_Y + initFrame.sunDirection.y * 8.5,
      initFrame.sunDirection.z * 8.5,
    );
    updateSunlightRaysZeroGC(initFrame.visualSunPos);
    currentAzimuth = initFrame.azimuthRad;
    currentElevation = initFrame.elevationRad;
    azimuthPivot.rotation.y = currentAzimuth;
    elevationPivot.rotation.x = currentElevation;
    updateLinkageZeroGC();
    renderer.render(scene, camera);
    emitTelemetryIfNeeded(performance.now(), initFrame.sunWorldPos, false);
    callbacksRef.current.onReady?.();

    startLoop(true);

    // Pause cleanly when tab hidden or container leaves viewport
    const handleVisibility = () => {
      isVisible = document.visibilityState === 'visible';
      if (isVisible) startLoop();
      else stopLoop();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          isInViewport = entries.some((entry) => entry.isIntersecting);
          if (isInViewport) startLoop();
          else stopLoop();
        },
        { threshold: 0.05 },
      );
      observer.observe(container);
    }

    const handleResize = () => {
      if (disposed) return;
      profile = computeCurrentProfile();
      const nextW = Math.max(240, container.clientWidth || 520);
      const nextH = Math.max(240, container.clientHeight || 460);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(profile.pixelRatio);
      renderer.setSize(nextW, nextH, false);
      if (isVisible && isInViewport) renderer.render(scene, camera);
    };

    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(container);
    window.addEventListener('resize', handleResize, { passive: true });

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      stopLoop();
      callbacksRef.current.onUnavailable?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      observer?.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('end', handleControlEnd);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((mat) => mat.dispose());
          } else {
            obj.material.dispose();
          }
        } else if (obj instanceof THREE.Sprite) {
          obj.material.dispose();
        }
      });

      cellTexture.dispose();
      cellReliefTexture.dispose();
      brushedMetalTex.dispose();
      contactTexture.dispose();
      sunInnerGlowTex.dispose();
      sunOuterGlowTex.dispose();
      envRenderTarget?.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="solar-tracker-3d-mount" data-testid="solar-tracker-3d" />;
}
