/*
 * このファイルは何のためのものか：
 *   ARを作るアプリ（HelloAR）の「空中に浮かべる」ARを動かすプログラム（2026-12-04 エンジニア担当が作成）。
 *   後ろのカメラの映像の上に、画像・動画を空中に浮かべる。目印も床の検出も使わない。
 *   スマホの向き（傾きのセンサー）に合わせて見る方向が変わるので、スマホを動かすと、まわりに置いた画像・動画が見える。
 *   - iPhone は、向きのセンサーを使うのに「許可」が必要なので、はじめに「タップしてはじめる」を押してもらう
 *   - 動画は音を消して始める（スマホの決まり）。「音を出す」を押すと音が出る
 *   - 動くのは、いま正面に見えている動画1本だけ（スマホが重くならないように）
 *   - 「正面に戻す」で、1枚目がいま向いている方向に来る
 *   使い方：index.html の window.GALLERY_CONFIG に、出すものを書く（アプリが書く）。
 */
(function () {
  'use strict';
  var C = window.GALLERY_CONFIG;
  if (!C || window.AR_ENDED) return;
  if (!window.AFRAME) {
    document.body.insertAdjacentHTML('beforeend', '<p style="padding:24px;color:#fff">プログラムを読みこめませんでした。ページを開き直してください。</p>');
    return;
  }
  var THREE = window.AFRAME.THREE;
  var SCREEN = C.layout === 'screen';
  var items = (C.items || []).slice(0, SCREEN ? 1 : 12);
  var EYE = 1.6;                       // 目の高さ（m）
  var RADIUS = SCREEN ? 3.2 : 3.0;     // 見る人からの距離（m）
  var MAX_W = SCREEN ? 3.0 : 1.3;      // 1枚の大きさの上限（m）
  var MAX_H = SCREEN ? 2.0 : 1.3;
  var FOV = 70;                        // カメラの縦の見える角度（度）
  // ショールームは、画面に絵が2枚くらい並んで見える大きさにする（DAKE 2026-12-05「スマホの画面に2つぐらい並べて見えたい」）。
  // スマホを縦に持つと横に見える幅がせまいので、開いたときの画面の形から、正面に見える横幅を計算して1枚の大きさを決める。
  // 見える横幅の約85%に「絵・すき間・絵」が入る大きさ（となりの絵の端も少し見えて、続きがあると分かる）
  if (!SCREEN) {
    var aspect0 = (window.innerWidth || 390) / (window.innerHeight || 844);
    var halfH = Math.atan(Math.tan(FOV / 2 * Math.PI / 180) * aspect0);
    var viewW = 2 * RADIUS * Math.tan(halfH);
    var fitW = (viewW * 0.85 - 0.2) / 2;
    MAX_W = Math.max(0.5, Math.min(MAX_W, fitW));
    MAX_H = Math.max(MAX_W, Math.min(MAX_H, MAX_W * 1.4));
  }
  var FOCUS = SCREEN ? 1.2 : 0.42;     // 正面とみなす角度（ラジアン）

  function make(tag, props, parent) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'className' || k === 'id' || k === 'hidden' || k === 'type' || k === 'href' || k === 'target' || k === 'rel') e[k] = props[k];
      else e.setAttribute(k, props[k]);
    });
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ---------- カメラの映像（いちばん奥） ---------- */
  var backdrop = make('div', { id: 'gal-backdrop' }, document.body);
  var cam = make('video', { id: 'gal-camera', hidden: true, playsinline: '', 'webkit-playsinline': '', muted: '', autoplay: '' }, document.body);
  cam.muted = true;

  /* ---------- 画像・動画の元（画面には出さず、3D の板に貼る） ---------- */
  var media = items.map(function (it, i) {
    if (it.type === 'video') {
      var v = make('video', { id: 'gal-media-' + i, className: 'gal-media', playsinline: '', 'webkit-playsinline': '', muted: '', loop: '', preload: 'auto', crossorigin: 'anonymous' }, document.body);
      v.muted = true;
      v.src = it.src;
      return v;
    }
    return null; // 画像は、3D の板に場所（URL）で直接読みこむ
  });

  /* ---------- 下に出す説明の文を、絵にする（日本語を3Dの中に出すため） ---------- */
  function captionCanvas(text, i) {
    var W = 1024, FS = 46, LH = 64, PAD = 26;
    var c = make('canvas', { id: 'gal-cap-' + i, className: 'gal-media' }, document.body);
    var g = c.getContext('2d');
    var font = '600 ' + FS + 'px -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif';
    g.font = font;
    var lines = [], line = '';
    Array.from(String(text)).forEach(function (ch) {
      if (ch === '\n') { lines.push(line); line = ''; return; }
      if (g.measureText(line + ch).width > W - PAD * 2) { lines.push(line); line = ch; } else line += ch;
    });
    if (line) lines.push(line);
    if (lines.length > 2) { lines = lines.slice(0, 2); lines[1] = lines[1].slice(0, -1) + '…'; }
    c.width = W;
    c.height = PAD * 2 + lines.length * LH;
    g = c.getContext('2d');
    g.font = font;
    g.fillStyle = 'rgba(0,0,0,0.62)';
    var r = 28;
    g.beginPath();
    g.moveTo(r, 0); g.lineTo(W - r, 0); g.quadraticCurveTo(W, 0, W, r); g.lineTo(W, c.height - r);
    g.quadraticCurveTo(W, c.height, W - r, c.height); g.lineTo(r, c.height); g.quadraticCurveTo(0, c.height, 0, c.height - r);
    g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0); g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach(function (l, k) { g.fillText(l, W / 2, PAD + LH * k + LH / 2); });
    return c;
  }

  /* ---------- 3D の画面 ---------- */
  var scene = make('a-scene', {
    'xr-mode-ui': 'enabled: false',
    'device-orientation-permission-ui': 'enabled: false',
    'loading-screen': 'enabled: false',
    renderer: 'alpha: true; antialias: true; colorManagement: true'
  });
  var camEl = make('a-entity', {
    camera: 'fov: ' + FOV + '; near: 0.05; far: 100',
    position: '0 ' + EYE + ' 0',
    'look-controls': 'magicWindowTrackingEnabled: true; touchEnabled: false; mouseEnabled: true'
  }, scene);

  // 指でなぞって見回す（A-Frame のままだと、画面の端から端までで半周〔180度〕回って速すぎるので、自分で受け持つ）
  // TOUCH_TURN：画面の端から端までなぞったときに回る角度（度）（DAKE 2026-12-05「ものすごく速いスピードで動く」）
  var TOUCH_TURN = 60;
  var touchX = null;
  scene.addEventListener('touchstart', function (e) {
    if (e.touches.length === 1) touchX = e.touches[0].pageX;
  }, { passive: true });
  scene.addEventListener('touchmove', function (e) {
    if (touchX === null || e.touches.length !== 1) return;
    var lc = camEl.components['look-controls'];
    if (!lc || !lc.yawObject) return;
    var x = e.touches[0].pageX;
    var width = (scene.canvas && scene.canvas.clientWidth) || window.innerWidth;
    lc.yawObject.rotation.y += (x - touchX) / width * TOUCH_TURN * Math.PI / 180;
    touchX = x;
  }, { passive: true });
  scene.addEventListener('touchend', function () { touchX = null; }, { passive: true });
  var group = make('a-entity', { id: 'gal-items' }, scene);

  // 並べる角度（度）：上から見て、1枚目が正面。2枚目から右へ。
  // 絵と絵のすき間が GAP（m）になるように、となり同士の絵の幅から角度を決める（DAKE 2026-12-05「間が広すぎる」）。
  // 一周に入りきらないときは、一周に同じ間で並べる
  var GAP = 0.2;   // 上の 1枚の大きさの計算にも 0.2 を使っている
  function sizeOf(it) {
    var aspect = it.height / it.width;
    var w = MAX_W, h = w * aspect;
    if (h > MAX_H) { h = MAX_H; w = h / aspect; }
    return [w, h];
  }
  var sizes = items.map(sizeOf);
  var angles = [0];
  for (var k = 1; k < items.length; k++) {
    var arc = sizes[k - 1][0] / 2 + sizes[k][0] / 2 + GAP;
    angles.push(angles[k - 1] - arc / RADIUS * 180 / Math.PI);
  }
  if (items.length > 1) {
    var lastArc = sizes[items.length - 1][0] / 2 + sizes[0][0] / 2 + GAP;
    var full = -angles[items.length - 1] + lastArc / RADIUS * 180 / Math.PI;
    if (full > 360) angles = items.map(function (_, j) { return -j * 360 / items.length; });
  }
  function angleOf(i) {
    if (SCREEN || items.length === 1) return 0;
    return angles[i];
  }

  var panels = items.map(function (it, i) {
    var w = sizes[i][0], h = sizes[i][1];
    var deg = angleOf(i);
    var rad = deg * Math.PI / 180;
    var holder = make('a-entity', {
      position: (-Math.sin(rad) * RADIUS).toFixed(3) + ' ' + EYE + ' ' + (-Math.cos(rad) * RADIUS).toFixed(3),
      rotation: '0 ' + deg + ' 0'
    }, group);
    if (!it.transparent) {
      // うしろの薄い影（明るい場所でも見やすいように）
      make('a-entity', {
        geometry: 'primitive: plane; width: ' + (w + 0.06).toFixed(3) + '; height: ' + (h + 0.06).toFixed(3),
        material: 'shader: flat; color: #000; opacity: 0.35; transparent: true; side: double',
        position: '0 0 -0.01'
      }, holder);
    }
    var plane = make('a-entity', {
      geometry: 'primitive: plane; width: ' + w.toFixed(3) + '; height: ' + h.toFixed(3)
    }, holder);
    var mat = { shader: 'flat', side: 'double', src: it.type === 'video' ? '#gal-media-' + i : it.src };
    if (it.transparent) { mat.transparent = true; mat.alphaTest = 0.01; }
    plane.setAttribute('material', mat);
    if (it.caption) {
      var c = captionCanvas(it.caption, i);
      var cw = Math.max(w, Math.min(1.0, MAX_W)), ch = cw * c.height / c.width;
      make('a-entity', {
        geometry: 'primitive: plane; width: ' + cw.toFixed(3) + '; height: ' + ch.toFixed(3),
        material: 'shader: flat; transparent: true; side: double; src: #gal-cap-' + i,
        position: '0 ' + (-(h / 2 + 0.08 + ch / 2)).toFixed(3) + ' 0.01'
      }, holder);
    }
    return { holder: holder, plane: plane, item: it, media: media[i] };
  });
  document.body.appendChild(scene);

  /* ---------- はじめの画面・見ている間のボタン ---------- */
  var start = make('div', { id: 'gal-start' }, document.body);
  var box = make('div', { className: 'box' }, start);
  make('h1', { text: C.title || '' }, box);
  var intro = make('p', {}, box);
  intro.style.whiteSpace = 'pre-line';
  intro.textContent = C.intro || '';
  var startBtn = make('button', { className: 'gal-button', type: 'button', text: 'タップしてはじめる' }, box);
  make('p', { className: 'note', text: 'カメラと、スマホの向き（傾き）を使います。「許可」を押してください。' }, box);

  var hud = make('div', { id: 'gal-hud', hidden: true }, document.body);
  var recenterBtn = make('button', { id: 'gal-recenter', type: 'button', text: '正面に戻す' }, hud);
  var hint = make('p', { id: 'gal-hint', hidden: true }, hud);
  hint.style.whiteSpace = 'pre-line';
  var bar = make('div', { id: 'gal-bar' }, hud);
  var caption = make('p', { id: 'gal-caption' }, bar);
  var soundBtn = make('button', { id: 'gal-sound', type: 'button', hidden: true, text: '🔇 音を出す' }, bar);
  var linkBtn = make('a', { id: 'gal-link', className: 'gal-button', hidden: true, target: '_blank', rel: 'noopener' }, bar);

  var hintTimer = null;
  function showHint(text, keep) {
    var now = hint.hidden || hint.classList.contains('is-fading') ? '' : hint.textContent;
    hint.textContent = now && now.indexOf(text) < 0 ? now + '\n' + text : text;
    hint.hidden = false;
    hint.classList.remove('is-fading');
    clearTimeout(hintTimer);
    if (!keep) hintTimer = setTimeout(function () { hint.classList.add('is-fading'); }, 7000);
  }

  /* ---------- 正面に戻す（1枚目が、いま向いている方向に来る） ---------- */
  var dir = new THREE.Vector3(), pos = new THREE.Vector3(), tmp = new THREE.Vector3();
  function recenter() {
    var c3 = camEl.getObject3D('camera');
    if (!c3) return;
    c3.getWorldDirection(dir);
    group.object3D.rotation.y = Math.atan2(-dir.x, -dir.z);
  }
  recenterBtn.addEventListener('click', recenter);

  /* ---------- 正面に見えているものを決める（説明の文・リンク・動画の再生） ---------- */
  var focused = -2, soundOn = false, started = false;
  function updateSoundButton(p) {
    var isVideo = p && p.item.type === 'video';
    soundBtn.hidden = !isVideo;
    soundBtn.textContent = soundOn ? '🔊 音を消す' : '🔇 音を出す';
  }
  function playVideo(v) {
    v.muted = !soundOn;
    var pr = v.play();
    if (pr && pr.catch) {
      pr.catch(function () {
        // 音ありで再生できなかったときは、音を消して再生する
        if (!v.muted) { soundOn = false; v.muted = true; updateSoundButton(panels[focused]); v.play().catch(function () {}); }
      });
    }
  }
  function setFocus(i) {
    focused = i;
    var p = panels[i];
    caption.textContent = p ? (p.item.caption || '') : '';
    if (p && p.item.link) {
      linkBtn.href = p.item.link;
      linkBtn.textContent = p.item.label || 'くわしく見る';
      linkBtn.hidden = false;
    } else {
      linkBtn.hidden = true;
      linkBtn.removeAttribute('href');
    }
    panels.forEach(function (q, k) {
      if (q.item.type !== 'video') return;
      if (k === i && started) playVideo(q.media);
      else { q.media.pause(); }
    });
    updateSoundButton(p);
  }
  function updateFocus() {
    var c3 = camEl.getObject3D('camera');
    if (!c3) return;
    c3.getWorldDirection(dir);
    c3.getWorldPosition(pos);
    var best = -1, bestAng = FOCUS;
    panels.forEach(function (p, i) {
      p.holder.object3D.getWorldPosition(tmp);
      tmp.sub(pos).normalize();
      var ang = Math.acos(Math.max(-1, Math.min(1, tmp.dot(dir))));
      if (ang < bestAng) { bestAng = ang; best = i; }
    });
    if (best !== focused) setFocus(best);
  }
  setInterval(function () { if (started && !document.hidden) updateFocus(); }, 150);

  soundBtn.addEventListener('click', function () {
    soundOn = !soundOn;
    var p = panels[focused];
    if (p && p.item.type === 'video') playVideo(p.media);
    updateSoundButton(p);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) media.forEach(function (m) { if (m) m.pause(); });
    else if (started) { focused = -2; updateFocus(); }
  });

  /* ---------- カメラ ---------- */
  function noCamera() {
    showHint('カメラが使えないので、カメラの映像なしで表示しています。', true);
  }
  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { noCamera(); return; }
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    }).then(function (stream) {
      cam.srcObject = stream;
      cam.hidden = false;
      backdrop.hidden = true;
      var pr = cam.play();
      if (pr && pr.catch) pr.catch(function () {});
    }).catch(noCamera);
  }

  /* ---------- はじめる（iPhone の向きのセンサーの許可は、このタップの中で聞く決まり） ---------- */
  var gotOrientation = false;
  window.addEventListener('deviceorientation', function onFirst(e) {
    if (e.alpha === null && e.beta === null) return;
    window.removeEventListener('deviceorientation', onFirst);
    gotOrientation = true;
    if (started) setTimeout(recenter, 300);
  });

  startBtn.addEventListener('click', function () {
    var orient = Promise.resolve('granted');
    if (window.DeviceOrientationEvent && typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      try { orient = window.DeviceOrientationEvent.requestPermission(); } catch (e) { orient = Promise.resolve('denied'); }
    }
    // 動画は、このタップの中で一度再生しておく（あとで音を出せるようにするため）
    media.forEach(function (m) {
      if (!m) return;
      var pr = m.play();
      if (pr && pr.catch) pr.catch(function () {});
    });
    startCamera();
    start.hidden = true;
    hud.hidden = false;
    started = true;
    orient.then(function (state) {
      if (state === 'granted') scene.emit('deviceorientationpermissiongranted');
      else showHint('スマホの向きのセンサーが使えません。画面を指でなぞると見回せます。', true);
    }, function () {
      showHint('スマホの向きのセンサーが使えません。画面を指でなぞると見回せます。', true);
    });
    if (!SCREEN && items.length > 1) showHint('スマホを動かして、まわりを見てください（全部で ' + items.length + ' 枚）');
    setTimeout(function () {
      recenter();
      focused = -2;
      updateFocus();
    }, 700);
    setTimeout(function () {
      if (!gotOrientation) showHint('画面を指（パソコンはマウス）でなぞると、見回せます。');
    }, 2000);
  });
})();
