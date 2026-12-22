import { TransformControls } from "./vendor/controls/TransformControls.js";
import { RoomEnvironment } from "./vendor/environments/RoomEnvironment.js";
import * as T from "three";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import { OrbitControls } from "./vendor/controls/OrbitControls.js";
window.addEventListener("unhandledrejection", () => {
  const el = document.getElementById("loading");
  if (el)
    el.textContent =
      "模型加载失败，请检查 WebGL 及静态文件 / Check WebGL and assets";
});
const gltf = await new GLTFLoader().loadAsync("robot.glb");
const root = gltf.scene;
root.updateMatrixWorld();
const v = (...a) => new T.Vector3(...a);
const box = (o) => new T.Box3().setFromObject(o, true);
const parts = [];
const home = await (await fetch("home.json")).json();
root.traverse((o) => {
  const i = gltf.parser.associations.get(o)?.nodes;
  if (i == null || !o.isMesh) return;
  // Apply a world-space rigid displacement in the original STEP parent frame.
  const { rotation, translation } = home.poses[i];
  const motion = new T.Matrix4().makeRotationFromQuaternion(
    new T.Quaternion().fromArray(rotation),
  );
  motion.setPosition(...translation);
  const local = o.parent.matrixWorld
    .clone()
    .invert()
    .multiply(motion)
    .multiply(o.matrixWorld);
  local.decompose(o.position, o.quaternion, o.scale);
  o.updateMatrixWorld(true);
  const center = box(o).getCenter(v());
  parts.push({ o, i, center });
});
const $ = (id) => document.getElementById(id),
  stage = $("stage");
const data = await (await fetch("assembly.json")).json();
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 5);
const renderer = new T.WebGLRenderer({
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
stage.append(renderer.domElement);
const display = camera.clone();
const gizmo = new TransformControls(display, renderer.domElement);
const orbit = new OrbitControls(camera, renderer.domElement);
// OrbitControls describes the destination. Integrate the displayed camera
// analytically so damping is independent of pointer frequency and frame rate.
orbit.rotateSpeed = 0.68;
orbit.panSpeed = 0.84;
orbit.zoomSpeed = 0.9;
orbit.minZoom = 0.2;
orbit.maxZoom = 10;

const focus = v(),
  direction = new T.Spherical();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const state = [],
  velocity = [];
let presetFlight = false;
orbit.addEventListener("start", () => (presetFlight = false));
function advanceCamera(dt) {
  direction.setFromVector3(camera.position.clone().sub(orbit.target));
  const goal = [
    direction.theta,
    direction.phi,
    ...orbit.target.toArray(),
    Math.log(camera.zoom / camera.top),
  ];
  const omega = presetFlight ? 11 : 18;
  const decay = Math.exp(-omega * dt);
  let moved = false;
  for (let i = 0; i < goal.length; i++) {
    if (i === 0 && state.length)
      goal[i] += Math.round((state[i] - goal[i]) / (2 * Math.PI)) * 2 * Math.PI;
    if (state[i] === goal[i] && !velocity[i]) continue;
    moved = true;
    const delta = state[i] - goal[i];
    const c = velocity[i] + omega * delta;
    if (
      reduced.matches ||
      !Number.isFinite(delta) ||
      (Math.abs(delta) < 1e-5 && Math.abs(velocity[i]) < 0.0002)
    ) {
      state[i] = goal[i];
      velocity[i] = 0;
    } else {
      state[i] = goal[i] + (delta + c * dt) * decay;
      velocity[i] = (velocity[i] - omega * c * dt) * decay;
    }
  }
  if (!moved) presetFlight = false;
  if (!moved && !dirty) return;
  focus.fromArray(state, 2);
  display.position.setFromSphericalCoords(1, state[1], state[0]).add(focus);
  display.lookAt(focus);
  display.top = Math.exp(-state[5]);
  display.bottom = -display.top;
  display.right = (display.top * camera.right) / camera.top;
  display.left = -display.right;
  display.updateProjectionMatrix();
  display.updateMatrixWorld();
  dirty = true;
}

renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.type = T.PCFShadowMap;
scene.add(root, new T.HemisphereLight(0xffffff, 0xa6b5cf, 1.65));
for (const [x, y, z, k] of [
  [-2, 4, 2, 2.15],
  [1, 2, -3, 1.65],
  [-2, 0, -1, 0.35],
]) {
  const l = new T.DirectionalLight(0xffffff, k);
  if (k > 2) {
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    Object.assign(l.shadow.camera, {
      left: -0.36,
      right: 0.36,
      top: 0.36,
      bottom: -0.36,
      near: 4,
      far: 6,
    });
    l.shadow.camera.updateProjectionMatrix();
    l.shadow.normalBias = 0.00045;
    l.shadow.bias = -0.00006;
    l.shadow.radius = 3;
  }
  l.position.set(x, y, z);
  scene.add(l);
}
const bounds = box(root),
  origin = bounds.getCenter(v());
// Studio lighting stays in world space as OrbitControls moves the camera.
const studio = new RoomEnvironment();
const pmrem = new T.PMREMGenerator(renderer);
const steelMap = pmrem.fromScene(studio, 0.015).texture;
studio.dispose();
pmrem.dispose();
const platform = new T.Group();
const radius = 0.17;
platform.position.set(-0.012, bounds.min.y, 0);
function tier(top, bottom, height, y, color, roughness) {
  const mesh = new T.Mesh(
    new T.CylinderGeometry(top, bottom, height, 160),
    new T.MeshStandardMaterial({ color, roughness, metalness: 0.33 }),
  );
  mesh.position.y = y;
  mesh.receiveShadow = true;
  platform.add(mesh);
}
tier(radius, radius, 0.008, -0.006, 0x394656, 0.45);
tier(radius - 0.002, radius, 0.002, -0.001, 0x465567, 0.55);
tier(radius - 0.002, radius - 0.003, 0.002, -0.011, 0x243244, 0.55);
for (const [r, width, color] of [
  [radius - 0.007, 0.00048, 0x95a8bb],
  [radius - 0.0018, 0.0006, 0xb3c2d0],
]) {
  const rim = new T.Mesh(
    new T.RingGeometry(r - width, r, 160),
    new T.MeshBasicMaterial({ color }),
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.00005;
  platform.add(rim);
}
scene.add(platform);
function showStage() {
  return $("stand").checked && mode === 0 && amount === 0 && scope < 6;
}
function updateStage() {
  platform.visible = showStage();
}

const groups = [
  "躯干|Body",
  "左腿|Left leg",
  "右腿|Right leg",
  "颈部|Neck",
  "头部|Head",
  "尾部|Tail",
  "左脚|Left foot",
  "右脚|Right foot",
];
const roles = [
  "中间脚部",
  "内侧支撑",
  "外侧支撑",
  "内侧饰板",
  "外侧饰板",
  "脚底 TPU",
];
const footSet = (side) =>
  roles.map((role) =>
    data.nodes.findIndex(
      (n) => data.meshes[n.mesh]?.name === side + " · " + role,
    ),
  );
const sets = [
  [1, 2, 3, 12, 14, 13],
  [15, 37, 22, 23, 38, 27, 28, 17, 30, 32, 34, 20],
  [16, 35, 21, 24, 36, 25, 26, 18, 29, 31, 33, 19],
  [39, 41, 40, 42],
  [44, 47, 45, 48, 49, 46, 51, 50],
  [4, 5, 6, 7, 8, 10, 11, 9],
  footSet("左脚"),
  footSet("右脚"),
];
// The stored scheme IDs also select the original hardware colors.
const presets = await (await fetch("colorways.json")).json();
const byId = new Map(presets.map((item) => [item.scheme, item]));
const englishNames = ["Red & white", "Blue", "Green", "Default 4", "Default 5"];
const labels = presets.map(
  (item, index) => item.name + "|" + englishNames[index],
);
labels.push("STEP 原色|STEP original");
const schemes = presets.map(({ colors }) => [
  colors[46],
  colors[46] === colors[1] ? colors[51] : colors[1],
]);
schemes.push(["#cad1ee", "#cad1ee"]);
const views = [
  "轴测视图|Iso",
  "正视图|Front",
  "左视图|Left",
  "右视图|Right",
  "俯视图|Top",
  "后视图|Rear",
];
const dirs = [
  [-0.76, 0.35, 1],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, 1, 0],
  [1, 0, 0],
];
let autoFrame = true,
  en = 0,
  scheme = 0,
  selected = null,
  scope = -1,
  mode = 0,
  amount = 0,
  target = 0,
  time = 0,
  playing = false,
  dirty = true;
const tr = (s) => s.split("|")[en] || s;
const names = {
  1: "Torso shell",
  10: "Driven disc insert",
  11: "Driven disc insert",
  13: "Torso cover",
  17: "Left inner support",
  18: "Right inner support",
  19: "Right leg cover",
  20: "Left leg cover",
  44: "Lower head",
  46: "Upper head",
  47: "Head servo mount",
  49: "Controller board",
  50: "Face",
  51: "Jaw",
};
const title = (p) => (en && names[p.i] ? names[p.i] : p.name);
const expanded = new Set([0]);
for (const p of parts) {
  const { o, i, center } = p;
  p.name = data.meshes[data.nodes[i].mesh].name;
  p.group = sets.findIndex((a) => a.includes(i));
  if (p.group >= 6) {
    p.role = sets[p.group].indexOf(i);
    names[i] =
      (p.group === 6 ? "L · " : "R · ") +
      [
        "Foot body",
        "Inner support",
        "Outer support",
        "Inner trim",
        "Outer trim",
        "TPU sole",
      ][p.role];
  }
  p.home = o.position.clone();
  o.castShadow = o.receiveShadow = true;
  p.bearing = p.name === "16X22X4";
  p.print = !/S288|imu|16X|LP-|润滑|主控/.test(p.name);
  p.original = o.material.color.clone();
  o.material = new T.MeshStandardMaterial({
    roughness: p.bearing ? 0.21 : 0.57,
    envMap: p.bearing ? steelMap : null,
    envMapIntensity: 1.55,
    metalness: p.bearing ? 0.96 : 0.13,
    side: T.DoubleSide,
  });
  p.line = new T.Line(
    new T.BufferGeometry().setFromPoints([center, center]),
    new T.LineDashedMaterial({
      color: 0x397ac5,
      dashSize: 0.004,
      gapSize: 0.002,
    }),
  );
  p.line.frustumCulled = false;
  scene.add(p.line);
}
for (const p of parts) {
  if (p.group >= 6) {
    const sign = p.group === 6 ? 1 : -1;
    p.local = v(
      0,
      p.role === 5 ? -0.044 : 0,
      sign * [0, -0.032, 0.032, -0.065, 0.065, 0][p.role],
    );
    p.global = p.local.clone().add(v(0, -0.185, sign * 0.115));
    continue;
  }
  const members = parts.filter((q) => q.group === p.group);
  const mid = members
    .reduce((a, q) => a.add(q.center), v())
    .divideScalar(members.length);
  const delta = p.center.clone().sub(mid);
  if (delta.length() < 0.006) delta.set(0, 0, p.i % 2 ? 1 : -1);
  p.local = delta
    .normalize()
    .multiplyScalar(0.058)
    .addScaledVector(p.center.clone().sub(mid), 0.6);
  p.global = p.local
    .clone()
    .multiplyScalar(0.75)
    .add(
      v(
        ...[
          [0, 0, 0],
          [0, -0.06, 0.11],
          [0, -0.06, -0.11],
          [-0.06, 0.045, 0],
          [-0.09, 0.14, 0],
          [0.14, -0.02, 0],
        ][p.group],
      ),
    );
}
// One global sequence and one independent sequence for each local explosion.
const planKey = "unirex.assembly.v1";
const byPart = new Map(parts.map((p) => [p.i, p]));
const factory = [sets.flat(), ...sets].map((order, k) => ({
  order: [...order],
  offsets: Object.fromEntries(
    order.map((i) => [i, byPart.get(i)[k ? "local" : "global"].toArray()]),
  ),
}));
function validatePlan(input) {
  if (
    input?.version !== 1 ||
    !Array.isArray(input.scopes) ||
    input.scopes.length !== factory.length
  )
    throw Error("Invalid plan");
  return factory.map(({ order }, k) => {
    const item = input.scopes[k];
    if (
      !Array.isArray(item.order) ||
      item.order.length !== order.length ||
      !order.every((i) => item.order.includes(i))
    )
      throw Error("Invalid order");
    const offsets = {};
    for (const i of order) {
      const xyz = item.offsets[i];
      if (
        !Array.isArray(xyz) ||
        xyz.length !== 3 ||
        !xyz.every((n) => Number.isFinite(n) && Math.abs(n) <= 1)
      )
        throw Error("Invalid offset");
      offsets[i] = [...xyz];
    }
    return { order: [...item.order], offsets };
  });
}
let plans = structuredClone(factory),
  editing = false,
  wasFolded = false,
  dragIndex = null;
const historyStack = [];
try {
  const s = localStorage.getItem(planKey);
  if (s) plans = validatePlan(JSON.parse(s));
} catch {}
const plan = () => plans[scope + 1];
const list = () => plan().order.map((i) => byPart.get(i));
const offset = (p) => v(...(plan().offsets[p.i] ?? [0, 0, 0]));
const anchor = new T.Object3D();
scene.add(anchor, gizmo.getHelper());
gizmo.setSize(0.64);
gizmo.enabled = false;
const serial = () => JSON.stringify({ version: 1, scopes: plans });
function record() {
  historyStack.push({ plans: structuredClone(plans), scope, id: selected?.i });
  if (historyStack.length > 60) historyStack.shift();
}
function storePlan() {
  try {
    localStorage.setItem(planKey, serial());
    $("edStatus").textContent = tr("已自动保存|Saved locally");
  } catch {
    $("edStatus").textContent = tr("无法保存，请导出|Export to keep changes");
  }
  $("undo").disabled = !historyStack.length;
}
const fields = ["X", "Y", "Z"].map((axis, k) => {
  const label = document.createElement("label");
  label.textContent = axis;
  label.style.color = ["#db3844", "#188354", "#2464de"][k];
  const field = document.createElement("input");
  Object.assign(field, {
    type: "number",
    step: "any",
    min: -1000,
    max: 1000,
    id: "offset" + axis,
  });
  field.oninput = () => {
    if (!field.value || !field.validity.valid) return;
    if (!field.dataset.pending) {
      record();
      field.dataset.pending = "1";
    }
    plan().offsets[selected.i][k] = field.valueAsNumber / 1000;
    anchor.position.copy(selected.center).add(offset(selected));
    layout();
    storePlan();
  };
  field.onblur = () => {
    delete field.dataset.pending;
    syncPosition();
  };
  label.append(field);
  $("xyz").append(label);
  return field;
});
function syncPosition() {
  if (!editing || !selected) return;
  const vec = offset(selected);
  if (!gizmo.dragging) anchor.position.copy(selected.center).add(vec);
  fields.forEach(
    (f, k) => (f.value = +(vec.getComponent(k) * 1000).toFixed(2)),
  );
  dirty = true;
}
function sequence() {
  if (!editing || !selected) return;
  const rows = $("sequence"),
    order = list(),
    at = order.indexOf(selected);
  $("editScope").replaceChildren(
    ...["全部组件|All parts", ...groups].map((x) => new Option(tr(x))),
  );
  $("editScope").selectedIndex = scope + 1;
  $("edPart").textContent = "#" + selected.i + " · " + title(selected);
  $("seqIndex").max = order.length;
  $("seqIndex").value = at + 1;
  $("earlier").disabled = at === 0;
  $("later").disabled = at === order.length - 1;
  $("undo").disabled = !historyStack.length;
  rows.replaceChildren(
    ...order.map((p, i) => {
      const b = document.createElement("button");
      b.textContent =
        "⠿  " + String(i + 1).padStart(2, "0") + "　" + title(p) + "   #" + p.i;
      b.title = tr(groups[p.group]) + " · " + title(p);
      b.draggable = true;
      if (p === selected) b.className = "active";
      b.onclick = () => select(p);
      b.ondragstart = (e) => {
        dragIndex = i;
        e.dataTransfer.setData("text/plain", String(i));
        e.dataTransfer.effectAllowed = "move";
      };
      b.ondragover = (e) => {
        e.preventDefault();
        b.classList.add("over");
      };
      b.ondragleave = () => b.classList.remove("over");
      b.ondragend = () => {
        dragIndex = null;
        b.classList.remove("over");
      };
      b.ondrop = (e) => {
        e.preventDefault();
        b.classList.remove("over");
        if (dragIndex !== null) reorder(dragIndex, i);
        dragIndex = null;
      };
      return b;
    }),
  );
  rows.children[at]?.scrollIntoView({ block: "nearest" });
  syncPosition();
}
function reorder(from, to) {
  const order = plan().order;
  if (!Number.isInteger(to) || to < 0 || to >= order.length || from === to) {
    sequence();
    return;
  }
  record();
  const [id] = order.splice(from, 1);
  order.splice(to, 0, id);
  storePlan();
  select(byPart.get(id));
  layout();
}
function editScope(k, id) {
  scope = k;
  $("scope").selectedIndex = k + 1;
  mode = 1;
  playing = false;
  amount = target = 1;
  for (const p of list()) p.hidden = false;
  select(list().find((p) => p.i === id) || list()[0]);
  layout();
  fit();
}
$("edit").onclick = () => {
  wasFolded = document.body.classList.contains("fold");
  fold(false);
  editing = true;
  document.body.classList.add("editing");
  $("editor").hidden = $("editTip").hidden = false;
  $("edStatus").textContent = tr("本机自动保存|Local auto-save");
  gizmo.enabled = true;
  gizmo.attach(anchor);
  editScope(scope, selected?.i);
};
function finishEdit(preview) {
  editing = false;
  gizmo.detach();
  gizmo.enabled = false;
  $("editor").hidden = $("editTip").hidden = true;
  document.body.classList.remove("editing");
  fold(wasFolded);
  select(null);
  setMode(preview ? 2 : 1);
  if (!preview) amount = target = 1;
  layout();
  fit();
}
$("done").onclick = () => finishEdit(false);
$("preview").onclick = () => finishEdit(true);
$("editScope").onchange = (e) => editScope(e.target.selectedIndex - 1);
$("resetPart").onclick = () => {
  record();
  plan().offsets[selected.i] = [...factory[scope + 1].offsets[selected.i]];
  storePlan();
  syncPosition();
  layout();
  fit();
};
$("resetScope").onclick = () => {
  record();
  plans[scope + 1] = structuredClone(factory[scope + 1]);
  storePlan();
  sequence();
  layout();
  fit();
};
$("undo").onclick = () => {
  const prev = historyStack.pop();
  if (!prev) return;
  plans = prev.plans;
  storePlan();
  editScope(prev.scope, prev.id);
};
$("earlier").onclick = () => {
  const i = list().indexOf(selected);
  reorder(i, i - 1);
};
$("later").onclick = () => {
  const i = list().indexOf(selected);
  reorder(i, i + 1);
};
$("moveTo").onclick = () =>
  reorder(list().indexOf(selected), $("seqIndex").valueAsNumber - 1);
$("seqIndex").onkeydown = (e) => {
  if (e.key === "Enter") $("moveTo").click();
};
$("downloadPlan").onclick = () => {
  const link = document.createElement("a");
  link.download = "UniRex-assembly.json";
  link.href = URL.createObjectURL(
    new Blob([serial()], { type: "application/json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};
$("loadPlan").onclick = () => $("planFile").click();
$("planFile").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    if (file.size > 500000) throw Error();
    const next = validatePlan(JSON.parse(await file.text()));
    record();
    plans = next;
    storePlan();
    sequence();
    layout();
    fit();
  } catch {
    $("edStatus").textContent = tr("方案格式错误|Invalid plan");
  }
};
gizmo.addEventListener("dragging-changed", (e) => {
  orbit.enabled = !e.value;
  if (e.value) record();
  else {
    storePlan();
    syncPosition();
  }
});
gizmo.addEventListener("objectChange", () => {
  if (!editing || !selected) return;
  const delta = anchor.position.clone().sub(selected.center).clampScalar(-1, 1);
  anchor.position.copy(selected.center).add(delta);
  plan().offsets[selected.i] = delta.toArray();
  syncPosition();
  layout();
});
gizmo.addEventListener("change", () => (dirty = true));
function presetColor(p) {
  if (p.bearing) return "#c4ccd6";
  if (p.custom) return p.custom;
  if (scheme === 5) return p.original;
  if (p.print) return byId.get(scheme).colors[p.i];
  if (scheme === 0) {
    if (p.name.startsWith("S288") || p.name === "LP-E6") return "#283344";
    return p.group === 5 ? "#e52230" : "#ffffff";
  }
  return "#283344";
}
function paint() {
  renderer.shadowMap.needsUpdate = true;
  for (const p of parts) {
    const m = p.o.material;
    m.color.set(presetColor(p));
    m.emissive.set(p === selected ? 0x0063df : 0);
    p.o.castShadow = !p.ghost;
    m.transparent = !!p.ghost;
    m.opacity = p.ghost ? 0.23 : 1;
    m.depthWrite = !p.ghost;
  }
  dirty = true;
}
function layout() {
  renderer.shadowMap.needsUpdate = true;
  const order = list();
  for (const p of parts) {
    const n = order.indexOf(p);
    let t = n < 0 ? 0 : amount;
    if (mode === 2 && n >= 0) t = T.MathUtils.clamp(n + 1 - time, 0, 1);
    p.o.visible =
      (scope < 6 || scope === p.group) &&
      !p.hidden &&
      (mode !== 2 || n < 0 || n <= time);
    p.t = t;
    const shift = offset(p).multiplyScalar(t);
    p.o.position
      .copy(p.home)
      .add(
        shift
          .clone()
          .applyQuaternion(
            p.o.parent.getWorldQuaternion(new T.Quaternion()).invert(),
          ),
      );
    p.line.visible = $("lines").checked && t > 0.001 && p.o.visible;
    if (p.line.visible) {
      p.line.geometry.attributes.position.setXYZ(
        1,
        ...p.center.clone().add(shift).toArray(),
      );
      p.line.geometry.attributes.position.needsUpdate = true;
      p.line.computeLineDistances();
    }
  }
  $("range").value = Math.round(amount * 100);
  $("percent").value = $("range").value + "%";
  if (mode === 2) {
    const p = order[Math.min(Math.floor(time), order.length - 1)];
    $("step").textContent =
      order.indexOf(p) +
      1 +
      " / " +
      order.length +
      " · " +
      tr(groups[p.group]) +
      " · " +
      title(p);
    $("play").textContent = playing ? "Ⅱ" : "▶";
  }
  dirty = true;
}
function fit() {
  const aspect = stage.clientWidth / stage.clientHeight;
  root.updateMatrixWorld();
  const b = new T.Box3();
  for (const p of parts) {
    if (!p.o.visible) continue;
    if (!p.o.geometry.boundingBox) p.o.geometry.computeBoundingBox();
    const ext = p.o.geometry.boundingBox.clone().applyMatrix4(p.o.matrixWorld);
    b.union(ext);
    if (mode === 2 && (scope === -1 || scope === p.group)) {
      const d = offset(p);
      b.union(ext.translate(d.clone().negate().multiplyScalar(p.t)));
      b.union(ext.translate(d));
    }
  }
  if (b.isEmpty()) b.copy(bounds);
  if (showStage())
    b.expandByPoint(platform.position.clone().add(v(0, -0.012, 0)));
  const c = b.getCenter(v());
  camera.position.sub(orbit.target).normalize().add(c);
  orbit.target.copy(c);
  orbit.update();
  let h = 0;
  root.updateMatrixWorld();
  for (const p of parts)
    if (p.o.visible) {
      const geo = p.o.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const { min: a, max: z } = geo.boundingBox;
      for (let j = 0; j < 8; j++) {
        const q = v(j & 1 ? a.x : z.x, j & 2 ? a.y : z.y, j & 4 ? a.z : z.z)
          .applyMatrix4(p.o.matrixWorld)
          .applyMatrix4(camera.matrixWorldInverse);
        h = Math.max(h, Math.abs(q.y), Math.abs(q.x) / aspect);
      }
    }
  if (mode === 2) {
    const size = b.getSize(v());
    h = Math.max(h, Math.max(size.x, size.y, size.z) * 0.56);
  }
  if (showStage()) {
    for (let i = 0; i < 48; i++) {
      const theta = (i * Math.PI) / 24;
      const q = v(radius * Math.cos(theta), -0.012, radius * Math.sin(theta))
        .add(platform.position)
        .applyMatrix4(camera.matrixWorldInverse);
      h = Math.max(h, Math.abs(q.y), Math.abs(q.x) / aspect);
    }
  }
  h = Math.max(0.01, h) * 1.06;
  Object.assign(camera, {
    left: -aspect * h,
    right: aspect * h,
    top: h,
    bottom: -h,
    zoom: 1,
  });
  camera.updateProjectionMatrix();
  dirty = true;
}
function changeView() {
  presetFlight = true;
  camera.position.copy(orbit.target).add(v(...dirs[$("view").selectedIndex]));
  orbit.update();
  fit();
}
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(stage.clientWidth, stage.clientHeight);
  fit();
}
orbit.addEventListener("change", () => (dirty = true));
function tree() {
  const rows = $("rows"),
    q = $("query").value.toLowerCase();
  rows.replaceChildren();
  function row(text, cb, cls = "") {
    const el = document.createElement("button");
    el.className = cls;
    el.onclick = cb;
    el.innerHTML = text;
    rows.append(el);
  }
  row(
    "<b>▦　UniRex</b><em>62</em>",
    () => choose(-1),
    scope === -1 ? "active" : "",
  );
  groups.forEach((g, k) => {
    const members = parts.filter(
      (p) =>
        p.group === k &&
        (p.name + " " + title(p) + " " + p.i + " " + g)
          .toLowerCase()
          .includes(q),
    );
    if (!members.length) return;
    const open = expanded.has(k) || q;
    row(
      "<em>" +
        members.length +
        "</em><b>" +
        (open ? "⌄" : "›") +
        "　" +
        tr(g) +
        "</b>",
      () => {
        if (open) expanded.delete(k);
        else expanded.add(k);
        choose(k);
      },
      scope === k ? "active" : "",
    );
    if (open)
      for (const p of members)
        row(
          "<em>" +
            (p.hidden ? "×" : p.ghost ? "◐" : String(p.i).padStart(2, "0")) +
            "</em>" +
            title(p),
          () => {
            select(p);
            if (innerWidth <= 900) fold(true);
          },
          "part " + (p === selected ? "active" : ""),
        );
  });
}
function select(p) {
  if (editing) {
    if (!p || !list().includes(p)) return;
    selected = p;
    paint();
    sequence();
    return;
  }
  selected = p;
  paint();
  const info = $("info");
  info.hidden = !p;
  if (p) {
    expanded.add(p.group);
    info.innerHTML =
      "<b>" +
      title(p) +
      "</b>" +
      (p.print
        ? '<input type=color id=pick title="' +
          tr("零件颜色|Part color") +
          '" value="#' +
          p.o.material.color.getHexString() +
          '">'
        : p.bearing
          ? "<small>" + tr("固定金属|Fixed steel") + "</small>"
          : "") +
      "<button id=hide>" +
      tr(p.hidden ? "显示|Show" : "隐藏|Hide") +
      "</button><button id=ghost>" +
      tr(p.ghost ? "不透明|Solid" : "透明|Ghost") +
      "</button><button id=deselect>×</button>";
    if (p.print)
      $("pick").oninput = (e) => {
        p.custom = e.target.value;
        detach();
        document.querySelector("#colors .active")?.classList.remove("active");
        paint();
      };
    $("hide").onclick = () => {
      p.hidden = !p.hidden;
      layout();
      select(p);
    };
    $("ghost").onclick = () => {
      p.ghost = !p.ghost;
      select(p);
    };
    $("deselect").onclick = () => select(null);
  }
  tree();
}
function setMode(m) {
  mode = m;
  playing = false;
  time = 0;
  target = m === 1 ? 0.65 : 0;
  $("manual").hidden = m === 2;
  $("player").hidden = m !== 2;
  ["assembled", "explode", "steps"].forEach((id, i) =>
    $(id).classList.toggle("active", i === m),
  );
  layout();
  if (m === 2) {
    playing = true;
    autoFrame = true;
  }
  fit();
}
function choose(k) {
  scope = k;
  if (k >= 6) expanded.add(k);
  select(null);
  $("scope").selectedIndex = k + 1;
  setMode(mode);
  tree();
}
const key = "unirex.colors.v1";
let library = { saved: [], active: null };
try {
  const stored = JSON.parse(localStorage.getItem(key));
  if (Array.isArray(stored?.saved)) library = stored;
} catch {}
const current = () =>
  library.saved.find((item) => item.name === library.active);
function persist(next) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
    library = next;
    return true;
  } catch {
    $("styleError").textContent = tr(
      "保存失败，请检查浏览器存储权限。|Storage unavailable. Check browser settings.",
    );
    return false;
  }
}
function useStyle(item) {
  scheme = item.scheme;
  for (const p of parts) {
    delete p.custom;
    if (p.print && /^#[0-9a-f]{6}$/i.test(item.colors[p.i]))
      p.custom = item.colors[p.i];
  }
}
function activeLabel() {
  const item = current();
  $("library").textContent = item?.name || tr("我的配色|My colors");
  $("library").title = $("library").textContent;
}
function detach() {
  library.active = null;
  persist(library);
  activeLabel();
}
function renderStyles() {
  const list = $("styleList");
  list.replaceChildren();
  for (const item of library.saved) {
    const row = document.createElement("div"),
      apply = document.createElement("button"),
      remove = document.createElement("button"),
      chip = document.createElement("span");
    row.className = "savedRow";
    chip.className = "swatch";
    const [a, b, c] = [46, 1, 54].map((i) => item.colors[i]);
    chip.style.background =
      "linear-gradient(115deg," + a + " 38%," + b + " 38% 68%," + c + " 68%)";
    apply.append(chip, document.createTextNode(item.name));
    apply.classList.toggle("active", item === current());
    apply.onclick = () => {
      if (!persist({ ...library, active: item.name })) return;
      useStyle(item);
      translate();
      $("styles").close();
    };
    remove.textContent = tr("删除|Delete");
    remove.onclick = () => {
      if (!confirm(tr("删除配色 |Delete ") + item.name + "?")) return;
      if (
        persist({
          saved: library.saved.filter((x) => x !== item),
          active: item === current() ? null : library.active,
        })
      ) {
        renderStyles();
        activeLabel();
      }
    };
    row.append(apply, remove);
    list.append(row);
  }
  if (!list.children.length)
    list.textContent = tr("尚未保存配色|No saved colors yet");
}
function openStyles() {
  $("styleError").textContent = "";
  $("styleName").placeholder = tr("配色名称|Colorway name");
  $("styleName").value = "";
  renderStyles();
  $("styles").showModal();
}
$("library").onclick = openStyles;
$("saveStyle").onclick = () => {
  openStyles();
  $("styleName").focus();
};
$("exitStyles").onclick = () => $("styles").close();
$("storeStyle").onsubmit = (e) => {
  e.preventDefault();
  const name = $("styleName").value.trim();
  if (!name) {
    $("styleError").textContent = tr("请输入名称|Enter a name");
    return;
  }
  if (
    library.saved.some((x) => x.name === name) &&
    !confirm(tr("覆盖同名配色？|Replace existing colorway?"))
  )
    return;
  const colors = Object.fromEntries(
    parts
      .filter((p) => p.print)
      .map((p) => [p.i, "#" + p.o.material.color.getHexString()]),
  );
  const item = { name, scheme, colors };
  if (
    !persist({
      saved: [item, ...library.saved.filter((x) => x.name !== name)],
      active: name,
    })
  )
    return;
  useStyle(item);
  translate();
  $("styles").close();
};
if (current()) useStyle(current());
$("stand").onchange = fit;

function translate() {
  document.documentElement.lang = en ? "en" : "zh";
  document
    .querySelectorAll("[data-t]")
    .forEach((el) => (el.textContent = tr(el.dataset.t)));
  $("lang").textContent = en ? "◎　中文" : "◎　EN";
  $("query").placeholder = tr("搜索零件名称或编号…|Find part or number…");
  function options(id, arr, index) {
    $(id).replaceChildren(...arr.map((x) => new Option(tr(x))));
    $(id).selectedIndex = index;
  }
  options("view", views, Math.max(0, $("view").selectedIndex));
  options("scope", ["全部组件|All parts", ...groups], scope + 1);
  $("colors").replaceChildren(
    ...schemes.map(([a, b], i) => {
      const el = document.createElement("button");
      el.style.background =
        "linear-gradient(135deg," + a + " 55%," + b + " 55%)";
      const id = presets[i]?.scheme ?? 5;
      el.title = tr(labels[i]);
      el.setAttribute("aria-label", el.title);
      el.classList.toggle(
        "active",
        scheme === id && !parts.some((p) => p.custom),
      );
      el.onclick = () => {
        scheme = id;
        detach();
        parts.forEach((p) => delete p.custom);
        translate();
      };
      return el;
    }),
  );
  activeLabel();
  if (editing) $("edStatus").textContent = tr("本机自动保存|Local auto-save");
  select(selected);
  layout();
}
function fold(flag) {
  document.body.classList.toggle("fold", flag);
}
$("close").onclick = () => fold(true);
$("open").onclick = () => fold(false);
fold(innerWidth <= 900);
$("lang").onclick = () => {
  en = 1 - en;
  translate();
};
$("scope").onchange = (e) => choose(e.target.selectedIndex - 1);
$("query").oninput = tree;
$("view").onchange = changeView;
$("fit").onclick = fit;
for (const id of ["plus", "minus"])
  $(id).onclick = () => {
    camera.zoom = T.MathUtils.clamp(
      camera.zoom * (id === "plus" ? 1.2 : 1 / 1.2),
      orbit.minZoom,
      orbit.maxZoom,
    );
    camera.updateProjectionMatrix();
    dirty = true;
  };
$("assembled").onclick = () => setMode(0);
$("explode").onclick = () => setMode(1);
$("steps").onclick = () => setMode(2);
$("range").oninput = (e) => {
  const x = e.target.value / 100;
  if (mode !== +!!x) setMode(+!!x);
  target = amount = x;
  layout();
  fit();
};
$("lines").onchange = layout;
$("play").onclick = () => {
  if (time >= list().length) time = 0;
  playing = !playing;
  layout();
};
for (const id of ["prev", "next"])
  $(id).onclick = () => {
    playing = false;
    time = T.MathUtils.clamp(
      Math.floor(time) + (id === "next" ? 1 : -1),
      0,
      list().length,
    );
    layout();
    if (autoFrame) fit();
  };
$("restore").onclick = () => {
  for (const p of parts) p.hidden = p.ghost = false;
  select(null);
  layout();
};
$("clear").onclick = () => {
  $("restore").click();
  $("query").value = "";
  $("view").selectedIndex = 0;
  scope = -1;
  amount = 0;
  setMode(0);
  $("colors").firstChild.click();
  changeView();
};
let down;
stage.onpointerdown = (e) =>
  (down = gizmo.dragging ? null : v(e.clientX, e.clientY, 0));
stage.onpointerup = (e) => {
  if (!down || down.distanceTo(v(e.clientX, e.clientY, 0)) > 4) return;
  const r = stage.getBoundingClientRect(),
    ray = new T.Raycaster();
  ray.setFromCamera(
    {
      x: (2 * (e.clientX - r.left)) / r.width - 1,
      y: 1 - (2 * (e.clientY - r.top)) / r.height,
    },
    display,
  );
  const hit = ray.intersectObjects(
    parts
      .filter((p) => p.o.visible && (!editing || list().includes(p)))
      .map((p) => p.o),
    false,
  )[0];
  select(parts.find((p) => p.o === hit?.object) || null);
};
$("save").onclick = () => {
  const size = renderer.getSize(new T.Vector2()),
    s = 3840 / Math.max(size.x, size.y);
  renderer.setPixelRatio(1);
  renderer.setSize(Math.round(size.x * s), Math.round(size.y * s), false);
  const strip = document.createElement("canvas");
  strip.width = 2;
  strip.height = 1024;
  const ctx = strip.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 0, strip.height);
  gradient.addColorStop(0, "#b6bbc1");
  gradient.addColorStop(0.57, "#e1e4e7");
  gradient.addColorStop(1, "#d0d4d9");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, strip.width, strip.height);
  scene.background = new T.CanvasTexture(strip);
  scene.background.colorSpace = T.SRGBColorSpace;
  updateStage();
  renderer.render(scene, display);
  const a = document.createElement("a");
  a.download = "UniRex-" + mode + ".png";
  a.href = renderer.domElement.toDataURL();
  a.click();
  scene.background.dispose();
  scene.background = null;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(size.x, size.y);
  dirty = true;
};
translate();
setMode(0);
resize();
changeView();
new ResizeObserver(resize).observe(stage);
$("loading").remove();

orbit.addEventListener("start", () => (autoFrame = false));
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (mode !== 2 && amount !== target) {
    amount = T.MathUtils.damp(amount, target, 8, dt);
    if (Math.abs(amount - target) < 0.002) amount = target;
    layout();
    fit();
  }
  if (playing) {
    time = Math.min(time + dt * 1.1, list().length);
    if (time === list().length) playing = false;
    layout();
    if (autoFrame) fit();
  }
  advanceCamera(dt);
  if (dirty) {
    updateStage();
    renderer.render(scene, display);
    dirty = false;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
