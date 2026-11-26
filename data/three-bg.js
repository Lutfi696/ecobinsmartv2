"use strict";

(() => {
  const canvas = document.querySelector("#bg3d");
  if (!canvas || typeof canvas.getContext !== "function") return;

  const context = canvas.getContext("2d", { alpha: true });
  if (!context) {
    canvas.hidden = true;
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const weakDevice = Number(navigator.hardwareConcurrency || 8) <= 4;
  const clouds = [];
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let animationFrame = 0;
  let lastFrame = 0;
  let animate = false;

  function makeCloud(index, count) {
    const depth = 0.55 + Math.random() * 0.75;
    return {
      x: Math.random() * width,
      y: height * (0.08 + Math.random() * 0.78),
      scale: depth * (width < 700 ? 0.55 : 0.9),
      speed: (0.035 + Math.random() * 0.055) * depth,
      alpha: 0.17 + Math.random() * 0.2,
      phase: index / Math.max(count, 1)
    };
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.15);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    const count = width < 700 ? 4 : Math.min(9, Math.max(6, Math.round(width / 190)));
    clouds.length = 0;
    for (let index = 0; index < count; index += 1) {
      clouds.push(makeCloud(index, count));
    }
  }

  function drawCloud(cloud) {
    context.save();
    context.translate(cloud.x, cloud.y);
    context.scale(cloud.scale, cloud.scale);
    context.shadowColor = "rgba(255,255,255,.4)";
    context.shadowBlur = 22;
    const gradient = context.createLinearGradient(0, -42, 0, 30);
    gradient.addColorStop(0, `rgba(255,255,255,${cloud.alpha + 0.12})`);
    gradient.addColorStop(1, `rgba(238,248,255,${cloud.alpha})`);
    context.fillStyle = gradient;

    context.beginPath();
    context.ellipse(-46, 5, 42, 22, 0, 0, Math.PI * 2);
    context.ellipse(-14, -9, 34, 31, 0, 0, Math.PI * 2);
    context.ellipse(20, -14, 39, 35, 0, 0, Math.PI * 2);
    context.ellipse(52, 4, 39, 23, 0, 0, Math.PI * 2);
    context.ellipse(5, 12, 86, 19, 0, 0, Math.PI * 2);
    context.fill();

    context.shadowBlur = 0;
    context.fillStyle = `rgba(255,255,255,${cloud.alpha * 0.28})`;
    context.beginPath();
    context.ellipse(13, -22, 28, 10, -0.12, Math.PI, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawFrame(timestamp = 0) {
    animationFrame = 0;
    if (document.hidden) return;
    if (animate && timestamp - lastFrame < 55) {
      animationFrame = window.requestAnimationFrame(drawFrame);
      return;
    }
    lastFrame = timestamp;
    context.clearRect(0, 0, width, height);
    clouds.forEach(cloud => {
      if (animate) {
        cloud.x += cloud.speed;
        if (cloud.x > width + 130 * cloud.scale) cloud.x = -130 * cloud.scale;
      }
      drawCloud(cloud);
    });
    if (animate) animationFrame = window.requestAnimationFrame(drawFrame);
  }

  function update() {
    if (animationFrame) {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
    animate = !reducedMotion.matches && !weakDevice;
    canvas.hidden = false;
    lastFrame = 0;
    drawFrame(0);
    if (animate) animationFrame = window.requestAnimationFrame(drawFrame);
  }

  resize();
  update();

  window.addEventListener("resize", () => {
    resize();
    update();
  }, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    } else {
      update();
    }
  });

  if (typeof reducedMotion.addEventListener === "function") {
    reducedMotion.addEventListener("change", update);
  } else {
    reducedMotion.addListener(update);
  }
})();
