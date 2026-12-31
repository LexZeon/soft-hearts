// The part of the photo booth that runs inside her window (a plain script, given to page.evaluate as text; see ./booth.ts).
// It changes nothing in the app: it finds her scene through three.js' own per-scene map (WeakMap.get with a Scene as the key, once), then
// listens to the scene's own "after a frame was drawn" hook. Every drawn frame gives one row of plain numbers; a picture is one extra
// drawing of the same scene with the window's own camera, read back at once, and the window's own size is put back.
(() => {
  if (window.__see) return 'already';
  const see = window.__see = { scene: null, renderer: null, camera: null, mesh: null, rows: null, t0: 0, names: null };
  const get = WeakMap.prototype.get;
  WeakMap.prototype.get = function (key) { if (key && key.isScene === true && !see.scene) { see.scene = key; hook(); } return get.call(this, key); };
  const BONES = { head: ['頭'], neck: ['首'], chest: ['上半身2', '上半身'], waist: ['上半身'], hips: ['下半身'], shoulderL: ['左肩'], shoulderR: ['右肩'], armL: ['左腕'], armR: ['右腕'],
    elbowL: ['左ひじ'], elbowR: ['右ひじ'], wristL: ['左手首'], wristR: ['右手首'], eyeL: ['左目'], eyeR: ['右目'], legL: ['左足'], legR: ['右足'], footL: ['左足首'], footR: ['右足首'] };
  const parse = key => { try { return JSON.parse(document.querySelector('#stage canvas').dataset[key]); } catch { return null; } };
  function hook() {
    WeakMap.prototype.get = get;
    const before = see.scene.onAfterRender;
    see.scene.onAfterRender = function (renderer, scene, camera, ...rest) {
      before.call(this, renderer, scene, camera, ...rest);
      if (see.quiet) return; // one of our own drawings
      see.renderer = renderer; see.camera = camera;
      if (see.rows) { const row = read(); if (row) see.rows.push(row); }
    };
  }
  function body() {
    let best = null;
    see.scene.traverse(o => { if (o.isSkinnedMesh && o.visible && o.skeleton?.bones.some(b => b.name === '頭') && (!best || o.skeleton.bones.length > best.skeleton.bones.length)) best = o; });
    if (best && best !== see.mesh) {
      see.mesh = best; see.bones = {}; see.bind = {};
      for (const [key, names] of Object.entries(BONES)) for (const name of names) {
        const i = best.skeleton.bones.findIndex(b => b.name === name); if (i < 0) continue;
        see.bones[key] = best.skeleton.bones[i];
        see.bind[key] = best.skeleton.boneInverses[i].clone().invert(); break;
      }
    }
    return best;
  }
  /** One row: each bone's turn away from her bind pose (as the world has it) and place, every shape of hers that shows, and her own readouts. */
  function read() {
    if (!body()) return null;
    const V = see.camera.position.constructor, Q = see.camera.quaternion.constructor, row = { t: performance.now() - see.t0, b: {}, m: {} };
    for (const [key, bone] of Object.entries(see.bones)) {
      const p = new V(), q = new Q(), s = new V(), q0 = new Q(), p0 = new V();
      bone.matrixWorld.decompose(p, q, s); see.bind[key].decompose(p0, q0, s);
      q.multiply(q0.invert());
      row.b[key] = [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map(v => Math.round(v * 1e5) / 1e5);
    }
    see.scene.traverse(o => { const d = o.morphTargetDictionary, w = o.morphTargetInfluences; if (!d || !w || !o.visible) return; for (const name in d) { const v = w[d[name]]; if (Math.abs(v) > 1e-3) row.m[name] = Math.max(row.m[name] ?? 0, Math.round(v * 1e4) / 1e4); } });
    const mood = parse('moodFeedback'); if (mood) row.f = { closure: mood.closure, blink: mood.blink, blush: mood.blush, smile: mood.smile, primary: mood.primary, companion: mood.companion };
    return row;
  }
  see.start = () => { see.rows = []; see.t0 = performance.now(); };
  see.stop = () => { const rows = see.rows; see.rows = null; return rows; };
  see.ready = () => !!(see.scene && see.renderer && body() && see.bones.head);
  see.readouts = () => { const d = document.querySelector('#stage canvas').dataset, out = {}; for (const k of ['moodFeedback', 'proceduralLife', 'headRhythm', 'softLayer', 'herLife', 'poseContinuity', 'crying']) out[k] = parse(k) ?? d[k] ?? null; return out; };
  /**
   * Her whole body and her face, as her own window's camera sees her: the face is the same view through a longer lens (nothing is bent), and it
   * follows her head, so what is left in the picture is her expression and how her head is held. PNG data without the prefix.
   */
  see.shoot = ({ bodyH, face, shade }) => {
    const { renderer, scene, camera } = see, V = camera.position.constructor, size = renderer.getSize(new V()), ratio = renderer.getPixelRatio(), el = renderer.domElement;
    // Drawn into her own canvas as large as it is, then scaled: resizing it for every picture (32 times a sheet) crashed the window of the heaviest model.
    const take = (cam, vw, vh, w, h) => {
      renderer.setViewport(0, 0, vw, vh); renderer.clear(); renderer.render(scene, cam);
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = shade; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high';
      g.drawImage(el, 0, el.height - Math.round(vh * ratio), Math.round(vw * ratio), Math.round(vh * ratio), 0, 0, w, h); // the viewport starts at the bottom left
      return c.toDataURL('image/png').split(',')[1];
    };
    see.quiet = true;
    try {
      const bodyW = Math.round(bodyH * camera.aspect), out = { w: bodyW, h: bodyH, body: take(camera, size.x, size.y, bodyW, bodyH) }, side = Math.min(size.x, size.y);
      const near = camera.clone(), at = new V().setFromMatrixPosition(see.bones.head.matrixWorld), up = new V().setFromMatrixPosition(see.bones.footL.matrixWorld), tall = at.y - up.y;
      at.y += tall * 0.055; near.aspect = 1; near.lookAt(at); near.fov = 2 * Math.atan(tall * 0.115 / near.position.distanceTo(at)) * 180 / Math.PI; near.updateProjectionMatrix(); near.updateMatrixWorld(true);
      out.face = take(near, side, side, face, face);
      return out;
    } finally { renderer.setViewport(0, 0, size.x, size.y); renderer.render(scene, camera); see.quiet = false; }
  };
  return 'waiting';
})();
