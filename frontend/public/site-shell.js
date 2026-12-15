/* Spektr RMM — Shared Visual Shell (3D Antigravity Amber Particles + Light/Dark Theme Sync)
   Idêntico ao comportamento visual da página principal (index.html) em todas as subpáginas. */
(function () {
  // 1. Sync Light/Dark Theme (compartilhado com index.html)
  var THEME_KEY = 'spektr_site_theme';
  function applyTheme(mode) {
    var isLight = mode === 'light';
    document.documentElement.classList.toggle('light', isLight);
    var btn = document.getElementById('themeToggle');
    if (btn) {
      var ic = btn.querySelector('.theme-icon');
      if (ic) ic.textContent = isLight ? '🌙' : '☀️';
    }
  }
  try {
    var saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') applyTheme(saved);
  } catch (e) {}

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('themeToggle');
    if (btn && !btn.dataset.shellBound) {
      btn.dataset.shellBound = '1';
      btn.addEventListener('click', function () {
        var next = document.documentElement.classList.contains('light') ? 'dark' : 'light';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
      });
      applyTheme(document.documentElement.classList.contains('light') ? 'light' : 'dark');
    }

    // 2. Interactive 3D Particle Canvas (idêntico ao #antigravity-canvas da home)
    var canvas = document.getElementById('antigravity-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'antigravity-canvas';
      document.body.insertBefore(canvas, document.body.firstChild);
    }
    // Estilo fixo inline garantido (nunca empurra o conteúdo para baixo mesmo se CSS atrasar)
    canvas.style.position = 'fixed';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.width = '100vw';
    canvas.style.height = '100vh';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '0';
    if (canvas.dataset.shellRunning) return;
    canvas.dataset.shellRunning = '1';

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var width = 0, height = 0, points = [], time = 0, scrollDelta = 0, lastScrollY = window.scrollY;
    var mouse = { x: -3000, y: -3000, active: false };
    var amberTones = ['#FFE8B8', '#EF9F27', '#F7BA52', '#D97706', '#378ADD'];
    var lightTones = ['#0A0F1E', '#185FA5', '#C97D12', '#D97706', '#534AB7'];
    var visible = true;

    function createPoints(w, h) {
      points = [];
      var count = Math.min(Math.max(Math.floor((w * h) / 5600), 140), 280);
      for (var i = 0; i < count; i++) {
        var x = Math.random() * w;
        var y = Math.random() * h;
        var z = (Math.random() - 0.5) * 80;
        points.push({
          baseX: x, baseY: y, baseZ: z, x: x, y: y, z: z,
          baseRadius: Math.random() * 1.5 + 1.1,
          idx: i % 5,
          phase: Math.random() * Math.PI * 2,
          speed: 0.015 + Math.random() * 0.015
        });
      }
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      createPoints(width, height);
    }

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; });
    window.addEventListener('mouseout', function (e) { if (!e.relatedTarget) { mouse.active = false; mouse.x = -3000; mouse.y = -3000; } });
    window.addEventListener('scroll', function () {
      var curY = window.scrollY;
      scrollDelta = (curY - lastScrollY) * 0.15;
      lastScrollY = curY;
    }, { passive: true });
    document.addEventListener('visibilitychange', function () { visible = !document.hidden; });

    resize();

    function animate() {
      requestAnimationFrame(animate);
      if (!visible) return;
      time += 0.022;
      scrollDelta *= 0.9;
      ctx.clearRect(0, 0, width, height);

      var isLight = document.documentElement.classList.contains('light');
      var palette = isLight ? lightTones : amberTones;
      var cameraDist = 480;

      for (var i = 0; i < points.length; i++) {
        var p = points[i];
        var waveZ = Math.sin(time * 1.1 + p.baseX * 0.006 + p.phase) * 16 + Math.cos(time * 0.9 + p.baseY * 0.006) * 14;
        var tx = p.baseX + Math.sin(time * p.speed * 35 + p.phase) * 6;
        var ty = p.baseY + Math.cos(time * p.speed * 35 + p.phase) * 6 - scrollDelta;
        var tz = p.baseZ + waveZ;

        if (mouse.active) {
          var dx = tx - mouse.x;
          var dy = ty - mouse.y;
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 170 && dist > 1) {
            var force = (170 - dist) / 170;
            tx += (dx / dist) * force * 24;
            ty += (dy / dist) * force * 24;
            tz += force * 42;
          }
        }

        p.x += (tx - p.x) * 0.12;
        p.y += (ty - p.y) * 0.12;
        p.z += (tz - p.z) * 0.12;

        var scale = cameraDist / (cameraDist - p.z);
        var sx = (p.x - width * 0.5) * scale + width * 0.5;
        var sy = (p.y - height * 0.5) * scale + height * 0.5;
        var r = Math.max(0.7, p.baseRadius * scale);
        var alpha = Math.min(0.82, Math.max(0.18, (scale - 0.65) * 1.1));

        ctx.globalAlpha = isLight ? alpha * 0.45 : alpha;
        ctx.fillStyle = palette[p.idx];
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    requestAnimationFrame(animate);
  });
})();
