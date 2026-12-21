const canvasDimensionLimits = new WeakMap();
function getCanvasPixelRatio(element, context) {
    const scale = window.visualViewport?.scale || 1;
    const requested = Math.min(window.devicePixelRatio || 1, 1.25);
    const width = Math.max(element.clientWidth, 1);
    const height = Math.max(element.clientHeight, 1);
    let maxDimension = 8192;
    if (context) {
        let limit = canvasDimensionLimits.get(context);
        if (limit === undefined) {
            limit = Math.min(maxDimension, context.getParameter(context.MAX_TEXTURE_SIZE), context.getParameter(context.MAX_RENDERBUFFER_SIZE));
            canvasDimensionLimits.set(context, limit);
        }
        maxDimension = limit;
    }
    return Math.min(requested, maxDimension / Math.max(width, height), Math.sqrt(16_777_216 / (width * height)));
}
function createCanvasResizeObserver(onResize) {
    const viewport = window.visualViewport;
    let frame = 0;
    let disconnected = false;
    const schedule = () => {
        if (frame || disconnected)
            return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            onResize();
        });
    };
    const observer = new ResizeObserver(schedule);
    window.addEventListener("resize", schedule, { passive: true });
    viewport?.addEventListener("resize", schedule, { passive: true });
    return {
        observe(element, options) {
            observer.observe(element, options);
        },
        unobserve(element) {
            observer.unobserve(element);
        },
        disconnect() {
            disconnected = true;
            observer.disconnect();
            cancelAnimationFrame(frame);
            window.removeEventListener("resize", schedule);
            viewport?.removeEventListener("resize", schedule);
        },
    };
}
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
function createRectCache(element) {
    let current = element.getBoundingClientRect();
    const refresh = () => {
        current = element.getBoundingClientRect();
    };
    const settle = (event) => {
        if (event.target instanceof Node && event.target.contains(element)) {
            refresh();
        }
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(element);
    window.addEventListener("resize", refresh, { passive: true });
    window.addEventListener("scroll", refresh, {
        capture: true,
        passive: true,
    });
    document.addEventListener("animationend", settle, true);
    document.addEventListener("transitionend", settle, true);
    return {
        get current() {
            return current;
        },
        destroy() {
            observer.disconnect();
            window.removeEventListener("resize", refresh);
            window.removeEventListener("scroll", refresh, true);
            document.removeEventListener("animationend", settle, true);
            document.removeEventListener("transitionend", settle, true);
        },
    };
}
function resolveOptions(defaults, options) {
    const resolved = {};
    for (const key of Object.keys(options)) {
        const value = options[key];
        resolved[key] = value === undefined ? defaults[key] : value;
    }
    return resolved;
}
const DEFAULTS = {
    src: "",
    distortion: 2,
    aberration: 0.75,
    grain: 1,
    sheen: 1.6,
    cursorSize: 1,
    cursorForce: 1,
    persistence: 0.6,
    swirl: 0.5,
    iridescence: 1.5,
    splash: 1.2,
    ambient: 1,
    wobble: 0,
    gloss: 0.65,
    metallic: 0.15,
    tint: "",
    depth: 0.05,
    bevel: 0.1,
    highlight: "#ffffff",
    environmentIntensity: 1,
    brightness: 1,
    saturation: 1.2,
    background: "",
    scale: 3,
    xOffset: 0,
    yOffset: -0.2,
    floatIntensity: 1,
    rotationIntensity: 0.5,
    floatSpeed: 1.5,
    orbit: true,
    zoom: false,
    autoRotate: false,
    autoRotateSpeed: 2,
    fov: 60,
    cameraDistance: 4,
    onLoad: null,
    onError: null,
};
const SIM_RES = 128;
const FIELD_RES = 256;
const PRESSURE_STEPS = 4;
const SIM_STEP = 1 / 60;
const QUAD_VERT = `
out vec2 vUv;

void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
const SPLAT_FRAG = `
uniform sampler2D tTarget;
uniform vec2 uPoint;
uniform vec3 uValue;
uniform float uRadius;
uniform float uAspect;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 d = vUv - uPoint;
  d.x *= uAspect;
  float fall = exp(-dot(d, d) / max(uRadius, 1e-5));
  fragColor = vec4(texture(tTarget, vUv).xyz + uValue * fall, 1.0);
}
`;
const CURL_FRAG = `
uniform sampler2D tVelocity;
uniform vec2 uTexel;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float l = texture(tVelocity, vUv - vec2(uTexel.x, 0.0)).y;
  float r = texture(tVelocity, vUv + vec2(uTexel.x, 0.0)).y;
  float b = texture(tVelocity, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(tVelocity, vUv + vec2(0.0, uTexel.y)).x;
  fragColor = vec4((r - l - t + b) * 0.5, 0.0, 0.0, 1.0);
}
`;
const VORTICITY_FRAG = `
uniform sampler2D tVelocity;
uniform sampler2D tCurl;
uniform vec2 uTexel;
uniform float uCurl;
uniform float uDt;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float l = texture(tCurl, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(tCurl, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(tCurl, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(tCurl, vUv + vec2(0.0, uTexel.y)).x;
  float c = texture(tCurl, vUv).x;

  vec2 force = vec2(abs(t) - abs(b), abs(r) - abs(l)) * 0.5;
  force /= length(force) + 1e-4;
  force *= uCurl * c;
  force.y *= -1.0;

  vec2 v = texture(tVelocity, vUv).xy + force * uDt;
  fragColor = vec4(clamp(v, -600.0, 600.0), 0.0, 1.0);
}
`;
const DIVERGENCE_FRAG = `
uniform sampler2D tVelocity;
uniform vec2 uTexel;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float l = texture(tVelocity, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(tVelocity, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(tVelocity, vUv - vec2(0.0, uTexel.y)).y;
  float t = texture(tVelocity, vUv + vec2(0.0, uTexel.y)).y;
  fragColor = vec4((r - l + t - b) * 0.5, 0.0, 0.0, 1.0);
}
`;
const PRESSURE_FRAG = `
uniform sampler2D tPressure;
uniform sampler2D tDivergence;
uniform vec2 uTexel;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float l = texture(tPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(tPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(tPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(tPressure, vUv + vec2(0.0, uTexel.y)).x;
  float d = texture(tDivergence, vUv).x;
  fragColor = vec4((l + r + b + t - d) * 0.25, 0.0, 0.0, 1.0);
}
`;
const GRADIENT_FRAG = `
uniform sampler2D tPressure;
uniform sampler2D tVelocity;
uniform vec2 uTexel;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float l = texture(tPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(tPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(tPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(tPressure, vUv + vec2(0.0, uTexel.y)).x;
  vec2 v = texture(tVelocity, vUv).xy - vec2(r - l, t - b) * 0.5;
  fragColor = vec4(v, 0.0, 1.0);
}
`;
const ADVECT_FRAG = `
uniform sampler2D tVelocity;
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uDt;
uniform float uDissipation;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 coord = vUv - uDt * texture(tVelocity, vUv).xy * uTexel;
  fragColor = texture(tSource, coord) * uDissipation;
}
`;
const FADE_FRAG = `
uniform sampler2D tSource;
uniform float uFade;

in vec2 vUv;
out vec4 fragColor;

void main() {
  fragColor = texture(tSource, vUv) * uFade;
}
`;
const COMPOSITE_FRAG = `
uniform sampler2D tScene;
uniform sampler2D tField;
uniform vec2 uFieldTexel;
uniform float uDistortion;
uniform float uAberration;
uniform float uGrain;
uniform vec2 uCursor;
uniform float uLensRadius;
uniform float uGlow;
uniform float uAspect;
uniform float uSheen;
uniform float uIridescence;
uniform float uAmbient;
uniform float uTime;
uniform vec3 uBackground;
uniform float uHasBackground;
uniform float uExposure;
uniform float uBrightness;
uniform float uSaturation;

in vec2 vUv;
out vec4 fragColor;

vec3 neutral(vec3 color) {
  const float startCompression = 0.76;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

vec3 toSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

vec4 unpremultiply(vec4 c) {
  return vec4(c.rgb / max(c.a, 1e-4), c.a);
}

void main() {
  vec2 flow = texture(tField, vUv).xy;
  vec2 drift = vec2(
    sin(vUv.y * 9.0 + uTime * 0.7) + sin(vUv.y * 21.0 - uTime * 1.1) * 0.6,
    sin(vUv.x * 8.0 - uTime * 0.6) + sin(vUv.x * 17.0 + uTime * 0.9) * 0.6
  );
  vec2 push = flow * uDistortion * 0.001 + drift * uAmbient * 0.0016;

  float lx = length(texture(tField, vUv - vec2(uFieldTexel.x, 0.0)).xy);
  float rx = length(texture(tField, vUv + vec2(uFieldTexel.x, 0.0)).xy);
  float by = length(texture(tField, vUv - vec2(0.0, uFieldTexel.y)).xy);
  float ty = length(texture(tField, vUv + vec2(0.0, uFieldTexel.y)).xy);
  vec2 grad = vec2(rx - lx, ty - by);

  vec2 toCursor = (vUv - uCursor) * vec2(uAspect, 1.0);
  float lens = smoothstep(uLensRadius, uLensRadius * 0.15, length(toCursor)) * uGlow;
  vec2 spread = normalize(toCursor + 1e-5) * (lens * uAberration * 0.006) / vec2(uAspect, 1.0);
  vec4 sr = unpremultiply(texture(tScene, vUv - push - spread));
  vec4 sg = unpremultiply(texture(tScene, vUv - push));
  vec4 sb = unpremultiply(texture(tScene, vUv - push + spread));

  float alpha = (sr.a + sg.a + sb.a) / 3.0;
  vec3 color = vec3(sr.r, sg.g, sb.b);

  vec3 normal = normalize(vec3(-grad * 0.3, 1.0));
  float spec = pow(max(dot(normal, normalize(vec3(-0.4, 0.55, 0.73))), 0.0), 16.0);
  color += spec * uSheen * 2.5 * alpha;

  float energy = length(flow);
  float rim = length(grad);
  float wave = smoothstep(0.4, 8.0, rim + energy * 0.12) * alpha;
  vec3 shimmer = 0.5 + 0.5 * cos(vec3(0.0, 2.094, 4.188) + energy * 0.045 + (grad.x - grad.y) * 0.1 + uTime * 0.6);
  color += shimmer * wave * uIridescence * 0.5;

  color = clamp(neutral(color * uExposure * uBrightness), 0.0, 1.0);
  float gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(mix(vec3(gray), color, uSaturation), 0.0);
  color = toSrgb(color);

  vec3 blended = color * alpha + uBackground * (1.0 - alpha) * uHasBackground;
  float grainMask = mix(alpha, 1.0, uHasBackground);
  float grainN = fract(sin(dot(gl_FragCoord.xy + vec2(uTime * 127.1, uTime * 311.7), vec2(12.9898, 78.233))) * 43758.5453);
  blended += (grainN - 0.5) * uGrain * (0.35 + 0.65 * lens) * 0.14 * grainMask;
  fragColor = vec4(max(blended, 0.0), mix(alpha, 1.0, uHasBackground));
}
`;
const CAMERA_DIR = new THREE.Vector3(0, -1, 4).normalize();
function fitFov(fov, aspect) {
    if (aspect >= 1)
        return fov;
    const half = THREE.MathUtils.degToRad(fov) / 2;
    const margin = 1 + 0.25 * (1 - aspect);
    return THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(half) * margin) / aspect));
}
const MODEL_LIFT = 0.3;
const RASTER_SIZE = 256;
const TEXTURE_SIZE = 512;
const ALPHA_THRESHOLD = 64;
const ROOM_BLOCKS = [
    {
        position: [-10.906, -1, 1.846],
        rotation: [0, -0.195, 0],
        scale: [2.328, 7.905, 4.651],
    },
    {
        position: [-5.607, -0.754, -0.758],
        rotation: [0, 0.994, 0],
        scale: [1.97, 1.534, 3.955],
    },
    {
        position: [6.167, -0.16, 7.803],
        rotation: [0, 0.561, 0],
        scale: [3.927, 6.285, 3.687],
    },
    {
        position: [-2.017, 0.018, 6.124],
        rotation: [0, 0.333, 0],
        scale: [2.002, 4.566, 2.064],
    },
    {
        position: [2.291, -0.756, -2.621],
        rotation: [0, -0.286, 0],
        scale: [1.546, 1.552, 1.496],
    },
    {
        position: [-2.193, -0.369, -5.547],
        rotation: [0, 0.516, 0],
        scale: [3.875, 3.487, 2.986],
    },
];
const ROOM_FORMERS = [
    {
        kind: "ring",
        intensity: 15,
        position: [2, 3, -2],
        scale: [10, 10, 10],
        lookAtCenter: true,
    },
    {
        kind: "box",
        intensity: 80,
        position: [-14, 10, 8],
        scale: [0.1, 2.5, 2.5],
    },
    {
        kind: "box",
        intensity: 80,
        position: [-14, 14, -4],
        scale: [0.1, 2.5, 2.5],
        withLight: true,
    },
    {
        kind: "box",
        intensity: 23,
        position: [14, 12, 0],
        scale: [0.1, 5, 5],
        withLight: true,
    },
    {
        kind: "box",
        intensity: 16,
        position: [0, 9, 14],
        scale: [5, 5, 0.1],
        withLight: true,
    },
    {
        kind: "box",
        intensity: 80,
        position: [7, 8, -14],
        scale: [2.5, 2.5, 0.1],
        withLight: true,
    },
    {
        kind: "box",
        intensity: 80,
        position: [-7, 16, -14],
        scale: [2.5, 2.5, 0.1],
        withLight: true,
    },
    {
        kind: "box",
        intensity: 1,
        position: [0, 20, 0],
        scale: [0.1, 0.1, 0.1],
        withLight: true,
    },
    {
        kind: "box",
        intensity: 20,
        position: [0, 15, 0],
        scale: [10, 1, 10],
        withLight: true,
    },
];
function flattenCapNormals(geometry) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const cb = new THREE.Vector3();
    const ab = new THREE.Vector3();
    for (const group of geometry.groups) {
        if (group.materialIndex !== 0)
            continue;
        for (let i = group.start; i < group.start + group.count; i += 3) {
            a.fromBufferAttribute(position, i);
            b.fromBufferAttribute(position, i + 1);
            c.fromBufferAttribute(position, i + 2);
            cb.subVectors(c, b);
            ab.subVectors(a, b);
            cb.cross(ab).normalize();
            for (let j = 0; j < 3; j++)
                normal.setXYZ(i + j, cb.x, cb.y, cb.z);
        }
    }
    normal.needsUpdate = true;
}
function disposeObject(root, keep) {
    root.traverse((node) => {
        const mesh = node;
        if (mesh.geometry)
            mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
        for (const material of materials) {
            if (!material || material === keep)
                continue;
            for (const value of Object.values(material)) {
                if (value instanceof THREE.Texture)
                    value.dispose();
            }
            material.dispose();
        }
    });
}
function roundLoopCorners(points, radius) {
    const n = points.length;
    if (n < 3)
        return points;
    const out = [];
    for (let i = 0; i < n; i++) {
        const prev = points[(i - 1 + n) % n];
        const curr = points[i];
        const next = points[(i + 1) % n];
        const inDir = curr.clone().sub(prev);
        const outDir = next.clone().sub(curr);
        const lenIn = inDir.length();
        const lenOut = outDir.length();
        if (lenIn < 1e-9 || lenOut < 1e-9)
            continue;
        inDir.divideScalar(lenIn);
        outDir.divideScalar(lenOut);
        const angle = Math.acos(Math.min(Math.max(inDir.dot(outDir), -1), 1));
        if (angle < 0.1) {
            out.push(curr.clone());
            continue;
        }
        const trim = Math.min(radius, lenIn * 0.5, lenOut * 0.5);
        const p0 = curr.clone().addScaledVector(inDir, -trim);
        const p1 = curr.clone().addScaledVector(outDir, trim);
        const steps = Math.max(2, Math.ceil(angle / 0.3));
        for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const a = (1 - t) * (1 - t);
            const b = 2 * (1 - t) * t;
            const c = t * t;
            out.push(new THREE.Vector2(a * p0.x + b * curr.x + c * p1.x, a * p0.y + b * curr.y + c * p1.y));
        }
    }
    return out.length >= 3 ? out : points;
}
function dedupeClosingPoint(points) {
    if (points.length > 1 &&
        points[0].distanceToSquared(points[points.length - 1]) < 1e-12) {
        return points.slice(0, -1);
    }
    return points;
}
function roundShapeCorners(shapes, radius) {
    if (radius < 1e-6)
        return shapes;
    return shapes.map((shape) => {
        const extracted = shape.extractPoints(24);
        const rounded = new THREE.Shape(roundLoopCorners(dedupeClosingPoint(extracted.shape), radius));
        for (const hole of extracted.holes) {
            rounded.holes.push(new THREE.Path(roundLoopCorners(dedupeClosingPoint(hole), radius)));
        }
        return rounded;
    });
}
function mapShapeUvs(geometry, bounds) {
    let minX = 0;
    let minY = 0;
    let spanX;
    let spanY;
    if (bounds) {
        spanX = Math.max(bounds.spanX, 1e-6);
        spanY = Math.max(bounds.spanY, 1e-6);
    }
    else {
        geometry.computeBoundingBox();
        const box = geometry.boundingBox;
        if (!box)
            return;
        minX = box.min.x;
        minY = box.min.y;
        spanX = Math.max(box.max.x - box.min.x, 1e-6);
        spanY = Math.max(box.max.y - box.min.y, 1e-6);
    }
    const position = geometry.getAttribute("position");
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
        uv[i * 2] = (position.getX(i) - minX) / spanX;
        uv[i * 2 + 1] = (position.getY(i) - minY) / spanY;
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}
export function createLiquidObject(elements, options = {}) {
    const { canvas } = elements;
    const config = { ...DEFAULTS, ...resolveOptions(DEFAULTS, options) };
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: true,
            powerPreference: "high-performance",
        });
    }
    catch {
        return null;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(config.fov, 1, 0.1, 200);
    camera.position.copy(CAMERA_DIR).multiplyScalar(config.cameraDistance);
    const floatGroup = new THREE.Group();
    floatGroup.position.y = MODEL_LIFT;
    const fitGroup = new THREE.Group();
    floatGroup.add(fitGroup);
    scene.add(floatGroup);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.enablePan = false;
    scene.add(camera);
    const surface = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: 0,
        roughness: 0.35,
        envMapIntensity: 1,
    });
    const baseLooks = new Map();
    function rememberLook(material) {
        if (baseLooks.has(material))
            return;
        const standard = material;
        baseLooks.set(material, {
            color: standard.color ? standard.color.clone() : new THREE.Color(1, 1, 1),
            metalness: typeof standard.metalness === "number" ? standard.metalness : 0,
            roughness: typeof standard.roughness === "number" ? standard.roughness : 0.5,
        });
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    let roomScene = null;
    let ringMaterial = null;
    let envTarget = null;
    let envDirty = true;
    function buildRoom() {
        roomScene = new THREE.Scene();
        const room = new THREE.Group();
        room.position.set(0, -0.5, 0);
        roomScene.add(room);
        for (const [x, z] of [
            [-15, 15],
            [15, 15],
            [15, -15],
            [-15, -15],
        ]) {
            const spot = new THREE.SpotLight(0xffffff, 2, 0, 0.2, 1, 0);
            spot.position.set(x, 20, z);
            room.add(spot, spot.target);
        }
        const center = new THREE.PointLight(0xffffff, 100, 28, 2);
        center.position.set(0.5, 14, 0.5);
        room.add(center);
        const box = new THREE.BoxGeometry();
        const shell = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: "gray", side: THREE.BackSide }));
        shell.position.set(0, 13.2, 0);
        shell.scale.set(31.5, 28.5, 31.5);
        room.add(shell);
        const white = new THREE.MeshStandardMaterial({ color: 0xffffff });
        for (const def of ROOM_BLOCKS) {
            const mesh = new THREE.Mesh(box, white);
            mesh.position.set(...def.position);
            mesh.rotation.set(...def.rotation);
            mesh.scale.set(...def.scale);
            room.add(mesh);
        }
        for (const def of ROOM_FORMERS) {
            const geometry = def.kind === "ring"
                ? new THREE.RingGeometry(0.5, 1, 64)
                : new THREE.BoxGeometry();
            const material = new THREE.MeshBasicMaterial({
                side: THREE.DoubleSide,
                toneMapped: false,
            });
            material.color
                .set(def.kind === "ring" ? config.highlight : "#ffffff")
                .multiplyScalar(def.intensity);
            if (def.kind === "ring")
                ringMaterial = material;
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(...def.position);
            mesh.scale.set(...def.scale);
            if (def.lookAtCenter)
                mesh.lookAt(0, 0, 0);
            room.add(mesh);
            if (def.withLight) {
                const light = new THREE.PointLight(0xffffff, 100, 28, 2);
                light.position.set(...def.position);
                room.add(light);
            }
        }
    }
    function refreshEnvironment() {
        if (!roomScene)
            buildRoom();
        if (ringMaterial) {
            ringMaterial.color.set(config.highlight).multiplyScalar(15);
        }
        envTarget?.dispose();
        envTarget = pmrem.fromScene(roomScene, 0.6, 0.1, 1000);
        scene.environment = envTarget.texture;
    }
    let model = null;
    let modelMaxDim = 1;
    let assetSource = null;
    let builtDepth = -1;
    let builtBevel = -1;
    let loadedSrc = null;
    let loadToken = 0;
    let disposed = false;
    function applyFit() {
        if (!model)
            return;
        fitGroup.scale.setScalar(config.scale / modelMaxDim);
    }
    function clearModel() {
        if (!model)
            return;
        fitGroup.remove(model);
        disposeObject(model, surface);
        model = null;
    }
    function clearAsset() {
        if (assetSource?.kind === "mesh")
            disposeObject(assetSource.scene, surface);
        assetSource = null;
        builtDepth = -1;
        builtBevel = -1;
        clearModel();
    }
    function mountModel(next) {
        clearModel();
        model = next;
        const bounds = new THREE.Box3().setFromObject(model);
        const size = bounds.getSize(new THREE.Vector3());
        const offset = bounds.getCenter(new THREE.Vector3());
        modelMaxDim = Math.max(size.x, size.y, size.z, 1e-4);
        model.position.sub(offset);
        applyFit();
        fitGroup.add(model);
    }
    function buildModel() {
        if (!assetSource)
            return;
        if (assetSource.kind === "mesh") {
            if (model)
                return;
            assetSource.scene.traverse((node) => {
                const mesh = node;
                if (!mesh.isMesh)
                    return;
                const materials = Array.isArray(mesh.material)
                    ? mesh.material
                    : [mesh.material];
                for (const material of materials) {
                    if (!material)
                        continue;
                    rememberLook(material);
                }
                if (!mesh.geometry.getAttribute("normal")) {
                    mesh.geometry.computeVertexNormals();
                }
            });
            mountModel(assetSource.scene);
            return;
        }
        const depth = Math.min(Math.max(config.depth, 0.02), 1);
        const bevel = Math.min(Math.max(config.bevel, 0), 1);
        if (model && depth === builtDepth && bevel === builtBevel)
            return;
        builtDepth = depth;
        builtBevel = bevel;
        const box = new THREE.Box2();
        for (const shape of assetSource.shapes) {
            for (const point of shape.getPoints(4))
                box.expandByPoint(point);
        }
        const size2d = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, 1e-4);
        const depthUnits = depth * size2d;
        const bevelAmount = bevel * depthUnits * 0.5;
        const shapes = roundShapeCorners(assetSource.shapes, bevelAmount * 1.25);
        let geometry = new THREE.ExtrudeGeometry(shapes, {
            depth: Math.max(depthUnits - bevelAmount * 2, depthUnits * 0.1),
            bevelEnabled: bevelAmount > 1e-4,
            bevelThickness: bevelAmount,
            bevelSize: bevelAmount * 0.9,
            bevelOffset: 0,
            bevelSegments: 12,
            curveSegments: 24,
        });
        geometry = toCreasedNormals(geometry, Math.PI / 7);
        flattenCapNormals(geometry);
        mapShapeUvs(geometry, assetSource.uvSpan);
        geometry.rotateX(Math.PI);
        surface.map = assetSource.texture ?? null;
        surface.needsUpdate = true;
        mountModel(new THREE.Mesh(geometry, surface));
    }
    function loadAsset() {
        if (assetSource)
            return;
        const bubble = new THREE.Shape();
        bubble.moveTo(-36, -28);
        bubble.quadraticCurveTo(-48, -28, -48, -14);
        bubble.lineTo(-48, 18);
        bubble.quadraticCurveTo(-48, 32, -34, 32);
        bubble.lineTo(34, 32);
        bubble.quadraticCurveTo(48, 32, 48, 18);
        bubble.lineTo(48, -14);
        bubble.quadraticCurveTo(48, -28, 34, -28);
        bubble.lineTo(2, -28);
        bubble.lineTo(-22, -44);
        bubble.lineTo(-22, -28);
        bubble.closePath();
        for (const center of [-22, 0, 22]) {
            const hole = new THREE.Path();
            hole.absarc(center, 1, 5, 0, Math.PI * 2, false);
            bubble.holes.push(hole);
        }
        assetSource = { kind: "shapes", shapes: [bubble], texture: null, uvSpan: null };
        buildModel();
        config.onLoad?.();
    }
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    const onMotionChange = () => {
        reducedMotion = motionQuery.matches;
        if (reducedMotion) {
            floatGroup.rotation.set(0, 0, 0);
            floatGroup.scale.setScalar(1);
        }
        applyOptions();
    };
    motionQuery.addEventListener("change", onMotionChange);
    const backgroundColor = new THREE.Color();
    const tintColor = new THREE.Color();
    const quad = new THREE.BufferGeometry();
    quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const passScene = new THREE.Scene();
    const passCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const blankPass = new THREE.ShaderMaterial();
    const passMesh = new THREE.Mesh(quad, blankPass);
    passMesh.frustumCulled = false;
    passScene.add(passMesh);
    function makePass(fragmentShader, uniforms) {
        return new THREE.ShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: QUAD_VERT,
            fragmentShader,
            uniforms,
            depthTest: false,
            depthWrite: false,
            blending: THREE.NoBlending,
        });
    }
    function makeSimTarget(size, format) {
        const target = new THREE.WebGLRenderTarget(size, size, {
            format,
            type: THREE.HalfFloatType,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            wrapS: THREE.ClampToEdgeWrapping,
            wrapT: THREE.ClampToEdgeWrapping,
            depthBuffer: false,
            stencilBuffer: false,
        });
        target.texture.colorSpace = THREE.NoColorSpace;
        target.texture.generateMipmaps = false;
        return target;
    }
    const velocity = [
        makeSimTarget(SIM_RES, THREE.RGBAFormat),
        makeSimTarget(SIM_RES, THREE.RGBAFormat),
    ];
    const pressure = [
        makeSimTarget(SIM_RES, THREE.RGBAFormat),
        makeSimTarget(SIM_RES, THREE.RGBAFormat),
    ];
    const field = [
        makeSimTarget(FIELD_RES, THREE.RGBAFormat),
        makeSimTarget(FIELD_RES, THREE.RGBAFormat),
    ];
    const divergence = makeSimTarget(SIM_RES, THREE.RGBAFormat);
    const curl = makeSimTarget(SIM_RES, THREE.RGBAFormat);
    const sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        samples: 4,
    });
    sceneTarget.texture.colorSpace = THREE.LinearSRGBColorSpace;
    sceneTarget.texture.generateMipmaps = false;
    const simTexel = new THREE.Vector2(1 / SIM_RES, 1 / SIM_RES);
    const fieldTexel = new THREE.Vector2(1 / FIELD_RES, 1 / FIELD_RES);
    const splatPass = makePass(SPLAT_FRAG, {
        tTarget: { value: null },
        uPoint: { value: new THREE.Vector2(0.5, 0.5) },
        uValue: { value: new THREE.Vector3() },
        uRadius: { value: 0.02 },
        uAspect: { value: 1 },
    });
    const curlPass = makePass(CURL_FRAG, {
        tVelocity: { value: null },
        uTexel: { value: simTexel },
    });
    const vorticityPass = makePass(VORTICITY_FRAG, {
        tVelocity: { value: null },
        tCurl: { value: curl.texture },
        uTexel: { value: simTexel },
        uCurl: { value: 1 },
        uDt: { value: SIM_STEP },
    });
    const divergencePass = makePass(DIVERGENCE_FRAG, {
        tVelocity: { value: null },
        uTexel: { value: simTexel },
    });
    const pressurePass = makePass(PRESSURE_FRAG, {
        tPressure: { value: null },
        tDivergence: { value: divergence.texture },
        uTexel: { value: simTexel },
    });
    const gradientPass = makePass(GRADIENT_FRAG, {
        tPressure: { value: null },
        tVelocity: { value: null },
        uTexel: { value: simTexel },
    });
    const advectPass = makePass(ADVECT_FRAG, {
        tVelocity: { value: null },
        tSource: { value: null },
        uTexel: { value: simTexel },
        uDt: { value: SIM_STEP },
        uDissipation: { value: 0.98 },
    });
    const fadePass = makePass(FADE_FRAG, {
        tSource: { value: null },
        uFade: { value: 0.8 },
    });
    const compositePass = makePass(COMPOSITE_FRAG, {
        tScene: { value: sceneTarget.texture },
        tField: { value: field[0].texture },
        uFieldTexel: { value: fieldTexel },
        uDistortion: { value: 1 },
        uAberration: { value: 0.4 },
        uGrain: { value: 0.25 },
        uCursor: { value: new THREE.Vector2(0.5, 0.5) },
        uLensRadius: { value: 0.3 },
        uGlow: { value: 0 },
        uAspect: { value: 1 },
        uSheen: { value: 0.5 },
        uIridescence: { value: 1 },
        uAmbient: { value: 0.5 },
        uTime: { value: 0 },
        uBackground: { value: new THREE.Vector3() },
        uHasBackground: { value: 0 },
        uExposure: { value: 1 },
        uBrightness: { value: 1 },
        uSaturation: { value: 1 },
    });
    function runPass(material, target) {
        passMesh.material = material;
        renderer.setRenderTarget(target);
        renderer.render(passScene, passCamera);
    }
    function wipe(target) {
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, false, false);
    }
    function clearSimulation() {
        for (const target of [
            ...velocity,
            ...pressure,
            ...field,
            divergence,
            curl,
        ]) {
            wipe(target);
        }
        renderer.setRenderTarget(null);
    }
    const splatValue = new THREE.Vector3();
    let aspect = 1;
    const pointer = new THREE.Vector2(0.5, 0.5);
    const queued = [];
    const pointers = new Map();
    let simEnergy = 0;
    const cursorUv = new THREE.Vector2(0.5, 0.5);
    let glow = 0;
    const wobbleTilt = new THREE.Vector2();
    const wobbleTiltVel = new THREE.Vector2();
    let squash = 0;
    let squashVel = 0;
    const rectCache = createRectCache(canvas);
    function onPointerMove(event) {
        const rect = rectCache.current;
        if (rect.width < 1 || rect.height < 1)
            return;
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        const previous = pointers.get(event.pointerId);
        pointers.set(event.pointerId, { x: px, y: py });
        cursorUv.set(px / rect.width, 1 - py / rect.height);
        if (!previous)
            return;
        const force = Math.max(config.cursorForce, 0) * 1.1;
        const dx = (px - previous.x) * force;
        const dy = -(py - previous.y) * force;
        if (dx * dx + dy * dy < 1e-8)
            return;
        if (queued.length < 64) {
            queued.push([px / rect.width, 1 - py / rect.height, dx, dy, 1]);
        }
        const kick = Math.max(config.wobble, 0) * 0.0025;
        wobbleTiltVel.x -= dy * kick;
        wobbleTiltVel.y += dx * kick;
    }
    function onPointerDown(event) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1)
            return;
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        pointers.set(event.pointerId, { x: px, y: py });
        cursorUv.set(px / rect.width, 1 - py / rect.height);
        const strength = Math.max(config.splash, 0);
        if (strength <= 0)
            return;
        squashVel -= 1.8 * Math.min(strength, 2) * Math.max(config.wobble, 0);
        const x = px / rect.width;
        const y = 1 - py / rect.height;
        for (let i = 0; i < 8 && queued.length < 64; i++) {
            const angle = (i / 8) * Math.PI * 2;
            const cx = Math.cos(angle);
            const cy = Math.sin(angle);
            queued.push([
                x + cx * 0.02,
                y + cy * 0.02,
                cx * 70 * strength,
                cy * 70 * strength,
                2.2,
            ]);
        }
    }
    function onPointerLeave(event) {
        pointers.delete(event.pointerId);
    }
    canvas.addEventListener("pointermove", onPointerMove, { passive: true });
    canvas.addEventListener("pointerdown", onPointerDown, { passive: true });
    canvas.addEventListener("pointerleave", onPointerLeave, { passive: true });
    canvas.addEventListener("pointercancel", onPointerLeave, { passive: true });
    function splat(target, value, radius) {
        splatPass.uniforms.tTarget.value = target[0].texture;
        splatPass.uniforms.uPoint.value.copy(pointer);
        splatPass.uniforms.uValue.value.copy(value);
        splatPass.uniforms.uRadius.value = radius;
        splatPass.uniforms.uAspect.value = aspect;
        runPass(splatPass, target[1]);
        target.reverse();
    }
    function stepSimulation(delta) {
        if (queued.length > 0) {
            const radius = Math.max(config.cursorSize, 0.02) * 0.01;
            for (const [x, y, dx, dy, r] of queued) {
                pointer.set(x, y);
                splatValue.set(dx, dy, 0);
                splat(velocity, splatValue, radius * r);
                splat(field, splatValue, radius * r);
            }
            queued.length = 0;
            simEnergy = 1;
        }
        curlPass.uniforms.tVelocity.value = velocity[0].texture;
        runPass(curlPass, curl);
        vorticityPass.uniforms.tVelocity.value = velocity[0].texture;
        vorticityPass.uniforms.uCurl.value = Math.max(config.swirl, 0) * 4;
        vorticityPass.uniforms.uDt.value = delta;
        runPass(vorticityPass, velocity[1]);
        velocity.reverse();
        divergencePass.uniforms.tVelocity.value = velocity[0].texture;
        runPass(divergencePass, divergence);
        fadePass.uniforms.tSource.value = pressure[0].texture;
        fadePass.uniforms.uFade.value = Math.pow(0.8, delta * 60);
        runPass(fadePass, pressure[1]);
        pressure.reverse();
        for (let i = 0; i < PRESSURE_STEPS; i++) {
            pressurePass.uniforms.tPressure.value = pressure[0].texture;
            runPass(pressurePass, pressure[1]);
            pressure.reverse();
        }
        gradientPass.uniforms.tPressure.value = pressure[0].texture;
        gradientPass.uniforms.tVelocity.value = velocity[0].texture;
        runPass(gradientPass, velocity[1]);
        velocity.reverse();
        const settle = Math.min(Math.max(config.persistence, 0), 1);
        const frames = delta * 60;
        const flowDecay = Math.pow(0.985 + settle * 0.015, frames);
        const fieldDecay = Math.pow(0.9 + settle * 0.099, frames);
        advectPass.uniforms.tVelocity.value = velocity[0].texture;
        advectPass.uniforms.tSource.value = velocity[0].texture;
        advectPass.uniforms.uDt.value = delta;
        advectPass.uniforms.uTexel.value = simTexel;
        advectPass.uniforms.uDissipation.value = flowDecay;
        runPass(advectPass, velocity[1]);
        velocity.reverse();
        advectPass.uniforms.tVelocity.value = velocity[0].texture;
        advectPass.uniforms.tSource.value = field[0].texture;
        advectPass.uniforms.uTexel.value = fieldTexel;
        advectPass.uniforms.uDissipation.value = fieldDecay;
        runPass(advectPass, field[1]);
        field.reverse();
        simEnergy *= fieldDecay;
        renderer.setRenderTarget(null);
    }
    function applyOptions() {
        scene.background = null;
        renderer.setClearColor(0x000000, 0);
        scene.environmentIntensity = config.environmentIntensity;
        controls.enableRotate = config.orbit;
        controls.enableZoom = config.zoom;
        controls.autoRotate = config.autoRotate && !reducedMotion;
        controls.autoRotateSpeed = config.autoRotateSpeed;
        camera.fov = fitFov(config.fov, camera.aspect);
        camera.updateProjectionMatrix();
        floatGroup.position.x = config.xOffset;
        floatGroup.position.y = MODEL_LIFT + config.yOffset;
        const gloss = Math.min(Math.max(config.gloss, 0), 1);
        const metallic = Math.min(Math.max(config.metallic, 0), 1);
        const roughness = 1 - gloss;
        if (config.tint)
            tintColor.set(config.tint);
        else
            tintColor.set(0xffffff);
        surface.roughness = roughness;
        surface.metalness = metallic;
        surface.color.copy(tintColor);
        for (const [material, base] of baseLooks) {
            const standard = material;
            if (standard.color)
                standard.color.copy(base.color).multiply(tintColor);
            if (typeof standard.metalness === "number") {
                standard.metalness = base.metalness + (1 - base.metalness) * metallic;
            }
            if (typeof standard.roughness === "number") {
                standard.roughness =
                    base.roughness + (0.25 - base.roughness) * metallic;
            }
        }
        compositePass.uniforms.uDistortion.value = Math.max(config.distortion, 0);
        compositePass.uniforms.uAberration.value = Math.min(Math.max(config.aberration, 0), 1);
        compositePass.uniforms.uGrain.value = Math.min(Math.max(config.grain, 0), 1);
        compositePass.uniforms.uLensRadius.value =
            0.12 + Math.min(Math.max(config.cursorSize, 0.02), 1) * 0.45;
        compositePass.uniforms.uSheen.value = Math.max(config.sheen, 0);
        compositePass.uniforms.uIridescence.value = Math.max(config.iridescence, 0);
        compositePass.uniforms.uAmbient.value = reducedMotion
            ? 0
            : Math.max(config.ambient, 0);
        compositePass.uniforms.uBrightness.value = Math.max(config.brightness, 0);
        compositePass.uniforms.uSaturation.value = Math.max(config.saturation, 0);
        if (config.background) {
            backgroundColor.set(config.background);
            compositePass.uniforms.uBackground.value.set(backgroundColor.r, backgroundColor.g, backgroundColor.b);
            compositePass.uniforms.uHasBackground.value = 1;
        }
        else {
            compositePass.uniforms.uHasBackground.value = 0;
        }
        applyFit();
        buildModel();
    }
    function resize() {
        const width = Math.max(canvas.clientWidth, 1);
        const height = Math.max(canvas.clientHeight, 1);
        const pr = getCanvasPixelRatio(canvas, renderer.getContext());
        renderer.setPixelRatio(pr);
        renderer.setSize(width, height, false);
        sceneTarget.setSize(Math.max(1, Math.round(width * pr)), Math.max(1, Math.round(height * pr)));
        camera.aspect = width / height;
        camera.fov = fitFov(config.fov, camera.aspect);
        camera.updateProjectionMatrix();
        aspect = width / height;
        splatPass.uniforms.uAspect.value = aspect;
    }
    const observer = createCanvasResizeObserver(resize);
    observer.observe(canvas);
    resize();
    clearSimulation();
    applyOptions();
    loadAsset();
    let inView = true;
    let pageVisible = typeof document === "undefined" || document.visibilityState !== "hidden";
    let loopRunning = false;
    let lastTime = 0;
    let elapsed = Math.random() * 100;
    function tick(time) {
        if (!inView || !pageVisible) {
            lastTime = 0;
            stopLoop();
            return;
        }
        const delta = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
        lastTime = time;
        if (envDirty) {
            envDirty = false;
            refreshEnvironment();
        }
        controls.update();
        if (!reducedMotion) {
            elapsed += delta * config.floatSpeed;
            wobbleTiltVel.x += (wobbleTilt.x * -46 - wobbleTiltVel.x * 4.6) * delta;
            wobbleTiltVel.y += (wobbleTilt.y * -46 - wobbleTiltVel.y * 4.6) * delta;
            if (wobbleTiltVel.length() > 3)
                wobbleTiltVel.setLength(3);
            wobbleTilt.addScaledVector(wobbleTiltVel, delta);
            if (wobbleTilt.length() > 0.3)
                wobbleTilt.setLength(0.3);
            squashVel += (squash * -64 - squashVel * 5.2) * delta;
            squash = Math.min(Math.max(squash + squashVel * delta, -0.3), 0.3);
            const bulge = 1 - squash * 0.5;
            floatGroup.scale.set(bulge, 1 + squash, bulge);
            floatGroup.rotation.x =
                (Math.cos(elapsed / 4) / 8) * config.rotationIntensity + wobbleTilt.x;
            floatGroup.rotation.y =
                (Math.sin(elapsed / 4) / 8) * config.rotationIntensity + wobbleTilt.y;
            floatGroup.rotation.z =
                (Math.sin(elapsed / 4) / 20) * config.rotationIntensity;
            floatGroup.position.y =
                MODEL_LIFT +
                    config.yOffset +
                    (Math.sin(elapsed / 1.5) / 10) * config.floatIntensity;
        }
        if (delta > 0 && (queued.length > 0 || simEnergy > 0.002)) {
            stepSimulation(Math.min(delta, SIM_STEP * 2));
        }
        renderer.setRenderTarget(sceneTarget);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(scene, camera);
        compositePass.uniforms.tField.value = field[0].texture;
        compositePass.uniforms.uTime.value = time * 0.001;
        glow += ((pointers.size > 0 ? 1 : 0) - glow) * Math.min(delta * 6, 1);
        compositePass.uniforms.uGlow.value = glow;
        compositePass.uniforms.uCursor.value.copy(cursorUv);
        compositePass.uniforms.uAspect.value = aspect;
        compositePass.uniforms.uExposure.value = renderer.toneMappingExposure;
        runPass(compositePass, null);
    }
    function startLoop() {
        if (loopRunning || !inView || !pageVisible || disposed)
            return;
        loopRunning = true;
        renderer.setAnimationLoop(tick);
    }
    function stopLoop() {
        if (!loopRunning)
            return;
        loopRunning = false;
        renderer.setAnimationLoop(null);
    }
    const viewObserver = typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            inView = entries[entries.length - 1]?.isIntersecting ?? true;
            if (inView) {
                startLoop();
            }
            else {
                stopLoop();
            }
        })
        : null;
    viewObserver?.observe(canvas);
    const onVisibilityChange = () => {
        pageVisible = document.visibilityState !== "hidden";
        if (pageVisible) {
            lastTime = 0;
            startLoop();
        }
        else {
            stopLoop();
        }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    startLoop();
    return {
        setOptions(next) {
            next = resolveOptions(DEFAULTS, next);
            let changed = false;
            for (const [key, value] of Object.entries(next)) {
                if (typeof value === "function")
                    continue;
                if (config[key] !== value) {
                    changed = true;
                    break;
                }
            }
            if (!changed) {
                Object.assign(config, next);
                return;
            }
            const previousHighlight = config.highlight;
            const previousDistance = config.cameraDistance;
            Object.assign(config, next);
            if (config.highlight !== previousHighlight)
                envDirty = true;
            if (config.cameraDistance !== previousDistance) {
                camera.position.copy(CAMERA_DIR).multiplyScalar(config.cameraDistance);
            }
            applyOptions();
            loadAsset();
            startLoop();
        },
        resize,
        destroy() {
            disposed = true;
            rectCache.destroy();
            loadToken += 1;
            stopLoop();
            observer.disconnect();
            viewObserver?.disconnect();
            document.removeEventListener("visibilitychange", onVisibilityChange);
            canvas.removeEventListener("pointermove", onPointerMove);
            canvas.removeEventListener("pointerdown", onPointerDown);
            canvas.removeEventListener("pointerleave", onPointerLeave);
            canvas.removeEventListener("pointercancel", onPointerLeave);
            motionQuery.removeEventListener("change", onMotionChange);
            controls.dispose();
            clearAsset();
            if (roomScene)
                disposeObject(roomScene);
            envTarget?.dispose();
            pmrem.dispose();
            surface.dispose();
            quad.dispose();
            blankPass.dispose();
            for (const material of [
                splatPass,
                curlPass,
                vorticityPass,
                divergencePass,
                pressurePass,
                gradientPass,
                advectPass,
                fadePass,
                compositePass,
            ]) {
                material.dispose();
            }
            for (const target of [
                ...velocity,
                ...pressure,
                ...field,
                divergence,
                curl,
                sceneTarget,
            ]) {
                target.dispose();
            }
            renderer.dispose();
        },
    };
}
