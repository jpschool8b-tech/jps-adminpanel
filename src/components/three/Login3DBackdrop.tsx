import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  applyStudioEnvironment,
  createCrestEmblemTexture,
  detectSoftwareWebGL,
  disposeSceneResources,
  scheduleAfterDraw,
} from './threeRuntime';

import { useTheme } from '../../context/ThemeContext';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export function Login3DBackdrop() {
  const mountRef = useRef<HTMLDivElement>(null);
  const { themeMeta } = useTheme();
  const sceneRefs = useRef<{
    scene: THREE.Scene;
    enamelMat: THREE.MeshPhysicalMaterial;
    rimLight: THREE.DirectionalLight;
    midRingMat: THREE.MeshStandardMaterial;
  } | null>(null);

  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.scene.background = new THREE.Color(themeMeta.backdropHex);
    refs.scene.fog = new THREE.FogExp2(themeMeta.backdropHex, 0.048);
    refs.enamelMat.color.setHex(themeMeta.enamelHex);
    const accentHex = Number.parseInt(themeMeta.previewAccent.replace('#', ''), 16);
    if (!Number.isNaN(accentHex)) {
      refs.rimLight.color.setHex(accentHex);
      refs.midRingMat.color.setHex(accentHex);
    }
  }, [themeMeta]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(themeMeta.backdropHex);
    scene.fog = new THREE.FogExp2(themeMeta.backdropHex, 0.048);

    const envTex = applyStudioEnvironment(renderer, scene);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 60);
    camera.position.set(0, 0.4, 8.2);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x06101c, 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe9c2, 2.0);
    keyLight.position.set(5, 7, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.15);
    rimLight.position.set(-6, -2, -4);
    scene.add(rimLight);

    const crestTex = createCrestEmblemTexture(renderer);
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2b95b,
      metalness: 0.92,
      roughness: 0.2,
      anisotropy: 0.7,
    });
    const enamelMat = new THREE.MeshPhysicalMaterial({
      color: themeMeta.enamelHex,
      roughness: 0.25,
      metalness: 0.3,
      clearcoat: 0.9,
    });

    // Composite floating JPS Gyroscope Assembly offset elegantly behind/beside login card
    const assembly = new THREE.Group();
    assembly.position.set(0, 0.1, -0.8);
    scene.add(assembly);

    const medallion = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.15, 0.14, 48),
      enamelMat,
    );
    medallion.rotation.x = Math.PI / 2;
    assembly.add(medallion);

    const emblemFront = new THREE.Mesh(
      new THREE.CircleGeometry(1.08, 48),
      new THREE.MeshStandardMaterial({
        map: crestTex,
        roughness: 0.35,
        metalness: 0.25,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    emblemFront.position.z = 0.08;
    assembly.add(emblemFront);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.042, 16, 72), goldMat);
    outerRing.rotation.x = Math.PI / 3.4;
    assembly.add(outerRing);

    const midRingMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      metalness: 0.85,
      roughness: 0.22,
    });
    const midRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.032, 14, 64),
      midRingMat,
    );
    midRing.rotation.y = Math.PI / 4;
    assembly.add(midRing);

    sceneRefs.current = { scene, enamelMat, rimLight, midRingMat };

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.055, 16, 60), goldMat);
    assembly.add(innerRing);

    // Instanced orbiting academic polyhedra constellation
    const nodeCount = 44;
    const nodeGeo = new THREE.IcosahedronGeometry(0.11, 0);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.78,
      roughness: 0.2,
    });
    const nodesInst = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    nodesInst.frustumCulled = false;

    const seeds = Array.from({ length: nodeCount }, (_, i) => ({
      rx: 2.8 + (i % 8) * 0.55,
      rz: 1.8 + (i % 6) * 0.45,
      y: ((i % 9) - 4) * 0.72,
      phase: (i / nodeCount) * Math.PI * 2,
      speed: 0.12 + (i % 5) * 0.035,
      scale: 0.5 + (i % 4) * 0.28,
    }));

    for (let i = 0; i < nodeCount; i++) {
      _color.setHex(i % 3 === 0 ? 0xfbbf24 : i % 3 === 1 ? 0x38bdf8 : 0x93c5fd);
      nodesInst.setColorAt(i, _color);
    }
    if (nodesInst.instanceColor) nodesInst.instanceColor.needsUpdate = true;
    scene.add(nodesInst);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let pointerX = 0;
    let pointerY = 0;
    const handlePointerMove = (e: PointerEvent) => {
      pointerX = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      pointerY = -(e.clientY / Math.max(window.innerHeight, 1)) * 2 + 1;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 320);
      const h = Math.max(entry.contentRect.height, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    const timers = new Set<number>();
    const clock = new THREE.Clock();
    let elapsed = 0;

    const registerTimer = (id: number) => {
      timers.add(id);
      frameId = id;
    };

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.08);
      if (!prefersReducedMotion) {
        elapsed += delta;
      }

      assembly.position.y = 0.1 + Math.sin(elapsed * 0.9) * 0.16;
      assembly.rotation.y = Math.sin(elapsed * 0.35) * 0.35;
      outerRing.rotation.z = elapsed * 0.28;
      midRing.rotation.x = -elapsed * 0.36;

      for (let i = 0; i < nodeCount; i++) {
        const s = seeds[i];
        const a = s.phase + elapsed * s.speed;
        _dummy.position.set(
          Math.cos(a) * s.rx,
          s.y + Math.sin(elapsed * 0.9 + i) * 0.22,
          Math.sin(a) * s.rz - 1.2,
        );
        _dummy.rotation.set(elapsed * 0.5 + i, elapsed * 0.7, 0);
        _dummy.scale.setScalar(s.scale);
        _dummy.updateMatrix();
        nodesInst.setMatrixAt(i, _dummy.matrix);
      }
      nodesInst.instanceMatrix.needsUpdate = true;

      camera.position.x = THREE.MathUtils.damp(camera.position.x, pointerX * 0.55, 3, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, 0.4 + pointerY * 0.35, 3, delta);
      camera.lookAt(0, 0.1, -0.8);

      renderer.render(scene, camera);

      if (prefersReducedMotion) return;

      if (isSoftwareGl) {
        scheduleAfterDraw(renderer, tick, registerTimer);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      sceneRefs.current = null;
      window.cancelAnimationFrame(frameId);
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      window.removeEventListener('pointermove', handlePointerMove);
      resizeObserver.disconnect();
      envTex.dispose();
      disposeSceneResources(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="pointer-events-none absolute inset-0 h-full w-full" />;
}
