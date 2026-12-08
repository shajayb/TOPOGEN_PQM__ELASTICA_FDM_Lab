/**
 * TOPOGEN_FDM_Foundry — Procedural Photo-Realistic Studio Display Engine (ui/display/photo_studio.js)
 *
 * STRICT AIR-GAP: Pure UI display module. Zero external HDRI/image URLs.
 * 100% procedural Three.js (three@0.160.0) ES module:
 *  - PHOTO_MATERIALS & PHOTO_SWATCHES presets (Matte PLA, Silk PLA, Plaster, Brushed Steel)
 *  - Procedural HDR softbox PMREM studio environment map (overhead softbox, warm fill, cool rim, dark floor)
 *  - 3-point shadow-casting studio light rig (2048x2048 PCFSoftShadowMap) + soft ShadowMaterial catcher
 *  - Procedural Bambu Lab P1S Textured PEI Build Plate material (CanvasTexture micro-pebble)
 *  - World-space Y FDM layer-line GLSL shader modulation synced to layerHeightMm (UV-free, anti-aliased)
 */

import * as THREE from 'three';

export const PHOTO_MATERIALS = Object.freeze({
    matte_pla: Object.freeze({
        id: 'matte_pla',
        label: 'Matte PLA',
        roughness: 0.72,
        metalness: 0.0,
        clearcoat: 0.06,
        clearcoatRoughness: 0.55,
        sheen: 0.18,
        sheenRoughness: 0.75,
        envMapIntensity: 0.85,
        supportsLayerLines: true,
        layerStrength: 0.15,
        grainStrength: 0.035
    }),
    silk_pla: Object.freeze({
        id: 'silk_pla',
        label: 'Silk PLA',
        roughness: 0.24,
        metalness: 0.22,
        clearcoat: 0.72,
        clearcoatRoughness: 0.18,
        sheen: 0.35,
        sheenRoughness: 0.35,
        envMapIntensity: 1.35,
        supportsLayerLines: true,
        layerStrength: 0.22,
        grainStrength: 0.01
    }),
    gypsum_plaster: Object.freeze({
        id: 'gypsum_plaster',
        label: 'Plaster',
        roughness: 0.90,
        metalness: 0.0,
        clearcoat: 0.0,
        clearcoatRoughness: 0.90,
        sheen: 0.08,
        sheenRoughness: 0.90,
        envMapIntensity: 0.65,
        supportsLayerLines: false,
        layerStrength: 0.0,
        grainStrength: 0.075
    }),
    brushed_steel: Object.freeze({
        id: 'brushed_steel',
        label: 'Steel',
        roughness: 0.30,
        metalness: 0.88,
        clearcoat: 0.18,
        clearcoatRoughness: 0.28,
        sheen: 0.0,
        sheenRoughness: 0.50,
        envMapIntensity: 1.55,
        supportsLayerLines: false,
        layerStrength: 0.0,
        grainStrength: 0.025
    })
});

export const PHOTO_SWATCHES = Object.freeze([
    Object.freeze({ id: 'ivory', label: 'Ivory', hex: '#e8e4dc' }),
    Object.freeze({ id: 'charcoal', label: 'Charcoal', hex: '#2f343a' }),
    Object.freeze({ id: 'terracotta', label: 'Terracotta', hex: '#c86446' }),
    Object.freeze({ id: 'sage', label: 'Sage', hex: '#7c9082' }),
    Object.freeze({ id: 'bambu_green', label: 'Bambu Green', hex: '#00ae42' }),
    Object.freeze({ id: 'cobalt', label: 'Cobalt', hex: '#2b5ea8' })
]);

// ---------------------------------------------------------------------------
// Procedural Studio PMREM Environment Map (Zero External HDRI)
// ---------------------------------------------------------------------------

function buildStudioPMREMEnvironment(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x1f232b);

    const disposables = [];
    const addPanel = (w, h, colorRGB, pos, lookAt) => {
        const geo = new THREE.PlaneGeometry(w, h);
        const col = new THREE.Color(colorRGB[0], colorRGB[1], colorRGB[2]);
        const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
        envScene.add(mesh);
        disposables.push(geo, mat);
    };

    // Overhead main softbox (neutral-warm HDR luminance)
    addPanel(14, 10, [2.7, 2.65, 2.58], [0, 11, 0], [0, 0, 0]);
    // Warm key/fill softbox panel (front-right)
    addPanel(10, 8, [2.1, 1.88, 1.58], [10, 5.5, 7.5], [0, 1, 0]);
    // Cool rim light panel (back-left)
    addPanel(11, 7, [1.45, 1.72, 2.25], [-10, 6.0, -8.0], [0, 1, 0]);
    // Subtle studio side bounce card (front-left)
    addPanel(8, 6, [1.05, 1.08, 1.14], [-9, 3.0, 6.5], [0, 1, 0]);
    // Warm accent strip (back-right)
    addPanel(6, 5, [1.25, 1.15, 1.02], [8, 3.5, -8.5], [0, 1, 0]);
    // Dark studio floor bounce (controls underside grounding)
    addPanel(28, 28, [0.16, 0.18, 0.21], [0, -8, 0], [0, 0, 0]);

    const envRT = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
    }

    return { envRT, envMap: envRT.texture };
}

// ---------------------------------------------------------------------------
// Procedural Bambu Lab P1S Textured PEI Build Plate Material
// ---------------------------------------------------------------------------

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Generates a procedural Bambu Lab P1S Textured PEI Build Plate material
 * (dark charcoal-gold satin micro-pebble + subtle 256mm bed perimeter border).
 */
export function createBambuPEIMaterial() {
    if (typeof document === 'undefined') {
        return new THREE.MeshPhysicalMaterial({
            color: 0x262420,
            roughness: 0.58,
            metalness: 0.22,
            clearcoat: 0.12,
            clearcoatRoughness: 0.48
        });
    }

    const size = 512;
    const rng = mulberry32(25601);

    // 1. Albedo CanvasTexture (charcoal-gold satin PEI + micro-speckle + 256mm border)
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const cctx = colorCanvas.getContext('2d');

    // 2. Bump/Roughness CanvasTexture (high-frequency PEI pebble grain)
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bctx = bumpCanvas.getContext('2d');

    const cImg = cctx.createImageData(size, size);
    const bImg = bctx.createImageData(size, size);
    const cd = cImg.data;
    const bd = bImg.data;

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const n1 = rng();
            const n2 = rng();
            const pebble = (n1 * 0.65 + n2 * 0.35);
            const goldGlint = n1 > 0.92 ? 18 : 0;

            // Dark charcoal-bronze PEI tone
            cd[idx] = Math.min(255, Math.round(33 + pebble * 17 + goldGlint * 1.1));
            cd[idx + 1] = Math.min(255, Math.round(31 + pebble * 15 + goldGlint * 0.85));
            cd[idx + 2] = Math.min(255, Math.round(28 + pebble * 12 + goldGlint * 0.35));
            cd[idx + 3] = 255;

            const bv = Math.round(90 + pebble * 155);
            bd[idx] = bv;
            bd[idx + 1] = bv;
            bd[idx + 2] = bv;
            bd[idx + 3] = 255;
        }
    }
    cctx.putImageData(cImg, 0, 0);
    bctx.putImageData(bImg, 0, 0);

    // Subtle 256mm bed perimeter border & 32mm grid hairline ticks
    const pad = 10;
    cctx.strokeStyle = 'rgba(218, 182, 118, 0.34)';
    cctx.lineWidth = 2;
    cctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);

    // Subtle 16mm calibration cross-ticks along perimeter
    cctx.strokeStyle = 'rgba(218, 182, 118, 0.14)';
    cctx.lineWidth = 1;
    const cells = 8; // 32mm pitch on 256mm bed
    for (let i = 1; i < cells; i++) {
        const p = pad + ((size - pad * 2) * i) / cells;
        cctx.beginPath();
        cctx.moveTo(p, pad);
        cctx.lineTo(p, size - pad);
        cctx.moveTo(pad, p);
        cctx.lineTo(size - pad, p);
        cctx.stroke();
    }

    // Center crosshair
    const mid = size * 0.5;
    cctx.strokeStyle = 'rgba(218, 182, 118, 0.30)';
    cctx.lineWidth = 1.5;
    cctx.beginPath();
    cctx.moveTo(mid - 14, mid);
    cctx.lineTo(mid + 14, mid);
    cctx.moveTo(mid, mid - 14);
    cctx.lineTo(mid, mid + 14);
    cctx.stroke();

    // Subtle Bambu Lab P1S corner legend
    cctx.fillStyle = 'rgba(225, 198, 146, 0.45)';
    cctx.font = '600 13px Inter, Segoe UI, sans-serif';
    cctx.fillText('BAMBU LAB P1S  ·  TEXTURED PEI  ·  256×256 mm', pad + 10, size - pad - 10);

    const colorTex = new THREE.CanvasTexture(colorCanvas);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.anisotropy = 4;

    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    bumpTex.anisotropy = 4;

    const mat = new THREE.MeshPhysicalMaterial({
        map: colorTex,
        bumpMap: bumpTex,
        bumpScale: 0.0045,
        roughnessMap: bumpTex,
        roughness: 0.62,
        metalness: 0.24,
        clearcoat: 0.14,
        clearcoatRoughness: 0.48,
        envMapIntensity: 0.95
    });
    mat.userData.isPhotoStudioPEI = true;
    mat.userData.textures = [colorTex, bumpTex];
    return mat;
}

// ---------------------------------------------------------------------------
// Photo Studio Rig Factory (Lazy & Cached per Viewport)
// ---------------------------------------------------------------------------

/**
 * Lazily builds and caches the procedural Photo Studio environment, 3-point
 * shadow-casting light rig, soft ground shadow catcher, and Bambu P1S PEI plate material.
 */
export function createPhotoStudio(viewport) {
    if (!viewport || !viewport.renderer || !viewport.scene) {
        throw new Error('createPhotoStudio requires an initialized viewport with renderer and scene');
    }
    if (viewport._photoStudio) {
        return viewport._photoStudio;
    }

    const { envRT, envMap } = buildStudioPMREMEnvironment(viewport.renderer);

    const studioGroup = new THREE.Group();
    studioGroup.name = 'photo_studio_rig';
    studioGroup.visible = false;

    // 1. Key Light (warm-neutral softbox key with 2048x2048 PCFSoftShadowMap)
    const keyLight = new THREE.DirectionalLight(0xfff7ee, 2.25);
    keyLight.position.set(5.5, 9.5, 6.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 34;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.015;
    keyLight.shadow.radius = 3.0;
    studioGroup.add(keyLight);
    studioGroup.add(keyLight.target);

    // 2. Warm Fill Light (front-left/side fill, no shadow clutter)
    const fillLight = new THREE.DirectionalLight(0xffe6cc, 0.78);
    fillLight.position.set(-6.0, 4.5, 5.2);
    studioGroup.add(fillLight);

    // 3. Cool Rim Light (back-left edge separation)
    const rimLight = new THREE.DirectionalLight(0xcbe2ff, 0.98);
    rimLight.position.set(-4.5, 6.2, -7.5);
    studioGroup.add(rimLight);

    // 4. Soft studio hemisphere bounce
    const hemiLight = new THREE.HemisphereLight(0xf6f8fc, 0x3a3e46, 0.42);
    studioGroup.add(hemiLight);

    // 5. Soft ground shadow catcher plane (ShadowMaterial at Y = 0)
    const catcherGeo = new THREE.PlaneGeometry(40, 40);
    const catcherMat = new THREE.ShadowMaterial({
        color: 0x0f172a,
        opacity: 0.24,
        depthWrite: false
    });
    const shadowCatcher = new THREE.Mesh(catcherGeo, catcherMat);
    shadowCatcher.name = 'photo_shadow_catcher';
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = -0.001;
    shadowCatcher.receiveShadow = true;
    studioGroup.add(shadowCatcher);

    viewport.scene.add(studioGroup);

    const peiMaterial = createBambuPEIMaterial();

    const studio = {
        envRT,
        envMap,
        studioGroup,
        keyLight,
        fillLight,
        rimLight,
        hemiLight,
        shadowCatcher,
        peiMaterial,
        enabled: false,
        savedState: null,
        dispose() {
            if (studioGroup.parent) studioGroup.parent.remove(studioGroup);
            catcherGeo.dispose();
            catcherMat.dispose();
            envRT.dispose();
            if (peiMaterial.userData.textures) {
                for (const t of peiMaterial.userData.textures) t.dispose();
            }
            peiMaterial.dispose();
            if (viewport._photoStudio === studio) {
                viewport._photoStudio = null;
            }
        }
    };

    viewport._photoStudio = studio;
    return studio;
}

// ---------------------------------------------------------------------------
// Photo-Realistic Material Factory with World-Space Y FDM Layer Lines
// ---------------------------------------------------------------------------

/**
 * Creates a physically-shaded MeshPhysicalMaterial for Photo Studio display mode.
 * When showLayerLines is true (for matte_pla / silk_pla), injects a UV-free,
 * screen-space anti-aliased world-space Y sinusoidal micro-striation normal &
 * roughness modulation synced to layerHeightMm.
 */
export function createPhotoMaterial({
    preset = 'matte_pla',
    colorHex = '#e8e4dc',
    layerHeightMm = 0.20,
    showLayerLines = true,
    wireframe = false,
    sceneUnitsPerMm = 0.01
} = {}) {
    const spec = PHOTO_MATERIALS[preset] || PHOTO_MATERIALS.matte_pla;
    const enableLayers = Boolean(showLayerLines && spec.supportsLayerLines && !wireframe);
    const pitchWorld = Math.max(
        0.0012,
        (Number.isFinite(Number(layerHeightMm)) && Number(layerHeightMm) > 0 ? Number(layerHeightMm) : 0.20) *
        (Number.isFinite(Number(sceneUnitsPerMm)) && Number(sceneUnitsPerMm) > 0 ? Number(sceneUnitsPerMm) : 0.01)
    );

    const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(colorHex || '#e8e4dc'),
        roughness: spec.roughness,
        metalness: spec.metalness,
        clearcoat: spec.clearcoat,
        clearcoatRoughness: spec.clearcoatRoughness,
        sheen: spec.sheen,
        sheenRoughness: spec.sheenRoughness,
        sheenColor: new THREE.Color(colorHex || '#e8e4dc').lerp(new THREE.Color(0xffffff), 0.35),
        envMapIntensity: spec.envMapIntensity,
        side: THREE.DoubleSide,
        wireframe: Boolean(wireframe),
        transparent: false,
        depthTest: true,
        depthWrite: true
    });

    const uniforms = {
        uLayerPitch: { value: pitchWorld },
        uLayerStrength: { value: enableLayers ? spec.layerStrength : 0.0 },
        uGrainStrength: { value: wireframe ? 0.0 : spec.grainStrength }
    };

    mat.userData.photoPreset = spec.id;
    mat.userData.photoUniforms = uniforms;
    mat.userData.disposeOnClear = true;

    if (enableLayers || (!wireframe && spec.grainStrength > 0)) {
        const cacheKey = `topogen_photo_${spec.id}_${enableLayers ? 'layers' : 'smooth'}`;
        mat.customProgramCacheKey = () => cacheKey;

        mat.onBeforeCompile = (shader) => {
            shader.uniforms.uLayerPitch = uniforms.uLayerPitch;
            shader.uniforms.uLayerStrength = uniforms.uLayerStrength;
            shader.uniforms.uGrainStrength = uniforms.uGrainStrength;

            // Vertex: pass true world-space position (Y is vertical in Three.js Y-up world space)
            shader.vertexShader = shader.vertexShader
                .replace(
                    '#include <common>',
                    `#include <common>
varying vec3 vPhotoWorldPos;`
                )
                .replace(
                    '#include <worldpos_vertex>',
                    `#include <worldpos_vertex>
vec4 photoWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
    photoWp = instanceMatrix * photoWp;
#endif
photoWp = modelMatrix * photoWp;
vPhotoWorldPos = photoWp.xyz;`
                );

            // Fragment: anti-aliased horizontal FDM layer striations + subtle micro-grain
            shader.fragmentShader = shader.fragmentShader
                .replace(
                    '#include <common>',
                    `#include <common>
varying vec3 vPhotoWorldPos;
uniform float uLayerPitch;
uniform float uLayerStrength;
uniform float uGrainStrength;

float photoHash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}`
                )
                .replace(
                    '#include <roughnessmap_fragment>',
                    `#include <roughnessmap_fragment>
float photoPhase = vPhotoWorldPos.y / max(uLayerPitch, 0.0005);
float photoFw = max(fwidth(photoPhase), 0.0001);
float photoAA = clamp(1.0 - smoothstep(0.32, 0.92, photoFw), 0.0, 1.0);
float photoRidge = sin(photoPhase * 6.2831853);
float photoSlope = cos(photoPhase * 6.2831853);
float photoGrain = (photoHash31(floor(vPhotoWorldPos * 420.0)) - 0.5) * uGrainStrength;
roughnessFactor = clamp(
    roughnessFactor + photoRidge * (uLayerStrength * 0.35) * photoAA + photoGrain,
    0.06,
    0.98
);`
                )
                .replace(
                    '#include <normal_fragment_maps>',
                    `#include <normal_fragment_maps>
if (uLayerStrength > 0.001 && photoAA > 0.01) {
    // Perturb view-space normal along view-space vertical axis for physical layer-ridge highlights
    vec3 photoViewUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 photoTangentUp = photoViewUp - normal * dot(photoViewUp, normal);
    float photoTLen = length(photoTangentUp);
    if (photoTLen > 0.05) {
        normal = normalize(normal + (photoTangentUp / photoTLen) * (photoSlope * uLayerStrength * photoAA));
    }
}`
                );
        };
    }

    return mat;
}

// ---------------------------------------------------------------------------
// Studio State Toggle & Clean Restoration
// ---------------------------------------------------------------------------

/**
 * Fits the studio key-light shadow camera tightly around a world-space Box3
 * for crisp 2048x2048 contact shadows.
 */
export function fitPhotoShadowCamera(studio, box) {
    if (!studio || !studio.keyLight || !box || box.isEmpty()) return;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const radius = Math.max(1.2, Math.hypot(size.x, size.y, size.z) * 0.65);

    const key = studio.keyLight;
    key.target.position.copy(center);
    key.target.updateMatrixWorld();
    key.position.set(center.x + radius * 1.6, center.y + radius * 2.6, center.z + radius * 1.7);

    const cam = key.shadow.camera;
    cam.left = -radius * 1.35;
    cam.right = radius * 1.35;
    cam.top = radius * 1.35;
    cam.bottom = -radius * 1.35;
    cam.near = Math.max(0.1, radius * 0.2);
    cam.far = Math.max(18, radius * 8.0);
    cam.updateProjectionMatrix();
}

/**
 * Cleanly enables or disables Photo Studio Display Mode on the viewport.
 * When enabled === false, restores the exact original Studio-Light renderer,
 * tone mapping, environment, shadow map, and directional/hemisphere lights.
 */
export function applyPhotoStudioState(studio, viewport, enabled, opts = {}) {
    if (!studio || !viewport || !viewport.renderer || !viewport.scene) return;
    const renderer = viewport.renderer;
    const scene = viewport.scene;

    if (enabled) {
        if (!studio.savedState) {
            studio.savedState = {
                toneMapping: renderer.toneMapping,
                toneMappingExposure: renderer.toneMappingExposure,
                shadowMapEnabled: renderer.shadowMap.enabled,
                shadowMapType: renderer.shadowMap.type,
                sceneEnvironment: scene.environment,
                hemiVisible: viewport.hemiLight ? viewport.hemiLight.visible : true,
                dirVisible: viewport.dirLight ? viewport.dirLight.visible : true
            };
        }

        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = Number.isFinite(opts.exposure) ? opts.exposure : 1.08;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.shadowMap.needsUpdate = true;

        scene.environment = studio.envMap;
        studio.studioGroup.visible = true;

        if (viewport.hemiLight) viewport.hemiLight.visible = false;
        if (viewport.dirLight) viewport.dirLight.visible = false;

        if (studio.shadowCatcher) {
            studio.shadowCatcher.visible = opts.showShadowCatcher !== false;
            studio.shadowCatcher.position.y = Number.isFinite(opts.shadowCatcherY) ? opts.shadowCatcherY : -0.001;
        }

        if (opts.shadowBox) {
            fitPhotoShadowCamera(studio, opts.shadowBox);
        }

        studio.enabled = true;
    } else {
        studio.studioGroup.visible = false;
        if (studio.savedState) {
            renderer.toneMapping = studio.savedState.toneMapping;
            renderer.toneMappingExposure = studio.savedState.toneMappingExposure;
            renderer.shadowMap.enabled = studio.savedState.shadowMapEnabled;
            renderer.shadowMap.type = studio.savedState.shadowMapType;
            scene.environment = studio.savedState.sceneEnvironment;
            if (viewport.hemiLight) viewport.hemiLight.visible = studio.savedState.hemiVisible;
            if (viewport.dirLight) viewport.dirLight.visible = studio.savedState.dirVisible;
        } else {
            renderer.toneMapping = THREE.NoToneMapping;
            renderer.toneMappingExposure = 1.0;
            renderer.shadowMap.enabled = false;
            scene.environment = null;
            if (viewport.hemiLight) viewport.hemiLight.visible = true;
            if (viewport.dirLight) viewport.dirLight.visible = true;
        }
        studio.enabled = false;
    }
}
