import { useEffect, useRef } from "react";
import { useStill } from "./env";
import { useOnScreen } from "./motion";

export interface FieldOrb { key: string; label: string; name: string; cls: string; open: () => void }

interface Body { x: number; y: number; vx: number; vy: number; r: number; hx: number; hy: number; phase: number }

const SPRING = 7; // pull home, 1/s²
const DRAG = 1.1; // velocity decay, 1/s
const BOUNCE = 0.82;
const MAX_V = 2600;
const STEP = 1 / 120;

// The home orbs as bodies: each is on a soft spring to its place, drifts a little, collides with the
// others and the walls, and can be picked up and thrown. A press that doesn't travel opens the module.
export function OrbField({ orbs }: { orbs: FieldOrb[] }) {
  const still = useStill();
  const { ref, seen } = useOnScreen<HTMLDivElement>();
  const els = useRef<(HTMLButtonElement | null)[]>([]);
  const bodies = useRef<Body[]>([]);
  const held = useRef<{ i: number; dx: number; dy: number; tx: number; ty: number; moved: number } | null>(null);
  const travelled = useRef(false);
  const n = orbs.length;

  useEffect(() => {
    const box = ref.current!;
    let W = 0, H = 0;
    const place = () => {
      W = box.clientWidth;
      H = box.clientHeight;
      for (let i = 0; i < n; i++) {
        const r = (els.current[i]?.offsetWidth ?? 170) / 2;
        // a loose arc across the field
        const t = n === 1 ? 0.5 : i / (n - 1);
        const hx = r + 20 + t * Math.max(0, W - 2 * r - 40);
        const hy = H * (0.5 + (i % 2 ? -0.17 : 0.15));
        const b = bodies.current[i];
        if (b) Object.assign(b, { r, hx, hy });
        else bodies.current[i] = { x: hx, y: still ? hy : hy + 160 + i * 60, vx: 0, vy: 0, r, hx, hy, phase: i * 2.1 };
      }
      bodies.current.length = n;
    };
    const paint = () => bodies.current.forEach((b, i) => {
      const el = els.current[i];
      if (el) el.style.transform = `translate3d(${b.x - b.r}px, ${b.y - b.r}px, 0)`;
    });
    const ro = new ResizeObserver(() => { place(); if (still) { bodies.current.forEach((b) => { b.x = b.hx; b.y = b.hy; }); paint(); } });
    place();
    ro.observe(box);
    if (still) {
      bodies.current.forEach((b) => { b.x = b.hx; b.y = b.hy; });
      paint();
      return () => ro.disconnect();
    }

    const step = (time: number) => {
      const B = bodies.current;
      const h = held.current;
      B.forEach((b, i) => {
        if (h?.i === i) {
          // follow the hand; the velocity it picks up is the throw
          b.vx = (h.tx - b.x) * 18;
          b.vy = (h.ty - b.y) * 18;
        } else {
          const hx = b.hx + Math.sin(time * 0.5 + b.phase) * 9;
          const hy = b.hy + Math.cos(time * 0.62 + b.phase) * 13;
          b.vx += ((hx - b.x) * SPRING - b.vx * DRAG) * STEP;
          b.vy += ((hy - b.y) * SPRING - b.vy * DRAG) * STEP;
        }
        const v = Math.hypot(b.vx, b.vy);
        if (v > MAX_V) { b.vx *= MAX_V / v; b.vy *= MAX_V / v; }
        b.x += b.vx * STEP;
        b.y += b.vy * STEP;
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * BOUNCE; }
        if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * BOUNCE; }
        if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy) * BOUNCE; }
        if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy) * BOUNCE; }
      });
      for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
        const a = B[i], b = B[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const overlap = a.r + b.r - d;
        if (overlap <= 0) continue;
        const nx = dx / d, ny = dy / d;
        // a held orb is immovable
        const wa = h?.i === i ? 0 : h?.i === j ? 1 : 0.5;
        a.x -= nx * overlap * wa; a.y -= ny * overlap * wa;
        b.x += nx * overlap * (1 - wa); b.y += ny * overlap * (1 - wa);
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel >= 0) continue;
        const p = -(1 + BOUNCE) * rel;
        a.vx -= p * wa * nx; a.vy -= p * wa * ny;
        b.vx += p * (1 - wa) * nx; b.vy += p * (1 - wa) * ny;
      }
    };

    let raf = 0, last = performance.now(), acc = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!seen.current) return;
      for (acc += dt; acc >= STEP; acc -= STEP) step(now / 1000);
      paint();
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [n, still, ref, seen]);

  const local = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const drop = () => { held.current = null; };

  return (
    <div className="desk-field" ref={ref}>
      {orbs.map((o, i) => (
        <button
          key={o.key}
          ref={(el) => { els.current[i] = el; }}
          className={`orb desk-orb ${o.cls}`}
          aria-label={o.name}
          onPointerDown={(e) => {
            travelled.current = false;
            if (still || e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const [x, y] = local(e);
            const b = bodies.current[i];
            held.current = { i, dx: b.x - x, dy: b.y - y, tx: b.x, ty: b.y, moved: 0 };
          }}
          onPointerMove={(e) => {
            const h = held.current;
            if (!h || h.i !== i) return;
            const [x, y] = local(e);
            h.moved += Math.hypot(e.movementX, e.movementY);
            if (h.moved > 6) travelled.current = true;
            h.tx = x + h.dx;
            h.ty = y + h.dy;
          }}
          onPointerUp={drop}
          onPointerCancel={drop}
          onLostPointerCapture={drop}
          onClick={(e) => { if (e.detail === 0 || !travelled.current) o.open(); }}
        >
          <span className="orb-label">{o.label}</span>
          <span className="desk-orb-name">{o.name}</span>
        </button>
      ))}
    </div>
  );
}
