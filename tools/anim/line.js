// Línea del cuerpo: ángulo (°) entre tobillo→cadera y cadera→hombro; + = cadera hundida, - = cadera alta.
// uso: node line.js "k:eq,..."
const path = require('path'), dir = path.resolve(__dirname, '../..');
global.THREE = require(path.join(dir, 'Resources', 'three.min.js')); globalThis.window = globalThis; global.requestAnimationFrame = () => {};
require(path.join(dir, 'Resources', 'forja3d.js')); const F = globalThis.FORJA3D;
for (const c of process.argv[2].split(',')) {
  const [k, e] = c.split(':'); const st = F.createStage(k, e); const r = [];
  for (let i = 0; i <= 8; i++) {
    st.update(i / 8); const j = st.state.j || st.state;
    const an = (process.env.RODILLA ? j.knee : j.ank).L.clone().add((process.env.RODILLA ? j.knee : j.ank).R).multiplyScalar(0.5);
    const a = j.hip.clone().sub(an), b = j.shoC.clone().sub(j.hip);
    const sgn = Math.sign(a.clone().cross(b).z || 1) * (a.x < 0 ? 1 : -1);
    r.push(Math.round(a.angleTo(b) * 57.3 * Math.sign(a.x * b.y - a.y * b.x)));
  }
  console.log(c, r.join(' '));
}
