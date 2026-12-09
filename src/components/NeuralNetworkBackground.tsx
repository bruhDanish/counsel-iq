import { useEffect, useRef } from 'react';
import gsap from 'gsap';

interface NeuralNetworkBackgroundProps {
  illuminated?: boolean;
}

interface NodePoint {
  x: number;
  y: number;
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  radius: number;
  baseAlpha: number;
  phase: number;
  glow: number;
  ring: number;
  ringSlot: number;
  litLevel: number;
}

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
}

interface ConnectionPulse {
  fromIdx: number;
  toIdx: number;
  progress: number;
  speed: number;
}

interface ConstellationState {
  active: boolean;
  gatherProgress: number;
  ringAlpha: number;
  sweepHead: number;
  rotateAngle: number;
  ringScale: number;
  sceneFade: number;
  bloomAll: number;
  boost: number;
}

export default function NeuralNetworkBackground({
  illuminated = false,
}: NeuralNetworkBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const illuminatedRef = useRef(illuminated);
  illuminatedRef.current = illuminated;

  const setIlluminationRef = useRef<((active: boolean) => void) | null>(null);

  useEffect(() => {
    setIlluminationRef.current?.(illuminated);
  }, [illuminated]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let isDark = document.documentElement.classList.contains('dark');

    const themeObserver = new MutationObserver(() => {
      isDark = document.documentElement.classList.contains('dark');
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    const nodeCount = Math.min(46, Math.max(24, Math.round((width * height) / 34000)));
    const maxDist = Math.min(185, Math.max(125, Math.round(Math.min(width, height) * 0.24)));

    const nodes: NodePoint[] = Array.from({ length: nodeCount }, () => {
      const x = Math.random() * width;
      const y = Math.random() * height;
      return {
        x,
        y,
        startX: x,
        startY: y,
        vx: (Math.random() - 0.5) * 0.24,
        vy: (Math.random() - 0.5) * 0.24,
        radius: 1.5 + Math.random() * 1.4,
        baseAlpha: 0.24 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
        glow: 0,
        ring: 0,
        ringSlot: -1,
        litLevel: 0,
      };
    });

    const particles: AmbientParticle[] = Array.from({ length: 24 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.14,
      vy: (Math.random() - 0.5) * 0.14,
      size: 0.9 + Math.random() * 1.1,
      alpha: 0.1 + Math.random() * 0.14,
    }));

    const pulses: ConnectionPulse[] = [];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const spawnPulse = (fast = false, startNodeIdx?: number, allowAllRing = false) => {
      if (pulses.length > (fast ? 28 : 12)) return;
      const fromIdx =
        startNodeIdx !== undefined ? startNodeIdx : Math.floor(Math.random() * nodes.length);
      let bestIdx = -1;
      let bestDist = allowAllRing ? maxDist * 1.8 : maxDist;
      for (let j = 0; j < nodes.length; j++) {
        if (j === fromIdx) continue;
        if (allowAllRing && nodes[j].ringSlot >= 0) continue;
        const dx = nodes[fromIdx].x - nodes[j].x;
        const dy = nodes[fromIdx].y - nodes[j].y;
        const d = Math.hypot(dx, dy);
        if (d < bestDist && d > 24) {
          bestDist = d;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0) {
        nodes[fromIdx].glow = Math.max(nodes[fromIdx].glow, 0.35);
        pulses.push({
          fromIdx,
          toIdx: bestIdx,
          progress: 0,
          speed: fast ? 0.025 + Math.random() * 0.018 : 0.0085 + Math.random() * 0.0065,
        });
      }
    };

    if (!prefersReducedMotion) {
      for (let s = 0; s < 3; s++) {
        spawnPulse(false);
      }
    }

    const constellation: ConstellationState = {
      active: false,
      gatherProgress: 0,
      ringAlpha: 0,
      sweepHead: 0,
      rotateAngle: 0,
      ringScale: 1,
      sceneFade: 1,
      bloomAll: 0,
      boost: 0,
    };

    let ringOrder: number[] = [];
    let outerTargets: Array<{ idx: number; angle: number; radiusMult: number }> = [];
    let lastSweptIdx = -1;
    let constellationTl: gsap.core.Timeline | null = null;
    let frameTick = 0;

    const triggerConstellation = (active: boolean) => {
      constellationTl?.kill();
      constellationTl = null;

      if (!active) {
        constellation.active = false;
        constellation.gatherProgress = 0;
        constellation.ringAlpha = 0;
        constellation.sweepHead = 0;
        constellation.rotateAngle = 0;
        constellation.ringScale = 1;
        constellation.sceneFade = 1;
        constellation.bloomAll = 0;
        constellation.boost = 0;
        ringOrder = [];
        outerTargets = [];
        lastSweptIdx = -1;
        for (const n of nodes) {
          n.ringSlot = -1;
          n.litLevel = 0;
        }
        return;
      }

      const cx = width / 2;
      const cy = height / 2;
      const ringCount = Math.min(16, Math.max(12, Math.floor(nodes.length * 0.45)));

      const byCenterDist = nodes
        .map((n, idx) => ({
          idx,
          dist: Math.hypot(n.x - cx, n.y - cy),
          angle: Math.atan2(n.y - cy, n.x - cx),
        }))
        .sort((a, b) => a.dist - b.dist);

      const selected = byCenterDist.slice(0, ringCount).sort((a, b) => a.angle - b.angle);
      ringOrder = selected.map((s) => s.idx);

      nodes.forEach((n) => {
        n.startX = n.x;
        n.startY = n.y;
        n.ringSlot = -1;
        n.litLevel = 0;
      });
      ringOrder.forEach((nodeIdx, slot) => {
        nodes[nodeIdx].ringSlot = slot;
      });

      outerTargets = byCenterDist.slice(ringCount).map((entry, k) => ({
        idx: entry.idx,
        angle: entry.angle,
        radiusMult: 1.85 + (k % 3) * 0.55,
      }));

      lastSweptIdx = -1;
      constellation.active = true;
      constellation.gatherProgress = 0;
      constellation.ringAlpha = 0;
      constellation.sweepHead = 0;
      constellation.rotateAngle = 0;
      constellation.ringScale = 1;
      constellation.sceneFade = 1;
      constellation.bloomAll = 0;
      constellation.boost = 0;

      if (prefersReducedMotion) {
        constellation.gatherProgress = 1;
        constellation.ringAlpha = 1;
        constellation.sweepHead = 1;
        constellation.bloomAll = 1;
        constellation.boost = 1;
        renderFrame(false);
        return;
      }

      constellationTl = gsap.timeline();
      constellationTl
        .to(constellation, { boost: 1, duration: 0.35, ease: 'power2.out' }, 0)
        .to(constellation, { gatherProgress: 1, duration: 0.48, ease: 'power3.inOut' }, 0)
        .to(constellation, { ringAlpha: 1, duration: 0.36, ease: 'power2.out' }, 0)
        .to(constellation, { rotateAngle: 0.48, duration: 1.65, ease: 'none' }, 0)
        .to(constellation, { sweepHead: 1.35, duration: 1.12, ease: 'power2.inOut' }, 0.18)
        .to(constellation, { bloomAll: 1, duration: 0.24, ease: 'sine.out' }, 1.24)
        .to(constellation, { ringScale: 1.15, duration: 0.34, ease: 'power3.out' }, 1.31)
        .to(constellation, { sceneFade: 0.1, duration: 0.34, ease: 'power2.inOut' }, 1.31);
    };

    setIlluminationRef.current = triggerConstellation;

    const renderFrame = (animate: boolean) => {
      frameTick += 1;
      const isIlluminated = constellation.active;
      const boost = constellation.boost;
      const gatherEase = constellation.gatherProgress;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const baseRingRadius = Math.max(66, Math.min(104, Math.min(width, height) * 0.145));
      const ringRadius = baseRingRadius * constellation.ringScale;

      const nodeRgb = isDark ? '245, 244, 240' : '28, 28, 24';
      const lineRgb = isDark ? '170, 169, 162' : '70, 69, 61';
      const pulseRgb = isDark ? '245, 244, 240' : '20, 20, 17';
      const glowHaloRgb = isDark ? '245, 244, 240' : '255, 252, 242';
      const glowRingRgb = isDark ? '245, 244, 240' : '28, 28, 24';

      ctx.save();
      ctx.globalAlpha = constellation.sceneFade;

      if (boost > 0.02) {
        const grad = ctx.createRadialGradient(
          cx,
          cy,
          16,
          cx,
          cy,
          Math.max(width, height) * 0.45
        );
        grad.addColorStop(0, `rgba(${nodeRgb}, ${(0.14 * boost).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${nodeRgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      // Ambient particles
      for (const pt of particles) {
        if (animate) {
          pt.x += pt.vx * (1 + boost * 1.4);
          pt.y += pt.vy * (1 + boost * 1.4);
          if (pt.x < -10) pt.x = width + 10;
          if (pt.x > width + 10) pt.x = -10;
          if (pt.y < -10) pt.y = height + 10;
          if (pt.y > height + 10) pt.y = -10;
        }
        const ptAlpha = isDark ? pt.alpha + boost * 0.1 : pt.alpha * 1.85 + boost * 0.12;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${lineRgb}, ${Math.min(0.65, ptAlpha).toFixed(3)})`;
        ctx.fill();
      }

      // Node positions: ambient drift vs GSAP-driven circular constellation
      if (isIlluminated && ringOrder.length > 0) {
        const ringCount = ringOrder.length;
        for (let slot = 0; slot < ringCount; slot++) {
          const n = nodes[ringOrder[slot]];
          const targetAngle =
            -Math.PI / 2 + (slot / ringCount) * Math.PI * 2 + constellation.rotateAngle;
          const tx = cx + Math.cos(targetAngle) * ringRadius;
          const ty = cy + Math.sin(targetAngle) * ringRadius;
          n.x = gsap.utils.interpolate(n.startX, tx, gatherEase);
          n.y = gsap.utils.interpolate(n.startY, ty, gatherEase);
        }

        for (const outer of outerTargets) {
          const n = nodes[outer.idx];
          const outerAngle = outer.angle - constellation.rotateAngle * 0.5;
          const outerR = ringRadius * outer.radiusMult;
          const tx = cx + Math.cos(outerAngle) * outerR;
          const ty = cy + Math.sin(outerAngle) * outerR;
          n.x = gsap.utils.interpolate(n.startX, tx, gatherEase * 0.65);
          n.y = gsap.utils.interpolate(n.startY, ty, gatherEase * 0.65);
        }
      } else if (animate) {
        for (const n of nodes) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < 0 || n.x > width) n.vx *= -1;
          if (n.y < 0 || n.y > height) n.vy *= -1;
          n.x = Math.max(0, Math.min(width, n.x));
          n.y = Math.max(0, Math.min(height, n.y));
        }
      }

      if (animate) {
        for (const n of nodes) {
          n.glow = n.glow > 0.01 ? n.glow * 0.94 : 0;
          if (n.ring > 0) {
            n.ring += 0.034;
            if (n.ring >= 1) n.ring = 0;
          }
        }
      }

      // Mesh lines & proximity node touch glow
      ctx.lineWidth = isDark ? 0.85 : 1.05;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dist = Math.hypot(dx, dy);

          if (animate && !isIlluminated && dist < 16) {
            if (nodes[i].glow < 0.25) {
              nodes[i].glow = 0.85;
              nodes[i].ring = nodes[i].ring || 0.02;
            }
            if (nodes[j].glow < 0.25) {
              nodes[j].glow = 0.85;
              nodes[j].ring = nodes[j].ring || 0.02;
            }
          }

          if (dist < maxDist) {
            const proximity = 1 - dist / maxDist;
            const baseOpacity = isDark ? 0.16 : 0.3;
            const pairGlow = Math.max(nodes[i].glow, nodes[j].glow) * 0.22;
            const meshDim = isIlluminated ? 1 - gatherEase * 0.55 : 1;
            const opacity = proximity * (baseOpacity + pairGlow) * meshDim;
            if (opacity > 0.01) {
              ctx.beginPath();
              ctx.moveTo(nodes[i].x, nodes[i].y);
              ctx.lineTo(nodes[j].x, nodes[j].y);
              ctx.strokeStyle = `rgba(${lineRgb}, ${Math.min(0.85, opacity).toFixed(3)})`;
              ctx.stroke();
            }
          }
        }
      }

      // GSAP-driven connected neural loading circle + sequential node illumination
      if (isIlluminated && ringOrder.length > 0 && constellation.ringAlpha > 0.02) {
        const ringCount = ringOrder.length;
        const rAlpha = constellation.ringAlpha;

        ctx.lineWidth = isDark ? 0.85 : 1.0;
        for (let i = 0; i < ringCount; i++) {
          const a = nodes[ringOrder[i]];
          const b = nodes[ringOrder[(i + 3) % ringCount]];
          const chordAlpha = rAlpha * (isDark ? 0.13 : 0.16) * (1 + constellation.bloomAll * 0.35);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(${lineRgb}, ${chordAlpha.toFixed(3)})`;
          ctx.stroke();
        }

        for (let i = 0; i < ringCount; i++) {
          const curr = nodes[ringOrder[i]];
          const next = nodes[ringOrder[(i + 1) % ringCount]];
          const segmentGlow = Math.max(curr.litLevel, next.litLevel) * 0.42;
          const segAlpha = rAlpha * ((isDark ? 0.28 : 0.34) + segmentGlow);
          ctx.beginPath();
          ctx.moveTo(curr.x, curr.y);
          ctx.lineTo(next.x, next.y);
          ctx.lineWidth = 1.2 + Math.max(curr.glow, next.glow) * 0.9;
          ctx.strokeStyle = `rgba(${nodeRgb}, ${Math.min(0.95, segAlpha).toFixed(3)})`;
          ctx.stroke();
        }

        const headTurns = constellation.sweepHead;
        const activeHeadSlot = Math.floor(headTurns * ringCount);

        if (animate && headTurns > 0 && activeHeadSlot > lastSweptIdx) {
          for (let step = lastSweptIdx + 1; step <= activeHeadSlot; step++) {
            const ringIdx = ((step % ringCount) + ringCount) % ringCount;
            const node = nodes[ringOrder[ringIdx]];
            node.glow = 1;
            node.ring = 0.02;
            node.litLevel = 1;
            if (step % 2 === 0) {
              spawnPulse(true, ringOrder[ringIdx], true);
            }
          }
          lastSweptIdx = activeHeadSlot;
        }

        if (constellation.bloomAll > 0) {
          for (const idx of ringOrder) {
            nodes[idx].glow = Math.max(nodes[idx].glow, 0.82 * constellation.bloomAll);
            nodes[idx].litLevel = 1;
          }
        }

        if (headTurns > 0 && constellation.sceneFade > 0.25) {
          const startAngle = -Math.PI / 2 + constellation.rotateAngle;
          const headAngle = startAngle + headTurns * Math.PI * 2;
          const trailSpan = Math.min(Math.PI * 1.15, Math.max(0.25, headTurns * Math.PI * 1.6));
          const tailAngle = headAngle - trailSpan;

          const arcGrad = ctx.createLinearGradient(
            cx + Math.cos(tailAngle) * ringRadius,
            cy + Math.sin(tailAngle) * ringRadius,
            cx + Math.cos(headAngle) * ringRadius,
            cy + Math.sin(headAngle) * ringRadius
          );
          arcGrad.addColorStop(0, `rgba(${nodeRgb}, 0)`);
          arcGrad.addColorStop(1, `rgba(${nodeRgb}, ${isDark ? 0.92 : 0.88})`);

          ctx.beginPath();
          ctx.arc(cx, cy, ringRadius, tailAngle, headAngle);
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.strokeStyle = arcGrad;
          ctx.stroke();

          const hx = cx + Math.cos(headAngle) * ringRadius;
          const hy = cy + Math.sin(headAngle) * ringRadius;
          const headHalo = ctx.createRadialGradient(hx, hy, 1, hx, hy, 14);
          headHalo.addColorStop(0, `rgba(${glowHaloRgb}, ${isDark ? 0.9 : 0.95})`);
          headHalo.addColorStop(0.5, `rgba(${nodeRgb}, ${isDark ? 0.35 : 0.45})`);
          headHalo.addColorStop(1, `rgba(${nodeRgb}, 0)`);
          ctx.beginPath();
          ctx.arc(hx, hy, 14, 0, Math.PI * 2);
          ctx.fillStyle = headHalo;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${pulseRgb}, 0.96)`;
          ctx.fill();
        }
      }

      // Connection pulses
      if (animate) {
        if (!isIlluminated && frameTick % 26 === 0) {
          spawnPulse(false);
        }

        for (let k = pulses.length - 1; k >= 0; k--) {
          const p = pulses[k];
          p.progress += p.speed;

          const from = nodes[p.fromIdx];
          const to = nodes[p.toIdx];
          const dist = Math.hypot(from.x - to.x, from.y - to.y);

          if (p.progress >= 1) {
            to.glow = 1;
            to.ring = 0.02;
            pulses.splice(k, 1);
            if (!isIlluminated && Math.random() < 0.32) {
              spawnPulse(false, p.toIdx);
            }
            continue;
          }

          if (!isIlluminated && dist > maxDist * 1.25) {
            pulses.splice(k, 1);
            continue;
          }

          if (p.progress > 0.88) {
            const approach = (p.progress - 0.88) / 0.12;
            to.glow = Math.max(to.glow, approach * 0.75);
          }

          const px = from.x + (to.x - from.x) * p.progress;
          const py = from.y + (to.y - from.y) * p.progress;
          const envelope = Math.sin(p.progress * Math.PI);
          const alpha = envelope * ((isDark ? 0.52 : 0.78) + boost * 0.2);

          const pulseRadius = (isDark ? 2.2 : 2.4) + boost * 0.9;
          ctx.beginPath();
          ctx.arc(px, py, pulseRadius * 2.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${glowHaloRgb}, ${(alpha * (isDark ? 0.22 : 0.4)).toFixed(3)})`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(px, py, pulseRadius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${pulseRgb}, ${Math.min(0.95, alpha).toFixed(3)})`;
          ctx.fill();
        }
      }

      // Draw nodes + arrival glow & ripple ring
      for (const n of nodes) {
        const breathe = animate ? Math.sin(frameTick * 0.02 + n.phase) * 0.06 : 0;
        const lightOffset = isDark ? 0 : 0.26;
        const ringBonus = n.ringSlot >= 0 && isIlluminated ? 0.4 + n.litLevel * 0.35 : 0;
        const alpha = Math.min(0.98, n.baseAlpha + lightOffset + breathe + ringBonus + n.glow * 0.55);
        const radius =
          n.radius +
          (isDark ? 0 : 0.35) +
          (n.ringSlot >= 0 && isIlluminated ? 0.75 + n.litLevel * 0.45 : 0) +
          n.glow * 1.35;

        if (n.ring > 0) {
          const ringR = radius * (1.5 + n.ring * 4.4);
          const ringAlpha = (1 - n.ring) * (isDark ? 0.55 : 0.48);
          ctx.beginPath();
          ctx.arc(n.x, n.y, ringR, 0, Math.PI * 2);
          ctx.lineWidth = isDark ? 1.15 : 1.35;
          ctx.strokeStyle = `rgba(${glowRingRgb}, ${ringAlpha.toFixed(3)})`;
          ctx.stroke();
        }

        const activeGlow = Math.max(
          n.glow,
          n.ringSlot >= 0 && isIlluminated ? 0.25 + n.litLevel * 0.45 : 0
        );
        if (activeGlow > 0.08) {
          const haloRadius = radius * (2.6 + activeGlow * 2.5);
          const haloGrad = ctx.createRadialGradient(n.x, n.y, radius * 0.2, n.x, n.y, haloRadius);
          const haloOpacity = isDark ? 0.44 * activeGlow : 0.74 * activeGlow;
          haloGrad.addColorStop(0, `rgba(${glowHaloRgb}, ${haloOpacity.toFixed(3)})`);
          haloGrad.addColorStop(0.55, `rgba(${glowRingRgb}, ${(0.2 * activeGlow).toFixed(3)})`);
          haloGrad.addColorStop(1, `rgba(${glowRingRgb}, 0)`);
          ctx.beginPath();
          ctx.arc(n.x, n.y, haloRadius, 0, Math.PI * 2);
          ctx.fillStyle = haloGrad;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${nodeRgb}, ${alpha.toFixed(3)})`;
        ctx.fill();

        if (!isDark && (n.glow > 0.18 || (n.ringSlot >= 0 && isIlluminated && n.litLevel > 0.2))) {
          const coreStrength = Math.max(n.glow, n.litLevel * 0.7);
          ctx.beginPath();
          ctx.arc(n.x, n.y, radius * 0.46, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 253, 245, ${(0.88 * coreStrength).toFixed(3)})`;
          ctx.fill();
        }
      }

      ctx.restore();
    };

    const tick = () => renderFrame(true);

    if (illuminatedRef.current) {
      triggerConstellation(true);
    }

    if (prefersReducedMotion) {
      renderFrame(false);
    } else {
      gsap.ticker.add(tick);
    }

    return () => {
      setIlluminationRef.current = null;
      constellationTl?.kill();
      gsap.ticker.remove(tick);
      window.removeEventListener('resize', resize);
      themeObserver.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none select-none z-0"
    />
  );
}
