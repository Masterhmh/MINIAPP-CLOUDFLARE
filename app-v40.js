// ============================================================================
// app-v40.js — Nâng cấp giao diện v40 (Hùng chốt 01/01/2027, bỏ mục 3 nút
// chuyển ngày to). Chạy CUỐI CÙNG sau app-v38.js.
// Mục: 1 trạng thái đồng bộ · 5 nút chat không che · 8 nút Xuất gộp ·
// 9 tìm kiếm gõ là hiện · 10 cài đặt thu gọn · 11 vuốt thẻ Sửa/Xoá.
// (Mục 2/4/6 ở app.css + renderTxCard; 7 ở app-reports G6; 12 ở app-core.)
// ============================================================================
(function () {
  'use strict';
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'info'); }
  function haptic(k) { try { if (typeof window.triggerHaptic === 'function') window.triggerHaptic(k || 'light'); } catch (e) {} }

  // ---------- 1) TRẠNG THÁI ĐỒNG BỘ (outbox v38) ----------
  var syncPills = [];
  function syncState() {
    var st = { pending: 0, flushing: false, persisted: true, items: [] };
    try { if (typeof window.__outboxStatus === 'function') st = window.__outboxStatus(); } catch (e) {}
    if (!navigator.onLine) return { cls: 'err', text: st.pending ? ('Mất mạng · chờ ' + st.pending) : 'Mất mạng', st: st };
    if (!st.pending) return { cls: 'ok', text: 'Đã đồng bộ', st: st };
    if (st.flushing) return { cls: 'wait', text: 'Đang đồng bộ ' + st.pending + '…', st: st };
    var tried = (st.items || []).some(function (i) { return (i.attempts || 0) > 0; });
    if (tried || st.persisted === false) return { cls: 'err', text: 'Chưa đồng bộ ' + st.pending + ' · bấm gửi lại', st: st };
    return { cls: 'wait', text: 'Chờ đồng bộ ' + st.pending, st: st };
  }
  function paintSync() {
    var s = syncState();
    syncPills.forEach(function (p) {
      p.dataset.state = s.cls;
      var t = p.querySelector('.v40-sync-text'); if (t) t.textContent = s.text;
      p.setAttribute('aria-label', 'Trạng thái đồng bộ: ' + s.text + '. Bấm để xem hoặc gửi lại');
    });
    return s;
  }
  async function onSyncTap() {
    haptic('light');
    var s = paintSync();
    if (!s.st.pending) { toast('Đã đồng bộ hết — không còn mục nào chờ gửi lên Google Sheet.', 'success'); return; }
    if (!navigator.onLine) { toast('Đang mất mạng — ' + s.st.pending + ' mục vẫn giữ trong hàng chờ, có mạng app tự gửi tiếp.', 'warning'); return; }
    toast('Đang gửi lại ' + s.st.pending + ' mục chờ đồng bộ…', 'info');
    try { if (typeof window.__flushOutbox === 'function') await window.__flushOutbox(); } catch (e) {}
    var after = paintSync();
    if (!after.st.pending) toast('Đã đồng bộ xong tất cả.', 'success');
    else toast('Vẫn còn ' + after.st.pending + ' mục chưa gửi được — app sẽ tự thử lại, dữ liệu không mất.', 'warning');
  }
  function makeSyncPill(extraCls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'v40-sync' + (extraCls ? ' ' + extraCls : '');
    b.innerHTML = '<span class="v40-sync-dot"></span><span class="v40-sync-text">Đã đồng bộ</span>';
    b.addEventListener('click', function (e) { e.stopPropagation(); onSyncTap(); });
    syncPills.push(b);
    return b;
  }
  function initSync() {
    var hero = document.querySelector('#tab1 .hero-card');
    if (hero && !hero.querySelector('.v40-sync')) {
      var pill = makeSyncPill('v40-sync-hero');
      var label = hero.querySelector('.hero-label');
      if (label) hero.insertBefore(pill, label); else hero.appendChild(pill);
    }
    var tab2Head = document.querySelector('#tab2 .section-header');
    if (tab2Head && !tab2Head.querySelector('.v40-sync')) tab2Head.appendChild(makeSyncPill('v40-sync-tab2'));
    paintSync();
    setInterval(paintSync, 2000);
    window.addEventListener('online', paintSync);
    window.addEventListener('offline', paintSync);
    document.addEventListener('visibilitychange', paintSync);
  }

  // ---------- 8) MỘT NÚT XUẤT, CHỌN ĐỊNH DẠNG ----------
  function closeExportSheet() {
    var sh = document.getElementById('v40ExportSheet');
    if (sh) sh.classList.remove('show');
    var ov = document.getElementById('modalOverlay');
    if (ov && !document.querySelector('.modal-sheet.show')) { ov.classList.remove('show'); setTimeout(function () { ov.style.display = 'none'; }, 300); }
  }
  function openExportSheet() {
    haptic('light');
    var sh = document.getElementById('v40ExportSheet');
    if (!sh) {
      sh = document.createElement('div');
      sh.id = 'v40ExportSheet';
      sh.className = 'modal-sheet v40-export-sheet';
      sh.innerHTML =
        '<div class="modal-handle"></div>' +
        '<div class="modal-title" style="margin-bottom:6px;">Xuất báo cáo</div>' +
        '<div class="v40-export-sub">Chọn định dạng — xuất đúng kỳ báo cáo đang xem. Đang ẩn số tiền thì xuất bị chặn như cũ.</div>' +
        '<button type="button" class="v40-export-row" data-fmt="excel"><i class="fas fa-file-excel" style="color:#10B981"></i><span><b>Excel (.xls)</b><small>Giữ mã GD thật, cột như Google Sheet</small></span></button>' +
        '<button type="button" class="v40-export-row" data-fmt="csv"><i class="fas fa-file-csv" style="color:#10B981"></i><span><b>CSV</b><small>Dữ liệu thô theo tháng</small></span></button>' +
        '<button type="button" class="v40-export-row" data-fmt="pdf"><i class="fas fa-file-pdf" style="color:#F43F5E"></i><span><b>PDF</b><small>Báo cáo tổng hợp, xem trước rồi tải/chia sẻ</small></span></button>' +
        '<button type="button" class="btn-cancel w-full m-0" style="margin-top:10px;">Đóng</button>';
      document.body.appendChild(sh);
      sh.querySelector('.modal-handle').addEventListener('click', closeExportSheet);
      sh.querySelector('.btn-cancel').addEventListener('click', closeExportSheet);
      sh.querySelectorAll('.v40-export-row').forEach(function (row) {
        row.addEventListener('click', function () {
          var fmt = row.dataset.fmt;
          closeExportSheet();
          setTimeout(function () {
            if (fmt === 'excel' && typeof window.exportToExcel === 'function') window.exportToExcel();
            else if (fmt === 'csv' && typeof window.exportToCSV === 'function') window.exportToCSV();
            else if (fmt === 'pdf' && typeof window.exportToPDF === 'function') window.exportToPDF();
          }, 60);
        });
      });
    }
    var ov = document.getElementById('modalOverlay');
    if (ov) { ov.style.display = 'block'; requestAnimationFrame(function () { ov.classList.add('show'); }); }
    setTimeout(function () { sh.classList.add('show'); }, 10);
  }
  function initExport() {
    var btn = document.getElementById('exportMenuBtn');
    if (btn) btn.addEventListener('click', openExportSheet);
    // closeAllModals (bấm nền) cũng đóng sheet xuất
    var orig = window.closeAllModals;
    if (typeof orig === 'function' && !orig.__v40) {
      var wrapped = function () { closeExportSheet(); return orig.apply(this, arguments); };
      wrapped.__v40 = true;
      window.closeAllModals = wrapped;
    }
  }

  // ---------- 9) TÌM KIẾM: GÕ LÀ HIỆN ----------
  function initLiveSearch() {
    var input = document.getElementById('searchQuery');
    var scope = document.getElementById('searchScopeYear');
    var btn = document.getElementById('searchTransactionsBtn');
    if (!input || !btn) return;
    var timer = null, lastRun = '';
    function run() {
      var q = input.value.trim();
      var key = q + '|' + (scope ? scope.value : 'all');
      if (!q) {
        lastRun = '';
        var box = document.getElementById('searchResultsContainer');
        if (box) box.innerHTML = '';
        var ph = document.getElementById('placeholderSearch'); if (ph) ph.style.display = 'none';
        var pg = document.getElementById('paginationSearch'); if (pg) pg.style.display = 'none';
        var lbl = document.getElementById('searchCountLabel'); if (lbl) lbl.textContent = '';
        return;
      }
      if (key === lastRun) return;
      var loading = document.getElementById('loadingSearch');
      if (loading && loading.style.display !== 'none' && loading.offsetParent !== null) {
        clearTimeout(timer); timer = setTimeout(run, 450); return; // chờ lượt trước xong, không chồng request
      }
      lastRun = key;
      btn.click(); // đúng đường runSearch v38 (Tất cả / năm có dữ liệu)
    }
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(run, 380);
    });
    if (scope) scope.addEventListener('change', function () { lastRun = ''; clearTimeout(timer); timer = setTimeout(run, 60); });
    // Mở lại tìm kiếm với từ khóa cũ: hiện kết quả ngay, không cần bấm
    var origOpen = window.openSearchModal;
    if (typeof origOpen === 'function' && !origOpen.__v40) {
      var wrappedOpen = function () {
        var r = origOpen.apply(this, arguments);
        if (input.value.trim()) { lastRun = ''; setTimeout(run, 120); }
        return r;
      };
      wrappedOpen.__v40 = true;
      window.openSearchModal = wrappedOpen;
    }
    window.__v40LiveSearchRun = run;
  }

  // ---------- 10) CÀI ĐẶT CHIA MỤC THU GỌN ----------
  function initSettingsCollapse() {
    var page = document.getElementById('settingsPage');
    if (!page) return;
    var titles = page.querySelectorAll('.settings-group-title');
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('v40SettingsOpen') || '{}'); } catch (e) {}
    titles.forEach(function (title, idx) {
      var card = title.nextElementSibling;
      if (!card || !card.classList.contains('settings-card') || title.dataset.v40) return;
      title.dataset.v40 = '1';
      title.classList.add('v40-settings-title');
      var chev = document.createElement('i');
      chev.className = 'fas fa-chevron-down v40-settings-chev';
      title.appendChild(chev);
      var key = 'g' + idx;
      var open = (key in saved) ? !!saved[key] : idx === 0;
      function paint() {
        card.style.display = open ? '' : 'none';
        title.classList.toggle('v40-open', open);
        title.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      title.setAttribute('role', 'button');
      title.addEventListener('click', function () {
        open = !open; haptic('light'); paint();
        saved[key] = open;
        try { localStorage.setItem('v40SettingsOpen', JSON.stringify(saved)); } catch (e) {}
      });
      paint();
    });
  }

  // ---------- 11) VUỐT THẺ HIỆN SỬA/XOÁ (giữ handler cũ) ----------
  // Vuốt trái trên thẻ: thẻ trượt theo tay, lộ 2 nút Sửa/Xoá phía sau;
  // bấm nút = bấm đúng .edit-btn/.delete-btn ẩn của thẻ (cách cũ nguyên vẹn).
  // Chặn lan sang vuốt chuyển tab: handler touchend capture + stopPropagation
  // khi thẻ đã engage; vuốt ngoài thẻ chuyển tab như cũ.
  var swipe = null; // {card, wrap, startX, startY, dx, engaged, wasOpen}
  var openWrap = null;
  function closeSwipe(animate) {
    if (!openWrap) return;
    var card = openWrap.querySelector('.tx-card');
    if (card) { card.style.transition = animate === false ? 'none' : ''; card.style.transform = ''; }
    openWrap.classList.remove('v40-swipe-open');
    openWrap = null;
  }
  function wrapCard(card) {
    if (card.parentElement && card.parentElement.classList.contains('v40-swipe-wrap')) return card.parentElement;
    var wrap = document.createElement('div');
    wrap.className = 'v40-swipe-wrap';
    card.parentElement.insertBefore(wrap, card);
    wrap.appendChild(card);
    var actions = document.createElement('div');
    actions.className = 'v40-swipe-actions';
    actions.innerHTML =
      '<button type="button" class="v40-swipe-btn v40-swipe-edit"><i class="fas fa-pen"></i><span>Sửa</span></button>' +
      '<button type="button" class="v40-swipe-btn v40-swipe-del"><i class="fas fa-trash"></i><span>Xoá</span></button>';
    wrap.appendChild(actions);
    actions.querySelector('.v40-swipe-edit').addEventListener('click', function (e) {
      e.stopPropagation(); closeSwipe(false);
      var b = card.querySelector('.edit-btn'); if (b) b.click();
    });
    actions.querySelector('.v40-swipe-del').addEventListener('click', function (e) {
      e.stopPropagation(); closeSwipe(false);
      var b = card.querySelector('.delete-btn'); if (b) b.click();
    });
    return wrap;
  }
  function initCardSwipe() {
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { swipe = null; return; }
      var card = e.target && e.target.closest ? e.target.closest('.tx-card') : null;
      if (!card || card.classList.contains('keyword-group-card')) {
        if (openWrap && !(e.target.closest && e.target.closest('.v40-swipe-wrap'))) closeSwipe(true);
        swipe = null; return;
      }
      if (openWrap && !openWrap.contains(card)) closeSwipe(true);
      swipe = {
        card: card, wrap: null,
        startX: e.touches[0].clientX, startY: e.touches[0].clientY,
        dx: 0, engaged: false,
        wasOpen: !!(openWrap && openWrap.contains(card))
      };
    }, { passive: true, capture: true });

    document.addEventListener('touchmove', function (e) {
      if (!swipe || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - swipe.startX;
      var dy = e.touches[0].clientY - swipe.startY;
      if (!swipe.engaged) {
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        if (dx > 0 && !swipe.wasOpen) { swipe = null; return; } // vuốt phải từ đóng: để chuyển tab
        swipe.engaged = true;
        swipe.wrap = wrapCard(swipe.card);
        swipe.card.style.transition = 'none';
      }
      var base = swipe.wasOpen ? -132 : 0;
      var x = Math.max(-132, Math.min(0, base + dx));
      swipe.dx = x;
      swipe.card.style.transform = 'translateX(' + x + 'px)';
      swipe.wrap.classList.toggle('v40-swipe-open', x < -8);
    }, { passive: true, capture: true });

    function endSwipe(e) {
      if (!swipe) return;
      var s = swipe; swipe = null;
      if (!s.engaged) return;
      // Thẻ đã nhận vuốt: không cho vuốt chuyển tab (handler body) chạy.
      if (e && e.stopPropagation) e.stopPropagation();
      var open = s.dx < -56;
      s.card.style.transition = '';
      s.card.style.transform = open ? 'translateX(-132px)' : '';
      if (s.wrap) s.wrap.classList.toggle('v40-swipe-open', open);
      openWrap = open ? s.wrap : null;
      if (open) haptic('light');
      // Chặn click tap-to-edit ngay sau vuốt
      s.card.dataset.v40SwipedAt = String(Date.now());
    }
    document.addEventListener('touchend', endSwipe, { passive: true, capture: true });
    document.addEventListener('touchcancel', endSwipe, { passive: true, capture: true });
    document.addEventListener('click', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('.tx-card') : null;
      if (card && card.dataset.v40SwipedAt && Date.now() - Number(card.dataset.v40SwipedAt) < 350) {
        e.stopPropagation(); e.preventDefault();
        delete card.dataset.v40SwipedAt;
      }
    }, true);
  }

  function init() {
    initSync();
    initExport();
    initLiveSearch();
    initSettingsCollapse();
    initCardSwipe();
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    // app-v38 init chờ DOMContentLoaded; v40 cũng chờ để ghi đè sau v38
    if (document.readyState === 'complete') init();
    else document.addEventListener('DOMContentLoaded', init);
  } else document.addEventListener('DOMContentLoaded', init);

  window.__v40Test = { syncState: syncState, paintSync: paintSync, openExportSheet: openExportSheet };
})();
