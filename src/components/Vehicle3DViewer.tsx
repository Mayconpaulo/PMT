import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Box, Info, RotateCcw, Image as ImageIcon } from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import { VehicleStageImage } from './VehicleStageImage';

interface Vehicle3DViewerProps {
  categoryName: string;
  categorySlug: string;
  fallbackImageUrl?: string | null;
  model3dUrl?: string | null;
  model3dPreset?: string | null;
}

const isSoftwareGl = (() => {
  if (typeof document === 'undefined') return false;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
})();

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Multi-part technical silhouette vehicle volume used ONLY when the user explicitly
 * activates the interactive 3D engine preview before uploading official .glb/.gltf files.
 */
function buildTechnicalVehicleSilhouette(preset: string): THREE.Group {
  const group = new THREE.Group();
  const isCivil = preset === 'civil';
  const isTruck = preset === '5ton' || preset === 'apoio';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: isCivil ? 0x383e45 : 0x444f38,
    roughness: isCivil ? 0.36 : 0.78,
    metalness: isCivil ? 0.45 : 0.14,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: preset === 'apoio' ? 0x3b4432 : 0x515d43,
    roughness: 0.9,
    metalness: 0.05,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e2226,
    roughness: 0.52,
    metalness: 0.55,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181a,
    roughness: 0.92,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1d262d,
    roughness: 0.15,
    metalness: 0.7,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xe6e8ea,
    emissive: 0x9aa4ad,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.2,
  });

  const addWheel = (x: number, y: number, z: number, r: number, w: number) => {
    const wheelGroup = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wheelGroup.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.54, r * 0.54, w + 0.02, 16),
      darkMetalMat
    );
    rim.rotation.z = Math.PI / 2;
    wheelGroup.add(rim);

    wheelGroup.position.set(x, y, z);
    group.add(wheelGroup);
  };

  if (isTruck) {
    // Chassis frame
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.24, 4.4), darkMetalMat);
    chassis.position.set(0, 0.68, 0);
    chassis.castShadow = true;
    group.add(chassis);

    // Cab
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.66, 1.18, 1.35), bodyMat);
    cab.position.set(0, 1.38, 1.15);
    cab.castShadow = true;
    group.add(cab);

    // Hood
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.64, 0.95), bodyMat);
    hood.position.set(0, 1.12, 2.05);
    hood.castShadow = true;
    group.add(hood);

    // Windshield
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.5, 0.06), glassMat);
    windshield.position.set(0, 1.62, 1.83);
    group.add(windshield);

    // Cargo body / shelter
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(1.74, preset === 'apoio' ? 1.52 : 1.42, 2.65),
      canopyMat
    );
    cargo.position.set(0, 1.54, -0.92);
    cargo.castShadow = true;
    group.add(cargo);

    // Front bumper
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.24, 0.24), darkMetalMat);
    bumper.position.set(0, 0.78, 2.52);
    group.add(bumper);

    // Headlights
    const hlL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 14), lampMat);
    hlL.rotation.x = Math.PI / 2;
    hlL.position.set(-0.56, 1.1, 2.52);
    const hlR = hlL.clone();
    hlR.position.x = 0.56;
    group.add(hlL, hlR);

    addWheel(-0.84, 0.48, 1.62, 0.48, 0.34);
    addWheel(0.84, 0.48, 1.62, 0.48, 0.34);
    addWheel(-0.84, 0.48, -1.25, 0.48, 0.34);
    addWheel(0.84, 0.48, -1.25, 0.48, 0.34);
  } else if (isCivil) {
    // Institutional pickup body
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.62, 3.85), bodyMat);
    lowerBody.position.set(0, 0.82, 0);
    lowerBody.castShadow = true;
    group.add(lowerBody);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.64, 1.65), bodyMat);
    cabin.position.set(0, 1.4, 0.15);
    cabin.castShadow = true;
    group.add(cabin);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.48, 0.06), glassMat);
    windshield.position.set(0, 1.4, 1.0);
    windshield.rotation.x = -0.34;
    group.add(windshield);

    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 1.38), glassMat);
    sideGlass.position.set(0, 1.4, 0.12);
    group.add(sideGlass);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.34, 0.1), darkMetalMat);
    grille.position.set(0, 0.86, 1.92);
    group.add(grille);

    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), lampMat);
    hlL.position.set(-0.62, 0.9, 1.93);
    const hlR = hlL.clone();
    hlR.position.x = 0.62;
    group.add(hlL, hlR);

    addWheel(-0.82, 0.38, 1.22, 0.38, 0.28);
    addWheel(0.82, 0.38, 1.22, 0.38, 0.28);
    addWheel(-0.82, 0.38, -1.18, 0.38, 0.28);
    addWheel(0.82, 0.38, -1.18, 0.38, 0.28);
  } else if (preset === 'blindado' || preset === 'blindados') {
    // VBTP-MR Guarani 6x6 armored hull + REMAX turret silhouette
    const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 4.7), bodyMat);
    lowerHull.position.set(0, 1.02, 0);
    lowerHull.castShadow = true;
    group.add(lowerHull);

    const upperHull = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.62, 4.15), bodyMat);
    upperHull.position.set(0, 1.62, -0.15);
    upperHull.castShadow = true;
    group.add(upperHull);

    const noseSlope = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.56, 0.95), bodyMat);
    noseSlope.position.set(0, 1.38, 2.02);
    noseSlope.rotation.x = 0.42;
    noseSlope.castShadow = true;
    group.add(noseSlope);

    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.38, 16), darkMetalMat);
    turretBase.position.set(0, 2.12, 0.25);
    turretBase.castShadow = true;
    group.add(turretBase);

    const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.45, 12), darkMetalMat);
    gunBarrel.rotation.x = Math.PI / 2;
    gunBarrel.position.set(0, 2.24, 1.05);
    group.add(gunBarrel);

    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), lampMat);
    hlL.position.set(-0.74, 1.44, 2.42);
    const hlR = hlL.clone();
    hlR.position.x = 0.74;
    group.add(hlL, hlR);

    addWheel(-1.08, 0.52, 1.55, 0.52, 0.4);
    addWheel(1.08, 0.52, 1.55, 0.52, 0.4);
    addWheel(-1.08, 0.52, 0.0, 0.52, 0.4);
    addWheel(1.08, 0.52, 0.0, 0.52, 0.4);
    addWheel(-1.08, 0.52, -1.55, 0.52, 0.4);
    addWheel(1.08, 0.52, -1.55, 0.52, 0.4);
  } else {
    // Marrua 4x4 tactical jeep silhouette
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.68, 3.35), bodyMat);
    hull.position.set(0, 0.88, 0);
    hull.castShadow = true;
    group.add(hull);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.72, 2.0), canopyMat);
    canopy.position.set(0, 1.54, -0.45);
    canopy.castShadow = true;
    group.add(canopy);

    const windshieldFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.56, 0.08), darkMetalMat);
    windshieldFrame.position.set(0, 1.5, 0.58);
    windshieldFrame.rotation.x = -0.15;
    group.add(windshieldFrame);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.44, 0.1), glassMat);
    windshield.position.set(0, 1.5, 0.59);
    windshield.rotation.x = -0.15;
    group.add(windshield);

    const bullbar = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.38, 0.16), darkMetalMat);
    bullbar.position.set(0, 0.88, 1.74);
    group.add(bullbar);

    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), lampMat);
    hlL.position.set(-0.56, 0.96, 1.69);
    const hlR = hlL.clone();
    hlR.position.x = 0.56;
    group.add(hlL, hlR);

    addWheel(-0.82, 0.42, 1.05, 0.42, 0.3);
    addWheel(0.82, 0.42, 1.05, 0.42, 0.3);
    addWheel(-0.82, 0.42, -1.05, 0.42, 0.3);
    addWheel(0.82, 0.42, -1.05, 0.42, 0.3);
  }

  return group;
}

export const Vehicle3DViewer: React.FC<Vehicle3DViewerProps> = ({
  categoryName,
  categorySlug,
  fallbackImageUrl,
  model3dUrl,
  model3dPreset,
}) => {
  const hasRealGlb = Boolean(model3dUrl);
  const [viewMode, setViewMode] = useState<'glb' | 'static' | 'engine_preview'>(
    hasRealGlb ? 'glb' : 'static'
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingGlb, setLoadingGlb] = useState(false);
  const [showSpecs, setShowSpecs] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const resetCameraRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setViewMode(model3dUrl ? 'glb' : 'static');
    setLoadError(null);
  }, [model3dUrl, categorySlug]);

  useEffect(() => {
    if (viewMode === 'static') return;
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 360;

    const scene = new THREE.Scene();
    // Transparent background: scene.background intentionally null

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    const initialPos = new THREE.Vector3(4.3, 2.05, 4.7);
    const initialTarget = new THREE.Vector3(0, 0.85, 0);
    camera.position.copy(initialPos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.replaceChildren();
    container.appendChild(renderer.domElement);

    // Subtle studio reflection environment without any visible background
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Discreet 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0xdce3ec, 0x2a2e28, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ea, 1.45);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbcc8d8, 0.55);
    fillLight.position.set(-5, 4, -3);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xd5dfcc, 0.45);
    rimLight.position.set(0, 4, -6);
    scene.add(rimLight);

    // Contact shadow plane — strictly transparent alpha gradient, NO visible floor or pedestal
    const shadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 5.6),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.65,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.01;
    scene.add(shadowPlane);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 2.6;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minPolarAngle = Math.PI * 0.12;
    controls.target.copy(initialTarget);
    controls.update();

    let renderBusy = false;
    let renderDirty = false;
    let resetAnimating = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        if (resetAnimating) {
          camera.position.lerp(initialPos, 0.14);
          controls.target.lerp(initialTarget, 0.14);
          if (
            camera.position.distanceTo(initialPos) < 0.03 &&
            controls.target.distanceTo(initialTarget) < 0.03
          ) {
            camera.position.copy(initialPos);
            controls.target.copy(initialTarget);
            resetAnimating = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      resetAnimating = false;
    });

    resetCameraRef.current = () => {
      if (isSoftwareGl) {
        camera.position.copy(initialPos);
        controls.target.copy(initialTarget);
        controls.update();
        requestRender();
      } else {
        resetAnimating = true;
        requestRender();
      }
    };

    let activeModel: THREE.Object3D | null = null;

    if (viewMode === 'glb' && model3dUrl) {
      setLoadingGlb(true);
      setLoadError(null);
      const loader = new GLTFLoader();
      loader.load(
        resolveApiUrl(model3dUrl),
        (gltf) => {
          if (disposed) return;
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const scale = 3.8 / maxDim;
          model.scale.setScalar(scale);

          // Recompute bounds after scaling and seat tires cleanly at Y = 0
          const scaledBox = new THREE.Box3().setFromObject(model);
          const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
          model.position.x -= scaledCenter.x;
          model.position.z -= scaledCenter.z;
          model.position.y -= scaledBox.min.y;

          model.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              mesh.castShadow = !isSoftwareGl;
              mesh.receiveShadow = false;
            }
          });

          activeModel = model;
          scene.add(model);
          setLoadingGlb(false);
          requestRender();
        },
        undefined,
        () => {
          if (disposed) return;
          setLoadingGlb(false);
          setLoadError(
            'Não foi possível carregar o arquivo 3D (.glb/.gltf) configurado. Exibindo imagem estática transparente.'
          );
          setViewMode('static');
        }
      );
    } else if (viewMode === 'engine_preview') {
      const silhouette = buildTechnicalVehicleSilhouette(model3dPreset || 'marrua');
      activeModel = silhouette;
      scene.add(silhouette);
      requestRender();
    }

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(container);
    requestRender();

    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      controls.dispose();
      shadowTex.dispose();
      envTex.dispose();
      if (activeModel) {
        activeModel.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material?.dispose();
          }
        });
      }
      renderer.dispose();
    };
  }, [viewMode, model3dUrl, model3dPreset]);

  return (
    <div className="relative rounded-sm border border-white/[0.07] bg-[#0B0D10] overflow-hidden">
      {/* Main transparent stage */}
      <div className="relative h-[310px] sm:h-[380px] lg:h-[430px] w-full flex items-center justify-center">
        {viewMode === 'static' ? (
          <div className="flex flex-col items-center justify-center w-full h-full select-none">
            {fallbackImageUrl ? (
              <VehicleStageImage
                src={fallbackImageUrl}
                alt={`Imagem estática da categoria ${categoryName}`}
                size="dossier"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-[#8D96A0]">
                <ImageIcon className="w-10 h-10 opacity-50" />
                <span className="text-sm">Sem imagem configurada para {categoryName}</span>
              </div>
            )}
          </div>
        ) : (
          <div
            ref={containerRef}
            className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
            aria-label={`Visualizador 3D interativo da categoria ${categoryName}`}
          />
        )}

        {loadingGlb && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0B0D10]/80">
            <span className="text-sm text-[#C8D0D8]">Carregando modelo 3D (.glb)...</span>
          </div>
        )}
      </div>

      {/* Honest technical bar + interactive controls (no backdrop-blur over WebGL) */}
      <div className="border-t border-white/[0.07] bg-[#090B0D] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#9BA3AC] flex items-center gap-2 flex-wrap">
          {viewMode === 'glb' && (
            <>
              <span className="font-medium text-[#DDE2E7]">Modelo 3D oficial (GLB/GLTF)</span>
              <span aria-hidden="true">·</span>
              <span>Arraste para girar 360° e use pinça ou scroll para zoom</span>
            </>
          )}
          {viewMode === 'static' && (
            <>
              <span className="font-medium text-[#DDE2E7]">
                Imagem estática transparente (alternativa ao 3D)
              </span>
              <span aria-hidden="true">·</span>
              <span>Nenhum arquivo .glb/.gltf vinculado a {categoryName}</span>
            </>
          )}
          {viewMode === 'engine_preview' && (
            <>
              <span className="font-medium text-[#DDE2E7]">
                Prévia do motor Three.js (silhueta técnica genérica)
              </span>
              <span aria-hidden="true">·</span>
              <span>Substituível por arquivo .glb/.gltf real em Configurações</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {viewMode !== 'static' && (
            <button
              type="button"
              onClick={() => resetCameraRef.current?.()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-white/10 bg-[#101317] text-[#E4E8EC] hover:bg-[#181C22] transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Posição inicial
            </button>
          )}

          {!hasRealGlb && (
            <button
              type="button"
              onClick={() =>
                setViewMode((prev) => (prev === 'static' ? 'engine_preview' : 'static'))
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-[#7E965C]/50 bg-[#5B7042]/20 text-[#CBD9BC] hover:bg-[#5B7042]/35 transition-colors whitespace-nowrap shrink-0"
            >
              <Box className="w-3.5 h-3.5" />
              {viewMode === 'static' ? 'Testar motor 3D' : 'Voltar à imagem PNG'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSpecs((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-sm border border-white/10 text-[#9BA3AC] hover:text-[#ECEFF2] hover:bg-white/[0.04] transition-colors whitespace-nowrap shrink-0"
          >
            <Info className="w-3.5 h-3.5" />
            Integração GLB
          </button>
        </div>
      </div>

      {loadError && (
        <div className="px-4 py-2.5 text-xs text-amber-300 bg-amber-950/30 border-t border-amber-500/20">
          {loadError}
        </div>
      )}

      {showSpecs && (
        <div className="px-4 py-3 text-xs text-[#A9B2BC] bg-[#070809] border-t border-white/[0.07] space-y-1.5">
          <p className="text-[#E4E8EC] font-medium">
            Como inserir o modelo 3D real da categoria {categoryName}:
          </p>
          <p>
            1. Envie um arquivo <code className="font-mono-num text-[#CBD9BC]">.glb</code> ou{' '}
            <code className="font-mono-num text-[#CBD9BC]">.gltf</code> diretamente em{' '}
            <span className="text-[#E4E8EC]">Configurações → Categorias</span>, ou adicione{' '}
            <code className="font-mono-num text-[#CBD9BC]">/public/models/{categorySlug}.glb</code>{' '}
            no projeto.
          </p>
          <p>
            2. Exporte apenas a viatura isolada (sem chão, pedestal ou cenário), com a base dos pneus em{' '}
            <code className="font-mono-num text-[#CBD9BC]">Y = 0</code>. O visualizador aplica fundo
            transparente (<code className="font-mono-num">alpha: true</code>), sombra de contato e
            carregamento sob demanda.
          </p>
        </div>
      )}
    </div>
  );
};
