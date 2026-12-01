import type { TerrainHandle } from "@hello-terrain/react";
import { useFrame, useThree } from "@react-three/fiber";
import * as React from "react";
import { MathUtils, Vector3 } from "three";

export interface SurfaceWalkCameraProps {
  terrain?: TerrainHandle;
  center?: Vector3;
  worldRadius: number;
  /** Eye height above the ground, in world units. */
  eyeHeight?: number;
  /** Walking speed, in world units per second. Shift runs at `runMultiplier` times this. */
  walkSpeed?: number;
  runMultiplier?: number;
  lookSensitivity?: number;
}

const up = new Vector3();
const right = new Vector3();
const forward = new Vector3();
const target = new Vector3();
const move = new Vector3();
const defaultCenter = new Vector3();

/**
 * First-person camera that stays on the ground of a planet. Click the canvas
 * to grab the mouse, WASD/arrows to walk, Shift to run, Esc to release.
 *
 * It starts on the ground directly below wherever the camera was. "Up" is
 * always away from the planet's centre, so the horizon stays level however
 * far you walk. The ground height comes from the terrain's surface query; where
 * that has no answer yet (tiles still loading) the camera keeps its height.
 */
export const SurfaceWalkCamera: React.FC<SurfaceWalkCameraProps> = ({
  terrain,
  center = defaultCenter,
  worldRadius,
  eyeHeight = 1.8,
  walkSpeed = 6,
  runMultiplier = 25,
  lookSensitivity = 0.0025,
}) => {
  const { camera, renderer } = useThree();
  const keys = React.useRef<Set<string>>(new Set());
  const isLocked = React.useRef(false);
  // Which way the walker faces: a horizontal direction plus a pitch angle.
  const heading = React.useRef(new Vector3());
  const pitch = React.useRef(0);
  // Distance from the centre, eased towards the ground so steps look smooth.
  const radius = React.useRef(0);

  React.useEffect(() => {
    up.copy(camera.position).sub(center).normalize();
    camera.getWorldDirection(forward);
    // Start facing where the camera looked, flattened onto the ground.
    heading.current.copy(forward).addScaledVector(up, -forward.dot(up));
    if (heading.current.lengthSq() < 1e-6) heading.current.set(up.y, up.z, up.x).cross(up);
    heading.current.normalize();
    pitch.current = -0.1;
    radius.current = camera.position.distanceTo(center);
  }, [camera, center]);

  React.useEffect(() => {
    const canvas = renderer.domElement;
    const requestLock = () => {
      if (!isLocked.current) canvas.requestPointerLock();
    };
    const handleLockChange = () => {
      isLocked.current = document.pointerLockElement === canvas;
    };
    const handleMouseMove = (event: MouseEvent) => {
      if (!isLocked.current) return;
      up.copy(camera.position).sub(center).normalize();
      heading.current.applyAxisAngle(up, -event.movementX * lookSensitivity);
      pitch.current = MathUtils.clamp(
        pitch.current - event.movementY * lookSensitivity,
        -Math.PI / 2 + 0.05,
        Math.PI / 2 - 0.05,
      );
    };
    const activeKeys = keys.current;
    const handleKeyDown = (event: KeyboardEvent) => activeKeys.add(event.code);
    const handleKeyUp = (event: KeyboardEvent) => activeKeys.delete(event.code);

    canvas.addEventListener("mousedown", requestLock);
    document.addEventListener("pointerlockchange", handleLockChange);
    document.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      canvas.removeEventListener("mousedown", requestLock);
      document.removeEventListener("pointerlockchange", handleLockChange);
      document.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      activeKeys.clear();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      // Hand the camera back the way the other camera modes expect it.
      camera.up.set(0, 1, 0);
    };
  }, [camera, center, renderer, lookSensitivity]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    up.copy(camera.position).sub(center).normalize();
    // Keep the heading horizontal as "up" turns with the planet's curve.
    heading.current.addScaledVector(up, -heading.current.dot(up)).normalize();
    right.copy(heading.current).cross(up).normalize();

    move.set(0, 0, 0);
    const k = keys.current;
    if (k.has("KeyW") || k.has("ArrowUp")) move.add(heading.current);
    if (k.has("KeyS") || k.has("ArrowDown")) move.sub(heading.current);
    if (k.has("KeyD") || k.has("ArrowRight")) move.add(right);
    if (k.has("KeyA") || k.has("ArrowLeft")) move.sub(right);
    if (move.lengthSq() > 0) {
      const running = k.has("ShiftLeft") || k.has("ShiftRight");
      move.normalize().multiplyScalar(walkSpeed * (running ? runMultiplier : 1) * dt);
      camera.position.add(move);
      up.copy(camera.position).sub(center).normalize();
    }

    // Stand on the ground: the surface directly below, plus eye height.
    const sample = terrain?.runtime.surfaceQuery?.sampleTerrainByPosition(camera.position);
    const ground = sample?.valid ? sample.position.distanceTo(center) : null;
    if (ground !== null) {
      const wanted = ground + eyeHeight;
      // Drop quickly from altitude, ease over small bumps, never sink below.
      const ease = 1 - Math.exp(-dt * (Math.abs(radius.current - wanted) > 50 ? 4 : 12));
      radius.current = Math.max(MathUtils.lerp(radius.current, wanted, ease), ground + 0.3);
    } else {
      // No ground known yet: come down to just above the highest peaks and wait.
      const holding = worldRadius * 1.002;
      radius.current = MathUtils.lerp(radius.current, holding, 1 - Math.exp(-dt * 4));
    }
    camera.position.copy(center).addScaledVector(up, radius.current);

    forward
      .copy(heading.current)
      .multiplyScalar(Math.cos(pitch.current))
      .addScaledVector(up, Math.sin(pitch.current));
    camera.up.copy(up);
    target.copy(camera.position).add(forward);
    camera.lookAt(target);
  });

  return null;
};
