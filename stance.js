/* Offline, procedural teaching mannequin. Positions and arrows are illustrative,
 * not biomechanical measurements. No downloaded human model is used.
 * World: +Y up, patient head -X, prone face -Y, patient's left +Z.
 * The practitioner's anatomical right is forward × up; feet retain that identity.
 */
(() => {
  'use strict';
  let scene, camera, renderer, controls, actor, patient, pushArrow, weightArrow, weightLine, weightRing;
  let active = false, ready = false, playing = false, frame = 0, lastTime = 0;
  let mode = 'correct', scenario = 'diagonal', progress = 0;
  const $ = id => document.getElementById(id);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  let forward, right, up, sphereGeometry, segmentGeometry;
  const labels = {};

  function material(color, extra = {}) {
    return new THREE.MeshStandardMaterial({ color: new THREE.Color(color).convertSRGBToLinear(), roughness: 0.62, metalness: 0.06, ...extra });
  }
  function mesh(geometry, mat, parent = scene) {
    const object = new THREE.Mesh(geometry, mat);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }
  function oval(position, scale, mat, parent = scene) {
    const object = mesh(sphereGeometry, mat, parent);
    object.position.copy(position);
    object.scale.set(...scale);
    return object;
  }
  function rod(a, b, radius, mat, parent = scene) {
    const object = mesh(segmentGeometry, mat, parent);
    positionRod(object, a, b, radius);
    return object;
  }
  function positionRod(object, a, b, radius) {
    object.position.copy(a).add(b).multiplyScalar(0.5);
    object.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    object.scale.set(radius, a.distanceTo(b), radius);
  }
  function solidArrow(direction, origin, length, color, headLength, headWidth) {
    const arrow = new THREE.ArrowHelper(direction, origin, length, color, headLength, headWidth);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, length - headLength, 10), new THREE.MeshBasicMaterial({ color }));
    shaft.position.y = (length - headLength) / 2;
    arrow.add(shaft); arrow.userData.shaft = shaft;
    scene.add(arrow);
    return arrow;
  }
  function box(position, size, mat) {
    const object = mesh(new THREE.BoxGeometry(...size), mat);
    object.position.copy(position);
    return object;
  }
  function label(text, position, color = '#cbd5e1', width = 0.63) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 104;
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false }));
    sprite.scale.set(width, width * 104 / 512, 1);
    sprite.position.copy(position);
    sprite.renderOrder = 5;
    sprite.userData.paint = (value, ink = color) => {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, 512, 104);
      ctx.fillStyle = 'rgba(10, 18, 29, .90)';
      ctx.fillRect(0, 0, 512, 104);
      ctx.fillStyle = ink;
      ctx.font = '600 42px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(value, 256, 54);
      texture.needsUpdate = true;
    };
    sprite.userData.paint(text);
    scene.add(sprite);
    return sprite;
  }

  function buildRoom() {
    const floor = mesh(new THREE.PlaneGeometry(200, 200), material(0x111e2a));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.008;
    floor.castShadow = false;
    const grid = new THREE.GridHelper(7, 28, 0x2a3a49, 0x1a2b39);
    grid.position.y = 0.001; scene.add(grid);
    const tableMat = material(0x566978);
    const frameMat = material(0x334451, { metalness: 0.55 });
    box(V(0, 0.76, 0), [2.8, 0.14, 0.83], tableMat);
    box(V(0, 0.667, 0), [2.65, 0.045, 0.71], frameMat);
    for (const x of [-1.05, 1.05]) {
      for (const z of [-0.29, 0.29]) {
        rod(V(x, 0.06, z), V(x, 0.66, z), 0.033, frameMat);
        oval(V(x, 0.03, z), [0.065, 0.025, 0.065], frameMat);
      }
      rod(V(x, 0.28, -0.29), V(x, 0.28, 0.29), 0.022, frameMat);
    }
    rod(V(-1.05, 0.28, 0), V(1.05, 0.28, 0), 0.025, frameMat);
  }

  function buildPatient() {
    function part(name) {
      const group = new THREE.Group(); group.name = name; scene.add(group); return group;
    }
    // Build in the original world coordinates, then rebase each connected part
    // at its joint without changing the resting pose.
    function rebase(group, pivot, parent) {
      group.children.forEach(child => child.position.sub(pivot));
      group.position.copy(pivot); parent.attach(group);
    }
    const root = part('patient-root'), pelvis = part('patient-pelvis');
    const trunk = part('patient-trunk'), legs = [];
    const bone = material(0xe9dcc3), joint = material(0xb7aa91);
    oval(V(-0.42, 0.94, 0), [0.36, 0.105, 0.205], bone, trunk);
    oval(V(0.04, 0.94, 0), [0.19, 0.11, 0.20], bone, pelvis);
    rod(V(-0.74, 0.93, 0), V(-0.86, 0.94, 0), 0.06, bone, trunk);
    // The nose points down into the face cradle, making the prone pose explicit.
    oval(V(-1.01, 0.95, 0), [0.145, 0.115, 0.12], bone, trunk).name = 'patient-head';
    oval(V(-1.06, 0.854, 0), [0.045, 0.035, 0.042], joint, trunk);
    // The face cradle belongs to the table, not the body.
    const pillow = mesh(new THREE.TorusGeometry(0.13, 0.032, 12, 40), material(0x8a9ca6));
    pillow.rotation.x = Math.PI / 2; pillow.position.set(-1.01, 0.846, 0);
    for (const side of [-1, 1]) {
      const leg = part(`patient-${side === 1 ? 'left' : 'right'}-leg`); legs.push(leg);
      const hip = V(0.12, 0.94, side * 0.12);
      const knee = V(0.61, 0.90, side * 0.135);
      const ankle = V(1.08, 0.89, side * 0.15);
      rod(hip, knee, 0.078, bone, leg); rod(knee, ankle, 0.055, bone, leg);
      oval(knee, [0.067, 0.062, 0.062], joint, leg);
      oval(V(1.18, 0.88, side * 0.15), [0.12, 0.052, 0.06], bone, leg).name = `patient-${side === 1 ? 'left' : 'right'}-heel`;
      const shoulder = V(-0.62, 0.94, side * 0.20);
      const elbow = V(-0.32, 0.90, side * 0.30);
      const wrist = V(-0.04, 0.89, side * 0.31);
      rod(shoulder, elbow, 0.047, bone, trunk); rod(elbow, wrist, 0.038, bone, trunk);
      oval(elbow, [0.045, 0.045, 0.045], joint, trunk);
      oval(V(0.03, 0.89, side * 0.31), [0.075, 0.033, 0.042], bone, trunk);
    }
    // Small dorsal vertebrae suggest the existing anatomical illustration style.
    for (let i = 0; i < 10; i++) {
      oval(V(-0.64 + i * 0.068, 1.043, 0), [0.025, 0.014, 0.029], joint, trunk);
    }
    const contact = mesh(new THREE.TorusGeometry(0.115, 0.009, 8, 40), material(0xfbbf24), pelvis);
    contact.rotation.x = Math.PI / 2; contact.position.set(0.04, 1.052, 0.12);
    const contacts = {};
    for (const name of ['left', 'right']) {
      contacts[name] = new THREE.Object3D(); contacts[name].name = `patient-${name}-contact`;
      contacts[name].position.set(name === 'right' ? 0.10 : -0.015, 1.035, 0.12);
      pelvis.add(contacts[name]);
    }
    rebase(pelvis, V(0.04, 0.94, 0), root);
    rebase(trunk, V(-0.08, 0.94, 0), pelvis);
    legs.forEach((leg, i) => rebase(leg, V(0.12, 0.94, i === 0 ? -0.12 : 0.12), pelvis));
    anchorPart(trunk, V(-1.01, 0.95, 0));
    legs.forEach((leg, i) => anchorPart(leg, V(1.18, 0.88, i === 0 ? -0.15 : 0.15)));
    patient = { root, pelvis, trunk, legs, contacts };
    labels.patient = label('患者 · 俯臥', V(-0.95, 1.23, -0.16), '#e9dcc3', 0.62);
    labels.contact = label('左側骨盆 · 雙手接觸', V(-0.23, 1.15, -0.40), '#fcd34d', 0.94);
    labels.push = label('斜向往床的對側', V(0.73, 1.25, -0.57), '#fcd34d', 0.85);
    pushArrow = solidArrow(forward, V(0.15, 1.1, 0.09), 0.87, 0xfbbf24, 0.16, 0.09);
    pushArrow.name = 'push-direction';
  }

  function buildActor() {
    const group = new THREE.Group(); scene.add(group);
    const red = material(0xd94d48), joint = material(0x802d32), accent = material(0xf88d77);
    const body = {};
    for (const name of ['hip', 'chest', 'head', 'nose']) {
      body[name] = oval(V(0, 0, 0), [1, 1, 1], red, group);
      body[name].name = `practitioner-${name}`;
    }
    body.nose.material = accent;
    body.spine = rod(V(0, 0, 0), V(0, 1, 0), 0.075, joint, group);
    body.spine.name = 'practitioner-spine';
    body.neck = rod(V(0, 0, 0), V(0, 1, 0), 0.05, red, group);
    body.sides = {};
    for (const name of ['left', 'right']) {
      const side = { segments: [], joints: [] };
      for (let i = 0; i < 4; i++) side.segments.push(rod(V(0, 0, 0), V(0, 1, 0), 0.05, red, group));
      for (let i = 0; i < 6; i++) side.joints.push(oval(V(0, 0, 0), [0.055, 0.055, 0.055], joint, group));
      side.hand = oval(V(0, 0, 0), [0.048, 0.024, 0.073], accent, group);
      side.foot = oval(V(0, 0, 0), [0.065, 0.055, 0.14], red, group);
      side.foot.name = `${name}-foot`;
      side.hand.name = `${name}-hand`;
      side.segments.forEach((segment, i) => { segment.name = `${name}-limb-${i}`; });
      side.print = oval(V(0, 0, 0), [0.095, 0.008, 0.18], material(0x34d399, { transparent: true, opacity: 0.26 }), scene);
      side.label = label('', V(0, 0, 0), '#dbeafe', 0.63);
      body.sides[name] = side;
    }
    actor = body;
    weightArrow = solidArrow(forward, V(0, 0.022, 1), 0.52, 0x34d399, 0.12, 0.075);
    weightLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(0, 1, 0)]),
      new THREE.LineDashedMaterial({ color: 0x34d399, dashSize: 0.045, gapSize: 0.03, transparent: true, opacity: 0.8 }));
    scene.add(weightLine);
    weightRing = mesh(new THREE.TorusGeometry(0.065, 0.008, 8, 32), new THREE.MeshBasicMaterial({ color: 0x34d399 }));
    weightRing.rotation.x = Math.PI / 2;
    labels.weight = label('重心朝患者側', V(0, 0.12, 1.7), '#6ee7b7', 0.83);
    labels.weight.name = 'weight-label';
  }

  // Two-bone IK keeps limb lengths fixed; feet stay planted and hands follow
  // their moving contact points on the patient's pelvis.
  function bendJoint(a, b, lengthA, lengthB, hint) {
    const delta = b.clone().sub(a), distance = delta.length();
    const axis = delta.normalize();
    const along = (lengthA * lengthA - lengthB * lengthB + distance * distance) / (2 * distance);
    const height = Math.sqrt(Math.max(0, lengthA * lengthA - along * along));
    const bend = hint.clone().addScaledVector(axis, -hint.dot(axis)).normalize();
    return a.clone().addScaledVector(axis, along).addScaledVector(bend, height);
  }
  // Head (face cradle) and toes stay where they rest on the table; only the
  // pelvis gives along the push (~8 cm, matching the practitioner's
  // straight-arm advance), rolling slightly toward the far side
  // with a small settling sway. Trunk and legs re-aim from the moved pelvis to
  // their fixed far ends, so nothing slides along the table.
  const PELVIS_PIVOT = V(0.04, 0.94, 0);
  const PELVIS_GIVE = 0.08;
  const anchors = [];
  function anchorPart(group, end) {
    const pivot = group.position.clone();          // local to pelvis = rest offset
    const restWorld = pivot.clone().add(PELVIS_PIVOT);
    const rest = end.clone().sub(restWorld);
    anchors.push({ group, pivot, end: end.clone(), rest, length: rest.length() });
  }
  function movePatient(amount) {
    const horse = scenario === 'horse';
    const sway = Math.sin(progress * Math.PI * 3) * Math.sin(progress * Math.PI);
    const shift = PELVIS_GIVE * amount + 0.008 * sway;
    const roll = -(0.07 * amount + 0.018 * sway);   // top moves with the push, near hip lifts
    const yaw = (horse ? 0.012 : 0.035) * amount + 0.01 * sway;
    patient.root.position.set(0, 0, 0);
    patient.pelvis.position.copy(PELVIS_PIVOT).addScaledVector(forward, shift);
    patient.pelvis.position.y += 0.004 * amount;
    patient.pelvis.rotation.set(roll, yaw, 0);
    patient.root.updateMatrixWorld(true);
    const inverse = patient.pelvis.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const a of anchors) {
      const start = patient.pelvis.localToWorld(a.pivot.clone());
      const target = a.end.clone().sub(start);
      const align = new THREE.Quaternion().setFromUnitVectors(a.rest.clone().normalize(), target.clone().normalize());
      a.group.quaternion.copy(inverse).multiply(align);
      a.group.scale.set(target.length() / a.length, 1, 1);
    }
    patient.root.updateMatrixWorld(true);
  }
  // Point on the circle (centre a, radius ra, in the plane with normal n) at
  // distance rb from b, choosing the solution nearest to target. Falls back to
  // the closest reachable point if they do not meet.
  function onCircleSphere(a, n, ra, b, rb, target) {
    const height = b.clone().sub(a).dot(n);
    const flat = b.clone().addScaledVector(n, -height);
    const rf = Math.sqrt(Math.max(0, rb * rb - height * height));
    const axis = flat.sub(a), d = axis.length(); axis.normalize();
    const along = THREE.MathUtils.clamp((ra * ra - rf * rf + d * d) / (2 * d), -ra, ra);
    const radius = Math.sqrt(Math.max(0, ra * ra - along * along));
    const side = n.clone().cross(axis).normalize();
    const middle = a.clone().addScaledVector(axis, along);
    return middle.addScaledVector(side, target.clone().sub(middle).dot(side) >= 0 ? radius : -radius);
  }
  function followPelvis(restPosition) {
    return patient.pelvis.localToWorld(restPosition.clone().sub(V(0.04, 0.94, 0)));
  }
  function pose() {
    if (!ready) return;
    const horse = scenario === 'horse';
    const correct = horse || mode === 'correct';
    forward.set(horse ? 0 : 0.50, 0, horse ? -1 : -0.8660254).normalize();
    right.copy(forward).cross(up).normalize();
    pushArrow.setDirection(forward);
    // The whole practitioner faces the push: palms sit side by side across
    // the push line, shoulders square to it, hips and feet behind it.
    const restHands = V(0.0425, 1.035, 0.12);
    const bodyTurn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), forward);
    for (const [name, sign] of [['left', -1], ['right', 1]]) {
      patient.contacts[name].position.copy(restHands).sub(PELVIS_PIVOT).addScaledVector(right, sign * 0.0575);
    }
    const amount = progress * progress * (3 - 2 * progress);
    movePatient(amount);
    pushArrow.position.copy(followPelvis(V(horse ? 0.0425 : 0.15, 1.1, 0.09)));
    // Both versions advance. Solve the hip from the planted rear ankle so the
    // rear thigh + shin remain collinear (0.44 + 0.44) throughout the lunge.
    const rearSign = correct ? -1 : 1;
    const legLength = 0.44 + 0.44;
    // Diagonal stance: slide the footprint sideways (toward the patient's
    // head) so the hips sit on the push line through the palms.
    const base = V(-0.10, 0.105, 1.04);
    base.addScaledVector(right, -V(base.x - restHands.x, 0, base.z - restHands.z).dot(right));
    // With straight arms the body can only advance as far as the patient's
    // pelvis gives under the palms, so both use the same distance.
    const travel = PELVIS_GIVE;
    const hipCenter = a => {
      const rearReach = 0.50 + travel * a;
      return horse ? V(0.0425, 0.74 - 0.025 * a, 0.99 - travel * a)
        : base.clone().setY(0.105 + Math.sqrt(legLength * legLength - rearReach * rearReach))
        .addScaledVector(right, rearSign * 0.04)
        .addScaledVector(forward, rearReach - 0.31);
    };
    const center = hipCenter(amount);
    const armLength = 0.36;
    const relaxedReach = 2 * armLength * Math.cos(THREE.MathUtils.degToRad(15 / 2));
    const shoulderHeight = 1.44;
    const shoulderToHandSide = 0.20 - (0.10 - (-0.015)) / 2;
    const shoulderDepth = Math.sqrt(relaxedReach * relaxedReach
      - (shoulderHeight - 1.035) ** 2 - shoulderToHandSide ** 2);
    const restChest = V(0, shoulderHeight - 0.06 - restHands.y, shoulderDepth).applyQuaternion(bodyTurn).add(restHands);
    // Straight arms: the shoulder midpoint stays at its rest distance from the
    // palms (arms pivot about the contact, elbows keep their 15° soft bend) and
    // on the plane where both arms are equally long; the chest stays at its
    // rest distance from the hips (no torso stretch). Of those solutions, take
    // the one nearest to the whole upper body travelling with the palms.
    const turn = patient.pelvis.getWorldQuaternion(new THREE.Quaternion());
    const lateral = right.clone().applyQuaternion(turn);
    const shoulderUp = V(0, 0.06, 0).applyQuaternion(turn);
    const restMid = restChest.clone().add(V(0, 0.06, 0));
    const hands = patient.contacts.left.getWorldPosition(V(0, 0, 0))
      .add(patient.contacts.right.getWorldPosition(V(0, 0, 0))).multiplyScalar(0.5);
    const mid = onCircleSphere(hands, lateral, restMid.distanceTo(restHands),
      center.clone().add(shoulderUp), restChest.distanceTo(hipCenter(0)),
      restMid.clone().add(hands).sub(restHands));
    const chest = mid.clone().sub(shoulderUp);
    const lift = chest.clone().sub(restChest);
    const fromChest = p => p.clone().add(lift);
    const facing = Math.atan2(forward.x, forward.z);
    actor.hip.position.copy(center); actor.hip.scale.set(0.18, 0.115, 0.12); actor.hip.rotation.y = facing;
    actor.chest.position.copy(chest); actor.chest.scale.set(0.225, 0.24, 0.115);
    actor.chest.quaternion.setFromUnitVectors(up, chest.clone().sub(center).normalize());
    actor.chest.rotateY(facing);
    positionRod(actor.spine, center, chest, 0.073);
    const restHead = restChest.clone().add(V(horse ? 0 : 0.015, 0.275, -0.075).applyQuaternion(bodyTurn));
    const head = fromChest(restHead);
    actor.head.position.copy(head); actor.head.scale.set(0.105, 0.14, 0.11);
    actor.head.quaternion.copy(bodyTurn);
    actor.nose.position.copy(fromChest(restHead.clone().add(V(0, -0.026, -0.105).applyQuaternion(bodyTurn))));
    actor.nose.scale.set(0.028, 0.032, 0.035);
    positionRod(actor.neck, fromChest(restChest.clone().add(V(0, 0.13, 0))), head, 0.047);
    const color = correct ? 0x34d399 : 0xfb7185;
    for (const [name, side] of Object.entries(actor.sides)) {
      const sign = name === 'right' ? 1 : -1;
      const isFront = !horse && (correct ? name === 'right' : name === 'left');
      const ankle = horse ? V(0.0425 + sign * 0.40, 0.105, 0.99)
        : base.clone().addScaledVector(right, sign * 0.17).addScaledVector(forward, isFront ? 0.31 : -0.31);
      const hip = center.clone().addScaledVector(right, sign * 0.13);
      const kneeHint = horse ? forward.clone().addScaledVector(right, sign * 0.65) : forward;
      const knee = bendJoint(hip, ankle, 0.44, 0.44, kneeHint);
      const shoulder = mid.clone().addScaledVector(lateral, sign * 0.20);
      const hand = patient.contacts[name].getWorldPosition(V(0, 0, 0));
      const elbowHint = right.clone().multiplyScalar(sign * 0.25).sub(up).applyQuaternion(patient.pelvis.quaternion);
      const elbow = bendJoint(shoulder, hand, armLength, armLength, elbowHint);
      const points = [hip, knee, ankle, shoulder, elbow, hand];
      points.forEach((p, i) => side.joints[i].position.copy(p));
      positionRod(side.segments[0], hip, knee, 0.082);
      positionRod(side.segments[1], knee, ankle, 0.058);
      positionRod(side.segments[2], shoulder, elbow, 0.055);
      positionRod(side.segments[3], elbow, hand, 0.044);
      side.hand.position.copy(hand);
      side.hand.quaternion.copy(patient.pelvis.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(up, facing));
      const footFacing = facing - (horse ? sign * 0.17 : 0);
      const toeDirection = V(Math.sin(footFacing), 0, Math.cos(footFacing));
      side.foot.position.copy(ankle).addScaledVector(toeDirection, 0.065); side.foot.position.y = 0.058;
      side.foot.rotation.y = footFacing;
      side.print.position.copy(side.foot.position); side.print.position.y = 0.012;
      side.print.rotation.y = footFacing; side.print.material.color.setHex(horse || isFront ? color : 0x94a3b8);
      side.label.position.copy(ankle).addScaledVector(right, sign * 0.20).add(V(0, 0.04, 0.20));
      side.label.userData.front = isFront;
    }
    const ground = center.clone(); ground.y = 0.025;
    const linePoints = weightLine.geometry.attributes.position;
    linePoints.setXYZ(0, center.x, center.y, center.z);
    linePoints.setXYZ(1, ground.x, ground.y, ground.z);
    linePoints.needsUpdate = true; weightLine.computeLineDistances();
    weightLine.geometry.computeBoundingSphere();
    weightLine.material.color.setHex(color);
    weightRing.position.copy(ground); weightRing.material.color.setHex(color);
    weightArrow.position.copy(ground); weightArrow.setDirection(forward);
    weightArrow.setColor(color);
    weightArrow.userData.shaft.material.color.setHex(color);
    labels.weight.position.copy(ground).add(V(horse ? 0 : 0.95, 0.12, horse ? 0.45 : 0.08));
    $('stance-progress').value = Math.round(progress * 100);
    $('stance-phase').textContent = progress < 0.05 ? '站定' : progress >= 1 ? '推出・定格' : '前移・髖部連動';
  }
  function updateText() {
    const horse = scenario === 'horse';
    const correct = horse || mode === 'correct';
    $('stance-case-diagonal').setAttribute('aria-pressed', String(!horse));
    $('stance-case-horse').setAttribute('aria-pressed', String(horse));
    $('stance-modes').hidden = horse;
    $('stance-observation').textContent = horse ? '觀察重點 / 雙腳並列與正面推進' : '觀察重點 / 前腳與重心';
    $('stance-direction').textContent = horse ? '垂直床長邊，直向對側 ↑' : '斜向往床的對側 ↗';
    $('stance-keys').innerHTML = horse ? '<kbd>P</kbd> 播放／暫停' : '<kbd>N</kbd> 正確 <kbd>M</kbd> 錯誤 <kbd>P</kbd> 播放／暫停';
    $('stance-correct').setAttribute('aria-pressed', String(correct));
    $('stance-incorrect').setAttribute('aria-pressed', String(!correct));
    $('stance-explanation').dataset.mode = horse ? 'horse' : mode;
    $('stance-view-title').textContent = horse ? '正面馬步，垂直推向對側' : correct ? '右腳在前，重心朝患者側' : '左腳在前，重心朝患者外側';
    $('stance-mode-label').textContent = horse ? '案例二 · 正面馬步' : correct ? '正確 · 右前弓步' : '錯誤 · 左腳在前';
    $('stance-summary').textContent = horse ? '雙腳並列，雙膝屈曲' : correct ? '三七步，右腳在前' : '三七步，左腳在前';
    $('stance-description').textContent = horse
      ? '依老師指定，以正面馬步對應垂直推進：雙腳左右展開、沒有前後腳，雙膝彎曲，身體朝患者正前方推進。'
      : correct
      ? '後腳伸直、前腳加深屈膝，身體重心朝患者側前移，與斜向推進方向一致。'
      : '後腳伸直、前腳加深屈膝，動作同樣向前；依老師指定，以左腳在前與「重心朝患者外側」標示作為對照。';
    $('stance-weight-swatch').style.setProperty('--swatch', correct ? '#34d399' : '#fb7185');
    if (ready) {
      for (const [name, side] of Object.entries(actor.sides)) {
        const front = correct ? name === 'right' : name === 'left';
        side.label.userData.paint(`${name === 'right' ? '右腳' : '左腳'} · ${horse ? '並列' : front ? '前' : '後'}`, horse || front ? (correct ? '#6ee7b7' : '#fda4af') : '#cbd5e1');
      }
      labels.weight.userData.paint(correct ? '重心朝患者側' : '重心朝患者外側', correct ? '#6ee7b7' : '#fda4af');
      labels.push.userData.paint(horse ? '垂直推向床的對側' : '斜向往床的對側');
      labels.push.position.set(horse ? 0.35 : 0.73, 1.25, horse ? -0.82 : -0.57);
      labels.contact.position.set(horse ? -0.65 : -0.23, horse ? 1.40 : 1.15, -0.40);
    }
  }
  function updatePlayButton() {
    $('stance-play').innerHTML = `${playing ? 'Ⅱ 暫停' : progress >= 1 ? '↻ 重播推進' : '▶ 播放推進'} <kbd>P</kbd>`;
  }
  function resize() {
    if (!ready) return;
    const stage = $('stance-stage'), width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  function view(name = 'default') {
    if (!ready) return;
    const positions = { default: [2.0, 2.4, 3.8], top: [0, 4.6, 0.65], side: [3.8, 1.9, 3.0] };
    camera.position.set(...(positions[name] || positions.default));
    controls.target.set(0, 0.65, 0.4);
    controls.update();
    // Keep the full table and both feet inside narrow projector viewports.
    if (camera.aspect < 1.3) camera.position.sub(controls.target).multiplyScalar(1.3 / camera.aspect).add(controls.target);
    controls.update();
  }
  function tick(time) {
    if (!active) { frame = 0; return; }
    const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
    lastTime = time;
    if (playing) {
      progress = Math.min(1, progress + dt / 2.8); pose();
      if (progress >= 1) { playing = false; updatePlayButton(); }
    }
    controls.update(); renderer.render(scene, camera);
    frame = requestAnimationFrame(tick);
  }
  function init() {
    if (ready) return true;
    try {
      up = V(0, 1, 0); forward = V(0.50, 0, -0.8660254).normalize(); right = forward.clone().cross(up).normalize();
      sphereGeometry = new THREE.SphereGeometry(1, 24, 16);
      segmentGeometry = new THREE.CylinderGeometry(0.86, 1, 1, 18);
      scene = new THREE.Scene(); scene.background = new THREE.Color(0x0c1420);
      camera = new THREE.PerspectiveCamera(39, 1, 0.05, 100);
      renderer = new THREE.WebGLRenderer({ canvas: $('stance-canvas'), antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      scene.add(new THREE.HemisphereLight(0xddeeff, 0x35404b, 0.85));
      const key = new THREE.DirectionalLight(0xffeee0, 2.1); key.position.set(-3, 6, 4);
      key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
      Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 15 });
      key.shadow.bias = -0.0004; key.shadow.normalBias = 0.015; scene.add(key);
      const rim = new THREE.DirectionalLight(0x9bd5ff, 1.1); rim.position.set(2, 4, -3); scene.add(rim);
      buildRoom(); buildPatient(); buildActor();
      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true; controls.enablePan = false;
      controls.minDistance = 2.5; controls.maxDistance = 12; controls.maxPolarAngle = Math.PI / 2 - 0.035;
      ready = true; resize(); view(); updateText(); pose();
      new ResizeObserver(resize).observe($('stance-stage'));
      return true;
    } catch (error) {
      console.error('Stance demo initialization failed:', error);
      $('stance-error').hidden = false;
      return false;
    }
  }
  function deactivate() {
    active = false; playing = false; lastTime = 0;
    cancelAnimationFrame(frame); frame = 0; updatePlayButton();
  }
  window.StanceDemo = {
    activate() { if (!init()) return; active = true; resize(); if (!frame) frame = requestAnimationFrame(tick); },
    deactivate,
    view,
    setCase(next) { if (!['diagonal', 'horse'].includes(next)) return; scenario = next; playing = false; progress = 0; updateText(); pose(); updatePlayButton(); },
    setMode(next) { if (scenario === 'horse' || !['correct', 'incorrect'].includes(next)) return; mode = next; playing = false; updateText(); pose(); updatePlayButton(); },
    play() { if (!ready) return; if (progress >= 1) progress = 0; playing = !playing; updatePlayButton(); pose(); },
    reset() { playing = false; progress = 0; pose(); updatePlayButton(); },
    seek(value) { playing = false; progress = Math.max(0, Math.min(1, value)); pose(); updatePlayButton(); }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { playing = false; updatePlayButton(); } });
})();
