"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  Compartment,
  SimulationState,
} from "@/lib/simulation";
import type { CausalGraph } from "@/lib/graph";
import { NODE_COLORS } from "@/lib/types";
import { signedEdge } from "@/lib/simulation";

export type SceneView = "cell" | "network";

type SceneHandles = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  nodes: Map<string, THREE.Mesh>;
  nodeLabels: Map<string, THREE.Sprite>;
  particles: { mesh: THREE.Mesh; edge: { source: string; target: string }; offset: number }[];
  edges: THREE.Line[];
  raycaster: THREE.Raycaster;
  pointer: THREE.Vector2;
  raf: number;
};

const COMPARTMENT_RADII: Record<Compartment, number> = {
  nucleus: 2.2,
  lysosome: 3.3,
  mitochondria: 4.2,
  cytoplasm: 5.1,
  membrane: 6.2,
  extracellular: 8,
};

function seeded(id: string, salt = 0): number {
  let h = 2166136261 + salt;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function nodePosition(
  id: string,
  compartment: Compartment,
  view: SceneView,
): THREE.Vector3 {
  const a = seeded(id, 1) * Math.PI * 2;
  const b = (seeded(id, 2) - 0.5) * Math.PI;
  const base = view === "network" ? 7.5 : COMPARTMENT_RADII[compartment];
  const r = base * (0.72 + seeded(id, 3) * 0.3);
  return new THREE.Vector3(
    Math.cos(a) * Math.cos(b) * r,
    Math.sin(b) * r * 0.7,
    Math.sin(a) * Math.cos(b) * r,
  );
}

function textSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const fontSize = 34;
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  const width = Math.ceil(ctx.measureText(text).width + 28);
  canvas.width = Math.min(540, width);
  canvas.height = 60;
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillStyle = "rgba(3,7,18,.72)";
  roundRect(ctx, 0, 0, canvas.width, canvas.height, 14);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const shown = text.length > 26 ? `${text.slice(0, 25)}…` : text;
  ctx.fillText(shown, canvas.width / 2, canvas.height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(Math.min(4.8, canvas.width / 80), 0.75, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function compartmentShell(
  radius: number,
  color: number,
  opacity: number,
  wireframe = false,
): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(radius, 48, 32);
  const material = new THREE.MeshPhysicalMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    roughness: 0.32,
    metalness: 0.05,
    transmission: wireframe ? 0 : 0.3,
    depthWrite: false,
    wireframe,
  });
  return new THREE.Mesh(geometry, material);
}

function makeMitochondrion(): THREE.Group {
  const group = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.38, 1.2, 8, 20),
    new THREE.MeshStandardMaterial({ color: 0xf97316, transparent: true, opacity: 0.5 }),
  );
  outer.rotation.z = Math.PI / 2;
  group.add(outer);
  for (let i = -2; i <= 2; i += 1) {
    const line = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.025, 8, 20, Math.PI * 1.3),
      new THREE.MeshBasicMaterial({ color: 0xfed7aa }),
    );
    line.position.set(i * 0.22, 0, 0);
    line.rotation.y = Math.PI / 2;
    group.add(line);
  }
  return group;
}

export default function SystemsBiologyScene({
  graph,
  state,
  view,
  showCompartments,
  showLabels,
  isolate,
  speed,
  playing,
  onSelect,
}: {
  graph: CausalGraph;
  state: SimulationState;
  view: SceneView;
  showCompartments: boolean;
  showLabels: boolean;
  isolate: string | null;
  speed: number;
  playing: boolean;
  onSelect: (id: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handlesRef = useRef<SceneHandles | null>(null);
  const stateRef = useRef(state);
  const speedRef = useRef(speed);
  const playingRef = useRef(playing);
  const isolateRef = useRef(isolate);
  const showLabelsRef = useRef(showLabels);
  stateRef.current = state;
  speedRef.current = speed;
  playingRef.current = playing;
  isolateRef.current = isolate;
  showLabelsRef.current = showLabels;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = "";

    const width = Math.max(320, host.clientWidth);
    const height = Math.max(380, host.clientHeight);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050710);
    scene.fog = new THREE.FogExp2(0x050710, 0.018);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 4.5, 20);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 7;
    controls.maxDistance = 42;

    scene.add(new THREE.HemisphereLight(0x93c5fd, 0x111827, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(8, 10, 12);
    scene.add(key);
    const violet = new THREE.PointLight(0x8b5cf6, 20, 28);
    violet.position.set(-8, -4, 8);
    scene.add(violet);

    // Star / molecular field
    const starsGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(900);
    for (let i = 0; i < starPos.length; i += 3) {
      starPos[i] = (Math.random() - 0.5) * 45;
      starPos[i + 1] = (Math.random() - 0.5) * 30;
      starPos[i + 2] = (Math.random() - 0.5) * 30;
    }
    starsGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    scene.add(
      new THREE.Points(
        starsGeo,
        new THREE.PointsMaterial({ color: 0x3b82f6, size: 0.035, opacity: 0.5, transparent: true }),
      ),
    );

    if (view === "cell" && showCompartments) {
      const membrane = compartmentShell(6.4, 0x38bdf8, 0.09);
      membrane.name = "compartment:membrane";
      scene.add(membrane);
      const membraneWire = compartmentShell(6.48, 0x60a5fa, 0.15, true);
      scene.add(membraneWire);

      const nucleus = compartmentShell(2.35, 0xa855f7, 0.22);
      nucleus.name = "compartment:nucleus";
      scene.add(nucleus);
      const nucleolus = compartmentShell(0.65, 0xf472b6, 0.32);
      nucleolus.position.set(0.35, 0.25, 0.15);
      scene.add(nucleolus);

      for (let i = 0; i < 4; i += 1) {
        const mito = makeMitochondrion();
        const angle = (i / 4) * Math.PI * 2 + 0.4;
        mito.position.set(Math.cos(angle) * 4.1, (i % 2 ? -1 : 1) * 1.7, Math.sin(angle) * 3.1);
        mito.rotation.y = angle;
        scene.add(mito);
      }
      for (let i = 0; i < 5; i += 1) {
        const lysosome = compartmentShell(0.28 + seeded(`lys${i}`) * 0.16, 0x22c55e, 0.38);
        const angle = seeded(`lysa${i}`) * Math.PI * 2;
        lysosome.position.set(Math.cos(angle) * 3.2, (seeded(`lysy${i}`) - 0.5) * 5, Math.sin(angle) * 3.2);
        scene.add(lysosome);
      }
    }

    const nodes = new Map<string, THREE.Mesh>();
    const nodeLabels = new Map<string, THREE.Sprite>();
    const positions = new Map<string, THREE.Vector3>();

    for (const graphNode of graph.nodes) {
      const dyn = stateRef.current.nodes[graphNode.id];
      if (!dyn) continue;
      const position = nodePosition(graphNode.id, dyn.compartment, view);
      positions.set(graphNode.id, position);
      const color = new THREE.Color(NODE_COLORS[graphNode.type] ?? "#94a3b8");
      const geometry = graphNode.type === "Drug"
        ? new THREE.OctahedronGeometry(0.38, 1)
        : graphNode.type === "Pathway"
          ? new THREE.TorusKnotGeometry(0.24, 0.08, 48, 8)
          : new THREE.IcosahedronGeometry(0.3, 2);
      const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.18 + dyn.activity * 0.8,
        roughness: 0.3,
        metalness: graphNode.type === "Drug" ? 0.65 : 0.22,
        transparent: true,
        opacity: 0.94,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(position);
      mesh.scale.setScalar(0.75 + dyn.activity * 0.8);
      mesh.userData.nodeId = graphNode.id;
      mesh.userData.baseColor = color.clone();
      scene.add(mesh);
      nodes.set(graphNode.id, mesh);

      const label = textSprite(graphNode.id, "#e2e8f0");
      label.position.copy(position).add(new THREE.Vector3(0, 0.62, 0));
      label.visible = showLabelsRef.current;
      scene.add(label);
      nodeLabels.set(graphNode.id, label);
    }

    const edges: THREE.Line[] = [];
    const particles: SceneHandles["particles"] = [];
    for (const edge of graph.edges) {
      const source = positions.get(edge.source);
      const target = positions.get(edge.target);
      if (!source || !target) continue;
      const inhibitory = signedEdge(edge) < 0;
      const color = inhibitory ? 0xff453a : edge.relation === "causes" ? 0xff9f0a : 0x30d158;
      const curve = new THREE.QuadraticBezierCurve3(
        source,
        source.clone().lerp(target, 0.5).add(new THREE.Vector3(0, 0.5 + seeded(edge.source + edge.target) * 1.5, 0)),
        target,
      );
      const points = curve.getPoints(36);
      const geo = new THREE.BufferGeometry().setFromPoints(points);
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.18 + edge.confidence * 0.5,
      });
      const line = new THREE.Line(geo, mat);
      line.userData.source = edge.source;
      line.userData.target = edge.target;
      line.userData.curve = curve;
      scene.add(line);
      edges.push(line);

      const particle = new THREE.Mesh(
        new THREE.SphereGeometry(0.07 + edge.confidence * 0.035, 12, 8),
        new THREE.MeshBasicMaterial({ color }),
      );
      particle.userData.curve = curve;
      particle.userData.edgeConfidence = edge.confidence;
      scene.add(particle);
      particles.push({
        mesh: particle,
        edge: { source: edge.source, target: edge.target },
        offset: seeded(edge.source + edge.relation + edge.target),
      });
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const click = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([...nodes.values()], false)[0];
      if (hit?.object.userData.nodeId) onSelect(hit.object.userData.nodeId as string);
    };
    renderer.domElement.addEventListener("pointerdown", click);

    const handles: SceneHandles = {
      renderer,
      scene,
      camera,
      controls,
      nodes,
      nodeLabels,
      particles,
      edges,
      raycaster,
      pointer,
      raf: 0,
    };
    handlesRef.current = handles;

    const clock = new THREE.Clock();
    const animate = () => {
      handles.raf = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const s = stateRef.current;
      const isolated = isolateRef.current;

      for (const [id, mesh] of nodes) {
        const dyn = s.nodes[id];
        if (!dyn) continue;
        const material = mesh.material as THREE.MeshStandardMaterial;
        material.emissiveIntensity = 0.12 + dyn.activity * 1.4;
        const pulse = playingRef.current ? 1 + Math.sin(elapsed * 3 + seeded(id) * 6) * 0.08 * dyn.activity : 1;
        mesh.scale.setScalar((0.7 + dyn.activity * 0.95) * pulse);
        mesh.rotation.y += 0.004 * speedRef.current;
        mesh.visible = !isolated || id === isolated || graph.edges.some(
          (e) => (e.source === isolated && e.target === id) || (e.target === isolated && e.source === id),
        );
        const label = nodeLabels.get(id);
        if (label) label.visible = showLabelsRef.current && mesh.visible;
      }

      for (const line of edges) {
        const source = line.userData.source as string;
        const target = line.userData.target as string;
        const visible = !isolated || source === isolated || target === isolated;
        line.visible = visible;
        const material = line.material as THREE.LineBasicMaterial;
        const sourceAct = s.nodes[source]?.activity ?? 0;
        material.opacity = visible ? 0.12 + sourceAct * 0.72 : 0;
      }

      for (const particle of particles) {
        const sourceAct = s.nodes[particle.edge.source]?.activity ?? 0;
        const targetAct = s.nodes[particle.edge.target]?.activity ?? 0;
        const relevant = !isolated || particle.edge.source === isolated || particle.edge.target === isolated;
        particle.mesh.visible = relevant && sourceAct > 0.08;
        if (particle.mesh.visible) {
          const curve = particle.mesh.userData.curve as THREE.QuadraticBezierCurve3;
          const progress = playingRef.current
            ? (elapsed * (0.07 + sourceAct * 0.22) * speedRef.current + particle.offset) % 1
            : particle.offset;
          particle.mesh.position.copy(curve.getPoint(progress));
          particle.mesh.scale.setScalar(0.6 + sourceAct * 1.4 + targetAct * 0.2);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const resize = () => {
      if (!host) return;
      const w = Math.max(320, host.clientWidth);
      const h = Math.max(380, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      cancelAnimationFrame(handles.raf);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", click);
      controls.dispose();
      scene.traverse((object: THREE.Object3D) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose?.();
      });
      renderer.dispose();
      renderer.domElement.remove();
      handlesRef.current = null;
    };
  }, [graph, view, showCompartments, onSelect]);

  useEffect(() => {
    showLabelsRef.current = showLabels;
  }, [showLabels]);

  return <div ref={hostRef} className="absolute inset-0" />;
}
