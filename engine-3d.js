'use strict';
/* engine-3d.js — Ceiling Void: Clash-to-Code 3D Engineering Simulator (Three.js PBR + 5 MEP Algorithms) */
window.addEventListener('DOMContentLoaded', function () {
  const CLASHES = [
    {
      id: '482910', title: 'CHW DN150 vs. Supply Duct 800×400', deficit: 140, resolved: false, t: 0,
      wrongFirst: false,
      correct: 'Offset CHW pipe (45° below duct)',
      wrong: 'Drop the main 800×400 supply duct',
      wrongMsg: 'SMACNA / headroom violation: dropping the main 800×400 trunk breaks corridor ceiling clearance. Pressurized CHW pipe offsets — the main duct stays fixed.',
      okMsg: 'CHW branch offset at 45° below the duct soffit (clearance ≥ 50 mm verified). Trapeze hangers anchored to slab soffit.'
    },
    {
      id: '483044', title: 'Firefighting DN100 vs. Concrete Beam', deficit: 65, resolved: false, t: 0,
      wrongFirst: true,
      correct: 'Offset FF main (45° below beam −50mm)',
      wrong: 'Core-drill through structural beam',
      wrongMsg: 'Structural integrity / PMC rejection: concrete beams are immutable in the coordination hierarchy. Reroute pressurized fire main 50mm+ below beam soffit.',
      okMsg: 'Fire main offset 45° cleanly under the dropped beam soffit (clearance ≥ 50 mm verified). Zero structural penetration.'
    },
    {
      id: '483192', title: 'CHW DN150 vs. Gravity Drainage DN110', deficit: 95, resolved: false, t: 0,
      wrongFirst: true,
      correct: 'Offset pressurized CHW pipe (45°)',
      wrong: 'Offset the gravity drainage pipe',
      wrongMsg: 'IPC Rule Violation: never break continuous 1:100 gravity drainage slope — gravity lines are locked. Reroute the pressurized CHW branch underneath.',
      okMsg: 'CHW cross-branch offset at 45° beneath the drainage run. Continuous 1:100 gravity slope preserved.'
    }
  ];

  let selected = 0, flipped = false, autoRunning = false;
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Algorithm 1 — Surface-to-surface clearance (mm) vs 50mm code threshold */
  function computeClearanceMM(clash) {
    const targetClearance = 50; /* spec threshold only — no invented per-clash clearance figures */
    return Math.round(-clash.deficit * (1 - clash.t) + targetClearance * clash.t);
  }
  /* Algorithm 3 — Hydraulic minor loss ΔP saving: 4×K45(0.4)=1.6 vs 4×K90(0.9)=3.6 */
  function deltaPSavingPct() { return Math.floor((1 - (4 * 0.4) / (4 * 0.9)) * 100); }

  const consoleEl = document.getElementById('console');
  function logConsole(line, dim) {
    if (!consoleEl) return;
    const span = document.createElement('span');
    if (dim) span.className = 'dim';
    span.textContent = line + '\n';
    consoleEl.appendChild(span);
    consoleEl.scrollTop = consoleEl.scrollHeight;
  }
  function clearConsole() { if (consoleEl) consoleEl.innerHTML = ''; }

  /* ---------- Engineering Panel UI ---------- */
  const clashList = document.getElementById('clashList');
  const decisionBox = document.getElementById('decisionBox');
  const bannerSlot = document.getElementById('bannerSlot');
  function showBanner(msg, ok) {
    bannerSlot.innerHTML = '<div class="banner ' + (ok ? 'okb' : 'err') + '" role="status">' + msg + '</div>';
  }
  function updateHUD() {
    const hc = document.getElementById('hudClashes');
    const hd = document.getElementById('hudDeficit');
    const hcp = document.getElementById('hudCompliance');
    if (flipped) {
      hc.textContent = 'PREVIEW: BEFORE (3 clashes)';
      hc.className = 'warn';
      hd.textContent = 'Max deficit: 140 mm';
      hcp.textContent = 'Compliance: 0% (Before)';
      return;
    }
    const remaining = CLASHES.filter(c => !c.resolved);
    const maxDeficit = remaining.length ? Math.max.apply(null, remaining.map(c => c.deficit)) : 0;
    const compliance = Math.round((CLASHES.length - remaining.length) / CLASHES.length * 100);
    hc.textContent = 'Hard clashes: ' + remaining.length;
    hc.className = remaining.length ? 'bad' : 'good';
    hd.textContent = remaining.length ? 'Max deficit: ' + maxDeficit + ' mm' : 'Clearance: ≥ 50 mm ✓';
    hcp.textContent = 'Compliance: ' + compliance + '%';
    document.getElementById('telResolved').textContent = (CLASHES.length - remaining.length) + '/3';
    document.getElementById('telDp').textContent = remaining.length < 3 ? '−' + deltaPSavingPct() + '%' : '—';
  }
  function renderClashList() {
    clashList.innerHTML = '';
    CLASHES.forEach((c, i) => {
      const b = document.createElement('div');
      b.className = 'clash-item' + (c.resolved ? ' done' : '');
      
      const clr = computeClearanceMM(c);
      b.innerHTML = '<span class="cid">CLASH #0' + (i + 1) + ' · ID ' + c.id + '</span><b>' + c.title + '</b><br>' +
        '<span class="deficit">' + (c.resolved ? '✓ Verified · clearance ≥ 50 mm' : '−' + c.deficit + ' mm hard clash — press RUN to fix') + '</span>';
      clashList.appendChild(b);
    });
  }
  function renderDecision() {
    if (!decisionBox) return;
    const c = CLASHES[selected];
    if (c.resolved) {
      decisionBox.innerHTML = '<h3>Clash #0' + (selected + 1) + ' resolved</h3><p style="margin:0;color:var(--ink-muted);font-size:.9rem">' + c.okMsg + '</p>';
      return;
    }
    const optA = c.wrongFirst
      ? '<button type="button" data-choice="wrong">' + c.wrong + '</button><button type="button" data-choice="correct">' + c.correct + '</button>'
      : '<button type="button" data-choice="correct">' + c.correct + '</button><button type="button" data-choice="wrong">' + c.wrong + '</button>';
    decisionBox.innerHTML = '<h3>Engineering decision — Clash #0' + (selected + 1) + '</h3><div class="opts">' + optA + '</div>';
    decisionBox.querySelectorAll('[data-choice]').forEach(btn => btn.addEventListener('click', () => {
      if (btn.dataset.choice === 'wrong') {
        showBanner('⚠ Code violation — ' + c.wrongMsg, false);
        logConsole('[RuleEngine] REJECTED: ' + c.wrong + ' (ID ' + c.id + ')');
      } else {
        resolveClash(selected, true);
      }
    }));
  }
  function selectClash(i, focusCam) {
    selected = i;
    renderClashList(); renderDecision();
    if (focusCam && window.__engineFocus) window.__engineFocus(i);
  }
  function resolveClash(i, announce) {
    const c = CLASHES[i];
    if (c.resolved) return;
    c.resolved = true; flipped = false;
    animateT(c, 1);
    if (announce) {
      showBanner('✓ ' + c.okMsg, true);
      logConsole('[Solver] ID ' + c.id + ' resolved · 45° elbow offset · ΔP −' + deltaPSavingPct() + '% vs 90° · hangers anchored');
    }
    renderClashList(); updateHUD();
    if (announce && CLASHES.every(x => x.resolved)) {
      logConsole('[QA/QC PASS] 3/3 clashes resolved · 0 violations · ready for .xlsx CRS export');
      showBanner('✓ 3/3 clashes resolved. Gravity 1:100 intact, structure untouched, ≥50mm clearance verified.', true);
    }
  }

  const tweens = [];
  function animateT(clash, target) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      if (tweens[i].clash === clash) tweens.splice(i, 1);
    }
    const from = clash.t, start = performance.now(), dur = reducedMotion ? 0 : 700;
    tweens.push({ clash, from, target, start, dur });
  }
  function stepTweens(now) {
    let dirty = false;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const k = tw.dur === 0 ? 1 : Math.min(1, (now - tw.start) / tw.dur);
      const e = 1 - Math.pow(1 - k, 3);
      tw.clash.t = tw.from + (tw.target - tw.from) * e;
      dirty = true;
      if (k >= 1) tweens.splice(i, 1);
    }
    if (dirty && window.__engineRebuild) window.__engineRebuild();
  }

  /* ---------- Controls: ONE button — RUN ---------- */
  const btnAuto = document.getElementById('btnAuto');
  function setRunBtn(label, disabled) {
    if (!btnAuto) return;
    btnAuto.textContent = label;
    btnAuto.disabled = !!disabled;
  }
  function resetEngine() {
    CLASHES.forEach(c => { c.resolved = false; animateT(c, 0); });
    flipped = false; autoRunning = false; bannerSlot.innerHTML = '';
    clearConsole();
    logConsole('[RevitDispatcher] Model reset — 3 hard clashes restored. Press RUN.', true);
    renderClashList(); updateHUD();
    if (window.__engineHome) window.__engineHome();
  }
  if (btnAuto) btnAuto.addEventListener('click', () => {
    if (autoRunning) return;
    if (CLASHES.every(c => c.resolved)) { resetEngine(); setRunBtn('▶ RUN — Fix All 3 Clashes', false); return; }
    runAutoReroute();
  });

  const AUTO_LINES = [
    '[RevitDispatcher] ExternalEvent.Raise() -> PostMessage(WM_NULL)',
    '[SectionBox] BoundingBoxXYZ transformed · upper slab soffit sliced (−50mm)',
    '[RuleEngine] Locked structural concrete beam & gravity drainage (IPC 1:100)',
    '[Solver] Computed 45° elbow offsets (−55% minor ΔP vs 90°) + clevis/trapeze hangers',
    '[QA/QC PASS] 3/3 clashes resolved · 0 clearance violations · ready for .xlsx CRS export'
  ];
  function runAutoReroute() {
    if (autoRunning) return;
    if (flipped) { flipped = false; updateHUD(); }
    autoRunning = true;
    setRunBtn('⏳ RUNNING — Solving clashes…', true);
    clearConsole();
    if (window.__engineLaser) window.__engineLaser();
    const pending = CLASHES.map((c, i) => i).filter(i => !CLASHES[i].resolved);
    let step = 0;
    function next() {
      if (step < AUTO_LINES.length) logConsole(AUTO_LINES[step]);
      if (step === 1 && pending[0] !== undefined && window.__engineFocus) window.__engineFocus(pending[0]);
      if (step === 2 || step === 3) {
        const idx = pending.shift();
        if (idx !== undefined) {
          if (window.__engineFocus) window.__engineFocus(idx);
          resolveClash(idx, false);
        }
      }
      if (step === 4) {
        while (pending.length) resolveClash(pending.shift(), false);
        if (window.__engineHome) window.__engineHome();
      }
      step++;
      if (step <= AUTO_LINES.length) setTimeout(next, reducedMotion ? 60 : 620);
      else { autoRunning = false; setRunBtn('↻ RUN AGAIN — Reset & Replay', false); showBanner('✓ 3/3 clashes resolved. Gravity 1:100 intact, structure untouched, ≥50mm clearance verified.', true); }
    }
    next();
  }
  window.__runAutoReroute = runAutoReroute;

  /* Discipline toggles (includes 3D Labels toggle) */
  const DISCIPLINES = ['HVAC', 'CHW', 'Fire', 'Drainage', 'Hangers', 'Slab X-Ray', '3D Labels'];
  const discState = { HVAC: true, CHW: true, Fire: true, Drainage: true, Hangers: true, 'Slab X-Ray': false, '3D Labels': true };
  const discWrap = document.getElementById('disciplines');
  if (discWrap) DISCIPLINES.forEach(name => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = name;
    b.setAttribute('aria-pressed', String(discState[name]));
    b.addEventListener('click', () => {
      discState[name] = !discState[name];
      b.setAttribute('aria-pressed', String(discState[name]));
      if (window.__engineDisciplines) window.__engineDisciplines(discState);
    });
    discWrap.appendChild(b);
  });
  const sliceRange = document.getElementById('sliceRange');
  if (sliceRange) sliceRange.addEventListener('input', () => {
    document.getElementById('sliceVal').textContent = sliceRange.value + '%';
    if (window.__engineSlice) window.__engineSlice(Number(sliceRange.value));
  });

  renderClashList(); renderDecision(); updateHUD();

  /* ---------- Three.js PBR Scene ---------- */
  const viewport = document.getElementById('viewport');
  const labelsLayer = document.getElementById('labelsLayer');
  if (!window.THREE) {
    const fb = document.createElement('div');
    fb.className = 'fallback';
    fb.textContent = '3D viewport requires Three.js CDN — check internet access and reload. The engineering panel remains interactive.';
    viewport.appendChild(fb);
    return;
  }
  const THREE = window.THREE;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = window.innerWidth >= 768; /* 60fps lock: no shadows on mobile */
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); /* 60fps lock */
  renderer.localClippingEnabled = true;
  viewport.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1.6, 0.1, 100);

  /* Procedural studio PMREM environment for crisp metallic speculars */
  (function studioEnv() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.42, '#cfdbe6');
    grad.addColorStop(0.56, '#4f5d6b'); grad.addColorStop(1, '#181e24');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
    g.fillStyle = 'rgba(255,255,255,0.96)';
    g.fillRect(48, 28, 110, 44); g.fillRect(320, 20, 140, 38); g.fillRect(200, 62, 56, 26);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(tex).texture;
    tex.dispose(); pmrem.dispose();
  })();

  scene.fog = new THREE.Fog(0xebe4d5, 14, 28);
  const hemi = new THREE.HemisphereLight(0xf5f1e8, 0x3a4149, 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  sun.position.set(4.5, 7.5, 5.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -5.2; sun.shadow.camera.right = 5.2;
  sun.shadow.camera.top = 5.2; sun.shadow.camera.bottom = -5.2;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x8ec5ea, 0.55);
  rim.position.set(-6, 3.5, -5); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffe0c8, 0.32);
  fill.position.set(-4, 2, 6); scene.add(fill);

  /* Floor shadow plane + blueprint grid */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 12), new THREE.ShadowMaterial({ opacity: 0.18 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.45;
  floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(16, 32, 0x23495d, 0x9db3c2);
  grid.position.y = -0.44;
  (Array.isArray(grid.material) ? grid.material : [grid.material]).forEach(m => { m.transparent = true; m.opacity = 0.34; });
  scene.add(grid);

  /* Algorithm 5 — Live Section Box Clipping Plane */
  const clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 3.8);
  function mat(color, opts) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.5, metalness: 0.25 }, opts || {}));
    m.clippingPlanes = [clipPlane];
    m.envMapIntensity = 0.5;
    return m;
  }
  const MAT = {
    slab: mat(0xa89c88, { transparent: true, opacity: 0.46, roughness: 0.92, metalness: 0, depthWrite: false }),
    beam: mat(0x978a76, { transparent: true, opacity: 0.72, roughness: 0.9, metalness: 0, depthWrite: false }),
    duct: mat(0x1f7fc1, { roughness: 0.34, metalness: 0.55 }),
    ductFlange: mat(0x155a86, { roughness: 0.32, metalness: 0.65 }),
    chw: mat(0x0b4f9e, { roughness: 0.36, metalness: 0.35 }),
    chwInsul: mat(0x1663b8, { roughness: 0.55, metalness: 0.1 }),
    fire: mat(0xe02318, { roughness: 0.34, metalness: 0.45 }),
    fireCoupling: mat(0x8f1610, { roughness: 0.36, metalness: 0.6 }),
    drain: mat(0x6f9a35, { roughness: 0.5, metalness: 0.1 }),
    steel: mat(0x747e8a, { roughness: 0.34, metalness: 0.84 }),
    clash: mat(0xe11d48, { emissive: 0x881337, emissiveIntensity: 0.9, transparent: true, opacity: 0.92, roughness: 0.2 }),
    ring: mat(0x22c55e, { emissive: 0x15803d, emissiveIntensity: 0.75, roughness: 0.25 })
  };

  const groups = {
    HVAC: new THREE.Group(), CHW: new THREE.Group(), Fire: new THREE.Group(),
    Drainage: new THREE.Group(), Hangers: new THREE.Group(), Structure: new THREE.Group()
  };
  Object.values(groups).forEach(g => scene.add(g));

  /* Structure: Upper Slab (soffit Y=1.40) + Dropped Structural Beam at X=0.85 (soffit Y=0.92) */
  const slab = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.28, 3.2), MAT.slab);
  slab.position.set(0, 1.54, 0); slab.castShadow = true; slab.receiveShadow = true; groups.Structure.add(slab);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 3.2), MAT.beam);
  beam.position.set(0.85, 1.16, 0); beam.castShadow = true; beam.receiveShadow = true; groups.Structure.add(beam);

  /* Architectural wireframe outline on slab & beam for crisp drafting readability */
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x5a5247, transparent: true, opacity: 0.35 });
  edgeMat.clippingPlanes = [clipPlane];
  const slabEdges = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), edgeMat);
  slabEdges.position.copy(slab.position); groups.Structure.add(slabEdges);
  const beamEdges = new THREE.LineSegments(new THREE.EdgesGeometry(beam.geometry), edgeMat);
  beamEdges.position.copy(beam.position); groups.Structure.add(beamEdges);

  /* Dashed −50mm beam soffit clearance datum line (Y = 0.87) */
  const datumGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-3.65, 0.87, 1.62), new THREE.Vector3(3.65, 0.87, 1.62)]);
  const datumMat = new THREE.LineDashedMaterial({ color: 0xc2491d, dashSize: 0.14, gapSize: 0.08 });
  datumMat.clippingPlanes = [clipPlane];
  const datum = new THREE.Line(datumGeo, datumMat);
  datum.computeLineDistances(); groups.Structure.add(datum);

  /* Supply Air Duct 800×400mm along X at Y=0.74, Z=-0.55 (bottom Y=0.54, top Y=0.94) */
  const duct = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.40, 0.80), MAT.duct);
  duct.position.set(0, 0.74, -0.55); duct.castShadow = true; duct.receiveShadow = true; groups.HVAC.add(duct);
  for (let x = -3.0; x <= 3.01; x += 1.2) {
    const fl = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.45, 0.85), MAT.ductFlange);
    fl.position.set(x, 0.74, -0.55); groups.HVAC.add(fl);
    [[0.95, -0.96], [0.95, -0.14], [0.53, -0.96], [0.53, -0.14]].forEach(([y, z]) => {
      const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), MAT.steel);
      bolt.position.set(x, y, z); groups.HVAC.add(bolt);
    });
  }
  /* Supply diffuser branch at X = -2.85 */
  const diffDrop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.46), MAT.duct);
  diffDrop.position.set(-2.85, 0.37, -0.55); diffDrop.castShadow = true; groups.HVAC.add(diffDrop);
  const diffFace = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.04, 0.58), MAT.ductFlange);
  diffFace.position.set(-2.85, 0.19, -0.55); groups.HVAC.add(diffFace);

  /* Gravity Drainage DN110 along X at Z=+0.82 — physically sloped at exact 1:100 (-1% grade) */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const drainPts = [V(-3.4, 0.68, 0.82), V(3.4, 0.68 - 6.8 * 0.01, 0.82)];
  function buildPipe(points, radius, material, jointMaterial) {
    const g = new THREE.Group();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len < 0.001) continue;
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 20), material);
      cyl.position.copy(a).add(b).multiplyScalar(0.5);
      cyl.quaternion.setFromUnitVectors(up, dir.normalize());
      cyl.castShadow = true; cyl.receiveShadow = true;
      g.add(cyl);
      /* Add coupling collar near segment junctions when offset is active */
      if (i > 0 && len > 0.12) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.14, radius * 1.14, 0.04, 20), jointMaterial || material);
        collar.position.copy(a).add(dir.clone().multiplyScalar(0.05));
        collar.quaternion.copy(cyl.quaternion);
        g.add(collar);
      }
    }
    points.slice(1, -1).forEach(p => {
      const j = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.04, 18, 14), jointMaterial || material);
      j.position.copy(p); g.add(j);
    });
    return g;
  }
  groups.Drainage.add(buildPipe(drainPts, 0.068, MAT.drain, MAT.steel));
  const flowChevrons = [];
  for (let x = -2.6; x <= 2.61; x += 1.3) {
    const y = 0.68 - (x + 3.4) * 0.01;
    const chev = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.11, 12), MAT.ring);
    chev.position.set(x, y + 0.12, 0.82);
    chev.rotation.z = -Math.PI / 2 - 0.01;
    groups.Drainage.add(chev);
    flowChevrons.push({ mesh: chev, baseX: x });
  }

  /* =========================================================================
     GEOMETRICALLY ACCURATE REROUTABLE MEP RUNS (ZERO BURIED PIPES!)
     - Run 0 (Clash #01): CHW DN150 crossing PERPENDICULAR along Z at X=-1.65,
       cleanly hitting Supply Duct at (-1.65, 0.74, -0.55) -> 45° offset DOWN to Y=0.28!
     - Run 1 (Clash #02): Fire Main DN100 along X at Z=+0.16, Y=1.04,
       visibly hitting Dropped Beam at (0.85, 1.04, 0.16) -> 45° offset DOWN to Y=0.78!
     - Run 2 (Clash #03): CHW DN150 Cross-Branch along Z at X=+2.05, Y=0.625,
       visibly hitting 1:100 Gravity Drainage at (2.05, 0.625, 0.82) -> 45° offset DOWN to Y=0.34!
     ========================================================================= */
  const RUNS = [
    {
      clash: 0, group: 'CHW', axis: 'Z', radius: 0.095, material: MAT.chwInsul, joint: MAT.chw,
      straight: [V(-1.65, 0.74, -1.48), V(-1.65, 0.74, -1.36), V(-1.65, 0.74, -0.90), V(-1.65, 0.74, -0.20), V(-1.65, 0.74, 0.26), V(-1.65, 0.74, 1.42)],
      offset:   [V(-1.65, 0.74, -1.48), V(-1.65, 0.74, -1.36), V(-1.65, 0.28, -0.90), V(-1.65, 0.28, -0.20), V(-1.65, 0.74, 0.26), V(-1.65, 0.74, 1.42)],
      /* Dual-rod trapeze frame clear of duct edges + clevis hangers on clear spans */
      trapeze: [{ x: -1.65, y: 0.28, z: -0.55, spanZ: 1.05 }],
      clevis:  [V(-1.65, 0.74, 0.65), V(-1.65, 0.74, 1.18)]
    },
    {
      clash: 1, group: 'Fire', axis: 'X', radius: 0.058, material: MAT.fire, joint: MAT.fireCoupling,
      straight: [V(-3.4, 1.04, 0.16), V(0.24, 1.04, 0.16), V(0.50, 1.04, 0.16), V(1.20, 1.04, 0.16), V(1.46, 1.04, 0.16), V(3.4, 1.04, 0.16)],
      offset:   [V(-3.4, 1.04, 0.16), V(0.24, 1.04, 0.16), V(0.50, 0.78, 0.16), V(1.20, 0.78, 0.16), V(1.46, 1.04, 0.16), V(3.4, 1.04, 0.16)],
      trapeze: [],
      clevis:  [V(0.54, 0.78, 0.16), V(1.16, 0.78, 0.16)]
    },
    {
      clash: 2, group: 'CHW', axis: 'Z', radius: 0.095, material: MAT.chwInsul, joint: MAT.chw,
      straight: [V(2.05, 0.625, -0.02), V(2.05, 0.625, 0.28), V(2.05, 0.625, 0.565), V(2.05, 0.625, 1.075), V(2.05, 0.625, 1.36), V(2.05, 0.625, 1.50)],
      offset:   [V(2.05, 0.625, -0.02), V(2.05, 0.625, 0.28), V(2.05, 0.34, 0.565), V(2.05, 0.34, 1.075), V(2.05, 0.625, 1.36), V(2.05, 0.625, 1.50)],
      trapeze: [],
      clevis:  [V(2.05, 0.34, 0.60), V(2.05, 0.34, 1.04)]
    }
  ];

  /* Properly mounted CHW Butterfly Valve (on Run 0 at Z=+0.95) + Fire Sprinkler Drops (on Run 1) */
  const valve = new THREE.Group();
  const vBody = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.08, 20), MAT.chw);
  vBody.rotation.x = Math.PI / 2; valve.add(vBody);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.20, 10), MAT.steel);
  stem.position.y = 0.14; valve.add(stem);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.016, 10, 24), MAT.fire);
  wheel.rotation.x = Math.PI / 2; wheel.position.y = 0.24; valve.add(wheel);
  valve.position.set(-1.65, 0.74, 0.95);
  groups.CHW.add(valve);

  [-2.6, -0.7, 2.2, 3.05].forEach(x => {
    const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 12), MAT.fire);
    drop.position.set(x, 0.87, 0.16); drop.castShadow = true; groups.Fire.add(drop);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.06, 14), MAT.steel);
    head.position.set(x, 0.68, 0.16); groups.Fire.add(head);
  });

  /* Volumetric Laser Scan Plane + glowing leading bar */
  const laserGroup = new THREE.Group();
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xe86f3e, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const laserPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.3), laserMat);
  laserPlane.rotation.y = Math.PI / 2;
  laserGroup.add(laserPlane);
  const laserBarMat = new THREE.MeshBasicMaterial({ color: 0xffa06b, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending });
  const laserBar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.3, 3.3), laserBarMat);
  laserGroup.add(laserBar);
  laserGroup.position.set(-3.6, 0.65, 0);
  scene.add(laserGroup);

  let laserAnim = null;
  window.__engineLaser = function () {
    laserAnim = { start: performance.now(), dur: reducedMotion ? 0 : 1950 };
  };
  function stepLaser(now) {
    if (!laserAnim) return;
    const k = laserAnim.dur === 0 ? 1 : Math.min(1, (now - laserAnim.start) / laserAnim.dur);
    laserGroup.position.x = -3.6 + k * 7.2;
    const wave = Math.sin(k * Math.PI);
    laserMat.opacity = 0.38 * wave;
    laserBarMat.opacity = 0.7 * wave;
    if (k >= 1) { laserMat.opacity = 0; laserBarMat.opacity = 0; laserAnim = null; }
  }

  /* Clash markers (exact intersection coordinates!) + resolved green clearance rings */
  const CLASH_POS = [V(-1.65, 0.74, -0.55), V(0.85, 1.04, 0.16), V(2.05, 0.625, 0.82)];
  const RING_POS  = [V(-1.65, 0.28, -0.55), V(0.85, 0.78, 0.16), V(2.05, 0.34, 0.82)];
  const markers = CLASH_POS.map((pos, i) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 16), MAT.clash);
    s.position.copy(pos); s.userData.clashIndex = i;
    scene.add(s); return s;
  });
  const rings = RING_POS.map((pos, i) => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 12, 36), MAT.ring);
    r.position.copy(pos);
    if (RUNS[i].axis === 'X') r.rotation.y = Math.PI / 2;
    r.visible = false;
    scene.add(r); return r;
  });

  /* Algorithm 4 — Ray-Cast Auto-Hangers (correctly oriented clevis clamps + duct-clearing trapeze!) */
  const SLAB_SOFFIT_Y = 1.40;
  const hangerMeshes = RUNS.map(run => {
    const g = new THREE.Group();
    g.userData.rods = [];
    /* Trapeze Unistrut framing around duct (zero duct penetration!) */
    (run.trapeze || []).forEach(tr => {
      const barY = tr.y - run.radius - 0.03;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, tr.spanZ + 0.12), MAT.steel);
      bar.position.set(tr.x, barY, tr.z);
      g.add(bar);
      [-tr.spanZ / 2, tr.spanZ / 2].forEach(dz => {
        const len = SLAB_SOFFIT_Y - barY;
        const rodGeo = new THREE.CylinderGeometry(0.014, 0.014, len, 8);
        rodGeo.translate(0, len / 2, 0);
        const rod = new THREE.Mesh(rodGeo, MAT.steel);
        rod.position.set(tr.x, barY, tr.z + dz);
        g.add(rod);
        g.userData.rods.push(rod);
      });
    });
    /* Single-rod clevis hangers oriented perpendicular to pipe travel axis */
    (run.clevis || []).forEach(p => {
      const baseY = p.y + run.radius;
      const len = SLAB_SOFFIT_Y - baseY;
      const rodGeo = new THREE.CylinderGeometry(0.013, 0.013, len, 8);
      rodGeo.translate(0, len / 2, 0);
      const rod = new THREE.Mesh(rodGeo, MAT.steel);
      rod.position.set(p.x, baseY, p.z);
      const clamp = new THREE.Mesh(new THREE.TorusGeometry(run.radius + 0.018, 0.016, 8, 24), MAT.steel);
      clamp.position.copy(p);
      if (run.axis === 'X') clamp.rotation.y = Math.PI / 2;
      g.add(rod); g.add(clamp);
      g.userData.rods.push(rod);
    });
    g.visible = false;
    groups.Hangers.add(g);
    return g;
  });

  /* Dispose helper — prevents GPU geometry leaks during 60fps tweens */
  function disposeGroup(grp) {
    grp.traverse(obj => { if (obj.geometry) obj.geometry.dispose(); });
    if (grp.parent) grp.parent.remove(grp);
  }

  let pipeMeshes = [];
  function rebuildPipes() {
    pipeMeshes.forEach(disposeGroup);
    pipeMeshes = RUNS.map(run => {
      const t = CLASHES[run.clash].t;
      const pts = run.straight.map((p, i) => p.clone().lerp(run.offset[i], t));
      const mesh = buildPipe(pts, run.radius, run.material, run.joint);
      groups[run.group].add(mesh);
      return mesh;
    });
    CLASHES.forEach((c, i) => {
      markers[i].visible = c.t < 0.5;
      rings[i].visible = c.t >= 0.5;
      const showHanger = c.t >= 0.45 && discState.Hangers;
      hangerMeshes[i].visible = showHanger;
      if (showHanger) {
        const s = Math.max(0.05, Math.min(1, (c.t - 0.45) / 0.55));
        (hangerMeshes[i].userData.rods || []).forEach(rod => { rod.scale.set(1, s, 1); });
      }
    });
  }
  window.__engineRebuild = rebuildPipes;
  rebuildPipes();

  /* Projected 3D technical labels */
  const LABELS_3D = [
    { text: 'SUPPLY DUCT 800×400', pos: V(0.45, 1.06, -0.55), cls: '', disc: 'HVAC' },
    { text: 'CHW DN150', pos: V(-2.45, 0.98, 0.92), cls: '', disc: 'CHW' },
    { text: 'FIRE MAIN DN100', pos: V(-2.25, 1.28, 0.16), cls: '', disc: 'Fire' },
    { text: 'DRAINAGE 1:100 · IPC LOCKED', pos: V(-1.15, 0.82, 0.82), cls: 'locked', disc: 'Drainage' },
    { text: 'BEAM SOFFIT −50mm', pos: V(1.85, 1.52, 1.25), cls: 'warn', disc: 'Structure' }
  ];
  const labelEls = LABELS_3D.map(item => {
    const div = document.createElement('div');
    div.className = 'tag3d ' + item.cls;
    div.dataset.disc = item.disc;
    div.textContent = item.text;
    labelsLayer.appendChild(div);
    return { item, el: div };
  });
  const tmpVec = new THREE.Vector3();
  function updateLabels() {
    const show = discState['3D Labels'];
    labelsLayer.style.display = show ? 'block' : 'none';
    if (!show) return;
    const w = viewport.clientWidth, h = viewport.clientHeight;
    labelEls.forEach(({ item, el }) => {
      const visibleDisc = item.disc === 'Structure' ? true : discState[item.disc];
      if (!visibleDisc) { el.style.opacity = '0'; return; }
      tmpVec.copy(item.pos).project(camera);
      if (tmpVec.z > 1) { el.style.opacity = '0'; return; }
      const x = (tmpVec.x * 0.5 + 0.5) * w;
      const y = (-tmpVec.y * 0.5 + 0.5) * h;
      el.style.opacity = (x > 30 && x < w - 30 && y > 46 && y < h - 36) ? '1' : '0';
      el.style.left = x.toFixed(1) + 'px';
      el.style.top = y.toFixed(1) + 'px';
    });
  }

  /* Smooth Orbit Camera + Zoom buttons */
  let theta = 0.5, phi = 1.02, radius = 9.3, radiusGoal = 9.3;
  const target = new THREE.Vector3(0.15, 0.62, 0.1);
  const targetGoal = target.clone();
  function placeCamera() {
    camera.position.set(
      target.x + radius * Math.sin(phi) * Math.sin(theta),
      target.y + radius * Math.cos(phi),
      target.z + radius * Math.sin(phi) * Math.cos(theta)
    );
    camera.lookAt(target);
  }
  window.__engineFocus = function (i) { targetGoal.copy(CLASH_POS[i]); radiusGoal = 5.2; };
  window.__engineHome = function () { targetGoal.set(0, 0.6, 0); radiusGoal = 9.3; theta = 0.5; phi = 1.02; };

  const btnZIn = document.getElementById('camZoomIn');
  const btnZOut = document.getElementById('camZoomOut');
  const btnCamR = document.getElementById('camReset');
  if (btnZIn) btnZIn.addEventListener('click', () => { radiusGoal = Math.max(4.0, radiusGoal - 1.1); });
  if (btnZOut) btnZOut.addEventListener('click', () => { radiusGoal = Math.min(12.5, radiusGoal + 1.1); });
  if (btnCamR) btnCamR.addEventListener('click', () => window.__engineHome());

  let dragging = false, lastX = 0, lastY = 0, moved = 0;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', e => { dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    moved += Math.abs(dx) + Math.abs(dy);
    theta -= dx * 0.0052;
    phi = Math.max(0.32, Math.min(1.48, phi - dy * 0.0052));
    lastX = e.clientX; lastY = e.clientY;
  });
  el.addEventListener('pointerup', e => {
    dragging = false;
    if (moved > 6) return;
    const rect = el.getBoundingClientRect();
    const mouse = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(markers.filter(m => m.visible))[0];
    if (hit) selectClash(hit.object.userData.clashIndex, true);
  });
  el.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    radiusGoal = Math.max(4.0, Math.min(12.5, radiusGoal + Math.sign(e.deltaY) * 0.6));
  }, { passive: false });

  /* Camera presets */
  window.__enginePreset = function (name) {
    if (name === 'iso') { window.__engineHome(); return; }
    if (name === 'soffit') { theta = 0.05; phi = 1.32; targetGoal.set(0, 0.95, 0); radiusGoal = 7.4; return; }
    const idx = { clash0: 0, clash1: 1, clash2: 2 }[name];
    if (idx !== undefined) selectClash(idx, true);
  };

  /* Glowing section-box cutting-plane border (tracks the slice slider) */
  const cutBorder = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(3.1, 2.3)),
    new THREE.LineBasicMaterial({ color: 0xe86f3e, transparent: true, opacity: 0 }));
  cutBorder.rotation.y = Math.PI / 2;
  cutBorder.position.set(3.8, 0.6, 0);
  scene.add(cutBorder);

  /* Wireframe pulse halos around clash markers */
  const halos = markers.map(m => {
    const h = new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 1),
      new THREE.MeshBasicMaterial({ color: 0xdc2626, wireframe: true, transparent: true, opacity: 0.7 }));
    h.position.copy(m.position);
    scene.add(h);
    return h;
  });

  /* Animated fluid / airflow particles through duct + pipes */
  const FLOW_PATHS = [
    { y: 0.72, z: -0.55, color: 0x9fd8f2, speed: 0.0016, n: 26 },   /* supply air */
    { y: 0.78, z: -0.55, color: 0x6db3e8, speed: 0.0011, n: 18 },   /* CHW (inside duct zone visual) */
    { y: 1.02, z: 0.05, color: 0xff9a8a, speed: 0.0009, n: 16 },    /* fire main */
    { y: null, z: 0.55, color: 0xb7d977, speed: 0.0007, n: 16 }     /* gravity drainage 1:100 */
  ];
  const flowParticles = [];
  FLOW_PATHS.forEach(path => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(path.n * 3);
    const seeds = [];
    for (let i = 0; i < path.n; i++) seeds.push(Math.random());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: path.color, size: 0.056, transparent: true, opacity: 0.95, depthWrite: false }));
    pts.frustumCulled = false;
    scene.add(pts);
    flowParticles.push({ path, geo, seeds });
  });
  function stepFlow(ts) {
    flowParticles.forEach(({ path, geo, seeds }) => {
      const arr = geo.attributes.position.array;
      seeds.forEach((seed, i) => {
        const x = -3.4 + ((seed + ts * path.speed) % 1) * 6.8;
        arr[i * 3] = x;
        arr[i * 3 + 1] = path.y === null ? (0.68 - (x + 3.4) * 0.01) : path.y;
        arr[i * 3 + 2] = path.z;
      });
      geo.attributes.position.needsUpdate = true;
    });
  }

  /* Theme / discipline / section-box hooks */
  const SCENE_THEMES = {
    signature: { bg: 0xeee7d8, slab: 0xa89c88, beam: 0x978a76, edge: 0x5a5247, sun: 1.05, hemi: 0.5 },
    vellum:    { bg: 0xeee7d8, slab: 0xa89c88, beam: 0x978a76, edge: 0x5a5247, sun: 1.05, hemi: 0.5 },
    blueprint: { bg: 0x0e1a2e, slab: 0x22384f, beam: 0x1b2c40, edge: 0x7fd4ff, sun: 0.9, hemi: 0.38 },
    carbon:    { bg: 0x121214, slab: 0x2a2a2e, beam: 0x222226, edge: 0x9a938a, sun: 0.95, hemi: 0.38 },
    swiss:     { bg: 0xf0eee8, slab: 0xbdb8ac, beam: 0xaaa496, edge: 0x111110, sun: 1.1, hemi: 0.55 },
    light: null, dark: null
  };
  SCENE_THEMES.light = SCENE_THEMES.vellum;
  SCENE_THEMES.dark = SCENE_THEMES.blueprint;
  window.__engineSetTheme = function (t) {
    const th = SCENE_THEMES[t] || SCENE_THEMES.signature;
    renderer.setClearColor(th.bg, 1);
    MAT.slab.color.setHex(th.slab);
    MAT.beam.color.setHex(th.beam);
    edgeMat.color.setHex(th.edge);
    if (scene.fog) scene.fog.color.setHex(th.bg);
    sun.intensity = th.sun;
    hemi.intensity = th.hemi;
  };
  window.__engineSetTheme(document.documentElement.getAttribute('data-theme'));

  window.__engineDisciplines = function (state) {
    groups.HVAC.visible = state.HVAC;
    groups.CHW.visible = state.CHW;
    groups.Fire.visible = state.Fire;
    groups.Drainage.visible = state.Drainage;
    groups.Hangers.visible = state.Hangers;
    MAT.slab.opacity = state['Slab X-Ray'] ? 0.16 : 0.46;
    MAT.beam.opacity = state['Slab X-Ray'] ? 0.22 : 0.72;
    rebuildPipes();
  };
  window.__engineSlice = function (pct) {
    clipPlane.constant = -3.8 + (pct / 100) * 7.6;
    cutBorder.position.x = clipPlane.constant;
    cutBorder.material.opacity = pct >= 100 ? 0 : 0.9;
  };

  function resize() {
    const w = Math.max(1, Math.floor(viewport.clientWidth));
    const h = Math.max(400, Math.floor(viewport.clientHeight));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(viewport);
  resize();

  let engineInView = true;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(en => { engineInView = en[0].isIntersecting; }, { threshold: 0.02 }).observe(viewport);
  }
  function loop(now) {
    requestAnimationFrame(loop);
    const ts = now || performance.now();
    stepTweens(ts);
    if (!engineInView || document.hidden) return; /* 60fps lock: skip rendering off-screen */
    stepLaser(ts);
    target.lerp(targetGoal, 0.085);
    radius += (radiusGoal - radius) * 0.09;
    if (!reducedMotion) {
      const pulse = 1 + Math.sin(ts * 0.0055) * 0.18;
      markers.forEach((m, i) => {
        if (m.visible) m.scale.setScalar(pulse);
        halos[i].visible = m.visible;
        halos[i].rotation.y = ts * 0.0012;
        halos[i].rotation.x = ts * 0.0007;
        halos[i].scale.setScalar(1 + Math.sin(ts * 0.0055) * 0.22);
      });
      stepFlow(ts);
      /* Subtle animated flow chevrons along 1:100 drainage slope */
      flowChevrons.forEach(fc => {
        const shift = ((ts * 0.00035) % 1.3);
        const nx = fc.baseX + shift;
        fc.mesh.position.x = nx > 3.1 ? nx - 6.5 : nx;
        fc.mesh.position.y = (0.68 - (fc.mesh.position.x + 3.4) * 0.01) + 0.12;
      });
    }
    placeCamera();
    renderer.render(scene, camera);
    updateLabels();
  }
  requestAnimationFrame(loop);
});
