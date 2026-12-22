import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Joint } from "./useArmFeedback";

// 采用机械臂基座坐标系，Z 轴向上。网格间隔为 50 mm，向远处渐隐。
function floorGrid() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 xy;
      void main() {
        xy = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 xy;
      float grid(float scale) {
        vec2 p = xy * scale;
        vec2 edge = abs(fract(p - 0.5) - 0.5) / fwidth(p);
        return 1.0 - min(1.0, min(edge.x, edge.y));
      }
      void main() {
        float alpha = (0.18 * grid(20.) + 0.18 * grid(4.))
          * (1.0 - smoothstep(0.2, 1.8, length(xy)));
        gl_FragColor = vec4(0.36, 0.61, 0.85, alpha);
      }
    `,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(4, 4), material);
}

function makeAxes(length: number) {
  const axes = new THREE.Group();
  [0xff6779, 0x50dea4, 0x4b9fff].forEach((color, i) => {
    const axis = new THREE.Vector3().setComponent(i, 1);
    const material = new THREE.MeshBasicMaterial({ color });
    const line = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0014, 0.0014, length, 10),
      material,
    );
    line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    line.position.copy(axis).multiplyScalar(length / 2);
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.0035, 0.011, 12),
      material,
    );
    tip.quaternion.copy(line.quaternion);
    tip.position.copy(axis).multiplyScalar(length);
    axes.add(line, tip);
  });
  return axes;
}

function release(root: THREE.Object3D) {
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      materials.forEach((material) => material.dispose());
    }
  });
}

export async function createScene(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) throw new Error("当前浏览器未启用 WebGL 2");
  const response = await fetch("/nero.glb", { signal });
  if (!response.ok) throw new Error("机械臂模型加载失败");
  const { scene: model } = await new GLTFLoader().parseAsync(
    await response.arrayBuffer(),
    "",
  );
  if (signal.aborted) {
    release(model);
    signal.throwIfAborted();
  }
  // URDF 的固定平移和 RPY 在各 origin 父节点，J1…J7 仅绕自身 Z 轴转动。
  const links = Array.from({ length: 7 }, (_, i) => {
    const link = model.getObjectByName(`J${i + 1}`);
    if (!link) throw new Error("模型缺少关节节点");
    return link;
  });
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 12);
  camera.up.set(0, 0, 1);
  camera.position.set(-1, -0.45, 0.55);
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 0.22;
  controls.maxDistance = 3.2;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.enablePan = false;
  controls.zoomSpeed = 0.8;

  model.traverse((mesh) => {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = mesh.receiveShadow = true;
    }
  });
  const key = new THREE.DirectionalLight(0xfff6e8, 2.35);
  key.position.set(-1.5, 1, 2.2);
  key.castShadow = true;
  Object.assign(key.shadow.camera, {
    left: -0.9,
    right: 0.9,
    top: 0.9,
    bottom: -0.9,
    near: 0.1,
    far: 5,
  });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = 0.0017;
  key.shadow.bias = -0.00015;
  key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0x9bddff, 1.9);
  rim.position.set(1, -1.3, 1.2);
  const fill = new THREE.HemisphereLight(0xe9f4ff, 0x9cb0dc, 1.34);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 4),
    new THREE.ShadowMaterial({ opacity: 0.32 }),
  );
  floor.receiveShadow = true;
  floor.position.z = -0.001;
  const grid = floorGrid();
  const toolAxes = makeAxes(0.051);
  links[6].add(toolAxes);
  const baseAxes = makeAxes(0.105);
  baseAxes.position.z = 0.003;
  scene.add(model, key, rim, fill, grid, floor, baseAxes);

  let frame = 0;
  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
    });
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }
  let initialized = false;
  function reset() {
    const bounds = new THREE.Box3().setFromObject(model);
    bounds.getCenter(controls.target);
    const size = bounds.getSize(new THREE.Vector3());
    const span = Math.max(
      size.z + 0.09,
      Math.hypot(size.x, size.y) / camera.aspect,
    );
    const distance = Math.max(
      0.68,
      span / (1.54 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))),
    );
    // 尽量正对肩、肘、腕所在平面，减小连杆遮挡。只在初次载入或重置时调整。
    const shoulder = links[1].getWorldPosition(new THREE.Vector3());
    const elbow = links[3].getWorldPosition(new THREE.Vector3());
    const wrist = links[5].getWorldPosition(new THREE.Vector3());
    const normal = elbow
      .clone()
      .sub(shoulder)
      .cross(wrist.sub(elbow))
      .normalize();
    if (normal.z < -0.3) normal.negate();
    const azimuth =
      Math.hypot(normal.x, normal.y) > 0.05
        ? Math.atan2(normal.y, normal.x)
        : Math.atan2(elbow.y, elbow.x) - Math.PI / 2;
    const theta = azimuth + 0.41;
    const z = THREE.MathUtils.clamp(normal.z, 0.39, 0.86);
    const radius = Math.sqrt(1 - z * z);
    camera.position
      .set(radius * Math.cos(theta), radius * Math.sin(theta), z)
      .multiplyScalar(distance)
      .add(controls.target);
    controls.update();
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener("change", draw);
  resize();
  return {
    reset,
    update(joints: Joint[], showGrid: boolean, showAxes: boolean) {
      links.forEach((link, i) => {
        link.rotation.z = joints[i].position_rad;
      });
      grid.visible = showGrid;
      baseAxes.visible = toolAxes.visible = showAxes;
      if (!initialized) {
        reset();
        initialized = true;
      }
      draw();
    },
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", draw);
      controls.dispose();
      key.shadow.dispose();
      release(scene);
      renderer.dispose();
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}
