import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import { artworkImageUrl, commonsImageUrl, type Artwork } from "../data/artworks";
import { useStill } from "./env";

// Pointer position over the window as two springs in [-1, 1], zero at the centre.
export function usePointer() {
  const still = useStill();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  useEffect(() => {
    if (still) { x.set(0); y.set(0); return; }
    const move = (e: PointerEvent) => {
      x.set((e.clientX / window.innerWidth) * 2 - 1);
      y.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [still, x, y]);
  const spring = { stiffness: 60, damping: 18, mass: 0.8 };
  return { x: useSpring(x, spring), y: useSpring(y, spring) };
}

// Moves its children against the pointer by up to `depth` px.
export function Drift({ pointer, depth, className, children }: {
  pointer: { x: MotionValue<number>; y: MotionValue<number> };
  depth: number;
  className?: string;
  children?: ReactNode;
}) {
  const x = useTransform(pointer.x, (v) => -v * depth);
  const y = useTransform(pointer.y, (v) => -v * depth);
  return <motion.div className={className} style={{ x, y }}>{children}</motion.div>;
}

// A card that leans toward the pointer and springs flat when it leaves.
export function Tilt({ className, max = 5, children }: { className?: string; max?: number; children: ReactNode }) {
  const still = useStill();
  const spring = { stiffness: 220, damping: 16 };
  const rotateX = useSpring(0, spring);
  const rotateY = useSpring(0, spring);
  return (
    <motion.div
      className={className}
      style={{ rotateX, rotateY, transformPerspective: 900 }}
      onPointerMove={(e) => {
        if (still) return;
        const r = e.currentTarget.getBoundingClientRect();
        rotateY.set(((e.clientX - r.left) / r.width - 0.5) * 2 * max);
        rotateX.set(-((e.clientY - r.top) / r.height - 0.5) * 2 * max);
      }}
      onPointerLeave={() => { rotateX.set(0); rotateY.set(0); }}
    >
      {children}
    </motion.div>
  );
}

const WASH = "linear-gradient(155deg, #40506b 0%, #202a3a 55%, #14100c 100%)";

// A painting that fills its box. `sharp` swaps in a large file once it has loaded: the bundled copies
// are phone sized. 1920 and 3840 are sizes Commons already keeps rendered.
export function Painting({ art, sharp, className = "" }: { art: Artwork; sharp?: boolean; className?: string }) {
  const [src, setSrc] = useState(() => artworkImageUrl(art));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSrc(artworkImageUrl(art));
    setFailed(false);
    if (!sharp) return;
    const big = new Image();
    big.onload = () => { setSrc(big.src); setFailed(false); };
    big.src = commonsImageUrl(art, window.innerWidth * window.devicePixelRatio > 1920 ? 3840 : 1920);
    return () => { big.onload = null; };
  }, [art, sharp]);
  return failed
    ? <div className={`desk-painting ${className}`} style={{ background: WASH }} />
    : <img className={`desk-painting ${className}`} src={src} alt={`${art.title} by ${art.artist}`} draggable={false} onError={() => setFailed(true)} />;
}

// True while any part of the element is on screen.
export function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const seen = useRef(true);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => { seen.current = e.isIntersecting; });
    if (ref.current) o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return { ref, seen };
}
