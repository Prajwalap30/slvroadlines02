/**
 * Smooth animated logistics route & particle network background.
 */

export function initAnimatedBackground(canvasId = "bg-canvas") {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return () => {};
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let enabled = !prefersReduced;
  let animFrame = null;
  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const nodes = [];
  const routes = [];
  const pulses = [];

  const NODE_COUNT = 26;
  const COLORS = {
    node: "rgba(96, 165, 250, 0.55)",
    nodeCore: "rgba(249, 115, 22, 0.8)",
    line: "rgba(59, 130, 246, 0.14)",
    pulseAmber: "rgba(251, 146, 60, 0.9)",
    pulseBlue: "rgba(56, 189, 248, 0.9)",
  };

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seedNetwork() {
    nodes.length = 0;
    routes.length = 0;
    pulses.length = 0;

    for (let i = 0; i < NODE_COUNT; i++) {
      nodes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.28,
        vy: (Math.random() - 0.5) * 0.28,
        radius: 1.8 + Math.random() * 2.2,
        isHub: i % 5 === 0,
      });
    }

    // Connect nearby hubs/nodes as freight routes
    for (let i = 0; i < nodes.length; i++) {
      const targetA = (i + 1) % nodes.length;
      const targetB = (i + 4) % nodes.length;
      routes.push({ a: i, b: targetA });
      if (i % 2 === 0) routes.push({ a: i, b: targetB });
    }

    for (let i = 0; i < 14; i++) {
      pulses.push({
        routeIndex: Math.floor(Math.random() * routes.length),
        t: Math.random(),
        speed: 0.0022 + Math.random() * 0.0032,
        amber: i % 2 === 0,
      });
    }
  }

  function drawFrame() {
    ctx.clearRect(0, 0, width, height);

    // Subtle highway perspective grid at bottom
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.045)";
    ctx.lineWidth = 1;
    const horizonY = height * 0.68;
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(width * 0.5 + i * 32, horizonY);
      ctx.lineTo(width * 0.5 + i * 210, height);
      ctx.stroke();
    }
    for (let row = 0; row < 6; row++) {
      const progress = row / 5;
      const y = horizonY + (height - horizonY) * (progress * progress);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();

    // Update node positions
    if (enabled) {
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < -20) n.x = width + 20;
        if (n.x > width + 20) n.x = -20;
        if (n.y < -20) n.y = height + 20;
        if (n.y > height + 20) n.y = -20;
      }
    }

    // Draw dynamic proximity lines & routes
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dist = Math.hypot(dx, dy);
        if (dist < 220) {
          const alpha = (1 - dist / 220) * 0.22;
          ctx.strokeStyle = `rgba(96, 165, 250, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(nodes[i].x, nodes[i].y);
          ctx.lineTo(nodes[j].x, nodes[j].y);
          ctx.stroke();
        }
      }
    }

    // Draw curved freight route pulses
    if (enabled) {
      for (const p of pulses) {
        p.t += p.speed;
        if (p.t >= 1) {
          p.t = 0;
          p.routeIndex = Math.floor(Math.random() * routes.length);
        }
        const r = routes[p.routeIndex];
        const a = nodes[r.a];
        const b = nodes[r.b];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist > 480) continue;

        const px = a.x + (b.x - a.x) * p.t;
        const py = a.y + (b.y - a.y) * p.t;

        ctx.beginPath();
        ctx.fillStyle = p.amber ? COLORS.pulseAmber : COLORS.pulseBlue;
        ctx.shadowBlur = 12;
        ctx.shadowColor = p.amber ? "#f97316" : "#38bdf8";
        ctx.arc(px, py, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    // Draw hub nodes
    for (const n of nodes) {
      ctx.beginPath();
      ctx.fillStyle = n.isHub ? COLORS.nodeCore : COLORS.node;
      ctx.arc(n.x, n.y, n.isHub ? n.radius + 1.2 : n.radius, 0, Math.PI * 2);
      ctx.fill();

      if (n.isHub) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(249, 115, 22, 0.26)";
        ctx.lineWidth = 1;
        ctx.arc(n.x, n.y, n.radius + 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (enabled) {
      animFrame = window.requestAnimationFrame(drawFrame);
    }
  }

  resize();
  seedNetwork();
  drawFrame();

  const onResize = () => {
    resize();
    if (!enabled) drawFrame();
  };
  window.addEventListener("resize", onResize);

  return {
    setEnabled(val) {
      enabled = Boolean(val);
      if (animFrame) {
        cancelAnimationFrame(animFrame);
        animFrame = null;
      }
      drawFrame();
    },
    isEnabled() {
      return enabled;
    },
    destroy() {
      window.removeEventListener("resize", onResize);
      if (animFrame) cancelAnimationFrame(animFrame);
    },
  };
}
