const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const base = path.join(__dirname, '..');

// Use the project's actual Three.js geometry/math, replacing only the browser
// rendering surface. This checks the poses independent of WebGL availability.
function fixture() {
  const THREE = { ...require('../three.min.js') };
  let scene, camera;
  THREE.Scene = class extends THREE.Scene { constructor() { super(); scene = this; } };
  THREE.PerspectiveCamera = class extends THREE.PerspectiveCamera { constructor(...args) { super(...args); camera = this; } };
  THREE.WebGLRenderer = class {
    constructor() { this.shadowMap = {}; this.domElement = {}; }
    setPixelRatio() {} setSize() {} render() {}
  };
  THREE.OrbitControls = class { constructor() { this.target = new THREE.Vector3(); } update() {} };
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { clientWidth: 900, clientHeight: 570, style: { setProperty() {} }, dataset: {}, setAttribute() {} });
      return elements.get(id);
    },
    createElement() { return { getContext() { return { clearRect() {}, fillRect() {}, fillText() {} }; } }; },
    addEventListener() {}
  };
  let pending;
  const window = { devicePixelRatio: 1 };
  const context = { THREE, document, window, console, ResizeObserver: class { observe() {} },
    requestAnimationFrame(callback) { pending = callback; return 1; }, cancelAnimationFrame() { pending = null; } };
  vm.runInNewContext(fs.readFileSync(path.join(base, 'stance.js'), 'utf8'), context);
  window.StanceDemo.activate();
  assert.ok(scene.getObjectByName('right-foot'));
  return { api: window.StanceDemo, scene, camera, elements, step(time) { const callback = pending; pending = null; if (callback) callback(time); } };
}
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} != ${expected}`);
// The practitioner's palms stay on the patient's pelvis contacts as it gives.
function handsOnContacts(scene, label) {
  const { Vector3 } = require('../three.min.js');
  for (const side of ['left', 'right']) {
    const contact = scene.getObjectByName(`patient-${side}-contact`).getWorldPosition(new Vector3());
    close(scene.getObjectByName(`${side}-hand`).position.distanceTo(contact), 0, `${label} ${side} hand on contact`);
  }
}

test('both stances advance with fixed contact points, a straight rear leg and a deeper front knee', () => {
  const { api, scene } = fixture();
  const forward = new (require('../three.min.js').Vector3)(0.50, 0, -0.8660254).normalize();
  for (const mode of ['correct', 'incorrect']) {
    api.setMode(mode); api.seek(0);
    const front = mode === 'correct' ? 'right' : 'left';
    const rear = mode === 'correct' ? 'left' : 'right';
    const frontFoot = scene.getObjectByName(`${front}-foot`).position;
    const rearFoot = scene.getObjectByName(`${rear}-foot`).position;
    assert.ok(frontFoot.clone().sub(rearFoot).dot(forward) > 0.6, `${mode}: anatomical front foot`);
    const anchors = ['left-foot', 'right-foot'].map(name => [name, scene.getObjectByName(name).position.clone()]);
    const start = scene.getObjectByName('practitioner-hip').position.clone();
    const startAngle = scene.getObjectByName(`${front}-limb-0`).quaternion.angleTo(scene.getObjectByName(`${front}-limb-1`).quaternion);
    for (let i = 0; i <= 20; i++) {
      api.seek(i / 20);
      for (const [name, position] of anchors) close(scene.getObjectByName(name).position.distanceTo(position), 0, `${mode} planted ${name}`);
      handsOnContacts(scene, mode);
      for (const side of ['left', 'right']) for (let limb = 0; limb < 4; limb++) {
        close(scene.getObjectByName(`${side}-limb-${limb}`).scale.y, limb < 2 ? 0.44 : 0.36, `${mode} ${side} limb length`);
      }
      const upper = scene.getObjectByName(`${rear}-limb-0`), lower = scene.getObjectByName(`${rear}-limb-1`);
      close(upper.quaternion.angleTo(lower.quaternion), 0, `${mode} straight rear knee`);
    }
    assert.ok(scene.getObjectByName('practitioner-hip').position.clone().sub(start).dot(forward) > 0.075, `${mode} advances`);
    const endAngle = scene.getObjectByName(`${front}-limb-0`).quaternion.angleTo(scene.getObjectByName(`${front}-limb-1`).quaternion);
    // 8 cm advance: the front knee deepens by ~15° (0.16 rad).
    assert.ok(endAngle > startAngle + 0.12, `${mode} front knee bends further`);
  }
});

test('mode switching keeps camera and progress; playback ends, resets and stops on exit', () => {
  const { api, camera, elements, step } = fixture();
  api.view('top'); api.seek(0.6);
  const view = camera.position.clone(); api.setMode('incorrect');
  close(camera.position.distanceTo(view), 0, 'camera preserved');
  assert.equal(elements.get('stance-progress').value, 60);
  api.reset(); api.play();
  for (let time = 1; time < 4000; time += 50) step(time);
  assert.equal(elements.get('stance-progress').value, 100);
  assert.match(elements.get('stance-play').innerHTML, /重播/);
  api.reset(); assert.equal(elements.get('stance-progress').value, 0);
  api.play(); step(4001); api.deactivate(); const before = elements.get('stance-progress').value;
  step(4501); assert.equal(elements.get('stance-progress').value, before);
  assert.match(elements.get('stance-play').innerHTML, /播放/);
});

test('navigation places stance before the original assessment and maps all eight names', () => {
  const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
  const ids = [...html.matchAll(/<section class="slide-section(?: active)?" id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, 8);
  assert.deepEqual(ids.slice(-2), ['slide-stance', 'slide-1']);
  const names = html.match(/const slideNames = \[([\s\S]*?)\];/)[1].match(/"[^"]+"/g);
  assert.equal(names.length, ids.length);
  for (const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) new vm.Script(match[1]);
});

test('horse stance stays symmetric with planted parallel feet and a perpendicular push', () => {
  const { api, scene, camera, elements } = fixture();
  const { Vector3 } = require('../three.min.js');
  api.setMode('incorrect'); api.seek(0.6);
  const view = camera.position.clone(); api.setCase('horse');
  close(camera.position.distanceTo(view), 0, 'case change preserves camera');
  assert.equal(elements.get('stance-progress').value, 0);
  assert.equal(elements.get('stance-modes').hidden, true);
  const anchors = ['left-foot', 'right-foot'].map(name => [name, scene.getObjectByName(name).position.clone()]);
  const start = scene.getObjectByName('practitioner-hip').position.clone();
  const direction = new Vector3(0, 1, 0).applyQuaternion(scene.getObjectByName('push-direction').quaternion);
  close(direction.x, 0, 'push perpendicular to patient longitudinal X axis');
  close(direction.z, -1, 'push toward opposite side');
  for (let i = 0; i <= 20; i++) {
    api.seek(i / 20);
    for (const [name, position] of anchors) close(scene.getObjectByName(name).position.distanceTo(position), 0, `horse planted ${name}`);
    handsOnContacts(scene, 'horse');
    const left = scene.getObjectByName('left-foot').position, right = scene.getObjectByName('right-foot').position;
    close(left.z, right.z, 'no front/rear foot');
    close((left.x + right.x) / 2, start.x, 'feet centered on hips');
    assert.ok(right.x - left.x > 0.79, 'wide horse stance');
    const hip = scene.getObjectByName('practitioner-hip').position;
    close(hip.x, start.x, 'no lateral drift');
    const kneeBends = [];
    for (const side of ['left', 'right']) {
      for (let limb = 0; limb < 4; limb++) close(scene.getObjectByName(`${side}-limb-${limb}`).scale.y, limb < 2 ? 0.44 : 0.36, `horse ${side} limb length`);
      const upper = scene.getObjectByName(`${side}-limb-0`), lower = scene.getObjectByName(`${side}-limb-1`);
      // Segment world directions measure flexion without quaternion roll.
      const a = new Vector3(0, 1, 0).applyQuaternion(upper.quaternion);
      const b = new Vector3(0, 1, 0).applyQuaternion(lower.quaternion);
      kneeBends.push(a.angleTo(b));
    }
    close(kneeBends[0], kneeBends[1], 'symmetric knee bend');
    assert.ok(kneeBends[0] > 0.8, 'both knees visibly bent');
  }
  assert.ok(scene.getObjectByName('practitioner-hip').position.z < start.z - 0.075, 'horse advances toward patient');
  api.setMode('incorrect'); assert.equal(elements.get('stance-modes').hidden, true);
  api.setCase('diagonal');
  assert.equal(elements.get('stance-modes').hidden, false);
  assert.equal(elements.get('stance-view-title').textContent, '左腳在前，重心朝患者外側');
  const restored = new Vector3(0, 1, 0).applyQuaternion(scene.getObjectByName('push-direction').quaternion);
  assert.ok(restored.x > 0.49, 'diagonal direction restored');
});

test('all cases keep both arms straight (soft 15° elbows) and balanced throughout the push', () => {
  const { api, scene } = fixture();
  const { Vector3, MathUtils } = require('../three.min.js');
  for (const [scenario, mode] of [['diagonal', 'correct'], ['diagonal', 'incorrect'], ['horse', 'correct']]) {
    api.setCase(scenario); api.setMode(mode);
    for (let i = 0; i <= 20; i++) {
      api.seek(i / 20);
      const flexions = ['left', 'right'].map(side => {
        const upper = scene.getObjectByName(`${side}-limb-2`);
        const lower = scene.getObjectByName(`${side}-limb-3`);
        const a = new Vector3(0, 1, 0).applyQuaternion(upper.quaternion);
        const b = new Vector3(0, 1, 0).applyQuaternion(lower.quaternion);
        const flexion = MathUtils.radToDeg(a.angleTo(b));
        // Straight-arm push (slides: 手肘打直): the elbows keep their 15° soft bend.
        assert.ok(flexion >= 10 && flexion <= 20, `${scenario}/${mode} ${side}: elbow ${flexion}`);
        close(upper.scale.y, 0.36, 'upper arm length');
        close(lower.scale.y, 0.36, 'forearm length');
        return flexion;
      });
      close(flexions[0], flexions[1], 'balanced soft elbows');
    }
  }
});

test('patient head and toes stay put; only the pelvis gives (~8 cm) and rolls', () => {
  const { api, scene } = fixture();
  const { Vector3 } = require('../three.min.js');
  const world = name => scene.getObjectByName(name).getWorldPosition(new Vector3());
  for (const [scenario, mode] of [['diagonal', 'correct'], ['diagonal', 'incorrect'], ['horse', 'correct']]) {
    api.setCase(scenario); api.setMode(mode); api.seek(0);
    const fixed = ['patient-head', 'patient-left-heel', 'patient-right-heel'].map(name => [name, world(name)]);
    const pelvis = scene.getObjectByName('patient-pelvis');
    const pelvisStart = pelvis.getWorldPosition(new Vector3());
    let maxShift = 0, maxRoll = 0;
    for (let i = 0; i <= 40; i++) {
      api.seek(i / 40);
      for (const [name, position] of fixed) assert.ok(world(name).distanceTo(position) < 0.004, `${scenario}/${mode} ${name} fixed: ${world(name).distanceTo(position)}`);
      maxShift = Math.max(maxShift, pelvis.getWorldPosition(new Vector3()).distanceTo(pelvisStart));
      maxRoll = Math.max(maxRoll, Math.abs(pelvis.rotation.x));
    }
    assert.ok(maxShift > 0.07 && maxShift < 0.10, `${scenario}/${mode} pelvis gives with the push: ${maxShift}`);
    assert.ok(maxRoll > 0.05 && maxRoll < 0.12, `${scenario}/${mode} slight pelvic roll: ${maxRoll}`);
  }
});

test('practitioner torso keeps its length while the lunge sinks and the pelvis gives', () => {
  const { api, scene } = fixture();
  for (const [scenario, mode] of [['diagonal', 'correct'], ['diagonal', 'incorrect'], ['horse', 'correct']]) {
    api.setCase(scenario); api.setMode(mode); api.seek(0);
    const rest = scene.getObjectByName('practitioner-spine').scale.y;
    for (let i = 0; i <= 40; i++) {
      api.seek(i / 40);
      close(scene.getObjectByName('practitioner-spine').scale.y, rest, `${scenario}/${mode} torso length`);
    }
  }
});

test('practitioner head and chest travel forward together with the hips', () => {
  const { api, scene } = fixture();
  const { Vector3 } = require('../three.min.js');
  for (const [scenario, mode] of [['diagonal', 'correct'], ['diagonal', 'incorrect'], ['horse', 'correct']]) {
    api.setCase(scenario); api.setMode(mode); api.seek(0);
    const forward = scenario === 'horse' ? new Vector3(0, 0, -1) : new Vector3(0.50, 0, -0.8660254).normalize();
    const start = ['practitioner-hip', 'practitioner-chest', 'practitioner-head'].map(name => scene.getObjectByName(name).position.clone());
    api.seek(1);
    const [hip, chest, head] = ['practitioner-hip', 'practitioner-chest', 'practitioner-head']
      .map((name, i) => scene.getObjectByName(name).position.clone().sub(start[i]).dot(forward));
    assert.ok(hip > 0.075, `${scenario}/${mode} hip advances: ${hip}`);
    for (const [name, value] of [['chest', chest], ['head', head]]) {
      // Straight rear leg + straight arms: the diagonal lunge sinks the hips ~6 cm,
      // so the upper body advances about half as far (4 of 8 cm); horse ~6 cm.
      assert.ok(value > 0.45 * hip, `${scenario}/${mode} ${name} travels with the hips: ${value} vs ${hip}`);
    }
  }
});

test('practitioner squares up to the push: shoulders across it, chest on the push line', () => {
  const { api, scene } = fixture();
  const { Vector3 } = require('../three.min.js');
  for (const [scenario, mode] of [['diagonal', 'correct'], ['diagonal', 'incorrect'], ['horse', 'correct']]) {
    api.setCase(scenario); api.setMode(mode); api.seek(0);
    const forward = scenario === 'horse' ? new Vector3(0, 0, -1) : new Vector3(0.50, 0, -0.8660254).normalize();
    const pos = name => scene.getObjectByName(name).position.clone();
    const shoulders = pos('right-limb-2').sub(pos('left-limb-2')); shoulders.y = 0;
    assert.ok(Math.abs(shoulders.normalize().dot(forward)) < 0.02, `${scenario}/${mode} shoulder line square to push`);
    const hands = pos('left-hand').add(pos('right-hand')).multiplyScalar(0.5);
    const offset = pos('practitioner-chest').sub(hands); offset.y = 0;
    close(offset.clone().sub(forward.clone().multiplyScalar(offset.dot(forward))).length(), 0, `${scenario}/${mode} chest on push line`);
    assert.ok(offset.dot(forward) < -0.4, `${scenario}/${mode} chest behind the palms`);
  }
});
