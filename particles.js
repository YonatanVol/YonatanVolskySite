/* The name, made of sea spray. GPU points that converge on text sampled from an
   offscreen canvas, breathe with the sea, flee the cursor and morph between scripts.
   Raw WebGL, no library. */
window.NameParticles = (function () {
  const VERT = `
    attribute vec3 aTarget;   // x,y in device pixels, z = ink 0..1
    attribute vec3 aTarget2;
    attribute vec3 aRand;
    uniform vec2 uRes; uniform float uTime; uniform float uProgress; uniform vec2 uMouse; uniform float uMouseOn;
    uniform float uDpr; uniform float uMorph;
    varying float vA; varying float vGlow;
    void main(){
      vec2 tgt = mix(aTarget.xy, aTarget2.xy, uMorph);
      vec2 scatter = vec2(aRand.x*uRes.x, aRand.y*uRes.y + 80.0*sin(uTime*0.3+aRand.z*6.28));
      float p = clamp((uProgress*1.35 - aRand.z*0.35), 0.0, 1.0);
      p = p*p*(3.0-2.0*p);
      vec2 pos = mix(scatter, tgt, p);
      float w = uTime*0.9 + aRand.x*6.28;
      pos += vec2(sin(w+aRand.y*3.0), cos(w*1.3+aRand.x*2.0)) * (0.35 + 0.55*aRand.z) * p;
      float mt = sin(uMorph*3.14159);
      pos += vec2(sin(uTime*2.0+aRand.y*9.0), cos(uTime*1.7+aRand.x*7.0)) * 40.0 * mt * aRand.z;
      vec2 d = pos - uMouse;
      float dist = length(d) + 0.001;
      float R = 140.0*uDpr;
      float f = smoothstep(R, 0.0, dist) * uMouseOn;
      vec2 dir = d/dist;
      vec2 perp = vec2(-dir.y, dir.x);
      pos += (dir + perp*0.6*(aRand.x-0.5)) * f * 70.0 * (0.6+aRand.y);
      vGlow = f;
      vec2 ndc = vec2(pos.x/uRes.x*2.0-1.0, 1.0-pos.y/uRes.y*2.0);
      gl_Position = vec4(ndc, 0.0, 1.0);
      float size = (1.6 + 1.6*aRand.z) * uDpr;
      gl_PointSize = size * (1.0 + f*1.6) * (0.35 + 0.65*p);
      vA = (0.55 + 0.45*aTarget.z) * (0.25 + 0.75*p) * (1.0 - 0.35*mt);
    }`;
  const FRAG = `
    precision mediump float;
    uniform vec3 cA; uniform vec3 cB;
    varying float vA; varying float vGlow;
    void main(){
      vec2 c = gl_PointCoord - 0.5;
      float a = smoothstep(0.5, 0.15, length(c)) * vA;
      gl_FragColor = vec4(mix(cA, cB, vGlow), a);
    }`;

  function sampleText(lines, w, h, step) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
    for (const L of lines) { ctx.font = L.font; ctx.textAlign = L.align; ctx.direction = L.dir; ctx.fillText(L.text, L.x, L.y); }
    const img = ctx.getImageData(0, 0, w, h).data, pts = [];
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      const a = img[(y * w + x) * 4 + 3];
      if (a > 40) {
        const l = img[(y * w + Math.max(0, x - step)) * 4 + 3], r = img[(y * w + Math.min(w - 1, x + step)) * 4 + 3];
        pts.push(x + (Math.random() - .5) * step * 0.6, y + (Math.random() - .5) * step * 0.6, (a + l + r) / 765);
      }
    }
    return pts;
  }

  function create(canvas) {
    const gl = GL.context(canvas, { alpha: true }); if (!gl) return null;
    const prog = GL.program(gl, VERT, FRAG); if (!prog) return null;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const isMobile = innerWidth <= 720;
    const N = isMobile ? 22000 : 70000;
    const rand = new Float32Array(N * 3); for (let i = 0; i < rand.length; i++) rand[i] = Math.random();
    const tA = new Float32Array(N * 3), tB = new Float32Array(N * 3);
    const bufA = gl.createBuffer(), bufB = gl.createBuffer(), bufR = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufR); gl.bufferData(gl.ARRAY_BUFFER, rand, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufA); gl.bufferData(gl.ARRAY_BUFFER, tA, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufB); gl.bufferData(gl.ARRAY_BUFFER, tB, gl.DYNAMIC_DRAW);
    const loc = { t: gl.getAttribLocation(prog.p, 'aTarget'), t2: gl.getAttribLocation(prog.p, 'aTarget2'), r: gl.getAttribLocation(prog.p, 'aRand') };
    const U = prog.uniforms;
    const cA = GL.hex('#EFE6D6'), cB = GL.hex('#E2B66F');
    let W = 1, H = 1, current = null, morphTo = 0, morph = 0, progress = 0, progT = 0, time = 0;
    const mouse = { x: -9999, y: -9999 }, target_m = { x: -9999, y: -9999 }; let mouseOn = 0, mouseOnT = 0;

    function fill(arr, buf, pts) {
      const n = pts.length / 3;
      for (let i = 0; i < N; i++) { const j = (i % n) * 3; arr[i * 3] = pts[j] * dpr; arr[i * 3 + 1] = pts[j + 1] * dpr; arr[i * 3 + 2] = pts[j + 2]; }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr);
    }
    function setText(lines, animate) {
      const sampled = sampleText(lines, W, H, 2); if (!sampled.length) return;
      if (!current || !animate) { fill(tA, bufA, sampled); fill(tB, bufB, sampled); morph = 0; morphTo = 0; }
      else { fill(tB, bufB, sampled); morphTo = 1; }
      current = sampled;
    }
    function resize(w, h) {
      W = Math.max(1, Math.round(w)); H = Math.max(1, Math.round(h));
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    function pointer(x, y, on) { target_m.x = x * dpr; target_m.y = y * dpr; mouseOnT = on ? 1 : 0; }
    let visible = true; new IntersectionObserver(([en]) => visible = en.isIntersecting).observe(canvas);
    let last = performance.now();
    (function loop(now) {
      requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, .12); last = now;
      if (!visible || (progT === 0 && progress < 0.002)) return;
      time += Math.min(dt, .05);
      progress += (progT - progress) * (1 - Math.exp(-dt * 2.4));
      if (morphTo === 1) {
        morph += (1 - morph) * (1 - Math.exp(-dt * 2.2));
        if (morph > 0.995) { tA.set(tB); gl.bindBuffer(gl.ARRAY_BUFFER, bufA); gl.bufferSubData(gl.ARRAY_BUFFER, 0, tA); morph = 0; morphTo = 0; }
      }
      mouse.x += (target_m.x - mouse.x) * .25; mouse.y += (target_m.y - mouse.y) * .25;
      mouseOn += (mouseOnT - mouseOn) * .1;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(prog.p);
      gl.uniform2f(U.uRes, canvas.width, canvas.height); gl.uniform1f(U.uTime, time); gl.uniform1f(U.uProgress, progress);
      gl.uniform2f(U.uMouse, mouse.x, mouse.y); gl.uniform1f(U.uMouseOn, mouseOn); gl.uniform1f(U.uDpr, dpr); gl.uniform1f(U.uMorph, morph);
      gl.uniform3fv(U.cA, cA); gl.uniform3fv(U.cB, cB);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufA); gl.enableVertexAttribArray(loc.t); gl.vertexAttribPointer(loc.t, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufB); gl.enableVertexAttribArray(loc.t2); gl.vertexAttribPointer(loc.t2, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufR); gl.enableVertexAttribArray(loc.r); gl.vertexAttribPointer(loc.r, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, N);
    })(last);
    return { resize, setText, pointer, reveal() { progT = 1; }, hide() { progT = 0; } };
  }
  return { create };
})();
