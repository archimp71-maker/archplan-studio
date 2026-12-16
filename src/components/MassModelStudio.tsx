import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Camera, Download, Sun, Pin, Box, RotateCcw } from 'lucide-react';
import { MassingSettings, ProjectState, StudySource, ZoneCode } from '../types';
import { applySetbackToParcel, computePolygonArea, createRectParcel } from '../utils/cadastralVector';
import { studyPathToMeters } from '../utils/bridgeScene';

export type ModelRenderStyle = 'foamboard' | 'wood' | 'concrete_acrylic' | 'zoning_axon';
export type CameraPreset = 'iso' | 'aerial' | 'eye' | 'top';

interface Props {
  project: ProjectState;
  currentMassing: MassingSettings;
  activeStudy: StudySource | null;
  onSaveRenderToMoodboard: (dataUrl: string, label: string) => void;
}

const STYLE_OPTIONS: { id: ModelRenderStyle; label: string; desc: string }[] = [
  { id: 'foamboard', label: '백색 폼보드 모형', desc: '건축 스튜디오 화이트 모형 · 부드러운 그림자' },
  { id: 'wood', label: '발사 원목 모형', desc: '따뜻한 목재 결 · 오크 베이스 모형' },
  { id: 'concrete_acrylic', label: '콘크리트·아크릴', desc: '노출 콘크리트 기단 + 반투명 아크릴 상부' },
  { id: 'zoning_axon', label: '조닝 다이어그램', desc: 'Z1~Z5 영역별 건축 색채 액소노메트릭' },
];

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: 'iso', label: '아이소메트릭' },
  { id: 'aerial', label: '조감도' },
  { id: 'eye', label: '눈높이 투시' },
  { id: 'top', label: '탑뷰(배치)' },
];

const ZONE_COLOR_HEX: Record<ZoneCode, number> = {
  Z1: 0x325e6b,
  Z2: 0xc08a3e,
  Z3: 0x7a8c62,
  Z4: 0xa5523f,
  Z5: 0x6b6560,
};

/** Generates a lightweight procedural wood or concrete grain CanvasTexture offline (0 KB external assets). */
function makeProceduralTexture(kind: 'wood' | 'concrete' | 'foam'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  if (kind === 'wood') {
    ctx.fillStyle = '#d8bc94';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const shade = Math.sin(y * 0.14) * 8 + (Math.random() - 0.5) * 7;
      ctx.fillStyle = `rgb(${214 + shade},${184 + shade * 0.9},${142 + shade * 0.7})`;
      ctx.fillRect(0, y, 256, 2);
    }
  } else if (kind === 'concrete') {
    ctx.fillStyle = '#b9b5ae';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4500; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const v = 165 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.35)`;
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.strokeStyle = 'rgba(85,82,78,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, 255, 127);
    ctx.strokeRect(0.5, 128.5, 255, 127);
  } else {
    ctx.fillStyle = '#f6f3ed';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2000; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      ctx.fillStyle = 'rgba(180,174,165,0.12)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

interface ModelBlock {
  pts: [number, number][]; // X East, Y North (meters)
  z0: number;
  z1: number;
  zone?: ZoneCode;
  isPodium?: boolean;
  label?: string;
}

export const MassModelStudio: React.FC<Props> = ({
  project,
  currentMassing,
  activeStudy,
  onSaveRenderToMoodboard,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const [style, setStyle] = useState<ModelRenderStyle>('foamboard');
  const [camPreset, setCamPreset] = useState<CameraPreset>('iso');
  const [sunHour, setSunHour] = useState<number>(14); // 9..17
  const [showContext, setShowContext] = useState<boolean>(true);
  const [useSketchMass, setUseSketchMass] = useState<boolean>(true);
  const [capturedUrl, setCapturedUrl] = useState<string>('');
  const [status, setStatus] = useState<string>('');

  // Build dimensional model blocks from vectorized sketch masses (preferred) OR legal stepped massing
  const modelData = useMemo(() => {
    const parcel =
      project.cadastral?.parcelMeters && project.cadastral.parcelMeters.length >= 3
        ? project.cadastral.parcelMeters
        : createRectParcel(project.site.siteArea || 1500);
    const parcelXY: [number, number][] = parcel.map((p) => [p.x, -p.y]); // Y North
    const parcelArea = computePolygonArea(parcel);

    const blocks: ModelBlock[] = [];
    const fh = currentMassing.floorHeight || 3.8;
    const defaultFloors = Math.max(1, project.site.floorsAbove || 3);

    const sketchShapes =
      activeStudy && useSketchMass
        ? activeStudy.paths.filter((p) => (p.role === 'mass' || p.role === 'zone') && p.closed && p.pts.length >= 3)
        : [];

    if (sketchShapes.length > 0 && activeStudy) {
      for (const s of sketchShapes) {
        const pts = studyPathToMeters(activeStudy, s);
        const fls = s.role === 'mass' ? Math.max(1, s.floors || defaultFloors) : Math.min(2, defaultFloors);
        // Split each floor slightly so floor-plate horizontal seams read like a real architectural model
        for (let f = 0; f < fls; f++) {
          blocks.push({
            pts,
            z0: f * fh,
            z1: (f + 1) * fh - 0.06,
            zone: s.role === 'zone' ? s.zone || 'Z1' : undefined,
            isPodium: f < Math.min(2, currentMassing.podiumFloors),
            label: s.label,
          });
        }
      }
    } else {
      const base = applySetbackToParcel(
        parcel,
        currentMassing.frontSetback,
        currentMassing.sideSetback,
        currentMassing.rearSetback
      );
      const tower =
        currentMassing.towerInset > 0
          ? applySetbackToParcel(base, currentMassing.towerInset, currentMassing.towerInset, currentMassing.towerInset)
          : base;
      const minYNorthInternal = Math.min(...parcel.map((p) => p.y));
      for (let f = 0; f < defaultFloors; f++) {
        const z0 = f * fh;
        const z1 = (f + 1) * fh - 0.06;
        const isPodium = f < currentMassing.podiumFloors;
        let pts = isPodium ? base : tower;
        if (currentMassing.applySolarSetback) {
          const reqNorthDist = z1 <= 10 ? 1.5 : z1 / 2;
          const northLimitY = minYNorthInternal + reqNorthDist;
          pts = pts.map((p) => ({ x: p.x, y: Math.max(p.y, northLimitY) }));
        }
        if (computePolygonArea(pts) > 4) {
          blocks.push({
            pts: pts.map((p) => [p.x, -p.y]),
            z0,
            z1,
            zone: isPodium ? 'Z2' : 'Z1',
            isPodium,
          });
        }
      }
    }

    const maxH = blocks.reduce((m, b) => Math.max(m, b.z1), fh * defaultFloors);
    const span = Math.max(24, Math.sqrt(Math.max(200, parcelArea)) * 1.45);
    return {
      parcelXY,
      blocks,
      maxH,
      span,
      sourceLabel: sketchShapes.length > 0 ? `스케치 벡터 매스 ${sketchShapes.length}개 실측 돌출` : `대지 법규 매스 (${defaultFloors}F)`,
    };
  }, [project.cadastral, project.site.siteArea, project.site.floorsAbove, currentMassing, activeStudy, useSketchMass]);

  // Apply camera preset
  const applyCamera = (preset: CameraPreset) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const s = modelData.span;
    const midY = modelData.maxH * 0.35;
    if (preset === 'iso') cam.position.set(s * 0.92, s * 0.72, s * 0.92);
    else if (preset === 'aerial') cam.position.set(s * 0.7, s * 1.15, s * 0.85);
    else if (preset === 'eye') cam.position.set(s * 0.82, Math.max(4.5, modelData.maxH * 0.25), s * 1.05);
    else cam.position.set(0.01, s * 1.55, 0.01);
    ctrl.target.set(0, midY, 0);
    ctrl.update();
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 680;
    const height = 380;

    const bgHex =
      style === 'foamboard'
        ? 0xf4f1eb
        : style === 'wood'
          ? 0xf2ece2
          : style === 'concrete_acrylic'
            ? 0xebeae6
            : 0xf7f5f0;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, modelData.span * 2.8, modelData.span * 6.5);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.5, 1200);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    rendererRef.current = renderer;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.485;
    controlsRef.current = controls;

    // Studio Lighting (Hemisphere + Sun Directional with real soft shadows + fill bounce)
    scene.add(new THREE.HemisphereLight(0xfffdf8, 0xd4cec4, 0.78));

    const sunAzimuth = ((sunHour - 12) / 6) * (Math.PI * 0.45); // East -> South -> West
    const sunElev = Math.PI * (0.18 + 0.24 * Math.cos(((sunHour - 12) / 6) * (Math.PI / 2)));
    const sunDist = modelData.span * 2.1;
    const sun = new THREE.DirectionalLight(0xfff8ec, 1.35);
    sun.position.set(
      Math.sin(sunAzimuth) * Math.cos(sunElev) * sunDist,
      Math.sin(sunElev) * sunDist,
      Math.cos(sunAzimuth) * Math.cos(sunElev) * sunDist
    );
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    const d = modelData.span * 1.1;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = sunDist * 3;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0xdce8f2, 0.35);
    rim.position.set(-sunDist, sunDist * 0.6, -sunDist);
    scene.add(rim);

    // Studio tabletop ground + architectural baseplate plinth
    const groundMat = new THREE.MeshStandardMaterial({
      color: style === 'wood' ? 0xe5dac8 : 0xeae6df,
      roughness: 0.94,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(modelData.span * 10, modelData.span * 10), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.45;
    ground.receiveShadow = true;
    scene.add(ground);

    // Architectural plinth board
    const plinthSize = modelData.span * 1.35;
    const plinthMat = new THREE.MeshStandardMaterial({
      color: style === 'wood' ? 0xcab08a : style === 'concrete_acrylic' ? 0x3b3835 : 0xded9d0,
      roughness: 0.88,
    });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(plinthSize, 0.45, plinthSize), plinthMat);
    plinth.position.y = -0.225;
    plinth.receiveShadow = true;
    scene.add(plinth);

    // Cadastral site cut-in plate on top of plinth
    if (modelData.parcelXY.length >= 3) {
      const siteShape = new THREE.Shape();
      // In Three.js XZ plane: x = X East, z = -Y North (so North is -Z)
      modelData.parcelXY.forEach(([x, y], i) => {
        if (i === 0) siteShape.moveTo(x, y);
        else siteShape.lineTo(x, y);
      });
      siteShape.closePath();
      const siteGeo = new THREE.ExtrudeGeometry(siteShape, { depth: 0.12, bevelEnabled: false });
      siteGeo.rotateX(-Math.PI / 2);
      const siteMesh = new THREE.Mesh(
        siteGeo,
        new THREE.MeshStandardMaterial({
          color: style === 'wood' ? 0xefe5d6 : style === 'concrete_acrylic' ? 0xd9d5ce : 0xffffff,
          roughness: 0.9,
        })
      );
      siteMesh.position.y = 0.0;
      siteMesh.receiveShadow = true;
      scene.add(siteMesh);

      const siteEdge = new THREE.LineSegments(
        new THREE.EdgesGeometry(siteGeo),
        new THREE.LineBasicMaterial({ color: 0xa5523f })
      );
      siteEdge.position.y = 0.01;
      scene.add(siteEdge);
    }

    // Subtle surrounding context massing ghost blocks (typical urban studio model look)
    if (showContext) {
      const ctxMat = new THREE.MeshStandardMaterial({
        color: style === 'wood' ? 0xe0d2bc : 0xe4e0d8,
        roughness: 0.92,
        transparent: true,
        opacity: 0.72,
      });
      const r = modelData.span * 0.56;
      const ghosts: [number, number, number, number, number][] = [
        [-r, -r * 0.45, 11, 9, 8.5],
        [-r * 0.3, -r * 0.85, 14, 10, 11],
        [r * 0.85, -r * 0.35, 10, 12, 7.5],
        [r * 0.75, r * 0.6, 13, 9, 10],
        [-r * 0.82, r * 0.55, 11, 11, 6.5],
      ];
      for (const [gx, gz, gw, gd, gh] of ghosts) {
        const gm = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, gd), ctxMat);
        gm.position.set(gx, gh / 2, gz);
        gm.castShadow = true;
        gm.receiveShadow = true;
        scene.add(gm);
      }
    }

    // Textures & Materials
    const texWood = style === 'wood' ? makeProceduralTexture('wood') : null;
    const texConc = style === 'concrete_acrylic' ? makeProceduralTexture('concrete') : null;
    const texFoam = style === 'foamboard' ? makeProceduralTexture('foam') : null;

    // Extrude each dimensional block
    for (const blk of modelData.blocks) {
      if (blk.pts.length < 3 || blk.z1 - blk.z0 < 0.05) continue;
      const shape = new THREE.Shape();
      blk.pts.forEach(([x, y], i) => {
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      const h = blk.z1 - blk.z0;
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);

      let mat: THREE.Material;
      if (style === 'foamboard') {
        mat = new THREE.MeshStandardMaterial({
          color: blk.isPodium ? 0xefebe4 : 0xfbf9f5,
          map: texFoam,
          roughness: 0.86,
          metalness: 0.02,
        });
      } else if (style === 'wood') {
        mat = new THREE.MeshStandardMaterial({
          color: blk.isPodium ? 0xcba87a : 0xe4cca7,
          map: texWood,
          roughness: 0.78,
          metalness: 0.04,
        });
      } else if (style === 'concrete_acrylic') {
        mat = blk.isPodium
          ? new THREE.MeshStandardMaterial({ color: 0xb0aca5, map: texConc, roughness: 0.88 })
          : new THREE.MeshPhysicalMaterial({
              color: 0xeaf1f4,
              roughness: 0.18,
              metalness: 0.05,
              transmission: 0.42,
              transparent: true,
              opacity: 0.82,
            });
      } else {
        const col = blk.zone ? ZONE_COLOR_HEX[blk.zone] : 0x325e6b;
        mat = new THREE.MeshStandardMaterial({
          color: col,
          roughness: 0.65,
          transparent: true,
          opacity: 0.88,
        });
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = blk.z0 + 0.12;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 22),
        new THREE.LineBasicMaterial({
          color: style === 'wood' ? 0x7c5f3d : style === 'zoning_axon' ? 0x1e1c1a : 0x4b4743,
          transparent: true,
          opacity: 0.45,
        })
      );
      edges.position.y = blk.z0 + 0.12;
      scene.add(edges);
    }

    applyCamera(camPreset);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      controls.dispose();
      renderer.dispose();
      texWood?.dispose();
      texConc?.dispose();
      texFoam?.dispose();
    };
  }, [modelData, style, sunHour, showContext]);

  useEffect(() => {
    applyCamera(camPreset);
  }, [camPreset]);

  const captureStudioImage = (): string | null => {
    const r = rendererRef.current;
    if (!r) return null;
    const dataUrl = r.domElement.toDataURL('image/png');
    setCapturedUrl(dataUrl);
    return dataUrl;
  };

  const handleDownloadPng = async () => {
    const url = captureStudioImage();
    if (!url) return;
    const { saveDataUrlDownload } = await import('../utils/fileSave');
    const saved = saveDataUrlDownload(`${project.projectName || 'archplan'}_mass_model_${style}.png`, url);
    setStatus(saved ? `저장 완료 (${saved})` : '실측 3D 매스 모형 이미지(PNG) 저장 완료');
  };

  const handlePinToMoodboard = () => {
    const url = captureStudioImage();
    if (!url) return;
    const styleName = STYLE_OPTIONS.find((s) => s.id === style)?.label || style;
    onSaveRenderToMoodboard(url, `${project.projectName} · ${styleName} (${sunHour}시)`);
    setStatus('모형 이미지를 컨셉 무드보드 & 누적 자료실에 저장했습니다.');
  };

  return (
    <section className="surface p-5 space-y-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Box className="w-4 h-4 text-slate-800" strokeWidth={1.8} />
            <h3 className="text-[15px] font-semibold text-slate-900">
              실측 3D 매스스터디 모형 이미지 스튜디오 (오프라인 경량 엔진)
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-[#f6f4f0] border border-black/[0.08] text-[10.5px] font-medium text-slate-700">
              {modelData.sourceLabel}
            </span>
          </div>
          <p className="text-[12px] text-slate-500 mt-0.5">
            외부 생성형 AI와 달리 <strong>실제 스케치 치수(m)·층수·일조 그림자</strong>를 그대로 반영해 건축 모형 사진(PNG)을 1초 안에 제작합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handlePinToMoodboard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-black/[0.12] text-slate-800 text-xs font-medium hover:border-slate-900"
          >
            <Pin className="w-3.5 h-3.5" /> 무드보드·아카이브 저장
          </button>
          <button
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-900 text-[#f6f4f0] text-xs font-medium hover:bg-slate-800 lift"
          >
            <Download className="w-3.5 h-3.5" /> 모형 이미지(PNG) 저장
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setStyle(opt.id)}
              title={opt.desc}
              className={`px-3 py-1 rounded-full border font-medium transition ${
                style === opt.id
                  ? 'bg-slate-900 text-[#f6f4f0] border-slate-900'
                  : 'bg-white text-slate-600 border-black/[0.1] hover:border-slate-400'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-black/[0.04] p-0.5 rounded-full text-[11px]">
            {CAMERA_OPTIONS.map((c) => (
              <button
                key={c.id}
                onClick={() => setCamPreset(c.id)}
                className={`px-2.5 py-1 rounded-full font-medium transition ${
                  camPreset === c.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600">
            <Sun className="w-3.5 h-3.5 text-amber-600" />
            {sunHour}시
            <input
              type="range"
              min={9}
              max={17}
              step={1}
              value={sunHour}
              onChange={(e) => setSunHour(Number(e.target.value))}
              className="w-16 accent-slate-900"
            />
          </label>

          <label className="inline-flex items-center gap-1 text-[11.5px] text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showContext}
              onChange={(e) => setShowContext(e.target.checked)}
              className="accent-slate-900"
            />
            주변 맥락
          </label>

          {activeStudy && (
            <label className="inline-flex items-center gap-1 text-[11.5px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={useSketchMass}
                onChange={(e) => setUseSketchMass(e.target.checked)}
                className="accent-slate-900"
              />
              스케치 매스 우선
            </label>
          )}
        </div>
      </div>

      {/* 3D Studio Viewport */}
      <div className="relative rounded-2xl overflow-hidden border border-black/[0.08] bg-[#f4f1eb]">
        <div ref={mountRef} className="w-full h-[380px] cursor-grab active:cursor-grabbing" />
        <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-white/85 backdrop-blur-xs border border-black/[0.08] text-[10.5px] text-slate-600 pointer-events-none">
          드래그: 회전 · 휠/핀치: 확대 · 우클릭: 이동
        </div>
        <button
          onClick={() => applyCamera(camPreset)}
          className="absolute bottom-3 right-3 p-1.5 rounded-full bg-white/90 border border-black/[0.1] text-slate-700 hover:text-slate-900"
          title="카메라 시점 초기화"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {(status || capturedUrl) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-[#f6f4f0] rounded-xl px-3.5 py-2">
          <span className="inline-flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-emerald-700" />
            {status || '모형 스튜디오 스냅샷 준비됨'}
          </span>
          {capturedUrl && (
            <img src={capturedUrl} alt="캡처 미리보기" className="h-9 rounded-md border border-black/[0.1]" />
          )}
        </div>
      )}
    </section>
  );
};
