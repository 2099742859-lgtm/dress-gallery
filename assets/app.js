/* Dress — 随机衣橱
   数据来自 window.DRESS_DATA（由仓库扫描生成），图片始终从 GitHub CDN 读取。 */
(function () {
  'use strict';

  const BATCH_SIZE = 10;
  const AUTO_MS = 16000;
  // 图片节点候选：对国内直连友好的 GitHub 反代排在前面，jsDelivr 系列兜底。
  // 页面启动时会实测哪一个真能连通，再把整屏图片切到可用节点上。
  const SOURCES = [
    { id: 'ghfast',  label: 'ghfast',   base: 'https://ghfast.top/https://raw.githubusercontent.com/Cute-Dress/Dress/master/' },
    { id: 'ghproxy', label: 'gh-proxy', base: 'https://gh-proxy.com/https://raw.githubusercontent.com/Cute-Dress/Dress/master/' },
    { id: 'jsdelivr', label: 'jsDelivr', base: 'https://cdn.jsdelivr.net/gh/Cute-Dress/Dress@master/' },
    { id: 'fastly',  label: 'Fastly',   base: 'https://fastly.jsdelivr.net/gh/Cute-Dress/Dress@master/' },
    { id: 'gcore',   label: 'Gcore',    base: 'https://gcore.jsdelivr.net/gh/Cute-Dress/Dress@master/' }
  ];
  let activeSource = 0;
  const GITHUB_BLOB = 'https://github.com/Cute-Dress/Dress/blob/master/';

  // 作者目录名多数就是贡献者的 GitHub ID；少量用了下划线、括号等 GitHub 不允许的字符，
  // 这类没法直连个人主页，退回到 GitHub 的用户搜索页。
  const GH_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
  function profileUrl(name) {
    return GH_NAME.test(name)
      ? 'https://github.com/' + encodeURIComponent(name)
      : 'https://github.com/search?q=' + encodeURIComponent(name) + '&type=users';
  }
  function isRealProfile(name) {
    return GH_NAME.test(name);
  }

  const source = window.DRESS_DATA;
  const grid = document.getElementById('grid');
  const bar = document.getElementById('bar');

  if (!source || !Array.isArray(source.images) || !source.images.length) {
    document.getElementById('empty').hidden = false;
    return;
  }

  /* ---------- data ---------- */

  function authorOf(path) {
    const parts = path.split('/');
    if (parts.length >= 3) return parts[1];
    if (parts.length === 2) return parts[1].replace(/\.[^.]+$/, '');
    return 'archive';
  }

  const IMAGES = source.images.map(function (row) {
    return { p: row[0], w: row[1], h: row[2], s: row[3], c: row[4] || '', a: authorOf(row[0]) };
  });

  const TOTAL = IMAGES.length;
  const AUTHOR_MAP = new Map();
  IMAGES.forEach(function (img, i) {
    if (!AUTHOR_MAP.has(img.a)) AUTHOR_MAP.set(img.a, []);
    AUTHOR_MAP.get(img.a).push(i);
  });

  const AUTHORS = Array.from(AUTHOR_MAP.keys());
  const AUTHOR_COUNT = AUTHORS.length;
  const SECTIONS = source.meta && source.meta.letters ? Object.keys(source.meta.letters).length : 27;

  /* ---------- url helpers ---------- */

  function encodePath(p) {
    return p.split('/').map(encodeURIComponent).join('/');
  }

  function sourceUrl(index, p) {
    return SOURCES[index].base + encodePath(p);
  }

  function rawUrl(p) {
    return sourceUrl(activeSource, p);
  }

  function thumbUrl(p) {
    return rawUrl(p);
  }

  // 从当前节点起轮询全部节点，最后回落到本地副本
  function fallbacks(p) {
    const enc = encodePath(p);
    const list = [];
    for (let k = 0; k < SOURCES.length; k++) {
      list.push(SOURCES[(activeSource + k) % SOURCES.length].base + enc);
    }
    list.push('../Dress/' + enc);
    return list;
  }

  // 用最小的一张图试探各节点：当前节点能通就沿用它，否则取顺位最靠前的可用节点
  function pickSource() {
    return new Promise(function (resolve) {
      if (!window.Image) { resolve(0); return; }

      const ok = new Array(SOURCES.length).fill(false);
      let pending = SOURCES.length;
      let settled = false;

      function finish() {
        if (settled) return;
        settled = true;
        for (let i = 0; i < ok.length; i++) {
          if (ok[i]) { resolve(i); return; }
        }
        resolve(activeSource);
      }

      const timer = setTimeout(finish, 4000);

      SOURCES.forEach(function (src, index) {
        const probe = new Image();
        probe.onload = function () {
          ok[index] = true;
          // 当前节点可用就不必再等其它节点
          if (index === activeSource) {
            clearTimeout(timer);
            resolve(activeSource);
            settled = true;
          }
          if (--pending === 0) finish();
        };
        probe.onerror = function () {
          if (--pending === 0) finish();
        };
        probe.src = src.base + encodePath(PROBE_PATH);
      });
    });
  }

  // 探测结果与当前节点不同时，把已经上屏的图片换到新节点（只换地址，不重排）
  function switchSource(index) {
    if (index === activeSource) return;
    activeSource = index;
    const cards = grid.querySelectorAll('.card');
    Array.prototype.forEach.call(cards, function (card) {
      const row = IMAGES[Number(card.dataset.img)];
      const im = card.querySelector('img');
      if (!row || !im) return;
      if (card.classList.contains('is-loaded') || card.classList.contains('is-failed')) return;
      im.src = rawUrl(row.p);
    });
    if (lbOpen && batch[lbIndex]) {
      updateLightbox();
    }
  }

  function formatSize(bytes) {
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  // 探测节点用的小图（清单里体积最小的一张）
  const PROBE_PATH = (function () {
    let best = null;
    for (let i = 0; i < IMAGES.length; i++) {
      const row = IMAGES[i];
      if (!best || row.s < best.s) best = row;
    }
    return best ? best.p : '';
  })();

  function pad(n, len) {
    return String(n).padStart(len, '0');
  }

  /* ---------- state ---------- */

  let batch = [];
  let batchNo = 0;
  let filteredAuthor = null;
  let autoTimer = null;
  let autoOn = false;
  let lbIndex = 0;
  let lbOpen = false;
  let resumeAuto = false;
  const recent = new Set();
  const seen = new Set();

  /* ---------- sampling ---------- */

  function weightedAuthors(k) {
    const scored = [];
    for (let i = 0; i < AUTHORS.length; i++) {
      const weight = Math.sqrt(AUTHOR_MAP.get(AUTHORS[i]).length);
      // Efraimidis–Spirakis: key = u^(1/w)，取最大的 k 个
      const key = Math.pow(Math.random(), 1 / weight);
      scored.push([AUTHORS[i], key]);
    }
    scored.sort(function (a, b) { return b[1] - a[1]; });
    return scored.slice(0, k).map(function (x) { return x[0]; });
  }

  function pickIndexForAuthor(author, used) {
    const list = AUTHOR_MAP.get(author) || [];
    if (!list.length) return -1;
    let pool = list;
    if (list.length > 1) {
      const fresh = list.filter(function (i) {
        return !recent.has(IMAGES[i].p) && !used.has(i);
      });
      if (fresh.length) pool = fresh;
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function makeBatch() {
    const picked = [];
    const used = new Set();

    if (filteredAuthor) {
      const list = (AUTHOR_MAP.get(filteredAuthor) || []).slice();
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
      }
      const fresh = list.filter(function (i) { return !recent.has(IMAGES[i].p); });
      const order = fresh.concat(list.filter(function (i) { return fresh.indexOf(i) === -1; }));
      order.slice(0, BATCH_SIZE).forEach(function (i) {
        picked.push(IMAGES[i]);
        used.add(i);
      });
    } else {
      weightedAuthors(BATCH_SIZE).forEach(function (author) {
        const idx = pickIndexForAuthor(author, used);
        if (idx >= 0 && !used.has(idx)) {
          picked.push(IMAGES[idx]);
          used.add(idx);
        }
      });
      // 作者数不足时，从全库补齐
      let guard = 0;
      while (picked.length < BATCH_SIZE && guard < 400) {
        guard++;
        const idx = Math.floor(Math.random() * TOTAL);
        if (!used.has(idx)) {
          picked.push(IMAGES[idx]);
          used.add(idx);
        }
      }
    }

    picked.forEach(function (img) {
      recent.add(img.p);
      seen.add(img.p);
    });
    while (recent.size > 90) {
      recent.delete(recent.values().next().value);
    }
    return picked;
  }

  /* ---------- layout ---------- */

  function columnCount() {
    const width = grid.clientWidth || window.innerWidth;
    if (width >= 1520) return 4;
    if (width >= 1000) return 3;
    return 2;
  }

  let currentCols = 0;

  function makeColumns(count) {
    currentCols = count;
    grid.innerHTML = '';
    const cols = [];
    for (let i = 0; i < count; i++) {
      const col = document.createElement('div');
      col.className = 'masonry__col';
      grid.appendChild(col);
      cols.push({ el: col, h: 0 });
    }
    return cols;
  }

  function cardHeight(img) {
    const ratio = Math.max(0.58, Math.min(1.9, img.w / img.h));
    return 1 / ratio + 0.26;
  }

  // 用真实渲染高度做一次微调，把最长列的卡片挪到最短列
  function balance(cols) {
    const gap = parseFloat(getComputedStyle(grid).gap) || 20;
    for (let pass = 0; pass < 5; pass++) {
      cols.forEach(function (c) { c.h = c.el.getBoundingClientRect().height; });
      let max = cols[0];
      let min = cols[0];
      cols.forEach(function (c) {
        if (c.h > max.h) max = c;
        if (c.h < min.h) min = c;
      });
      const diff = max.h - min.h;
      if (diff < 48) return;
      let best = null;
      let bestDiff = diff;
      Array.prototype.forEach.call(max.el.children, function (card) {
        const h = card.getBoundingClientRect().height + gap;
        const after = Math.abs((max.h - h) - (min.h + h));
        if (after < bestDiff - 2) { bestDiff = after; best = card; }
      });
      if (!best) return;
      min.el.appendChild(best);
    }
  }

  // 最短列优先（LPT）：先放高图，列高最接近
  function layout() {
    const cols = makeColumns(columnCount());
    const items = batch.map(function (img) {
      return { img: img, h: cardHeight(img) };
    });
    const byHeight = items.slice().sort(function (a, b) { return b.h - a.h; });

    byHeight.forEach(function (it, order) {
      const card = buildCard(it.img, order);
      let target = cols[0];
      for (let k = 1; k < cols.length; k++) {
        if (cols[k].h < target.h - 0.0001) target = cols[k];
      }
      target.el.appendChild(card);
      target.h += it.h;
      it.card = card;
    });

    balance(cols);

    // 按列优先的视觉顺序编号，并让灯箱顺序与编号一致
    const visual = [];
    cols.forEach(function (col) {
      Array.prototype.forEach.call(col.el.children, function (card) {
        visual.push(card);
      });
    });
    visual.forEach(function (card, i) {
      card.dataset.index = String(i);
      const num = card.querySelector('.card__num');
      if (num) num.textContent = pad(i + 1, 2);
    });
    batch = visual.map(function (card) {
      return IMAGES[Number(card.dataset.img)];
    });
    updateBar();
  }

  /* ---------- card ---------- */

  function buildCard(img, order) {
    const card = document.createElement('figure');
    card.className = 'card';
    card.style.setProperty('--delay', (order * 55) + 'ms');
    card.dataset.img = String(IMAGES.indexOf(img));
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', '@' + img.a + ' 的照片，点击查看大图');

    const ratio = Math.max(0.58, Math.min(1.9, img.w / img.h));
    const frame = document.createElement('div');
    frame.className = 'card__frame';
    frame.style.aspectRatio = String(ratio);
    if (img.c) frame.style.setProperty('--ph', '#' + img.c);

    const im = document.createElement('img');
    im.alt = '@' + img.a + ' 的照片';
    im.loading = order < 4 ? 'eager' : 'lazy';
    im.decoding = 'async';
    im.referrerPolicy = 'no-referrer';

    const urls = fallbacks(img.p);
    let step = 0;
    im.addEventListener('error', function () {
      step++;
      if (step < urls.length) {
        im.src = urls[step];
      } else {
        card.classList.add('is-failed');
        frame.classList.add('is-failed');
      }
    });
    im.addEventListener('load', function () {
      card.classList.add('is-loaded');
    });
    im.src = urls[0];

    const num = document.createElement('span');
    num.className = 'card__num';
    num.textContent = '';

    const zoom = document.createElement('span');
    zoom.className = 'card__zoom';
    zoom.textContent = '查看 ↗';

    frame.appendChild(im);
    frame.appendChild(num);
    frame.appendChild(zoom);

    const cap = document.createElement('figcaption');
    const author = document.createElement('a');
    author.className = 'card__author';
    author.href = profileUrl(img.a);
    author.target = '_blank';
    author.rel = 'noopener noreferrer';
    author.title = isRealProfile(img.a)
      ? '@' + img.a + ' 的 GitHub 主页'
      : '在 GitHub 上搜索 @' + img.a;
    author.addEventListener('click', function (e) { e.stopPropagation(); });
    const at = document.createElement('span');
    at.className = 'at';
    at.textContent = '@';
    author.appendChild(at);
    author.appendChild(document.createTextNode(img.a));

    const meta = document.createElement('span');
    meta.className = 'card__meta';
    meta.textContent = img.w + '×' + img.h;

    cap.appendChild(author);
    cap.appendChild(meta);
    card.appendChild(frame);
    card.appendChild(cap);

    card.addEventListener('click', function (e) {
      if (e.target.closest('.card__author')) return;
      openLightbox(Number(card.dataset.index) || 0);
    });
    card.addEventListener('keydown', function (e) {
      if (e.target.closest('.card__author')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openLightbox(Number(card.dataset.index) || 0);
      }
    });

    return card;
  }

  /* ---------- ui ---------- */

  function updateBar() {
    document.getElementById('batchNo').textContent = pad(batchNo, 3);
    document.getElementById('batchCount').textContent =
      batch.length + ' of ' + TOTAL.toLocaleString('en-US');
    document.getElementById('seenCount').textContent = '已相遇 ' + seen.size;

    const filter = document.getElementById('filter');
    if (filteredAuthor) {
      document.getElementById('filterName').textContent = '@' + filteredAuthor + ' · ' +
        (AUTHOR_MAP.get(filteredAuthor) || []).length + ' 张';
      filter.hidden = false;
    } else {
      filter.hidden = true;
    }
  }

  function nextBatch() {
    if (lbOpen) closeLightbox();
    batchNo++;
    batch = makeBatch();
    layout();
    if (autoOn) restartAuto();
  }

  function setFilter(author) {
    filteredAuthor = author;
    batchNo = 0;
    nextBatch();
    window.scrollTo({ top: document.getElementById('gallery').offsetTop - 58, behavior: 'smooth' });
  }

  /* ---------- lightbox ---------- */

  const lb = document.getElementById('lb');
  const lbImg = document.getElementById('lbImg');
  const lbStage = document.getElementById('lbStage');

  function openLightbox(index) {
    lbIndex = index;
    lbOpen = true;
    lb.classList.add('is-open');
    lb.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    resumeAuto = autoOn;
    if (autoOn) stopAuto();
    updateLightbox();
  }

  function closeLightbox() {
    lbOpen = false;
    lb.classList.remove('is-open', 'is-loading');
    lb.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    lbImg.removeAttribute('src');
    if (resumeAuto) {
      resumeAuto = false;
      startAuto();
    }
  }

  function stepLightbox(delta) {
    if (!lbOpen || !batch.length) return;
    lbIndex = (lbIndex + delta + batch.length) % batch.length;
    updateLightbox();
  }

  let lbStep = 0;
  let lbUrls = [];

  function updateLightbox() {
    const img = batch[lbIndex];
    if (!img) return;

    lbUrls = fallbacks(img.p);
    lbStep = 0;
    lbImg.classList.remove('is-ready');
    lb.classList.add('is-loading');

    lbImg.onload = function () {
      lb.classList.remove('is-loading');
      lbImg.classList.add('is-ready');
    };
    lbImg.onerror = function () {
      lbStep++;
      if (lbStep < lbUrls.length) {
        lbImg.src = lbUrls[lbStep];
      } else {
        lb.classList.remove('is-loading');
      }
    };
    lbImg.src = lbUrls[0];
    lbImg.alt = '@' + img.a + ' 的照片';

    const ambient = document.getElementById('lbAmbient');
    ambient.src = thumbUrl(img.p);

    document.getElementById('lbIndex').textContent = pad(lbIndex + 1, 2);
    document.getElementById('lbTotal').textContent = pad(batch.length, 2);
    document.getElementById('lbAuthor').textContent = img.a;
    document.getElementById('lbAuthor').href = profileUrl(img.a);
    document.getElementById('lbFile').textContent = img.p;
    document.getElementById('lbMeta').textContent =
      img.w + '×' + img.h + ' · ' + formatSize(img.s);
    document.getElementById('lbRaw').href = rawUrl(img.p);
    document.getElementById('lbGithub').href = GITHUB_BLOB + encodePath(img.p);

    const only = document.getElementById('lbOnly');
    const authorTotal = (AUTHOR_MAP.get(img.a) || []).length;
    only.textContent = '只看 TA 的 ' + authorTotal + ' 张';
    only.hidden = authorTotal < 2;

    // 预载相邻图片
    [-1, 1].forEach(function (d) {
      const n = batch[(lbIndex + d + batch.length) % batch.length];
      if (n) {
        const pre = new Image();
        pre.src = thumbUrl(n.p);
      }
    });
  }

  /* ---------- auto ---------- */

  function startAuto() {
    stopAuto();
    autoOn = true;
    bar.classList.add('is-auto');
    document.getElementById('autoBtn').classList.add('is-on');
    document.getElementById('autoBtn').setAttribute('aria-pressed', 'true');
    restartAuto();
  }

  function restartAuto() {
    clearInterval(autoTimer);
    const progress = document.getElementById('barProgress');
    bar.classList.remove('is-auto');
    void progress.offsetWidth;
    bar.classList.add('is-auto');
    autoTimer = setInterval(function () {
      if (lbOpen) return;
      nextBatch();
    }, AUTO_MS);
  }

  function stopAuto() {
    autoOn = false;
    clearInterval(autoTimer);
    autoTimer = null;
    bar.classList.remove('is-auto');
    const btn = document.getElementById('autoBtn');
    btn.classList.remove('is-on');
    btn.setAttribute('aria-pressed', 'false');
  }

  /* ---------- events ---------- */

  document.getElementById('shuffleBtn').addEventListener('click', nextBatch);
  document.getElementById('moreBtn').addEventListener('click', nextBatch);
  document.getElementById('autoBtn').addEventListener('click', function () {
    if (autoOn) stopAuto(); else startAuto();
  });
  document.getElementById('filterChip').addEventListener('click', function () {
    filteredAuthor = null;
    batchNo = 0;
    nextBatch();
  });
  document.getElementById('lbOnly').addEventListener('click', function () {
    const img = batch[lbIndex];
    if (!img) return;
    closeLightbox();
    setFilter(img.a);
  });

  document.getElementById('lbClose').addEventListener('click', closeLightbox);
  document.getElementById('lbPrev').addEventListener('click', function (e) { e.stopPropagation(); stepLightbox(-1); });
  document.getElementById('lbNext').addEventListener('click', function (e) { e.stopPropagation(); stepLightbox(1); });

  lbStage.addEventListener('click', function (e) {
    if (e.target === lbStage) closeLightbox();
  });

  document.addEventListener('keydown', function (e) {
    if (lbOpen) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowRight') stepLightbox(1);
      else if (e.key === 'ArrowLeft') stepLightbox(-1);
      else if (e.key === 'r' || e.key === 'R') { closeLightbox(); nextBatch(); }
      return;
    }
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      nextBatch();
    }
  });

  // 触屏滑动
  let touchX = null;
  let touchY = null;
  lbStage.addEventListener('touchstart', function (e) {
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
  }, { passive: true });

  lbStage.addEventListener('touchend', function (e) {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      stepLightbox(dx < 0 ? 1 : -1);
    }
    touchX = null;
    touchY = null;
  }, { passive: true });

  let resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (columnCount() === currentCols) return;
      grid.classList.add('no-anim');
      layout();
      requestAnimationFrame(function () { grid.classList.remove('no-anim'); });
    }, 180);
  });

  /* ---------- sync log ---------- */

  // 公告只铺最近几条，其余折叠。数据再多也不会把页面拉长：
  // 展开后列表限高、内部滚动，最多渲染 30 条。
  const LOG_COLLAPSED = 4;
  const LOG_MAX = 30;

  function renderLog() {
    const entries = Array.isArray(window.DRESS_CHANGELOG) ? window.DRESS_CHANGELOG.slice() : [];
    const section = document.getElementById('log');
    const list = document.getElementById('logList');
    const more = document.getElementById('logMore');
    const moreBtn = document.getElementById('logMoreBtn');
    if (!section || !list || !entries.length) return;

    entries.sort(function (a, b) {
      return String(b.d || '').localeCompare(String(a.d || ''));
    });

    const shown = entries.slice(0, LOG_MAX);
    let expanded = false;

    function buildItem(e, i) {
      const li = document.createElement('li');
      li.className = 'log__item' + (e.first ? ' log__item--first' : '');
      li.style.setProperty('--d', Math.min(i, 12) * 45 + 'ms');

      const date = document.createElement('span');
      date.className = 'log__date';
      date.textContent = String(e.d || '').slice(0, 10).replace(/-/g, '.');

      const body = document.createElement('div');
      const title = document.createElement('p');
      title.className = 'log__what';

      if (e.note) {
        title.textContent = e.note;
      } else if (e.commits) {
        const n = document.createElement('b');
        n.textContent = String(e.commits);
        title.appendChild(document.createTextNode('合并上游 '));
        title.appendChild(n);
        title.appendChild(document.createTextNode(' 个新提交'));
      } else {
        title.appendChild(document.createTextNode('重新扫描上游仓库'));
      }

      if (e.added) {
        const add = document.createElement('b');
        add.textContent = '+' + e.added;
        title.appendChild(document.createTextNode('，'));
        title.appendChild(add);
        title.appendChild(document.createTextNode(' 张照片'));
      } else if (e.commits) {
        title.appendChild(document.createTextNode('，照片数量未变'));
      }

      const sub = document.createElement('span');
      sub.className = 'log__sub';
      sub.textContent = '总计 ' + Number(e.total || TOTAL).toLocaleString('en-US') + ' 张';

      body.appendChild(title);
      body.appendChild(sub);

      const links = document.createElement('div');
      links.className = 'log__links';
      [
        ['上游对比', e.compare],
        ['运行记录', e.run]
      ].forEach(function (pair) {
        if (!pair[1]) return;
        const a = document.createElement('a');
        a.href = pair[1];
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = pair[0] + ' ↗';
        links.appendChild(a);
      });

      li.appendChild(date);
      li.appendChild(body);
      li.appendChild(links);
      return li;
    }

    function paint() {
      const n = expanded ? shown.length : Math.min(LOG_COLLAPSED, shown.length);
      list.innerHTML = '';
      const frag = document.createDocumentFragment();
      shown.slice(0, n).forEach(function (e, i) { frag.appendChild(buildItem(e, i)); });
      list.appendChild(frag);
      list.classList.toggle('is-scroll', expanded && n > LOG_COLLAPSED + 2);

      if (!more || !moreBtn) return;
      if (shown.length <= LOG_COLLAPSED) {
        more.hidden = true;
        return;
      }
      more.hidden = false;
      moreBtn.textContent = expanded
        ? '收起'
        : '查看全部 ' + shown.length + ' 条更新 ↓';
      moreBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      list.setAttribute('aria-label', expanded ? '全部更新记录' : '最近更新记录');
    }

    if (moreBtn && !moreBtn.dataset.bound) {
      moreBtn.dataset.bound = '1';
      moreBtn.addEventListener('click', function () {
        expanded = !expanded;
        paint();
        if (!expanded) {
          const top = section.getBoundingClientRect().top + window.pageYOffset - 24;
          window.scrollTo({ top: top, behavior: 'smooth' });
        }
      });
    }

    paint();
    section.hidden = false;
  }

  /* ---------- boot ---------- */

  function fillStats() {
    const stats = document.querySelectorAll('.stat dd');
    if (stats[0]) stats[0].textContent = TOTAL.toLocaleString('en-US');
    if (stats[1]) stats[1].textContent = String(AUTHOR_COUNT);
    if (stats[2]) stats[2].textContent = String(SECTIONS);
    document.getElementById('colophonStats').textContent =
      TOTAL.toLocaleString('en-US') + ' 张 · ' + AUTHOR_COUNT + ' 位贡献者';

    const countText = TOTAL.toLocaleString('en-US');
    document.title = 'Dress — 随机衣橱 · ' + countText + ' 张照片';
    const desc = document.querySelector('meta[name="description"]');
    if (desc) {
      desc.setAttribute('content',
        'Cute-Dress/Dress 开源图集的可视化浏览界面：每次刷新，从 ' + countText + ' 张照片里随机抽 10 张。');
    }
    const og = document.querySelector('meta[property="og:description"]');
    if (og) {
      og.setAttribute('content', '从 ' + countText + ' 张照片里，每次随机取出 10 张。刷新即换一批。');
    }
  }

  fillStats();
  renderLog();
  batchNo = 0;
  batch = makeBatch();
  batchNo = 1;
  layout();

  // 图片节点探测：先用第一顺位渲染，探测出更快/可用的节点后再整屏切换
  pickSource().then(switchSource);
})();
