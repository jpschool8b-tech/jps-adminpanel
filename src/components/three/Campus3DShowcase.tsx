import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Film, Pause, Play, RotateCcw } from 'lucide-react';
import {
  applyStudioEnvironment,
  createBlueWindowGridTexture,
  createContactShadowTexture,
  createCourtyardPavingTexture,
  createGlassBlockTexture,
  createGrassTerrainTexture,
  createImageCrestTexture,
  createSchoolSignTexture,
  createSkyGradientTexture,
  detectSoftwareWebGL,
  disposeSceneResources,
  scheduleAfterDraw,
} from './threeRuntime';

type CameraModeKey = 'tour' | 'facade' | 'leftWing' | 'portico' | 'crest' | 'aerial';

interface CameraPreset {
  position: [number, number, number];
  target: [number, number, number];
  label: string;
}

const CAMERA_PRESETS: Record<Exclude<CameraModeKey, 'tour'>, CameraPreset> = {
  facade: {
    position: [-2.6, 3.05, 15.0],
    target: [-2.4, 2.25, 0.5],
    label: 'Full Campus',
  },
  leftWing: {
    position: [-10.8, 2.5, 11.2],
    target: [-11.2, 1.9, 1.3],
    label: 'Left Building',
  },
  portico: {
    position: [-1.4, 3.2, 6.9],
    target: [0, 3.35, 1.7],
    label: 'Portico & Sign',
  },
  crest: {
    position: [0.7, 5.15, 4.4],
    target: [0, 5.05, 1.45],
    label: 'School Crest',
  },
  aerial: {
    position: [7.8, 6.4, 13.5],
    target: [-3.0, 2.0, 0.4],
    label: 'Aerial View',
  },
};

// Smooth closed-loop 3D animated video keyframes framing both left academic block and main school building
const VIDEO_TOUR_DURATION = 22; // seconds per loop
const TOUR_KEYFRAMES: Array<{
  t: number;
  pos: [number, number, number];
  look: [number, number, number];
}> = [
  { t: 0.0, pos: [-11.2, 2.55, 11.6], look: [-10.6, 1.85, 1.4] },
  { t: 0.25, pos: [-3.2, 3.0, 14.6], look: [-2.2, 2.3, 0.6] },
  { t: 0.5, pos: [1.1, 4.1, 6.6], look: [0, 3.95, 1.6] },
  { t: 0.75, pos: [7.6, 5.0, 12.2], look: [-2.6, 2.1, 0.4] },
  { t: 1.0, pos: [-11.2, 2.55, 11.6], look: [-10.6, 1.85, 1.4] },
];

const _vecTargetPos = new THREE.Vector3();
const _vecLookTarget = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

interface Campus3DShowcaseProps {
  studentCount?: number | null;
  busCount?: number | null;
  activeTrips?: number | null;
  onSelectEntity?: (entity: 'campus' | 'portico' | 'crest' | 'leftWing') => void;
}

export function Campus3DShowcase({
  studentCount,
  onSelectEntity,
}: Campus3DShowcaseProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const [cameraMode, setCameraMode] = useState<CameraModeKey>('tour');
  const [paused, setPaused] = useState(false);
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);

  const cameraModeRef = useRef<CameraModeKey>('tour');
  const presetTargetRef = useRef<CameraPreset | null>(null);
  const pausedRef = useRef(false);
  const onSelectRef = useRef(onSelectEntity);
  onSelectRef.current = onSelectEntity;

  const selectMode = (mode: CameraModeKey) => {
    setCameraMode(mode);
    cameraModeRef.current = mode;
    if (mode === 'tour') {
      presetTargetRef.current = null;
      setPaused(false);
    } else {
      presetTargetRef.current = CAMERA_PRESETS[mode];
    }
  };

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      cameraModeRef.current = 'facade';
      setCameraMode('facade');
    }

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnsupported(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 280);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyTex = createSkyGradientTexture();
    scene.background = skyTex;
    scene.fog = new THREE.FogExp2(0xc7dff5, 0.017);

    const envTex = applyStudioEnvironment(renderer, scene);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 140);
    camera.position.set(...CAMERA_PRESETS.facade.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.facade.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 20.5;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.update();

    const handleControlStart = () => {
      presetTargetRef.current = null;
      if (cameraModeRef.current === 'tour') {
        cameraModeRef.current = 'facade';
        setCameraMode('facade');
      }
    };
    controls.addEventListener('start', handleControlStart);

    // Sunlit architectural lighting matching the campus exterior photo
    const hemi = new THREE.HemisphereLight(0xe6f2ff, 0x3b5c49, 0.92);
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xfff6e5, 2.35);
    sunLight.position.set(8.5, 14, 11.5);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 42;
    sunLight.shadow.camera.left = -18;
    sunLight.shadow.camera.right = 12;
    sunLight.shadow.camera.top = 10;
    sunLight.shadow.camera.bottom = -10;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
    fillLight.position.set(-12, 6, 5);
    scene.add(fillLight);

    // Procedural textures
    const contactTex = createContactShadowTexture();
    const pavingTex = createCourtyardPavingTexture(renderer);
    const grassTex = createGrassTerrainTexture(renderer);
    const schoolSignTex = createSchoolSignTexture(renderer);
    const blueWindowTex = createBlueWindowGridTexture(renderer);
    const glassBlockTex = createGlassBlockTexture(renderer);
    const crestLogoTex = createImageCrestTexture(renderer, '/assets/aistudio/images_af78b30d.jpg');

    // Calibrated architectural materials
    const whitePlasterMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fb,
      roughness: 0.74,
      metalness: 0.03,
    });
    const trimStoneMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.68,
      metalness: 0.05,
    });
    const verandaShadeMat = new THREE.MeshStandardMaterial({
      color: 0x223b46,
      roughness: 0.88,
      metalness: 0.04,
    });
    const darkRedRoofMat = new THREE.MeshStandardMaterial({
      color: 0x450b0d,
      roughness: 0.56,
      metalness: 0.08,
    });
    const doorFrameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.55,
      metalness: 0.15,
    });
    const windowGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 0.28,
      roughness: 0.3,
    });
    const darkCrimsonDoorMat = new THREE.MeshStandardMaterial({
      color: 0x3b0709,
      roughness: 0.48,
      metalness: 0.12,
    });
    const brushedGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0b354,
      metalness: 0.92,
      roughness: 0.2,
      anisotropy: 0.75,
    });
    const navyAccentMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f2942,
      roughness: 0.28,
      metalness: 0.35,
      clearcoat: 0.75,
    });
    const courtyardPavingMat = new THREE.MeshStandardMaterial({
      map: pavingTex,
      roughness: 0.82,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const asphaltMat = new THREE.MeshStandardMaterial({
      color: 0x3f4956,
      roughness: 0.92,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const lawnMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.94,
      metalness: 0.01,
    });
    const ironPostMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.52,
      metalness: 0.65,
    });
    const soilMat = new THREE.MeshStandardMaterial({
      color: 0x3f2e21,
      roughness: 0.95,
    });

    // 1. Real Outdoor School Surroundings (Full-horizon ground, paved driveway, boundary wall, planters, lamp posts)
    const groundGroup = new THREE.Group();
    scene.add(groundGroup);

    const terrainGround = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), lawnMat);
    terrainGround.rotation.x = -Math.PI / 2;
    terrainGround.position.y = 0;
    terrainGround.receiveShadow = true;
    groundGroup.add(terrainGround);

    const courtyardPlaza = new THREE.Mesh(
      new THREE.BoxGeometry(13.8, 0.05, 5.2),
      courtyardPavingMat,
    );
    courtyardPlaza.position.set(0, 0.025, 2.0);
    courtyardPlaza.receiveShadow = true;
    groundGroup.add(courtyardPlaza);

    const approachWalk = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.055, 2.4),
      trimStoneMat,
    );
    approachWalk.position.set(0, 0.028, 3.8);
    approachWalk.receiveShadow = true;
    groundGroup.add(approachWalk);

    // Paved school driveway running across the front courtyard
    const frontDriveway = new THREE.Mesh(
      new THREE.BoxGeometry(44, 0.04, 3.4),
      asphaltMat,
    );
    frontDriveway.position.set(0, 0.02, 6.7);
    frontDriveway.receiveShadow = true;
    groundGroup.add(frontDriveway);

    // Stone curbs bordering driveway
    for (const cz of [4.95, 8.45]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(44, 0.08, 0.16), trimStoneMat);
      curb.position.set(0, 0.04, cz);
      curb.receiveShadow = true;
      groundGroup.add(curb);
    }

    // Main front boundary wall & brick-capped gate pillars extending cleanly across both campus buildings
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(19, 0.95, 0.24), whitePlasterMat);
    leftWall.position.set(-13.0, 0.475, 10.2);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    const leftWallCap = new THREE.Mesh(new THREE.BoxGeometry(19.1, 0.1, 0.3), darkRedRoofMat);
    leftWallCap.position.set(-13.0, 0.98, 10.2);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(14, 0.95, 0.24), whitePlasterMat);
    rightWall.position.set(10.5, 0.475, 10.2);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    const rightWallCap = new THREE.Mesh(new THREE.BoxGeometry(14.1, 0.1, 0.3), darkRedRoofMat);
    rightWallCap.position.set(10.5, 0.98, 10.2);
    groundGroup.add(leftWall, leftWallCap, rightWall, rightWallCap);

    for (const side of [-1, 1] as const) {
      const gatePillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.55, 0.55), whitePlasterMat);
      gatePillar.position.set(side * 3.25, 0.775, 10.2);
      gatePillar.castShadow = true;
      const pillarCap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.66), darkRedRoofMat);
      pillarCap.position.set(side * 3.25, 1.6, 10.2);

      groundGroup.add(gatePillar, pillarCap);
    }

    // Courtyard garden planter beds & classic lamp posts flanking the steps
    for (const side of [-1, 1] as const) {
      const planterBox = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.26, 0.85), trimStoneMat);
      planterBox.position.set(side * 4.4, 0.13, 4.15);
      planterBox.castShadow = true;
      planterBox.receiveShadow = true;
      const soil = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.06, 0.68), soilMat);
      soil.position.set(side * 4.4, 0.25, 4.15);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 2.2, 10), ironPostMat);
      post.position.set(side * 2.55, 1.1, 4.8);
      post.castShadow = true;
      const lantern = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 12, 12),
        windowGlowMat,
      );
      lantern.position.set(side * 2.55, 2.24, 4.8);

      groundGroup.add(planterBox, soil, post, lantern);
    }

    // 2. Jaycees Public School Main Architectural Building Group
    const schoolGroup = new THREE.Group();
    schoolGroup.userData = { entity: 'campus', label: 'Jaycees Public School Building' };
    scene.add(schoolGroup);

    const buildingShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(14.5, 6.2),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.48,
      }),
    );
    buildingShadow.rotation.x = -Math.PI / 2;
    buildingShadow.position.set(0, 0.06, 0.2);
    schoolGroup.add(buildingShadow);

    // Main 2-story core & shaded veranda corridor wall
    const buildingBackWall = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 3.1, 1.9),
      whitePlasterMat,
    );
    buildingBackWall.position.set(0, 1.55, -0.85);
    buildingBackWall.castShadow = true;
    buildingBackWall.receiveShadow = true;
    schoolGroup.add(buildingBackWall);

    const verandaBackdrop = new THREE.Mesh(
      new THREE.BoxGeometry(11.35, 2.86, 0.25),
      verandaShadeMat,
    );
    verandaBackdrop.position.set(0, 1.52, 0.14);
    verandaBackdrop.receiveShadow = true;
    schoolGroup.add(verandaBackdrop);

    // Classroom windows & doors inside the shaded veranda
    const windowPositionsX = [-4.9, -3.7, -2.6, 2.6, 3.7, 4.9, -0.85, 0.85];
    const windowGeo = new THREE.BoxGeometry(0.62, 0.72, 0.06);
    const frameGeo = new THREE.BoxGeometry(0.7, 0.8, 0.04);
    for (const wx of windowPositionsX) {
      for (const wy of [0.88, 2.25]) {
        const frame = new THREE.Mesh(frameGeo, doorFrameMat);
        frame.position.set(wx, wy, 0.27);
        const pane = new THREE.Mesh(windowGeo, windowGlowMat);
        pane.position.set(wx, wy, 0.285);
        schoolGroup.add(frame, pane);
      }
    }

    // Main Entrance Dark Crimson Welcome Canopy & Doorway
    const mainDoor = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 0.08), darkCrimsonDoorMat);
    mainDoor.position.set(0, 0.98, 0.28);
    schoolGroup.add(mainDoor);

    // Veranda Floor Slabs (Ground plinth, 2nd floor slab, top cornice slab)
    const groundFloorSlab = new THREE.Mesh(
      new THREE.BoxGeometry(11.8, 0.18, 1.45),
      trimStoneMat,
    );
    groundFloorSlab.position.set(0, 0.09, 0.45);
    groundFloorSlab.castShadow = true;
    groundFloorSlab.receiveShadow = true;
    schoolGroup.add(groundFloorSlab);

    const upperFloorSlab = new THREE.Mesh(
      new THREE.BoxGeometry(11.8, 0.18, 1.35),
      whitePlasterMat,
    );
    upperFloorSlab.position.set(0, 1.58, 0.45);
    upperFloorSlab.castShadow = true;
    upperFloorSlab.receiveShadow = true;
    schoolGroup.add(upperFloorSlab);

    const topCorniceSlab = new THREE.Mesh(
      new THREE.BoxGeometry(11.9, 0.22, 1.45),
      whitePlasterMat,
    );
    topCorniceSlab.position.set(0, 3.04, 0.42);
    topCorniceSlab.castShadow = true;
    schoolGroup.add(topCorniceSlab);

    // Deep Dark-Red Sloped Roof Strips on Left & Right Wings
    const roofShape = new THREE.Shape();
    roofShape.moveTo(0, 0);
    roofShape.lineTo(1.85, 0);
    roofShape.lineTo(1.5, 0.34);
    roofShape.lineTo(0.25, 0.34);
    roofShape.closePath();

    const leftWingRoofGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: 3.75,
      bevelEnabled: false,
    });
    leftWingRoofGeo.rotateY(Math.PI / 2);
    const leftWingRoof = new THREE.Mesh(leftWingRoofGeo, darkRedRoofMat);
    leftWingRoof.position.set(-5.95, 3.15, 0.92);
    leftWingRoof.castShadow = true;
    schoolGroup.add(leftWingRoof);

    const rightWingRoof = new THREE.Mesh(leftWingRoofGeo, darkRedRoofMat);
    rightWingRoof.position.set(2.2, 3.15, 0.92);
    rightWingRoof.castShadow = true;
    schoolGroup.add(rightWingRoof);

    // Wing Front Piers & Balcony Railings (both 1st and 2nd stories)
    const wingPierPositions = [-5.65, -4.3, -3.05, 3.05, 4.3, 5.65];
    const wingPierGeo = new THREE.BoxGeometry(0.22, 2.95, 0.22);
    for (const px of wingPierPositions) {
      const pier = new THREE.Mesh(wingPierGeo, whitePlasterMat);
      pier.position.set(px, 1.56, 1.02);
      pier.castShadow = true;
      pier.receiveShadow = true;
      schoolGroup.add(pier);
    }

    // Horizontal handrail beams for left and right wings (Ground & 2nd floor)
    const wingRailGeo = new THREE.BoxGeometry(3.45, 0.08, 0.12);
    for (const sideX of [-4.05, 4.05]) {
      for (const ry of [0.64, 2.12]) {
        const rail = new THREE.Mesh(wingRailGeo, whitePlasterMat);
        rail.position.set(sideX, ry, 1.03);
        rail.castShadow = true;
        schoolGroup.add(rail);
      }
    }

    // Instanced Vertical White Balusters for Wing Balconies (fast single draw call)
    const balusterPositions: Array<[number, number, number]> = [];
    for (const startX of [-5.5, -4.16, 3.2, 4.45]) {
      for (let k = 0; k < 7; k++) {
        const bx = startX + k * 0.175;
        balusterPositions.push([bx, 0.4, 1.03]);
        balusterPositions.push([bx, 1.88, 1.03]);
      }
    }
    const balusterGeo = new THREE.BoxGeometry(0.055, 0.42, 0.055);
    const balusterInst = new THREE.InstancedMesh(
      balusterGeo,
      whitePlasterMat,
      balusterPositions.length,
    );
    balusterInst.castShadow = true;
    balusterPositions.forEach(([bx, by, bz], idx) => {
      _dummy.position.set(bx, by, bz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      balusterInst.setMatrixAt(idx, _dummy.matrix);
    });
    balusterInst.instanceMatrix.needsUpdate = true;
    schoolGroup.add(balusterInst);

    // 3. Grand Central Portico & Triangular Pediment with "JAYCEES PUBLIC SCHOOL"
    const porticoGroup = new THREE.Group();
    porticoGroup.userData = { entity: 'portico', label: 'Jaycees Public School Portico' };
    schoolGroup.add(porticoGroup);

    // Portico Entablature / Architrave Beam
    const porticoBeam = new THREE.Mesh(
      new THREE.BoxGeometry(4.7, 0.44, 1.45),
      whitePlasterMat,
    );
    porticoBeam.position.set(0, 3.16, 1.56);
    porticoBeam.castShadow = true;
    porticoBeam.receiveShadow = true;
    porticoGroup.add(porticoBeam);

    // Deep Dark Navy "JAYCEES PUBLIC SCHOOL" Signboard on Portico Architrave (matte finish prevents glare washout)
    const signPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(4.45, 0.4),
      new THREE.MeshStandardMaterial({
        map: schoolSignTex,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.12,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    signPanel.position.set(0, 3.16, 2.295);
    porticoGroup.add(signPanel);

    // Triangular Pediment crowning the Portico (ExtrudeGeometry)
    const pedimentShape = new THREE.Shape();
    pedimentShape.moveTo(-2.42, 0);
    pedimentShape.lineTo(2.42, 0);
    pedimentShape.lineTo(0, 0.92);
    pedimentShape.closePath();

    const pedimentGeo = new THREE.ExtrudeGeometry(pedimentShape, {
      depth: 1.55,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    const pedimentMesh = new THREE.Mesh(pedimentGeo, whitePlasterMat);
    pedimentMesh.position.set(0, 3.36, 0.78);
    pedimentMesh.castShadow = true;
    pedimentMesh.receiveShadow = true;
    porticoGroup.add(pedimentMesh);

    // Recessed inner pediment triangle molding for architectural depth
    const innerPedShape = new THREE.Shape();
    innerPedShape.moveTo(-1.95, 0.08);
    innerPedShape.lineTo(1.95, 0.08);
    innerPedShape.lineTo(0, 0.74);
    innerPedShape.closePath();
    const innerPedGeo = new THREE.ExtrudeGeometry(innerPedShape, {
      depth: 0.06,
      bevelEnabled: false,
    });
    const innerPed = new THREE.Mesh(innerPedGeo, trimStoneMat);
    innerPed.position.set(0, 3.37, 2.31);
    porticoGroup.add(innerPed);

    // 4 Pairs of Tall Twin White Columns supporting the Portico (matching the photo!)
    const twinColumnXs = [-2.06, -1.84, -0.84, -0.62, 0.62, 0.84, 1.84, 2.06];
    const colShaftGeo = new THREE.CylinderGeometry(0.082, 0.092, 2.66, 16);
    const colCapGeo = new THREE.BoxGeometry(0.24, 0.11, 0.24);
    const colBaseGeo = new THREE.BoxGeometry(0.24, 0.14, 0.24);
    for (const cx of twinColumnXs) {
      const shaft = new THREE.Mesh(colShaftGeo, whitePlasterMat);
      shaft.position.set(cx, 1.59, 2.1);
      shaft.castShadow = true;
      shaft.receiveShadow = true;

      const cap = new THREE.Mesh(colCapGeo, trimStoneMat);
      cap.position.set(cx, 2.91, 2.1);
      cap.castShadow = true;

      const base = new THREE.Mesh(colBaseGeo, trimStoneMat);
      base.position.set(cx, 0.21, 2.1);
      base.receiveShadow = true;

      porticoGroup.add(shaft, cap, base);
    }

    // Raised Central Entrance Terrace & Symmetrical Side Staircases
    const centerTerrace = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.5, 1.15),
      whitePlasterMat,
    );
    centerTerrace.position.set(0, 0.25, 1.48);
    centerTerrace.castShadow = true;
    centerTerrace.receiveShadow = true;
    porticoGroup.add(centerTerrace);

    const terraceTopRail = new THREE.Mesh(
      new THREE.BoxGeometry(3.15, 0.07, 0.1),
      whitePlasterMat,
    );
    terraceTopRail.position.set(0, 0.88, 1.98);
    terraceTopRail.castShadow = true;
    porticoGroup.add(terraceTopRail);

    // Colorful pastel balusters along the central entrance terrace railing (as seen in the photo)
    const pastelHexes = [0x60a5fa, 0xfbbf24, 0x34d399, 0xf472b6, 0x818cf8];
    const centerBalGeo = new THREE.BoxGeometry(0.055, 0.36, 0.055);
    const centerBalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const centerBalCount = 16;
    const centerBalInst = new THREE.InstancedMesh(centerBalGeo, centerBalMat, centerBalCount);
    for (let i = 0; i < centerBalCount; i++) {
      const bx = -1.35 + (i / (centerBalCount - 1)) * 2.7;
      _dummy.position.set(bx, 0.68, 1.98);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      centerBalInst.setMatrixAt(i, _dummy.matrix);
      _color.setHex(pastelHexes[i % pastelHexes.length]);
      centerBalInst.setColorAt(i, _color);
    }
    centerBalInst.instanceMatrix.needsUpdate = true;
    if (centerBalInst.instanceColor) centerBalInst.instanceColor.needsUpdate = true;
    porticoGroup.add(centerBalInst);

    // Left & Right Stepped Staircases flanking the central terrace
    for (const dir of [-1, 1] as const) {
      for (let s = 0; s < 5; s++) {
        const stepWidth = 0.24;
        const stepHeight = 0.1 * (5 - s);
        const sx = dir * (1.72 + s * 0.2);
        const stepMesh = new THREE.Mesh(
          new THREE.BoxGeometry(stepWidth, stepHeight, 0.85),
          trimStoneMat,
        );
        stepMesh.position.set(sx, stepHeight / 2, 1.52);
        stepMesh.castShadow = true;
        stepMesh.receiveShadow = true;
        porticoGroup.add(stepMesh);
      }
    }

    // 4. Floating 3D School Crest Medallion Above the Building Pediment
    const crestGroup = new THREE.Group();
    crestGroup.position.set(0, 5.05, 1.45);
    crestGroup.userData = { entity: 'crest', label: 'Jaycees Public School Crest' };
    scene.add(crestGroup);

    const crestBezel = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.055, 16, 48),
      brushedGoldMat,
    );
    crestBezel.castShadow = true;
    crestGroup.add(crestBezel);

    const crestCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.64, 0.64, 0.08, 40),
      navyAccentMat,
    );
    crestCore.rotation.x = Math.PI / 2;
    crestCore.castShadow = true;
    crestGroup.add(crestCore);

    const crestFaceMat = new THREE.MeshStandardMaterial({
      map: crestLogoTex,
      roughness: 0.55,
      metalness: 0.02,
      envMapIntensity: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const crestFront = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), crestFaceMat);
    crestFront.position.z = 0.045;
    crestGroup.add(crestFront);

    const crestBack = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), crestFaceMat);
    crestBack.rotation.y = Math.PI;
    crestBack.position.z = -0.045;
    crestGroup.add(crestBack);

    // 5. Left Side Academic Wing (cream-white 2-story block with dark-blue grid, sky-blue windows & sloped stairwell tower)
    const leftWingGroup = new THREE.Group();
    leftWingGroup.position.set(-11.8, 0, 1.2);
    leftWingGroup.rotation.y = 0.22;
    leftWingGroup.userData = { entity: 'leftWing', label: 'Academic Wing Building' };
    scene.add(leftWingGroup);

    const creamWallMat = new THREE.MeshStandardMaterial({
      color: 0xf4efe2,
      roughness: 0.76,
      metalness: 0.02,
    });
    const gridBlueMat = new THREE.MeshStandardMaterial({
      color: 0x1e3552,
      roughness: 0.54,
      metalness: 0.15,
    });
    const blueWindowMat = new THREE.MeshStandardMaterial({
      map: blueWindowTex,
      roughness: 0.25,
      metalness: 0.15,
      envMapIntensity: 0.55,
    });
    const glassBlockMat = new THREE.MeshStandardMaterial({
      map: glassBlockTex,
      roughness: 0.28,
      metalness: 0.12,
    });

    const wingShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(11.4, 4.4),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.45,
      }),
    );
    wingShadow.rotation.x = -Math.PI / 2;
    wingShadow.position.set(0, 0.055, 0.2);
    leftWingGroup.add(wingShadow);

    // Main 2-story academic block massing (Left bay section + Right bay section)
    const leftBlockBody = new THREE.Mesh(new THREE.BoxGeometry(9.2, 3.05, 2.55), creamWallMat);
    leftBlockBody.position.set(0, 1.525, 0);
    leftBlockBody.castShadow = true;
    leftBlockBody.receiveShadow = true;
    leftWingGroup.add(leftBlockBody);

    // Horizontal dark-blue structural floor bands & top cornice trim
    for (const bandY of [1.46, 2.58, 3.02]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(9.32, 0.08, 2.66), gridBlueMat);
      band.position.set(0, bandY, 0.02);
      band.castShadow = true;
      leftWingGroup.add(band);
    }

    // Top parapet wall strip above upper cornice
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(9.28, 0.28, 2.6), creamWallMat);
    parapet.position.set(0, 2.86, 0.01);
    leftWingGroup.add(parapet);

    // Vertical dark-blue grid pilasters along the facade (matching the photo's bay rhythm)
    const pilasterXs = [-4.52, -3.52, -2.52, -1.52, 0.45, 1.5, 2.55, 3.6, 4.55];
    const pilasterGeo = new THREE.BoxGeometry(0.11, 3.05, 0.12);
    for (const px of pilasterXs) {
      const pilaster = new THREE.Mesh(pilasterGeo, gridBlueMat);
      pilaster.position.set(px, 1.525, 1.29);
      pilaster.castShadow = true;
      leftWingGroup.add(pilaster);
    }

    // Sky-blue multi-pane classroom windows across ground & upper floors (3 left bays + 4 right bays)
    const leftBayCenters = [-4.02, -3.02, -2.02];
    const rightBayCenters = [0.975, 2.025, 3.075, 4.075];
    const smallBayWinGeo = new THREE.PlaneGeometry(0.76, 0.72);
    const wideBayWinGeo = new THREE.PlaneGeometry(0.84, 0.74);

    for (const wx of leftBayCenters) {
      for (const wy of [0.85, 2.06]) {
        const win = new THREE.Mesh(smallBayWinGeo, blueWindowMat);
        win.position.set(wx, wy, 1.29);
        leftWingGroup.add(win);
      }
    }
    for (const wx of rightBayCenters) {
      for (const wy of [0.85, 2.06]) {
        const win = new THREE.Mesh(wideBayWinGeo, blueWindowMat);
        win.position.set(wx, wy, 1.29);
        leftWingGroup.add(win);
      }
    }

    // Central Taller Stairwell Tower protruding forward with glass blocks & sloped hood
    const towerGroup = new THREE.Group();
    towerGroup.position.set(-0.54, 0, 0.22);
    leftWingGroup.add(towerGroup);

    const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(1.52, 3.55, 2.75), creamWallMat);
    towerShaft.position.set(0, 1.775, 0.08);
    towerShaft.castShadow = true;
    towerShaft.receiveShadow = true;
    towerGroup.add(towerShaft);

    // Dark recessed entrance at tower base
    const towerEntry = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.14), doorFrameMat);
    towerEntry.position.set(0, 0.425, 1.42);
    towerGroup.add(towerEntry);

    // Two tall vertical glass-block panels up the stairwell tower
    for (const gy of [1.45, 2.62]) {
      const glassPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), glassBlockMat);
      glassPanel.position.set(0, gy, 1.468);
      towerGroup.add(glassPanel);
    }

    // Dark-blue tower trim cornice
    const towerCornice = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.1, 2.9), gridBlueMat);
    towerCornice.position.set(0, 3.42, 0.12);
    towerGroup.add(towerCornice);

    // Sloped trapezoidal crown hood on top of the stairwell tower
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-0.82, 0);
    hoodShape.lineTo(0.82, 0);
    hoodShape.lineTo(0.66, 0.68);
    hoodShape.lineTo(-0.66, 0.68);
    hoodShape.closePath();

    const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
      depth: 2.35,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    const towerHood = new THREE.Mesh(hoodGeo, creamWallMat);
    towerHood.position.set(0, 3.48, -0.82);
    towerHood.castShadow = true;
    towerGroup.add(towerHood);

    // Small circular school crest emblem on the sloped tower crown
    const towerCrest = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 24),
      new THREE.MeshStandardMaterial({
        map: crestLogoTex,
        roughness: 0.55,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    towerCrest.position.set(0, 3.84, 1.56);
    towerGroup.add(towerCrest);

    // Manicured front garden hedge border & low lawn strip right in front of the right half of this wing
    const wingHedgeBorder = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.16, 0.72), trimStoneMat);
    wingHedgeBorder.position.set(2.45, 0.08, 1.72);
    wingHedgeBorder.receiveShadow = true;
    leftWingGroup.add(wingHedgeBorder);

    const wingHedgeGeo = new THREE.DodecahedronGeometry(0.28, 1);
    const wingHedgeMat = new THREE.MeshStandardMaterial({ color: 0x3f8f3d, roughness: 0.88 });
    const wingHedgeInst = new THREE.InstancedMesh(wingHedgeGeo, wingHedgeMat, 8);
    wingHedgeInst.castShadow = true;
    for (let i = 0; i < 8; i++) {
      _dummy.position.set(0.55 + i * 0.54, 0.34, 1.72);
      _dummy.rotation.set(0, i * 0.7, 0);
      _dummy.scale.set(1.1, 0.82 + (i % 2) * 0.1, 0.9);
      _dummy.updateMatrix();
      wingHedgeInst.setMatrixAt(i, _dummy.matrix);
    }
    wingHedgeInst.instanceMatrix.needsUpdate = true;
    leftWingGroup.add(wingHedgeInst);

    // Authentic basketball court pole & backboard on far-left lawn edge (as seen in the photo)
    const hoopGroup = new THREE.Group();
    hoopGroup.position.set(-5.15, 0, 2.35);
    leftWingGroup.add(hoopGroup);
    const hoopPost = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.65, 8), ironPostMat);
    hoopPost.position.y = 0.825;
    hoopPost.castShadow = true;
    const backboard = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.44, 0.04), whitePlasterMat);
    backboard.position.set(0, 1.55, 0.08);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.018, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 1.42, 0.21);
    hoopGroup.add(hoopPost, backboard, rim);

    // 6. Lush Front Hedge Bushes & Real Surrounding Campus Treeline
    const bushPositions: Array<[number, number, number]> = [
      [-5.6, 0.4, 4.15],
      [-4.9, 0.44, 4.15],
      [-4.2, 0.4, 4.15],
      [-3.4, 0.42, 4.15],
      [3.4, 0.42, 4.15],
      [4.2, 0.4, 4.15],
      [4.9, 0.44, 4.15],
      [5.6, 0.4, 4.15],
    ];
    const hedgeBushGeo = new THREE.DodecahedronGeometry(0.36, 1);
    const hedgeBushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
    const hedgeInst = new THREE.InstancedMesh(hedgeBushGeo, hedgeBushMat, bushPositions.length);
    hedgeInst.castShadow = true;
    hedgeInst.receiveShadow = true;
    bushPositions.forEach(([bx, by, bz], i) => {
      _dummy.position.set(bx, by, bz);
      _dummy.rotation.set(0, i * 0.9, 0);
      _dummy.scale.set(1.15, 0.82 + (i % 3) * 0.1, 0.9);
      _dummy.updateMatrix();
      hedgeInst.setMatrixAt(i, _dummy.matrix);
      _color.setHSL(0.33 + (i % 3) * 0.015, 0.52, 0.27 + (i % 3) * 0.04);
      hedgeInst.setColorAt(i, _color);
    });
    hedgeInst.instanceMatrix.needsUpdate = true;
    if (hedgeInst.instanceColor) hedgeInst.instanceColor.needsUpdate = true;
    scene.add(hedgeInst);

    // Realistic campus perimeter & background treeline surrounding both buildings cleanly
    const treeLocations: Array<[number, number, number]> = [
      [-17.8, 0, 2.8],
      [-18.2, 0, -1.2],
      [-16.4, 0, -4.6],
      [-12.2, 0, -5.2],
      [-8.5, 0, -5.8],
      [-17.5, 0, 8.8],
      [7.4, 0, 2.2],
      [8.2, 0, -0.8],
      [7.2, 0, -4.0],
      [10.5, 0, -3.5],
      [12.2, 0, 1.5],
      [11.8, 0, 8.8],
      [-4.6, 0, -6.2],
      [-1.5, 0, -6.4],
      [1.5, 0, -6.4],
      [4.6, 0, -6.0],
      [-14.5, 0, -8.8],
      [-9.0, 0, -9.2],
      [-3.5, 0, -9.4],
      [3.5, 0, -9.4],
      [9.0, 0, -8.5],
    ];
    const trunkGeo = new THREE.CylinderGeometry(0.09, 0.14, 1.0, 8);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeLocations.length);
    trunkInst.castShadow = true;

    const canopyGeo = new THREE.DodecahedronGeometry(0.75, 1);
    canopyGeo.translate(0, 1.48, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treeLocations.length);
    canopyInst.castShadow = true;

    treeLocations.forEach(([tx, ty, tz], i) => {
      const s = 0.95 + (i % 4) * 0.16;
      _dummy.position.set(tx, ty, tz);
      _dummy.rotation.set(0, i * 1.1, 0);
      _dummy.scale.setScalar(s);
      _dummy.updateMatrix();
      trunkInst.setMatrixAt(i, _dummy.matrix);
      canopyInst.setMatrixAt(i, _dummy.matrix);
      _color.setHSL(0.34 + (i % 3) * 0.02, 0.48, 0.24 + (i % 4) * 0.032);
      canopyInst.setColorAt(i, _color);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    scene.add(trunkInst, canopyInst);

    // 6. Drifting Soft Sky Clouds (Realistic outdoor sky)
    const clouds: Array<{ group: THREE.Group; baseX: number; speed: number; y: number; z: number }> =
      [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.92,
    });
    const puffGeo = new THREE.SphereGeometry(0.65, 14, 12);
    const cloudConfigs = [
      { x: -12, y: 8.2, z: -14, speed: 0.26, scale: 1.2 },
      { x: 1, y: 9.0, z: -16, speed: 0.2, scale: 1.45 },
      { x: 12, y: 7.8, z: -13, speed: 0.29, scale: 1.05 },
      { x: -5, y: 7.5, z: -18, speed: 0.18, scale: 1.3 },
    ];
    for (const cfg of cloudConfigs) {
      const cGroup = new THREE.Group();
      const offsets: Array<[number, number, number, number]> = [
        [0, 0, 0, 1.0],
        [-0.65, -0.1, 0.1, 0.78],
        [0.68, -0.08, -0.05, 0.82],
        [0.15, 0.32, 0.05, 0.72],
      ];
      for (const [ox, oy, oz, os] of offsets) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set(ox, oy, oz);
        puff.scale.set(os * 1.2, os * 0.75, os * 0.85);
        cGroup.add(puff);
      }
      cGroup.scale.setScalar(cfg.scale);
      cGroup.position.set(cfg.x, cfg.y, cfg.z);
      scene.add(cGroup);
      clouds.push({ group: cGroup, baseX: cfg.x, speed: cfg.speed, y: cfg.y, z: cfg.z });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting on crest, portico, left wing, and main building
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const clickTargets = [crestGroup, porticoGroup, leftWingGroup, schoolGroup];
    let lastHoverCheck = 0;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const resolveHitEntity = (
      obj: THREE.Object3D | null,
    ): 'campus' | 'portico' | 'crest' | 'leftWing' | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (cur.userData?.entity) {
          return cur.userData.entity as 'campus' | 'portico' | 'crest' | 'leftWing';
        }
        cur = cur.parent;
      }
      return null;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickTargets, true);
      if (hits.length > 0) {
        const entity = resolveHitEntity(hits[0].object);
        setHoveredName(
          entity === 'crest'
            ? 'Jaycees Public School Crest'
            : entity === 'portico'
            ? 'Jaycees Public School Portico'
            : entity === 'leftWing'
            ? 'Academic Wing Building'
            : entity === 'campus'
            ? 'Main School Building'
            : null,
        );
        renderer.domElement.style.cursor = entity ? 'pointer' : 'grab';
      } else {
        setHoveredName(null);
        renderer.domElement.style.cursor = 'grab';
      }
    };

    let downX = 0;
    let downY = 0;
    const handlePointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };
    const handlePointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickTargets, true);
      if (hits.length > 0) {
        const entity = resolveHitEntity(hits[0].object);
        if (entity === 'crest') {
          selectMode('crest');
          onSelectRef.current?.('crest');
        } else if (entity === 'portico') {
          selectMode('portico');
          onSelectRef.current?.('portico');
        } else if (entity === 'leftWing') {
          selectMode('leftWing');
          onSelectRef.current?.('leftWing');
        } else if (entity === 'campus') {
          selectMode('facade');
          onSelectRef.current?.('campus');
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 280);
      const h = Math.max(entry.contentRect.height, 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Animation loop (cinematic video keyframes + cloth flag + drifting clouds)
    let disposed = false;
    let frameId = 0;
    const timers = new Set<number>();
    const clock = new THREE.Clock();
    let simTime = 0;

    const registerTimer = (id: number) => {
      timers.add(id);
      frameId = id;
    };

    const sampleTourCamera = (normalizedT: number) => {
      for (let i = 0; i < TOUR_KEYFRAMES.length - 1; i++) {
        const a = TOUR_KEYFRAMES[i];
        const b = TOUR_KEYFRAMES[i + 1];
        if (normalizedT >= a.t && normalizedT <= b.t) {
          const span = Math.max(0.0001, b.t - a.t);
          const local = (normalizedT - a.t) / span;
          // Smoothstep easing for cinematic video camera glide
          const eased = local * local * (3 - 2 * local);
          _vecTargetPos.set(
            THREE.MathUtils.lerp(a.pos[0], b.pos[0], eased),
            THREE.MathUtils.lerp(a.pos[1], b.pos[1], eased),
            THREE.MathUtils.lerp(a.pos[2], b.pos[2], eased),
          );
          _vecLookTarget.set(
            THREE.MathUtils.lerp(a.look[0], b.look[0], eased),
            THREE.MathUtils.lerp(a.look[1], b.look[1], eased),
            THREE.MathUtils.lerp(a.look[2], b.look[2], eased),
          );
          return;
        }
      }
    };

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.08);
      const activeMotion = !pausedRef.current && !prefersReducedMotion;
      if (activeMotion) {
        simTime += delta;
      }

      // 1. Floating 3D Crest Logo smooth hover & rotation
      crestGroup.position.y = 5.05 + Math.sin(simTime * 1.35) * 0.065;
      crestGroup.rotation.y = simTime * 0.38;

      // 2. Drifting clouds
      for (const c of clouds) {
        const span = 34;
        const wrappedX = ((c.baseX + simTime * c.speed + 17) % span) - 17;
        c.group.position.set(wrappedX, c.y + Math.sin(simTime * 0.35 + c.baseX) * 0.12, c.z);
      }

      // 3. Cinematic Video Tour OR damped preset camera transition
      const tourNorm = (simTime % VIDEO_TOUR_DURATION) / VIDEO_TOUR_DURATION;
      if (progressBarRef.current) {
        progressBarRef.current.style.width = `${(tourNorm * 100).toFixed(1)}%`;
      }

      if (cameraModeRef.current === 'tour' && !prefersReducedMotion) {
        sampleTourCamera(tourNorm);
        const dampRate = simTime < 0.2 ? 12 : 3.2;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _vecTargetPos.x, dampRate, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _vecTargetPos.y, dampRate, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _vecTargetPos.z, dampRate, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _vecLookTarget.x, dampRate, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _vecLookTarget.y, dampRate, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _vecLookTarget.z, dampRate, delta);
      } else {
        const targetPreset = presetTargetRef.current;
        if (targetPreset) {
          _vecTargetPos.set(...targetPreset.position);
          _vecLookTarget.set(...targetPreset.target);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _vecTargetPos.x, 4.5, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _vecTargetPos.y, 4.5, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _vecTargetPos.z, 4.5, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _vecLookTarget.x, 4.5, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _vecLookTarget.y, 4.5, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _vecLookTarget.z, 4.5, delta);

          if (
            camera.position.distanceTo(_vecTargetPos) < 0.04 &&
            controls.target.distanceTo(_vecLookTarget) < 0.04
          ) {
            presetTargetRef.current = null;
          }
        }
      }

      controls.autoRotate = false;
      controls.update();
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
      window.cancelAnimationFrame(frameId);
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      envTex.dispose();
      skyTex.dispose();
      disposeSceneResources(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglUnsupported) {
    return (
      <div className="flex h-[340px] flex-col items-center justify-center rounded-xl border border-erp-border bg-[#1e4e96] p-6 text-center text-white">
        <p className="font-display text-lg font-semibold">Jaycees Public School 3D Tour</p>
        <p className="mt-1 text-xs text-slate-200">
          3D WebGL viewport unavailable in this browser context.
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-[360px] w-full overflow-hidden rounded-xl border border-erp-border bg-[#1e4e96] shadow-sm sm:h-[400px]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Top-left crisp header overlay (no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute left-4 top-4 z-10 flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#091a2c]/88 px-3 py-1.5 text-white shadow-sm">
          <Film className="h-3.5 w-3.5 text-amber-300" />
          <span className="font-display text-xs font-semibold tracking-wide">
            Jaycees Public School · 3D Campus Video
          </span>
          <span className="text-white/30" aria-hidden="true">
            ·
          </span>
          <span className="font-mono text-[11px] text-amber-300 tabular-nums">
            {studentCount ?? '—'} Active Students
          </span>
        </div>
        {hoveredName && (
          <div className="self-start rounded-md border border-amber-300/30 bg-[#091a2c]/90 px-2.5 py-1 text-[11px] font-medium text-amber-200">
            Click to focus: {hoveredName}
          </div>
        )}
      </div>

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#091a2c]/95 text-sm text-white">
          Restoring 3D WebGL scene...
        </div>
      )}

      {/* Sleek Bottom Video & Camera Control Dock */}
      <div className="absolute bottom-3.5 left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-xl border border-white/15 bg-[#091a2c]/92 p-1.5 shadow-lg">
        <button
          type="button"
          onClick={() => selectMode('tour')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            cameraMode === 'tour'
              ? 'bg-amber-400 text-[#091a2c] font-semibold'
              : 'text-slate-200 hover:bg-white/10 hover:text-white'
          }`}
        >
          Video Tour
        </button>
        {(Object.keys(CAMERA_PRESETS) as Array<Exclude<CameraModeKey, 'tour'>>).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => selectMode(key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              cameraMode === key
                ? 'bg-amber-400 text-[#091a2c] font-semibold'
                : 'text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            {CAMERA_PRESETS[key].label}
          </button>
        ))}
        <div className="mx-0.5 h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0"
          aria-label={paused ? 'Play 3D campus video' : 'Pause 3D campus video'}
        >
          {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{paused ? 'Play' : 'Pause'}</span>
        </button>
        <button
          type="button"
          onClick={() => selectMode('tour')}
          className="rounded-lg p-1.5 text-slate-200 transition-colors hover:bg-white/10 hover:text-white shrink-0"
          title="Restart 3D Video Tour"
          aria-label="Restart 3D Video Tour"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Animated Video Timeline Progress Bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-1 bg-white/15">
        <div
          ref={progressBarRef}
          className="h-full w-0 bg-amber-400 transition-[width] duration-75"
        />
      </div>
    </div>
  );
}
