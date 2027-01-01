import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { getSector, type SectorDef } from '../data/sectors';
import {
  makeContactShadowTexture,
  makeHexGridTexture,
  makeNebulaTexture,
  makeParticleSprite,
  makeStarSprite,
} from './TextureGenerator';
import { clamp } from './constants';

const NEBULA_HUES = [195, 275, 25, 215, 320];

/** Colours that are interpolated when the sector changes */
interface Palette {
  fog: THREE.Color; ambient: THREE.Color; hemiSky: THREE.Color; hemiGround: THREE.Color;
  key: THREE.Color; star: THREE.Color; dust: THREE.Color; nebula: THREE.Color[];
}

function paletteOf(s: SectorDef): Palette {
  return {
    fog: new THREE.Color(s.fog), ambient: new THREE.Color(s.ambient), hemiSky: new THREE.Color(s.hemiSky),
    hemiGround: new THREE.Color(s.hemiGround), key: new THREE.Color(s.keyLight), star: new THREE.Color(s.star),
    dust: new THREE.Color(s.dust), nebula: s.nebula.map((c) => new THREE.Color(c)),
  };
}

export type QualityLevel = 'low' | 'medium' | 'high';

/** hangar platform hex-grid opacity (matte, very dim) */
const GRID_OPACITY = 0.03;

const HANGAR_REFLECTOR_SHADER = {
  name: 'HangarReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec2 vLocalUv;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vLocalUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    varying vec2 vLocalUv;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec4 base = texture2DProj(tDiffuse, vUv);
      float dist = length(vLocalUv - vec2(0.5)) * 2.0;
      float radialFade = smoothstep(1.0, 0.35, dist);
      vec3 col = mix(color, base.rgb * 0.85, 0.16 * radialFade);
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export class Environment {
  readonly group = new THREE.Group();
  readonly ambient: THREE.AmbientLight;
  readonly hemi: THREE.HemisphereLight;
  readonly key: THREE.DirectionalLight;
  readonly rimDir: THREE.DirectionalLight;
  readonly rim: THREE.PointLight;
  readonly platform = new THREE.Group();

  private stars: THREE.Points;
  private starPos: Float32Array;
  private starDepth: Float32Array;
  private streaks: THREE.InstancedMesh;
  private streakPos: Float32Array; // x,y,z,depth per streak
  private dust: THREE.Points;
  private dustPos: Float32Array;
  private nebulae: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; spin: number }[] = [];
  readonly fog: THREE.Fog;
  private sectorIndex = 0;
  private from: Palette;
  private to: Palette;
  private fromFog: [number, number];
  private toFog: [number, number];
  private blend = 1;
  private platformRings: THREE.Mesh[] = [];
  private hexPlane: THREE.Mesh;
  private reflector: Reflector;
  private reflectorEnabled = true;
  private contactShadow: THREE.Mesh;
  private pillar: THREE.Mesh;
  private depthHiddenCache: { obj: THREE.Object3D; vis: boolean }[] | null = null;
  private time = 0;
  private readonly starCount: number;
  private readonly streakCount: number;
  private readonly dustCount: number;

  constructor(scene: THREE.Scene, quality: QualityLevel, maxSamples = 2) {
    this.starCount = quality === 'low' ? 700 : quality === 'medium' ? 1200 : 1900;
    this.streakCount = quality === 'low' ? 160 : quality === 'medium' ? 320 : 520;
    this.dustCount = quality === 'low' ? 150 : quality === 'medium' ? 300 : 480;

    // ── lights ───────────────────────────────────────────────────────────────
    this.ambient = new THREE.AmbientLight('#1b2a44', 0.5);
    this.hemi = new THREE.HemisphereLight('#4f7fb8', '#0b1020', 0.55);
    this.key = new THREE.DirectionalLight('#bcd8ff', 1.0);
    this.key.position.set(6, 10, 8);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 40;
    this.key.shadow.camera.left = -8;
    this.key.shadow.camera.right = 8;
    this.key.shadow.camera.top = 8;
    this.key.shadow.camera.bottom = -8;
    this.key.shadow.bias = -0.0005;
    this.key.shadow.radius = 4;
    this.rimDir = new THREE.DirectionalLight('#7dd3fc', 0.65);
    this.rimDir.position.set(-4, 7, -14);
    this.rimDir.castShadow = false;
    this.rim = new THREE.PointLight('#38bdf8', 0, 22, 1.6);
    scene.add(this.ambient, this.hemi, this.key, this.rimDir, this.rim);

    this.fog = new THREE.Fog('#060a13', 60, 230);
    scene.fog = this.fog;

    // ── far stars (UNTOUCHED GAMEPLAY BACKGROUND) ────────────────────────────
    const starGeo = new THREE.BufferGeometry();
    this.starPos = new Float32Array(this.starCount * 3);
    this.starDepth = new Float32Array(this.starCount);
    const starCol = new Float32Array(this.starCount * 3);
    for (let i = 0; i < this.starCount; i++) {
      this.starPos[i * 3] = (Math.random() - 0.5) * 170;
      this.starPos[i * 3 + 1] = (Math.random() - 0.5) * 100;
      this.starPos[i * 3 + 2] = -260 + Math.random() * 275;
      this.starDepth[i] = 0.15 + Math.random() * 0.85;
      const b = 0.45 + Math.random() * 0.55;
      starCol[i * 3] = b; starCol[i * 3 + 1] = b; starCol[i * 3 + 2] = b;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(this.starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      size: 1.15, map: makeStarSprite(), vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    }));
    this.stars.frustumCulled = false;
    this.group.add(this.stars);

    // ── warp streaks (instanced thin quads stretched along z) ───────────────
    this.streakPos = new Float32Array(this.streakCount * 4);
    for (let i = 0; i < this.streakCount; i++) {
      this.streakPos[i * 4] = (Math.random() - 0.5) * 120;
      this.streakPos[i * 4 + 1] = (Math.random() - 0.5) * 70;
      this.streakPos[i * 4 + 2] = -260 + Math.random() * 275;
      this.streakPos[i * 4 + 3] = 0.5 + Math.random() * 0.8;
    }
    this.streaks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: '#dbeafe', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      this.streakCount,
    );
    this.streaks.frustumCulled = false;
    this.group.add(this.streaks);

    // ── near dust for parallax ───────────────────────────────────────────────
    const dustGeo = new THREE.BufferGeometry();
    this.dustPos = new Float32Array(this.dustCount * 3);
    for (let i = 0; i < this.dustCount; i++) {
      this.dustPos[i * 3] = (Math.random() - 0.5) * 60;
      this.dustPos[i * 3 + 1] = (Math.random() - 0.5) * 36;
      this.dustPos[i * 3 + 2] = -120 + Math.random() * 135;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      size: 0.16, map: makeParticleSprite(), color: '#7fb4e8', transparent: true, opacity: 0.6,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    }));
    this.dust.frustumCulled = false;
    this.group.add(this.dust);

    // ── nebula clouds ────────────────────────────────────────────────────────
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: makeNebulaTexture(NEBULA_HUES[i % NEBULA_HUES.length]), transparent: true, opacity: 0.32,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(150, 95), mat);
      const side = i % 2 === 0 ? -1 : 1;
      mesh.position.set(side * (30 + (i % 3) * 22), (i % 3 - 1) * 26, -150 - i * 9);
      mesh.rotation.z = Math.random() * Math.PI * 2;
      this.nebulae.push({ mesh, mat, spin: (Math.random() - 0.5) * 0.02 });
      this.group.add(mesh);
    }

    // ── hangar platform (showcase only) ─────────────────────────────────────
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.9, 0.32, 56),
      new THREE.MeshStandardMaterial({ color: '#0D141F', metalness: 0.4, roughness: 0.55, emissive: '#73B3CE', emissiveIntensity: 0.02 }),
    );
    disc.receiveShadow = true;
    disc.position.y = -0.16;
    this.platform.add(disc);

    // Subtle matte planar floor reflection (guarded against DepthPass / low quality / hidden platform)
    this.reflector = new Reflector(new THREE.CircleGeometry(3.36, 56), {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x0d141f,
      multisample: Math.min(2, maxSamples),
      shader: HANGAR_REFLECTOR_SHADER,
    });
    const origBeforeRender = this.reflector.onBeforeRender;
    this.reflector.onBeforeRender = (renderer, s, camera, geometry, material, group) => {
      if (!this.reflectorEnabled || !this.platform.visible || !!s.overrideMaterial) return;
      origBeforeRender.call(this.reflector, renderer, s, camera, geometry, material, group);
    };
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.y = 0.002;
    this.platform.add(this.reflector);

    // Baked contact shadow directly under hovering ship
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 4.4),
      new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.004;
    this.platform.add(this.contactShadow);

    // "Tactical Aerospace Telemetry" (DESIGN.md): the calibration grid is barely there — it must not
    // outshine the ship or bury the starfield. Environment.update() animates the opacity around GRID_OPACITY.
    this.hexPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 6.8),
      new THREE.MeshBasicMaterial({ map: makeHexGridTexture('#73B3CE'), transparent: true, opacity: GRID_OPACITY, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.hexPlane.rotation.x = -Math.PI / 2;
    this.hexPlane.position.y = 0.005;
    this.platform.add(this.hexPlane);

    const ringMat = new THREE.MeshStandardMaterial({ color: '#16202F', metalness: 0.6, roughness: 0.4, emissive: '#73B3CE', emissiveIntensity: 0.16 });
    for (let i = 0; i < 3; i++) {
      const r = 3.6 - i * 0.45;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 8, 96), ringMat);
      ring.rotation.x = Math.PI / 2 + (i === 1 ? 0.25 : i === 2 ? -0.18 : 0);
      ring.position.y = 0.05 + i * 0.12;
      this.platformRings.push(ring);
      this.platform.add(ring);
    }
    this.pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 3.4, 7, 40, 1, true),
      new THREE.MeshBasicMaterial({ color: '#73B3CE', transparent: true, opacity: 0.02, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.pillar.position.y = 3.3;
    this.platform.add(this.pillar);
    this.platform.visible = false;
    this.group.add(this.platform);

    scene.add(this.group);

    this.from = paletteOf(getSector(0));
    this.to = this.from;
    this.fromFog = [getSector(0).fogNear, getSector(0).fogFar];
    this.toFog = this.fromFog;
    this.applyPalette(this.to, this.toFog);
  }

  get sector(): number {
    return this.sectorIndex;
  }

  setSector(index: number): void {
    index = clamp(index, 0, 3);
    if (index === this.sectorIndex) return;
    this.sectorIndex = index;
    this.from = this.snapshot();
    this.fromFog = [this.fog.near, this.fog.far];
    this.to = paletteOf(getSector(index));
    this.toFog = [getSector(index).fogNear, getSector(index).fogFar];
    this.blend = 0;
  }

  private snapshot(): Palette {
    const n = this.nebulae.map((n) => n.mat.color.clone());
    return {
      fog: this.fog.color.clone(), ambient: this.ambient.color.clone(), hemiSky: this.hemi.color.clone(),
      hemiGround: this.hemi.groundColor.clone(), key: this.key.color.clone(), star: (this.stars.material as THREE.PointsMaterial).color.clone(),
      dust: (this.dust.material as THREE.PointsMaterial).color.clone(), nebula: n,
    };
  }

  private applyPalette(p: Palette, fogRange: [number, number]): void {
    this.fog.color.copy(p.fog);
    this.ambient.color.copy(p.ambient);
    this.hemi.color.copy(p.hemiSky);
    this.hemi.groundColor.copy(p.hemiGround);
    this.key.color.copy(p.key);
    (this.stars.material as THREE.PointsMaterial).color.copy(p.star);
    (this.dust.material as THREE.PointsMaterial).color.copy(p.dust);
    (this.streaks.material as THREE.MeshBasicMaterial).color.copy(p.star);
    this.nebulae.forEach((n, i) => n.mat.color.copy(p.nebula[i % p.nebula.length]).lerp(WHITE, 0.25));
    this.fog.near = fogRange[0];
    this.fog.far = fogRange[1];
  }

  showPlatform(on: boolean): void {
    this.platform.visible = on;
  }

  setReflectorEnabled(on: boolean): void {
    this.reflectorEnabled = on;
    this.reflector.visible = on;
  }

  setContactShadow(shipY: number, visible: boolean): void {
    this.contactShadow.visible = visible;
    if (!visible) return;
    const lift = Math.max(0, shipY - 0.4);
    const scale = 1 + lift * 0.25;
    this.contactShadow.scale.set(scale, scale, 1);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = clamp(0.52 - lift * 0.14, 0.25, 0.56);
  }

  setBokehDepthHidden(hide: boolean): void {
    if (hide) {
      if (this.depthHiddenCache) return;
      const targets: THREE.Object3D[] = [
        this.stars, this.streaks, this.dust,
        this.hexPlane, this.pillar, this.contactShadow,
        ...this.nebulae.map((n) => n.mesh),
      ];
      this.depthHiddenCache = targets.map((obj) => {
        const vis = obj.visible;
        obj.visible = false;
        return { obj, vis };
      });
    } else if (this.depthHiddenCache) {
      for (const entry of this.depthHiddenCache) entry.obj.visible = entry.vis;
      this.depthHiddenCache = null;
    }
  }

  update(dt: number, worldSpeed: number, warp: number): void {
    this.time += dt;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 2.5);
      const t = this.blend * this.blend * (3 - 2 * this.blend); // smoothstep
      const mix = (a: THREE.Color, b: THREE.Color): THREE.Color => a.clone().lerp(b, t);
      this.applyPalette({
        fog: mix(this.from.fog, this.to.fog), ambient: mix(this.from.ambient, this.to.ambient),
        hemiSky: mix(this.from.hemiSky, this.to.hemiSky), hemiGround: mix(this.from.hemiGround, this.to.hemiGround),
        key: mix(this.from.key, this.to.key), star: mix(this.from.star, this.to.star), dust: mix(this.from.dust, this.to.dust),
        nebula: this.from.nebula.map((c, i) => mix(c, this.to.nebula[i % this.to.nebula.length])),
      }, [this.fromFog[0] + (this.toFog[0] - this.fromFog[0]) * t, this.fromFog[1] + (this.toFog[1] - this.fromFog[1]) * t]);
    }

    const s = getSector(this.sectorIndex);
    const spd = worldSpeed * s.warp * (1 + warp * 0.8);

    // stars
    const p = this.starPos;
    for (let i = 0; i < this.starCount; i++) {
      p[i * 3 + 2] += spd * this.starDepth[i] * 0.35 * dt;
      if (p[i * 3 + 2] > 15) p[i * 3 + 2] -= 275;
    }
    (this.stars.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.stars.material as THREE.PointsMaterial).size = 0.9 + warp * 0.5;

    // streaks
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const sp = this.streakPos;
    const len = clamp(0.4 + spd * 0.045, 0.5, 3.4) * (1 + warp * 1.6);
    for (let i = 0; i < this.streakCount; i++) {
      const depth = sp[i * 4 + 3];
      sp[i * 4 + 2] += spd * depth * 0.9 * dt;
      if (sp[i * 4 + 2] > 15) sp[i * 4 + 2] -= 275;
      pos.set(sp[i * 4], sp[i * 4 + 1], sp[i * 4 + 2]);
      scl.set(0.035 + warp * 0.03, len * depth, 1);
      m.compose(pos, q, scl);
      this.streaks.setMatrixAt(i, m);
    }
    this.streaks.instanceMatrix.needsUpdate = true;
    (this.streaks.material as THREE.MeshBasicMaterial).opacity = 0.28 + warp * 0.45;

    // dust
    const d = this.dustPos;
    for (let i = 0; i < this.dustCount; i++) {
      d[i * 3 + 2] += spd * 1.1 * dt;
      if (d[i * 3 + 2] > 15) {
        d[i * 3 + 2] -= 135;
        d[i * 3] = (Math.random() - 0.5) * 60;
        d[i * 3 + 1] = (Math.random() - 0.5) * 36;
      }
    }
    (this.dust.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // nebula
    for (const n of this.nebulae) {
      n.mesh.rotation.z += n.spin * dt;
      n.mat.opacity = 0.28 + Math.sin(this.time * 0.25 + n.mesh.position.x) * 0.05;
    }

    // platform
    if (this.platform.visible) {
      this.platformRings.forEach((r, i) => { r.rotation.z += dt * (0.25 + i * 0.15) * (i % 2 === 0 ? 1 : -1); });
      const t = this.hexPlane.material as THREE.MeshBasicMaterial;
      const hm = (t.map as THREE.Texture | undefined);
      if (hm) hm.offset.y -= dt * 0.08;
      t.opacity = GRID_OPACITY + Math.sin(this.time * 2) * 0.015;
      this.platform.position.y = -1.7 + Math.sin(this.time * 0.8) * 0.04;
    }
  }

  dispose(): void {
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.streaks.geometry.dispose();
    this.streaks.dispose();
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
    for (const n of this.nebulae) { n.mesh.geometry.dispose(); n.mat.dispose(); }
    this.reflector.dispose();
    this.platform.traverse((o) => {
      if (o instanceof THREE.Mesh && o !== this.reflector) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    });
    this.key.dispose();
    this.rimDir.dispose();
  }
}

const WHITE = new THREE.Color('#ffffff');
