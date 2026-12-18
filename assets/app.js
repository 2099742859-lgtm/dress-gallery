/* Dress — 随机衣橱 · 重构版
   - 数据用 JSON 拉，不再当 230 KB 的脚本解析
   - 缩略图走 wsrv.nl 转 WebP，网格不再下原图
   - 路由进 hash：#/ #/browse/A #/a/name #/p/<path> #/saved —— 单张可分享、后退可关灯箱
   - 分区、作者、搜索、收藏、上一批：让 3,768 张有路可走 */
(function () {
  'use strict';

  var BATCH = 10;
  var AUTO_MS = 20000;
  var LS_SAVED = 'dress.saved.v1';
  var LS_SEEN = 'dress.seen.v1';
  var THUMB_W = [380, 640, 960, 1400];
  var SIZES = '(min-width:1300px) 22vw, (min-width:900px) 30vw, (min-width:560px) 46vw, 94vw';

  /* 原图节点：先探活，再决定整屏走哪个 */
  var ORIGINS = [
    { id: 'raw', base: 'https://raw.githubusercontent.com/Cute-Dress/Dress/master/' },
    { id: 'jsdelivr', base: 'https://cdn.jsdelivr.net/gh/Cute-Dress/Dress@master/' },
    { id: 'fastly', base: 'https://fastly.jsdelivr.net/gh/Cute-Dress/Dress@master/' },
    { id: 'gcore', base: 'https://gcore.jsdelivr.net/gh/Cute-Dress/Dress@master/' }
  ];
  var GH_BLOB = 'https://github.com/Cute-Dress/Dress/blob/master/';
  var GH_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

  var S = {
    total: 0, authors: 0, sections: 0,
    images: [], byPath: new Map(), byAuthor: new Map(), byLetter: new Map(),
    authorList: [], letters: [],
    batch: [], stack: [], batchNo: 0, auto: false, autoTimer: null,
    saved: new Set(), seen: new Set(),
    origin: 0, viewKey: '', list: []
  };

  var $ = function (id) { return document.getElementById(id); };
  var view = $('view');
  var live = $('live');

  /* ---------- 小工具 ---------- */

  function h(tag, attrs, kids) {
    var e = document.createElement(tag), k, v;
    if (attrs) for (k in attrs) {
      v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'on') { for (var ev in v) e.addEventListener(ev, v[ev]); }
      else e.setAttribute(k, v);
    }
    if (kids != null) [].concat(kids).forEach(function (c) {
      if (c == null || c === false) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }

  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function encodePath(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  function originUrl(p, oi) { return ORIGINS[oi == null ? S.origin : oi].base + encodePath(p); }
  function thumb(p, w, oi) {
    return 'https://wsrv.nl/?url=' + encodeURIComponent(originUrl(p, oi)) +
      '&w=' + w + '&output=webp&q=72&we';
  }
  function profileUrl(name) {
    return GH_NAME.test(name) ? 'https://github.com/' + encodeURIComponent(name)
      : 'https://github.com/search?q=' + encodeURIComponent(name) + '&type=users';
  }
  function authorOf(path) {
    var parts = path.split('/');
    if (parts.length >= 3) return parts[1];
    if (parts.length === 2) return parts[1].replace(/\.[^.]+$/, '');
    return 'archive';
  }
  function ratio(im) { return im.w / im.h; }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-on'); }, 1800);
  }
  function announce(msg) { live.textContent = msg; }

  /* ---------- 收藏 / 已相遇 ---------- */

  function loadLS(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function saveLS(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function toggleSave(path) {
    if (S.saved.has(path)) S.saved.delete(path); else S.saved.add(path);
    saveLS(LS_SAVED, Array.from(S.saved));
    syncSavedUI();
    if (S.viewKey === 'saved' && !S.saved.has(path)) render(parseRoute());
    return S.saved.has(path);
  }
  function syncSavedUI() {
    var pill = $('savedPill');
    pill.textContent = String(S.saved.size);
    pill.hidden = S.saved.size === 0;
    document.querySelectorAll('.card__save').forEach(function (b) {
      var on = S.saved.has(b.dataset.path);
      b.classList.toggle('is-on', on);
      b.textContent = on ? '♥' : '♡';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', (on ? '取消收藏 ' : '收藏 ') + b.dataset.path);
    });
    var lbSave = $('lbSave');
    if (S.lb && S.lb.idx != null && S.images[S.lb.idx]) {
      var p = S.images[S.lb.idx].p, isOn = S.saved.has(p);
      lbSave.classList.toggle('is-on', isOn);
      lbSave.textContent = isOn ? '已收藏 ♥' : '收藏 ♡';
      lbSave.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
  }

  /* ---------- 数据 ---------- */

  function buildIndex(rows) {
    S.images = rows.map(function (r) {
      return { p: r[0], w: r[1], h: r[2], s: r[3], c: r[4] || '', a: authorOf(r[0]) };
    });
    S.images.forEach(function (im, i) {
      S.byPath.set(im.p, i);
      if (!S.byAuthor.has(im.a)) S.byAuthor.set(im.a, []);
      S.byAuthor.get(im.a).push(i);
      var letter = im.p.split('/')[0];
      if (!S.byLetter.has(letter)) S.byLetter.set(letter, []);
      S.byLetter.get(letter).push(i);
    });
    S.authorList = Array.from(S.byAuthor.keys()).map(function (name) {
      return { name: name, count: S.byAuthor.get(name).length };
    }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    S.letters = Array.from(S.byLetter.keys()).sort(function (a, b) {
      if (a === '#') return -1;
      if (b === '#') return 1;
      return a.localeCompare(b);
    });
    S.total = S.images.length;
    S.authors = S.authorList.length;
    S.sections = S.letters.length;
  }

  /* ---------- 抽样 ---------- */

  function sampleBatch() {
    var picked = [], used = new Set();
    /* Efraimidis–Spirakis 加权抽样：作者权重 = sqrt(照片数)，
       保证一批里作者不重复，长尾作者也有机会 */
    var keys = S.authorList.map(function (a) {
      return [a.name, Math.pow(Math.random(), 1 / Math.sqrt(a.count))];
    }).sort(function (x, y) { return y[1] - x[1]; });

    for (var k = 0; k < keys.length && picked.length < BATCH; k++) {
      var list = S.byAuthor.get(keys[k][0]) || [];
      var fresh = list.filter(function (i) { return !S.seen.has(S.images[i].p) && !used.has(i); });
      var pool = fresh.length ? fresh : list;
      var idx = pool[Math.floor(Math.random() * pool.length)];
      if (idx != null && !used.has(idx)) { used.add(idx); picked.push(idx); }
    }
    var guard = 0;
    while (picked.length < BATCH && guard++ < 600) {
      var r = Math.floor(Math.random() * S.total);
      if (!used.has(r)) { used.add(r); picked.push(r); }
    }
    return picked;
  }

  function noteSeen(list) {
    list.forEach(function (i) {
      var p = S.images[i].p;
      if (!S.seen.has(p)) {
        S.seen.add(p);
        S.seenList.push(p);
      }
    });
    while (S.seenList.length > 6000) S.seen.delete(S.seenList.shift());
    saveLS(LS_SEEN, S.seenList);
  }

  function newBatch(remember) {
    if (remember !== false && S.batch.length) {
      S.stack.push(S.batch.slice());
      if (S.stack.length > 20) S.stack.shift();
    }
    S.batch = sampleBatch();
    S.batchNo++;
    noteSeen(S.batch);
    render(parseRoute());
  }

  function prevBatch() {
    if (!S.stack.length) return;
    S.batch = S.stack.pop();
    S.batchNo = Math.max(1, S.batchNo - 1);
    render(parseRoute());
  }

  /* ---------- 卡片 ---------- */

  function makeCard(idx, order) {
    var im = S.images[idx];
    var card = h('figure', { class: 'card', 'data-idx': idx });
    if (order < 14) card.style.setProperty('--delay', Math.min(order, 11) * 42 + 'ms');

    var frame = h('a', {
      class: 'card__frame',
      href: '#/p/' + encodeURIComponent(im.p),
      style: 'aspect-ratio:' + im.w + '/' + im.h,
      'aria-label': '@' + im.a + ' 的照片 ' + im.p + '，打开大图'
    });
    if (im.c) frame.style.backgroundColor = '#' + im.c;

    var img = h('img', {
      alt: '@' + im.a + ' 的照片：' + im.p.split('/').slice(-1)[0],
      loading: order < 4 ? 'eager' : 'lazy',
      decoding: 'async',
      referrerpolicy: 'no-referrer'
    });
    img.sizes = SIZES;
    img.srcset = THUMB_W.map(function (w) { return thumb(im.p, w) + ' ' + w + 'w'; }).join(', ');
    img.src = thumb(im.p, 640);

    img.addEventListener('load', function () { card.classList.add('is-loaded'); });
    img.addEventListener('error', function () {
      var oi = Number(img.dataset.oi || S.origin) + 1;
      if (oi < ORIGINS.length) {
        img.dataset.oi = oi;
        img.srcset = THUMB_W.map(function (w) { return thumb(im.p, w, oi) + ' ' + w + 'w'; }).join(', ');
        img.src = thumb(im.p, 640, oi);
      } else if (!img.dataset.direct) {
        img.dataset.direct = '1';
        img.removeAttribute('srcset');
        img.src = originUrl(im.p);
      } else {
        card.classList.add('is-failed');
      }
    });

    frame.appendChild(img);
    frame.appendChild(h('span', { class: 'card__num mono', text: pad(order + 1) }));

    var save = h('button', {
      class: 'card__save' + (S.saved.has(im.p) ? ' is-on' : ''),
      type: 'button',
      'data-path': im.p,
      text: S.saved.has(im.p) ? '♥' : '♡',
      'aria-pressed': S.saved.has(im.p) ? 'true' : 'false',
      'aria-label': (S.saved.has(im.p) ? '取消收藏 ' : '收藏 ') + im.p
    });
    save.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      toggleSave(im.p);
      toast(S.saved.has(im.p) ? '已收藏' : '已取消收藏');
    });

    var cap = h('figcaption', null, [
      h('a', {
        class: 'card__author', href: profileUrl(im.a),
        target: '_blank', rel: 'noopener noreferrer',
        title: GH_NAME.test(im.a) ? '@' + im.a + ' 的 GitHub 主页' : '在 GitHub 上搜索 @' + im.a,
        text: '@' + im.a
      }),
      h('span', { class: 'card__meta', text: im.w + '×' + im.h })
    ]);

    card.appendChild(frame);
    card.appendChild(save);
    card.appendChild(cap);
    return card;
  }

  function makeGrid(list, startAt) {
    var grid = h('div', { class: 'grid' });
    var frag = document.createDocumentFragment();
    list.forEach(function (idx, i) { frag.appendChild(makeCard(idx, i + (startAt || 0))); });
    grid.appendChild(frag);
    return grid;
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  /* ---------- 视图：随机 ---------- */

  function renderRandom() {
    var wrap = h('div');

    var hero = h('section', { class: 'hero' }, h('div', { class: 'wrap' }, [
      h('div', { class: 'hero__top' }, [
        h('span', { class: 'eyebrow', text: 'Open Source Photo Archive' }),
        h('div', { class: 'hero__tag' }, [
          h('span', null, [h('b', { text: '随机' }), ' / ', h('b', { text: '衣橱' })]),
          h('span', { text: 'Wardrobe Randomizer' })
        ])
      ]),
      h('div', { class: 'hero__main' }, [
        h('h1', { class: 'wordmark', text: 'Dress' }),
        h('div', { class: 'hero__aside' }, [
          h('p', { class: 'hero__intro' }, [
            '这是 ',
            h('a', { href: 'https://github.com/Cute-Dress/Dress', target: '_blank', rel: 'noopener' }, 'Cute-Dress/Dress'),
            ' 的一个浏览界面。没有推荐算法，也没有排行榜——只有一个装满照片的衣柜。每次随机取出 ',
            h('b', { text: String(BATCH) }),
            ' 张；也可以按分区逛、按作者找。'
          ]),
          h('dl', { class: 'stats' }, [
            stat('Photos', fmt(S.total)),
            stat('Contributors', fmt(S.authors)),
            stat('Sections', fmt(S.sections)),
            stat('Met', fmt(S.seen.size))
          ])
        ])
      ])
    ]));
    hero.querySelector('.wordmark').appendChild(h('i', { text: '.' }));

    var hint = h('span', { class: 'toolbar__hint' }, [
      '按 ', h('kbd', { text: 'R' }), ' 换一批 · 点图看大图'
    ]);

    var toolbar = h('div', { class: 'toolbar' }, h('div', { class: 'toolbar__in' }, [
      h('div', { class: 'toolbar__meta' }, [
        h('b', { class: 'mono', text: 'Batch ' + String(S.batchNo).padStart(3, '0') }),
        h('span', { class: 'sep', text: '/' }),
        h('span', { class: 'mono toolbar__count', text: BATCH + ' of ' + fmt(S.total) }),
        hint
      ]),
      h('div', { class: 'toolbar__actions' }, [
        h('button', {
          class: 'btn' + (S.stack.length ? '' : ''), id: 'prevBtn', type: 'button',
          disabled: S.stack.length ? null : 'disabled',
          on: { click: prevBatch }
        }, '上一批'),
        h('button', {
          class: 'btn' + (S.auto ? ' is-on' : ''), id: 'autoBtn', type: 'button',
          'aria-pressed': S.auto ? 'true' : 'false',
          on: { click: toggleAuto }
        }, [h('i', { class: 'pip' }), '自动']),
        h('button', {
          class: 'btn btn--solid', id: 'shuffleBtn', type: 'button',
          on: { click: function () { newBatch(); } }
        }, ['换一批', h('kbd', { text: 'R' })])
      ])
    ]));

    var grid = makeGrid(S.batch, 0);
    grid.id = 'grid';
    S.list = S.batch;

    var more = h('div', { class: 'more' }, [
      h('button', { class: 'more__btn', type: 'button', on: { click: function () { newBatch(); } } }, [
        '再换一批', h('span', { class: 'mono', text: '↻' })
      ]),
      h('span', { class: 'more__hint', text: '每一次刷新，都是一次不同的相遇' })
    ]);

    wrap.appendChild(hero);
    wrap.appendChild(toolbar);
    wrap.appendChild(h('div', { class: 'wrap' }, [grid, more]));
    wrap.appendChild(renderLog());

    view.replaceChildren(wrap);
    syncAutoUI();
    announce('第 ' + S.batchNo + ' 批，' + S.batch.length + ' 张照片');
  }

  function stat(label, value) {
    return h('div', { class: 'stat' }, [
      h('dt', { text: label }),
      h('dd', { text: value })
    ]);
  }

  function renderLog() {
    var sec = h('section', { class: 'log', id: 'log' }, h('div', { class: 'wrap' }));
    var inner = sec.firstChild;
    if (!window.DRESS_CHANGELOG || !window.DRESS_CHANGELOG.length) return h('div');

    var entries = window.DRESS_CHANGELOG.slice().sort(function (a, b) {
      return String(b.d).localeCompare(String(a.d));
    });
    var expanded = false;
    var list = h('ol', { class: 'log__list' });
    var moreWrap = h('div', { class: 'log__more' });
    var btn = h('button', { type: 'button', 'aria-expanded': 'false' });
    moreWrap.appendChild(btn);

    function paint() {
      var n = expanded ? entries.length : Math.min(3, entries.length);
      list.replaceChildren.apply(list, entries.slice(0, n).map(function (e) {
        var what = h('span', { class: 'log__what' });
        if (e.note) what.appendChild(document.createTextNode(e.note));
        else {
          what.appendChild(document.createTextNode('合并上游 '));
          what.appendChild(h('b', { text: String(e.commits || 0) }));
          what.appendChild(document.createTextNode(' 个新提交，'));
          what.appendChild(h('b', { text: '+' + (e.added || 0) }));
          what.appendChild(document.createTextNode(' 张照片'));
        }
        what.appendChild(h('span', { class: 'log__sub', text: '总计 ' + fmt(e.total) + ' 张' }));
        return h('li', { class: 'log__item' }, [
          h('span', { class: 'log__date', text: String(e.d).replace(/-/g, '.') }),
          what,
          h('span', { class: 'log__links' }, [
            e.compare ? h('a', { href: e.compare, target: '_blank', rel: 'noopener', text: '上游对比 ↗' }) : null,
            e.run ? h('a', { href: e.run, target: '_blank', rel: 'noopener', text: '运行记录 ↗' }) : null
          ])
        ]);
      }));
      btn.textContent = expanded ? '收起' : '查看全部 ' + entries.length + ' 条更新 ↓';
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      // 只有三条以内就不必出现「查看全部」，展开后列表限高内部滚动
      moreWrap.hidden = entries.length <= 3;
      list.classList.toggle('is-expanded', expanded);
    }
    btn.addEventListener('click', function () { expanded = !expanded; paint(); });
    paint();

    inner.appendChild(h('div', { class: 'log__head' }, [
      h('span', { class: 'eyebrow', text: 'Sync Log' }),
      h('h2', { text: '更新公告' }),
      h('p', { class: 'log__note', text: '仓库每周一、周四各比对一次上游 Cute-Dress/Dress。检测到新提交后，重新扫描全部照片、合并进本站，并在这里留下一条记录。' })
    ]));
    inner.appendChild(list);
    inner.appendChild(moreWrap);
    return sec;
  }

  /* ---------- 视图：分区 ---------- */

  function pageHead(title, sub) {
    return h('div', { class: 'pagehead' }, h('div', { class: 'wrap' }, h('div', { class: 'pagehead__row' }, [
      h('h1', null, title),
      h('div', { class: 'pagehead__sub' }, sub)
    ])));
  }

  function renderSections() {
    var wrap = h('div');
    wrap.appendChild(pageHead(['分区 ', h('em', { text: 'Sections' })],
      [S.sections + ' 个字母目录，按首字母分组']));

    var cells = S.letters.map(function (letter) {
      var n = S.byLetter.get(letter).length;
      return h('a', {
        class: 'section-cell', href: '#/browse/' + encodeURIComponent(letter)
      }, [
        h('b', { text: letter }),
        h('span', { text: fmt(n) + ' 张' })
      ]);
    });
    wrap.appendChild(h('div', { class: 'wrap' }, [
      h('div', { class: 'sections' }, cells),
      h('p', { class: 'more__hint', text: '每个字母是一个文件夹，文件夹里是各位贡献者的照片目录。' })
    ]));
    view.replaceChildren(wrap);
  }

  function renderSection(letter) {
    var list = S.byLetter.get(letter) || [];
    S.list = list;
    var wrap = h('div');
    var strips = S.letters.map(function (l) {
      return h('a', {
        class: l === letter ? 'is-on' : '', href: '#/browse/' + encodeURIComponent(l),
        title: fmt(S.byLetter.get(l).length) + ' 张'
      }, l);
    });
    strips.push(h('a', { class: 'sub', href: '#/browse', text: '全部分区' }));

    wrap.appendChild(pageHead([letter === '#' ? '#' : letter, ' ', h('em', { text: '分区' })],
      [h('span', { text: fmt(list.length) + ' 张' }),
       h('a', { href: '#/browse', text: '← 全部分区' })]));
    wrap.appendChild(h('div', { class: 'wrap' }, [
      h('div', { class: 'lettersbar' }, h('div', { class: 'letters' }, strips)),
      makeGrid(list, 0)
    ]));
    view.replaceChildren(wrap);
    announce('分区 ' + letter + '，' + list.length + ' 张照片');
  }

  /* ---------- 视图：作者 ---------- */

  function renderAuthors() {
    var wrap = h('div');
    wrap.appendChild(pageHead(['作者 ', h('em', { text: 'Contributors' })],
      [fmt(S.authors) + ' 位贡献者，' + fmt(S.total) + ' 张照片']));

    var maxCount = S.authorList[0] ? S.authorList[0].count : 1;
    var rows = h('div', { class: 'alist' });
    var frag = document.createDocumentFragment();
    S.authorList.forEach(function (a) {
      frag.appendChild(h('a', { class: 'arow', href: '#/a/' + encodeURIComponent(a.name) }, [
        h('span', { class: 'arow__name' }, [h('span', { class: 'at', text: '@' }), a.name]),
        h('span', { class: 'arow__bar' }, h('i', { style: 'width:' + Math.max(2, a.count / maxCount * 100) + '%' })),
        h('span', { class: 'arow__n', text: String(a.count) })
      ]));
    });
    rows.appendChild(frag);

    var input = h('input', {
      type: 'search', placeholder: '筛选作者名…', autocomplete: 'off', 'aria-label': '筛选作者'
    });
    var count = h('span', { class: 'mono', text: fmt(S.authorList.length) + ' 位' });
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      var n = 0;
      rows.querySelectorAll('.arow').forEach(function (row) {
        var hit = !q || row.textContent.toLowerCase().indexOf(q) !== -1;
        row.hidden = !hit;
        if (hit) n++;
      });
      count.textContent = fmt(n) + ' 位';
    });

    wrap.appendChild(h('div', { class: 'wrap' }, [
      h('div', { class: 'afilter' }, [input, count]),
      rows
    ]));
    view.replaceChildren(wrap);
  }

  function renderAuthor(name, silent) {
    var list = S.byAuthor.get(name);
    if (!list) return renderMissing('没有这位作者');
    S.list = list;
    var wrap = h('div');
    var isReal = GH_NAME.test(name);

    wrap.appendChild(pageHead(['@' + name],
      [
        h('span', { text: fmt(list.length) + ' 张照片' }),
        isReal
          ? h('a', { href: 'https://github.com/' + encodeURIComponent(name), target: '_blank', rel: 'noopener', text: 'GitHub 主页 ↗' })
          : h('a', { href: 'https://github.com/search?q=' + encodeURIComponent(name) + '&type=users', target: '_blank', rel: 'noopener', text: '在 GitHub 搜索 ↗' }),
        h('a', { href: '#/authors', text: '← 全部作者' })
      ]));
    wrap.appendChild(h('div', { class: 'wrap' }, makeGrid(list, 0)));
    view.replaceChildren(wrap);
    if (!silent) announce('@' + name + '，' + list.length + ' 张照片');
  }

  /* ---------- 视图：收藏 ---------- */

  function renderSaved() {
    var paths = Array.from(S.saved);
    var list = paths.map(function (p) { return S.byPath.get(p); }).filter(function (i) { return i != null; });
    S.list = list;
    var wrap = h('div');
    wrap.appendChild(pageHead(['收藏 ', h('em', { text: 'Saved' })],
      [h('span', { text: list.length + ' 张' }), h('span', { text: '存在这台设备的浏览器里' })]));

    if (!list.length) {
      wrap.appendChild(h('div', { class: 'wrap' }, h('div', { class: 'empty' }, [
        h('b', { text: '还没有收藏。' }),
        h('p', null, ['在 ', h('a', { href: '#/' }, '随机页'), ' 或任何照片上点右上角的 ♡，就会留在这里。'])
      ])));
    } else {
      wrap.appendChild(h('div', { class: 'wrap' }, makeGrid(list, 0)));
    }
    view.replaceChildren(wrap);
  }

  function renderMissing(msg) {
    view.replaceChildren(h('div', { class: 'wrap' }, h('div', { class: 'empty' }, [
      h('b', { text: msg || '没有找到这张照片。' }),
      h('p', null, ['可能是清单更新了。', h('a', { href: '#/' }, '回到随机页')])
    ])));
  }

  /* ---------- 灯箱 ---------- */

  var lb = $('lb');
  var lbImg = $('lbImg');
  S.lb = { idx: null, pos: 0, open: false };
  var restoreScroll = 0;
  var lbChain = 0;

  function showLB(list, pos, idx) {
    S.lb.open = true;
    S.lb.pos = pos;
    S.lb.listRef = list;
    lb.classList.add('is-open');
    lb.setAttribute('aria-hidden', 'false');
    restoreScroll = window.pageYOffset;
    document.body.style.overflow = 'hidden';
    paintLB(idx != null ? idx : list[pos]);
    $('lbClose').focus({ preventScroll: true });
  }

  function hideLB(restore) {
    if (!S.lb.open) return;
    S.lb.open = false;
    S.lb.idx = null;
    lb.classList.remove('is-open', 'is-ready');
    lb.setAttribute('aria-hidden', 'true');
    lbImg.removeAttribute('src');
    document.body.style.overflow = '';
    if (restore) window.scrollTo(0, restoreScroll);
  }

  function requestClose() {
    if (history.state && history.state.start) {
      var base = S.lb.idx != null ? '#/a/' + encodeURIComponent(S.images[S.lb.idx].a) : '#/';
      history.replaceState(null, '', base);
      route();
    } else {
      history.back();
    }
  }

  function paintLB(idx) {
    var im = S.images[idx];
    if (!im) return;
    S.lb.idx = idx;
    S.lb.pos = S.lb.listRef ? S.lb.listRef.indexOf(idx) : 0;
    lb.classList.remove('is-ready');
    lb.classList.add('is-loading');

    var chain = ++lbChain;
    /* 先试压缩件（wsrv，1400px WebP），逐个节点退让，最后才回落到原图 */
    var urls = [];
    ORIGINS.forEach(function (_, oi) { urls.push(thumb(im.p, 1400, oi)); });
    for (var oi = 0; oi < ORIGINS.length; oi++) urls.push(originUrl(im.p, oi));

    var step = 0;
    lbImg.onload = function () {
      if (chain !== lbChain) return;
      lb.classList.remove('is-loading');
      lb.classList.add('is-ready');
    };
    lbImg.onerror = function () {
      if (chain !== lbChain) return;
      step++;
      if (step < urls.length) lbImg.src = urls[step];
      else lb.classList.remove('is-loading');
    };
    lbImg.src = urls[0];
    lbImg.alt = '@' + im.a + ' 的照片：' + im.p.split('/').slice(-1)[0];

    $('lbIdx').textContent = pad(S.lb.pos + 1);
    $('lbTot').textContent = pad(S.lb.listRef ? S.lb.listRef.length : 1);
    $('lbAuthor').textContent = im.a;
    $('lbAuthor').href = profileUrl(im.a);
    $('lbFile').textContent = im.p;
    $('lbDim').textContent = im.w + '×' + im.h + ' · ' + fmtSize(im.s);
    $('lbRaw').href = originUrl(im.p);
    $('lbGh').href = GH_BLOB + encodePath(im.p);
    $('lbOnly').textContent = '只看 TA 的 ' + S.byAuthor.get(im.a).length + ' 张';
    $('lbOnly').hidden = S.byAuthor.get(im.a).length < 2;
    syncSavedUI();

    /* 预载左右邻居 */
    if (S.lb.listRef && S.lb.listRef.length > 1) {
      [-1, 1].forEach(function (d) {
        var n = S.lb.listRef[(S.lb.pos + d + S.lb.listRef.length) % S.lb.listRef.length];
        if (n != null) { var pre = new Image(); pre.src = thumb(S.images[n].p, 1400); }
      });
    }
  }

  function fmtSize(b) {
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(b / 1024)) + ' KB';
  }

  function stepLB(d) {
    if (!S.lb.open || !S.lb.listRef || S.lb.listRef.length < 2) return;
    var n = S.lb.listRef.length;
    S.lb.pos = (S.lb.pos + d + n) % n;
    paintLB(S.lb.listRef[S.lb.pos]);
    history.replaceState(null, '', '#/p/' + encodeURIComponent(S.images[S.lb.idx].p));
  }

  $('lbPrev').addEventListener('click', function () { stepLB(-1); });
  $('lbNext').addEventListener('click', function () { stepLB(1); });
  $('lbClose').addEventListener('click', requestClose);
  lb.querySelector('[data-close]').addEventListener('click', requestClose);

  $('lbSave').addEventListener('click', function () {
    if (S.lb.idx == null) return;
    var p = S.images[S.lb.idx].p;
    toggleSave(p);
    toast(S.saved.has(p) ? '已收藏' : '已取消收藏');
  });

  $('lbOnly').addEventListener('click', function () {
    if (S.lb.idx == null) return;
    var name = S.images[S.lb.idx].a;
    hideLB();
    location.hash = '#/a/' + encodeURIComponent(name);
  });

  $('lbCopy').addEventListener('click', function () {
    var url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('链接已复制'); },
        function () { toast('复制失败，请手动复制地址栏'); });
    } else { toast('请手动复制地址栏'); }
  });

  /* 触屏滑动 */
  var tx = null, ty = null;
  var stage = document.querySelector('.lb__stage');
  stage.addEventListener('touchstart', function (e) {
    tx = e.touches[0].clientX; ty = e.touches[0].clientY;
  }, { passive: true });
  stage.addEventListener('touchend', function (e) {
    if (tx == null) return;
    var dx = e.changedTouches[0].clientX - tx;
    var dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) stepLB(dx < 0 ? 1 : -1);
    tx = ty = null;
  }, { passive: true });

  /* 焦点陷阱 */
  lb.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var f = lb.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ---------- 自动轮换 ---------- */

  function startAuto() {
    S.auto = true;
    clearInterval(S.autoTimer);
    S.autoTimer = setInterval(function () { if (!S.lb.open) newBatch(); }, AUTO_MS);
    syncAutoUI();
  }
  function stopAuto(silent) {
    S.auto = false;
    clearInterval(S.autoTimer);
    S.autoTimer = null;
    if (!silent) syncAutoUI();
  }
  function toggleAuto() {
    if (S.auto) { stopAuto(); toast('已停止自动'); }
    else { startAuto(); toast('每 ' + (AUTO_MS / 1000) + ' 秒自动换一批'); }
  }
  function syncAutoUI() {
    var b = $('autoBtn');
    if (!b) return;
    b.classList.toggle('is-on', S.auto);
    b.setAttribute('aria-pressed', S.auto ? 'true' : 'false');
  }

  /* ---------- 搜索 ---------- */

  var sp = $('sp'), spInput = $('spInput'), spRes = $('spRes');
  var spSel = 0, spRows = [];

  function openSearch() {
    sp.hidden = false;
    spInput.value = '';
    renderSearch('');
    setTimeout(function () { spInput.focus(); }, 10);
  }
  function closeSearch() { sp.hidden = true; spRows = []; }

  function renderSearch(q) {
    q = q.trim().toLowerCase();
    var authors = q ? S.authorList.filter(function (a) {
      return a.name.toLowerCase().indexOf(q) !== -1;
    }).slice(0, 8) : S.authorList.slice(0, 6);

    var photos = [];
    if (q) {
      for (var i = 0; i < S.images.length && photos.length < 10; i++) {
        if (S.images[i].p.toLowerCase().indexOf(q) !== -1) photos.push(i);
      }
    }

    var frag = document.createDocumentFragment();
    frag.appendChild(h('div', { class: 'sp__grp', text: q ? '作者' : '照片最多的作者' }));
    if (!authors.length) frag.appendChild(h('div', { class: 'sp__empty', text: '没有匹配的作者。' }));
    authors.forEach(function (a) {
      var row = h('a', { class: 'sp__row', href: '#/a/' + encodeURIComponent(a.name) }, [
        h('span', null, [h('span', { class: 'at', text: '@' }), a.name]),
        h('span', { class: 'mono', text: a.count + ' 张' })
      ]);
      row.addEventListener('click', closeSearch);
      frag.appendChild(row);
    });

    if (q) {
      frag.appendChild(h('div', { class: 'sp__grp', text: '照片路径' }));
      if (!photos.length) frag.appendChild(h('div', { class: 'sp__empty', text: '没有匹配的照片路径。' }));
      photos.forEach(function (idx) {
        var im = S.images[idx];
        var segs = im.p.split('/');
        var row = h('a', { class: 'sp__row sp__row--photo', href: '#/p/' + encodeURIComponent(im.p) }, [
          h('img', {
            class: 'sp__thumb', src: thumb(im.p, 120), alt: '', loading: 'lazy', decoding: 'async',
            style: im.c ? 'background:#' + im.c : null
          }),
          h('span', { class: 'sp__pt' }, [
            h('span', { class: 'sp__pname', text: segs.slice(-1)[0] }),
            h('span', { class: 'sp__pdir', text: segs.slice(0, -1).join(' / ') })
          ]),
          h('span', { class: 'mono', text: '@' + im.a })
        ]);
        row.addEventListener('click', closeSearch);
        frag.appendChild(row);
      });
    }
    spRes.replaceChildren(frag);
    spRows = Array.prototype.slice.call(spRes.querySelectorAll('.sp__row'));
    spSel = 0;
    highlight();
  }

  function highlight() {
    spRows.forEach(function (r, i) { r.classList.toggle('is-sel', i === spSel); });
    if (spRows[spSel]) spRows[spSel].scrollIntoView({ block: 'nearest' });
  }

  $('searchBtn').addEventListener('click', openSearch);
  $('spClose').addEventListener('click', closeSearch);
  spInput.addEventListener('input', function () { renderSearch(spInput.value); });
  spInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); spSel = Math.min(spRows.length - 1, spSel + 1); highlight(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); spSel = Math.max(0, spSel - 1); highlight(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (spRows[spSel]) { spRows[spSel].dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    } else if (e.key === 'Escape') { closeSearch(); }
  });

  document.addEventListener('mousedown', function (e) {
    if (!sp.hidden && sp === e.target) closeSearch();
  });

  /* ---------- 路由 ---------- */

  function parseRoute() {
    var hash = location.hash.replace(/^#/, '');
    if (!hash || hash === '/') return { name: 'random' };
    var parts = hash.split('/').filter(Boolean);
    var rest;
    switch (parts[0]) {
      case 'browse':
        return parts[1] ? { name: 'section', letter: decodeURIComponent(parts[1]) } : { name: 'sections' };
      case 'authors':
        return { name: 'authors' };
      case 'a':
        rest = parts.slice(1).join('/');
        return rest ? { name: 'author', who: decodeURIComponent(rest) } : { name: 'authors' };
      case 'saved':
        return { name: 'saved' };
      case 'p':
        rest = parts.slice(1).join('/');
        return rest ? { name: 'photo', path: decodeURIComponent(rest) } : { name: 'random' };
      default:
        return { name: 'random' };
    }
  }

  function routeKey(r) {
    if (r.name === 'section') return 'section:' + r.letter;
    if (r.name === 'author') return 'author:' + r.who;
    return r.name;
  }

  function syncNav(r) {
    var active = r.name === 'section' || r.name === 'sections' ? 'browse'
      : r.name === 'author' || r.name === 'authors' ? 'authors'
      : r.name === 'saved' ? 'saved'
      : r.name === 'random' ? 'random' : null;
    document.querySelectorAll('.nav a').forEach(function (a) {
      a.classList.toggle('is-active', a.dataset.nav === active);
    });
  }

  function render(r) {
    switch (r.name) {
      case 'random':
        if (!S.batch.length) { S.batch = sampleBatch(); S.batchNo = 1; noteSeen(S.batch); }
        S.viewKey = 'random';
        renderRandom();
        break;
      case 'sections':
        S.viewKey = 'sections'; S.list = [];
        renderSections();
        break;
      case 'section':
        S.viewKey = 'section:' + r.letter;
        renderSection(r.letter);
        break;
      case 'authors':
        S.viewKey = 'authors'; S.list = [];
        renderAuthors();
        break;
      case 'author':
        S.viewKey = 'author:' + r.who;
        renderAuthor(r.who);
        break;
      case 'saved':
        S.viewKey = 'saved';
        renderSaved();
        break;
    }
    syncNav(r);
    document.title = 'Dress — 随机衣橱' + (r.name === 'author' ? ' · @' + r.who : r.name === 'section' ? ' · 分区 ' + r.letter : r.name === 'saved' ? ' · 收藏' : '') + ' · ' + fmt(S.total) + ' 张';
    syncSavedUI();
  }

  function route() {
    var r = parseRoute();


    if (r.name === 'photo') {
      var idx = S.byPath.get(r.path);
      if (idx == null) {
        hideLB();
        renderMissing('没有找到这张照片。');
        syncNav({ name: 'random' });
        return;
      }
      if (S.list.indexOf(idx) === -1) {
        /* 直接打开单图链接时，用其作者的全部照片作为语境 */
        S.viewKey = 'author:' + S.images[idx].a;
        renderAuthor(S.images[idx].a, true);
      }
      showLB(S.list, S.list.indexOf(idx), idx);
      syncNav({ name: 'photo' });
      return;
    }

    var keep = routeKey(r) === S.viewKey && r.name !== 'author';
    hideLB(keep);
    if (r.name !== 'random') stopAuto(true);
    if (keep) { syncNav(r); return; }
    render(r);
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', route);

  /* ---------- 键盘 ---------- */

  document.addEventListener('keydown', function (e) {
    var tag = document.activeElement && document.activeElement.tagName;
    var typing = tag === 'INPUT' || tag === 'TEXTAREA';

    if (S.lb.open) {
      if (e.key === 'Escape') { e.preventDefault(); requestClose(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepLB(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepLB(-1); }
      else if ((e.key === 's' || e.key === 'S') && S.lb.idx != null) {
        e.preventDefault();
        var p = S.images[S.lb.idx].p;
        toggleSave(p); toast(S.saved.has(p) ? '已收藏' : '已取消收藏');
      }
      return;
    }

    if (typing) return;

    if (e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault(); openSearch(); return;
    }
    if (e.key === 'r' || e.key === 'R') {
      if (parseRoute().name === 'random') { e.preventDefault(); newBatch(); }
      return;
    }
    if (!sp.hidden && e.key === 'Escape') closeSearch();
  });

  /* ---------- 启动 ---------- */

  function loadJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('script ' + url)); };
      document.head.appendChild(s);
    });
  }

  /* 清单两种格式都吃：优先 data/images.json（走 fetch，可缓存），
     失败时回落到 scripts/build_manifest.py 默认产出的 data/images.js，
     这样定时同步任务不改也能继续更新 */
  function loadData() {
    return loadJSON('data/images.json?v=1')
      .then(function (json) { return json.images || []; })
      .catch(function () {
        return loadScript('data/images.js?v=1').then(function () {
          var d = window.DRESS_DATA;
          if (!d || !Array.isArray(d.images)) throw new Error('清单格式不对');
          return d.images;
        });
      })
      .then(function (rows) {
        if (!rows.length) throw new Error('清单是空的');
        buildIndex(rows);
        return loadJSON('data/changelog.json?v=1')
          .catch(function () {
            return loadScript('data/changelog.js?v=1').then(function () {
              return window.DRESS_CHANGELOG || [];
            });
          });
      });
  }

  /* 探活：并发试各原图节点，取顺位最靠前的可用者；全都连不上就保持默认 */
  function probeOrigin() {
    return new Promise(function (resolve) {
      if (!S.images.length) { resolve(); return; }
      var smallest = 0;
      for (var i = 1; i < S.images.length; i++) {
        if (S.images[i].s < S.images[smallest].s) smallest = i;
      }
      var p = S.images[smallest].p;
      var ok = new Array(ORIGINS.length).fill(false);
      var pending = ORIGINS.length;
      var settled = false;

      function settle() {
        if (settled) return;
        settled = true;
        for (var k = 0; k < ok.length; k++) {
          if (ok[k]) { S.origin = k; break; }
        }
        resolve(S.origin);
      }

      var timer = setTimeout(settle, 3000);
      ORIGINS.forEach(function (_, oi) {
        var probe = new Image();
        probe.onload = function () {
          ok[oi] = true;
          if (oi === 0) { settled = true; clearTimeout(timer); resolve(0); }
          if (--pending === 0) { clearTimeout(timer); settle(); }
        };
        probe.onerror = function () { if (--pending === 0) { clearTimeout(timer); settle(); } };
        probe.src = originUrl(p, oi);
      });
    });
  }

  loadData().then(function (log) {
    window.DRESS_CHANGELOG = Array.isArray(log) ? log : [];

    /* 先把本地状态接上，再画第一屏 —— 顺序错了会让卡片去写还不存在的 Set */
    S.seenList = loadLS(LS_SEEN, []);
    S.seen = new Set(S.seenList);
    S.saved = new Set(loadLS(LS_SAVED, []));

    var boot = $('boot');
    if (boot) boot.remove();
    $('footStats').textContent =
      fmt(S.total) + ' 张 · ' + S.authors + ' 位贡献者 · ' + S.sections + ' 个分区';

    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute('content',
      'Cute-Dress/Dress 开源图集：' + fmt(S.total) + ' 张照片，随机抽 10 张，也可以按分区逛、按作者找。');
    var ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content',
      '从 ' + fmt(S.total) + ' 张照片里随机抽 10 张，也可以按分区逛、按作者找。');

    history.replaceState({ start: true }, '', location.hash || '#/');
    route();

    /* 探活完成后，如果当前定位在单图链接上，重开一次灯箱换成新节点 */
    probeOrigin().then(function () {
      if (parseRoute().name === 'photo') route();
    });
  }).catch(function (err) {
    var boot = $('boot');
    if (boot) {
      boot.textContent = '图片清单加载失败：' + (err && err.message ? err.message : '未知错误') + '。请刷新页面重试。';
    }
  });
})();
