// Oclusión de cámara: % de huesos tapados por objetos de escena en la vista indicada.
// uso: node occl.js "k:eq,..." vista [az2 candidatos separados por /]
const list = process.argv[2].split(','), view = +(process.argv[3] || 2), cands = process.argv[4] ? process.argv[4].split('/').map(Number) : [null];
require('./nodemodel.js')(() => {
  const T = THREE;
  for (const c of list) {
    const [k, e] = c.split(':'); const d = FORJA3D._test.P[k]; const orig = d.cam;
    const out = [];
    for (const az of cands) {
      if (az != null) d.cam = Object.assign({}, orig || {}, view === 2 ? { az2: az } : { az: az });
      const st = FORJA3D.createStage(k, e, undefined, view); let hit = 0, tot = 0;
      for (const ph of [0, 0.25, 0.5, 0.75]) {
        st.update(ph); st.scene.updateMatrixWorld(true);
        const bones = [], obs = [];
        st.scene.traverse(o => { if (o.isBone) bones.push(o); else if (o.isMesh && !o.isSkinnedMesh && o.visible && !/floor|ground|shadow/i.test(o.name || '')) obs.push(o); });
        const big = obs.filter(o => { o.geometry.computeBoundingSphere(); return o.geometry.boundingSphere.radius * o.getWorldScale(new T.Vector3()).length() > 0.0; });
        const cp = st.camera.position.clone(), rc = new T.Raycaster();
        for (const b of bones) {
          const p = b.getWorldPosition(new T.Vector3()); const dir = p.clone().sub(cp); const L = dir.length(); dir.normalize();
          rc.set(cp, dir); rc.far = L - 0.03; tot++;
          if (rc.intersectObjects(big, false).some(h => h.object.position.y > -0.5 && h.point.y > 0.02)) hit++;
        }
      }
      out.push((az == null ? 'actual' : az) + ':' + Math.round(100 * hit / tot) + '%');
    }
    d.cam = orig;
    console.log(c, out.join(' '));
  }
});
