// app-v42.js — Nền v42 (giao diện v39 + nút Xuất gộp).
// Hùng chốt 01/01/2027: vuốt sửa/xoá icon tròn tinh tế như iPhone Cuộc gọi
// + trạng thái đồng bộ gọn trên thanh hero. Còn lại giữ nguyên v42.
(function () {
  'use strict';
  function haptic(k) { try { if (typeof window.triggerHaptic === 'function') window.triggerHaptic(k || 'light'); } catch (e) {} }

  // ---------- GỘP NÚT XUẤT BÁO CÁO ----------
  function closeExportSheet() {
    var sh = document.getElementById('v42ExportSheet');
    if (sh) sh.classList.remove('show');
    var ov = document.getElementById('modalOverlay');
    if (ov && !document.querySelector('.modal-sheet.show')) {
      ov.classList.remove('show');
      setTimeout(function () { ov.style.display = 'none'; }, 300);
    }
  }
  function openExportSheet() {
    haptic('light');
    var sh = document.getElementById('v42ExportSheet');
    if (!sh) {
      sh = document.createElement('div');
      sh.id = 'v42ExportSheet';
      sh.className = 'modal-sheet v42-export-sheet';
      sh.innerHTML =
        '<div class="modal-handle"></div>' +
        '<div class="modal-title" style="margin-bottom:6px;">Xuất báo cáo</div>' +
        '<div class="v42-export-sub">Chọn định dạng — xuất đúng kỳ báo cáo đang xem.</div>' +
        '<button type="button" class="v42-export-row" data-fmt="excel"><i class="fas fa-file-excel" style="color:#10B981"></i><span><b>Excel (.xls)</b><small>Giữ mã GD thật, cột như Google Sheet</small></span></button>' +
        '<button type="button" class="v42-export-row" data-fmt="csv"><i class="fas fa-file-csv" style="color:#10B981"></i><span><b>CSV</b><small>Dữ liệu thô theo tháng</small></span></button>' +
        '<button type="button" class="v42-export-row" data-fmt="pdf"><i class="fas fa-file-pdf" style="color:#F43F5E"></i><span><b>PDF</b><small>Báo cáo tổng hợp</small></span></button>' +
        '<button type="button" class="btn-cancel w-full m-0" style="margin-top:10px;">Đóng</button>';
      document.body.appendChild(sh);
      sh.querySelector('.modal-handle').addEventListener('click', closeExportSheet);
      sh.querySelector('.btn-cancel').addEventListener('click', closeExportSheet);
      sh.querySelectorAll('.v42-export-row').forEach(function (row) {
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
    var orig = window.closeAllModals;
    if (typeof orig === 'function' && !orig.__v42) {
      var wrapped = function () { closeExportSheet(); return orig.apply(this, arguments); };
      wrapped.__v42 = true;
      window.closeAllModals = wrapped;
    }
  }

  // ---------- VUỐT THẺ HIỆN SỬA / XOÁ (làm lại) ----------
  // Lỗi v40: thẻ có margin-bottom 12px, wrap cao hơn thẻ nên 2 nút nằm
  // sau thẻ chỉ lộ dải màu ở đáy. Bản này chuyển margin sang wrap, thẻ
  // margin 0, nút cao đúng bằng thẻ, chữ Sửa/Xoá hiện rõ khi vuốt mở.
  var OPEN_X = -136; // 2 nút tròn 52px + khoảng cách, như iPhone Cuộc gọi
  var swipe = null;
  var openWrap = null;

  function setBtnProg(wrap, x) {
    if (!wrap || !wrap.__btns) return;
    var p = Math.max(0, Math.min(1, -x / -OPEN_X));
    if (Math.abs(p - (wrap.__p || 0)) < 0.01 && p !== 0 && p !== 1) return;
    wrap.__p = p;
    var sc = 'translate3d(0,0,0) scale(' + (0.55 + 0.45 * p).toFixed(3) + ')';
    for (var i = 0; i < wrap.__btns.length; i++) {
      wrap.__btns[i].style.opacity = p.toFixed(3);
      wrap.__btns[i].style.transform = sc;
    }
  }
  function setCardX(card, x, animate) {
    // v46: chỉ ghi transform khi kéo (GPU), không đụng class/CSS-var mỗi
    // touchmove — var trên wrap làm invalid cả subtree, gây khựng.
    if (animate) card.style.transition = 'transform .38s cubic-bezier(.22,1,.36,1)';
    // !important để thắng .tx-card:active{transform:scale(.99)!important}
    if (x) card.style.setProperty('transform', 'translate3d(' + x + 'px,0,0)', 'important');
    else card.style.removeProperty('transform');
    var wrap = card.parentElement;
    if (wrap && wrap.classList.contains('v42-swipe-wrap')) setBtnProg(wrap, x);
  }
  function openSwipeWrap(wrap, card) {
    if (openWrap && openWrap !== wrap) closeSwipe(true);
    setCardX(card, OPEN_X, true);
    openWrap = wrap;
    card.dataset.v42SwipedAt = String(Date.now());
    haptic('medium');
  }
  function closeSwipe(animate) {
    if (!openWrap) return;
    var card = openWrap.querySelector('.tx-card');
    if (card) setCardX(card, 0, animate !== false);
    openWrap.classList.remove('v42-swipe-open');
    openWrap = null;
  }
  function wrapCard(card) {
    if (card.parentElement && card.parentElement.classList.contains('v42-swipe-wrap')) {
      return card.parentElement;
    }
    var cs = window.getComputedStyle(card);
    var wrap = document.createElement('div');
    wrap.className = 'v42-swipe-wrap';
    wrap.style.marginBottom = cs.marginBottom;
    card.parentElement.insertBefore(wrap, card);
    wrap.appendChild(card);
    card.classList.add('v42-swipe-card');
    var actions = document.createElement('div');
    actions.className = 'v42-swipe-actions';
    actions.innerHTML =
      '<button type="button" class="v42-swipe-btn v42-swipe-edit" aria-label="Sửa giao dịch" title="Sửa"><i class="fas fa-pen"></i></button>' +
      '<button type="button" class="v42-swipe-btn v42-swipe-del" aria-label="Xoá giao dịch" title="Xoá"><i class="fas fa-trash"></i></button>';
    wrap.insertBefore(actions, card); // nút nằm dưới thẻ, lộ ra khi thẻ trượt trái
    wrap.__btns = actions.querySelectorAll('.v42-swipe-btn'); wrap.__p = 0;
    function fire(sel) {
      return function (e) {
        e.stopPropagation(); e.preventDefault();
        closeSwipe(false);
        var b = card.querySelector(sel);
        if (b) b.click(); // đúng handler cũ: sửa mở form, xoá vẫn hỏi xác nhận
      };
    }
    actions.querySelector('.v42-swipe-edit').addEventListener('click', fire('.edit-btn'));
    actions.querySelector('.v42-swipe-del').addEventListener('click', fire('.delete-btn'));
    return wrap;
  }


  // ---------- MENU ẤN GIỮ KIỂU iOS ----------
  var ctxMenu=null;
  function closeContextMenu(){
    if(!ctxMenu) return;
    var m=ctxMenu; ctxMenu=null;
    m.classList.remove('show');
    setTimeout(function(){ if(m.parentNode) m.parentNode.removeChild(m); },260);
  }
  function openContextMenu(card){
    closeContextMenu(); closeSwipe(true); haptic('medium');
    var r=card.getBoundingClientRect();
    var ov=document.createElement('div');
    ov.className='v45-ctx-overlay';
    ov.setAttribute('role','dialog'); ov.setAttribute('aria-label','Tuỳ chọn giao dịch');
    var box=document.createElement('div'); box.className='v45-ctx-box';
    var clone=card.cloneNode(true);
    clone.classList.add('v45-ctx-card'); clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach(function(n){n.removeAttribute('id');});
    var menu=document.createElement('div'); menu.className='v45-ctx-menu';
    menu.innerHTML=
      '<button type="button" class="v45-ctx-item" data-act="edit"><i class="fas fa-pen"></i><span>Sửa</span></button>'+
      '<div class="v45-ctx-sep"></div>'+
      '<button type="button" class="v45-ctx-item is-danger" data-act="delete"><i class="fas fa-trash"></i><span>Xoá</span></button>';
    box.appendChild(clone); box.appendChild(menu); ov.appendChild(box);
    document.body.appendChild(ov); ctxMenu=ov;
    // Đặt hộp menu ngay dưới thẻ; thiếu chỗ thì đưa lên trên thẻ
    var menuH=124, gap=12, margin=16;
    var top=r.top;
    if(r.bottom+gap+menuH>window.innerHeight-margin) top=Math.max(margin, r.bottom-r.height-gap-menuH);
    box.style.left=Math.max(margin,Math.min(r.left,window.innerWidth-r.width-margin))+'px';
    box.style.top=top+'px'; box.style.width=r.width+'px';
    box.style.transformOrigin='50% '+(top<r.top?'100%':'0%');
    requestAnimationFrame(function(){ ov.classList.add('show'); });
    ov.addEventListener('click',function(e){ if(e.target===ov) closeContextMenu(); });
    menu.querySelectorAll('.v45-ctx-item').forEach(function(btn){
      btn.addEventListener('click',function(e){
        e.stopPropagation(); e.preventDefault();
        var sel=btn.dataset.act==='edit'?'.edit-btn':'.delete-btn';
        closeContextMenu();
        setTimeout(function(){ var b=card.querySelector(sel); if(b) b.click(); },120);
      });
    });
    card.dataset.v42SwipedAt=String(Date.now());
  }

  function initCardSwipe() {
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { swipe = null; return; }
      var t = e.target;
      if (t && t.closest && t.closest('.v42-swipe-btn')) { swipe = null; return; }
      var card = t && t.closest ? t.closest('.tx-card') : null;
      if (!card || card.classList.contains('keyword-group-card')) {
        if (openWrap && !(t.closest && t.closest('.v42-swipe-wrap'))) closeSwipe(true);
        swipe = null; return;
      }
      if (openWrap && !openWrap.contains(card)) closeSwipe(true);
      // v46: bọc thẻ ngay lúc chạm xuống, không chèn DOM giữa lúc đang kéo
      var preWrap = wrapCard(card);
      swipe = {
        card: card, wrap: preWrap, raf: 0, pendingX: null, dir: 0,
        startX: e.touches[0].clientX, startY: e.touches[0].clientY,
        x: 0, engaged: false, longPressed: false,
        lastX: e.touches[0].clientX, lastT: Date.now(), vx: 0,
        wasOpen: !!(openWrap && openWrap.contains(card))
      };
      var sRef = swipe;
      sRef.longTimer = setTimeout(function () {
        if (swipe !== sRef || sRef.engaged || sRef.wasOpen) return;
        sRef.longPressed = true;
        openContextMenu(sRef.card);
      }, 450);
    }, { passive: true, capture: true });

    document.addEventListener('touchmove', function (e) {
      if (!swipe || e.touches.length !== 1) return;
      var cx = e.touches[0].clientX, cy = e.touches[0].clientY;
      var dx = cx - swipe.startX, dy = cy - swipe.startY;
      var nowT = Date.now();
      if (nowT > swipe.lastT) {
        var v = (cx - swipe.lastX) / (nowT - swipe.lastT);
        swipe.vx = swipe.vx * 0.6 + v * 0.4; // làm mượt vận tốc, tránh snap giật
      }
      swipe.lastX = cx; swipe.lastT = nowT;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimeout(swipe.longTimer);
      if (swipe.longPressed) return;
      if (!swipe.engaged) {
        if (swipe.dir === 2) return; // đã khoá cuộn dọc
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.2) { swipe.dir = 2; return; }
        if (Math.abs(dx) < 6) return;
        if (dx > 0 && !swipe.wasOpen) { clearTimeout(swipe.longTimer); swipe.dir = 2; return; }
        swipe.engaged = true; swipe.dir = 1;
        swipe.card.style.transition = 'none';
        swipe.card.classList.add('v46-dragging');
        // Bù quãng ngưỡng 6px để thẻ không nhảy một nhịp khi bắt đầu kéo
        swipe.startX += dx > 0 ? 6 : -6;
        dx = cx - swipe.startX;
      }
      if (e.cancelable) e.preventDefault(); // khoá cuộn dọc/chuyển tab khi đã kéo ngang
      var base = swipe.wasOpen ? OPEN_X : 0;
      var raw = base + dx;
      swipe.x = raw < OPEN_X ? OPEN_X + (raw - OPEN_X) * 0.35 : Math.min(0, raw);
      swipe.pendingX = swipe.x;
      if (!swipe.raf) {
        var sRef2 = swipe;
        swipe.raf = requestAnimationFrame(function () {
          sRef2.raf = 0;
          if (sRef2.pendingX !== null) { setCardX(sRef2.card, sRef2.pendingX, false); sRef2.pendingX = null; }
        });
      }
    }, { passive: false, capture: true });

    function endSwipe(e) {
      if (!swipe) return;
      var s = swipe; swipe = null;
      clearTimeout(s.longTimer);
      if (s.longPressed) { if (e && e.stopPropagation) e.stopPropagation(); return; }
      if (!s.engaged) return;
      if (s.raf) cancelAnimationFrame(s.raf);
      s.card.classList.remove('v46-dragging');
      if (e && e.stopPropagation) e.stopPropagation(); // không chuyển tab
      // Snap theo vị trí + vận tốc ngón tay như iOS
      var open = s.vx < -0.35 ? true : (s.vx > 0.35 ? false : s.x < OPEN_X * 0.42);
      setCardX(s.card, open ? OPEN_X : 0, true);
      if (s.wrap) { s.wrap.classList.toggle('v42-swipe-open', open); setBtnProg(s.wrap, open ? OPEN_X : 0); }
      openWrap = open ? s.wrap : null;
      if (open) haptic('light');
      s.card.dataset.v42SwipedAt = String(Date.now());
    }
    document.addEventListener('touchend', endSwipe, { passive: true, capture: true });
    document.addEventListener('touchcancel', endSwipe, { passive: true, capture: true });

    // Chạm thẻ đang mở: đóng lại, không mở form sửa
    document.addEventListener('click', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('.tx-card') : null;
      if (!card) return;
      if (card.dataset.v42SwipedAt && Date.now() - Number(card.dataset.v42SwipedAt) < 350) {
        e.stopPropagation(); e.preventDefault();
        delete card.dataset.v42SwipedAt;
        return;
      }
      if (openWrap && openWrap.contains(card)) {
        e.stopPropagation(); e.preventDefault();
        closeSwipe(true);
      }
    }, true);
  }

  // ---------- TRẠNG THÁI ĐỒNG BỘ CẠNH TIÊU ĐỀ DANH SÁCH ----------
  var syncPill = null;
  function renderSync() {
    if (!syncPill) return;
    var st = { pending: 0, flushing: false };
    try { if (typeof window.__outboxStatus === 'function') st = window.__outboxStatus(); } catch (e) {}
    var pending = st.pending || 0;
    var state = pending === 0 ? 'ok' : (st.flushing ? 'busy' : 'wait');
    var label = state === 'ok' ? 'Đã đồng bộ' : (state === 'busy' ? 'Đang đồng bộ' + (pending > 1 ? ' ' + pending : '') : 'Chưa đồng bộ ' + pending);
    syncPill.className = 'v42-sync-pill is-' + state;
    syncPill.innerHTML = '<span class="v42-sync-dot"></span><span>' + label + '</span>';
    syncPill.setAttribute('aria-label', label + (pending ? ' — bấm để gửi lại' : ''));
  }
  function initSyncPill() {
    // v50 (Hùng chọn phương án 1): pill cạnh tiêu đề GIAO DỊCH TRONG NGÀY,
    // bỏ dòng pill riêng trên hero.
    var head = document.querySelector('#tab1 > .section-header');
    if (!head || document.getElementById('v42SyncPill')) return;
    syncPill = document.createElement('button');
    syncPill.type = 'button';
    syncPill.id = 'v42SyncPill';
    syncPill.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      haptic('light');
      try { if (typeof window.__flushOutbox === 'function') window.__flushOutbox(); } catch (err) {}
      setTimeout(renderSync, 60);
    });
    head.appendChild(syncPill);
    renderSync();
    setInterval(renderSync, 1500);
    document.addEventListener('visibilitychange', renderSync);
    window.addEventListener('online', renderSync);
    window.addEventListener('offline', renderSync);
  }

  // ---------- NGÂN SÁCH: giữ nguyên vị trí, chỉ hiện bàn phím ----------
  // v48 (Hùng chốt): bấm ô nhập tiền thì trang đứng yên, chỉ bàn phím số
  // hiện lên. Chỉ khi ô thật sự bị bàn phím che (đáy ô vượt đáy vùng
  // nhìn thấy) hoặc chui dưới header dính mới cuộn TỐI THIỂU vừa đủ
  // thấy ô — không đưa ô sát header như v47.
  function scrollFieldIntoView(el) {
    var page = el.closest ? el.closest('.fullscreen-page') : null;
    var doScroll = function () {
      try {
        var header = page ? page.querySelector('.fs-header') : null;
        var headerBottom = header ? header.getBoundingClientRect().bottom : 0;
        var vv = window.visualViewport;
        var viewBottom = vv ? (vv.offsetTop + vv.height) : window.innerHeight;
        var rect = el.getBoundingClientRect();
        var delta = 0;
        if (rect.bottom > viewBottom - 12) delta = rect.bottom - (viewBottom - 12);
        else if (rect.top < headerBottom + 8) delta = rect.top - (headerBottom + 8);
        if (!delta) return; // ô đã nhìn thấy: giữ nguyên vị trí trang
        if (page) page.scrollBy({ top: delta, behavior: 'smooth' });
        else window.scrollBy({ top: delta, behavior: 'smooth' });
      } catch (e) {}
    };
    // Chờ bàn phím hiện xong mới xét; ô đã thấy thì không cuộn gì cả.
    setTimeout(doScroll, 350);
    if (window.visualViewport && !el.__vvBound) {
      el.__vvBound = true;
      window.visualViewport.addEventListener('resize', function () {
        if (document.activeElement === el) setTimeout(doScroll, 60);
      });
    }
  }
  function initBudgetField() {
    var amt = document.getElementById('budgetAmount');
    if (amt) {
      amt.setAttribute('autocomplete', 'off');
      amt.addEventListener('input', function () {
        var raw = amt.value.replace(/\s/g, '');
        if (/^\d+$/.test(raw)) {
          var grouped = raw.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          if (grouped !== amt.value) amt.value = grouped;
        }
      });
    }
    // Mọi ô nhập trong Cài đặt: focus là cuộn vào vùng nhìn thấy
    document.querySelectorAll('#settingsPage input[type="text"], #settingsPage input:not([type])').forEach(function (el) {
      el.addEventListener('focus', function () { scrollFieldIntoView(el); });
    });
  }

  // ---------- v51: CÀI ĐẶT THU GỌN 3 MỤC, NHỚ MỤC ĐANG MỞ ----------
  function initSettingsGroups() {
    var KEY = 'hmh_settings_groups_v51';
    var state = {};
    try { state = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { state = {}; }
    document.querySelectorAll('#settingsPage .v51-group-toggle').forEach(function (btn) {
      var name = btn.getAttribute('data-v51-group');
      var card = document.querySelector('#settingsPage .v51-group-card[data-v51-card="' + name + '"]');
      if (!card) return;
      function apply(open) {
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        card.classList.toggle('v51-closed', !open);
      }
      apply(state[name] !== false);
      btn.addEventListener('click', function () {
        var open = btn.getAttribute('aria-expanded') !== 'true';
        apply(open);
        state[name] = open;
        try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
      });
    });
  }
  function init() {
    initExport(); initCardSwipe(); initSyncPill(); initBudgetField(); initSettingsGroups();
    document.addEventListener('contextmenu', function (e) {
      if (e.target && e.target.closest && e.target.closest('.tx-card')) e.preventDefault();
    });
  }
  if (document.readyState === 'complete') init();
  else document.addEventListener('DOMContentLoaded', init);
  window.__v42Test = { openExportSheet: openExportSheet, wrapCard: wrapCard, OPEN_X: OPEN_X, renderSync: renderSync, openContextMenu: openContextMenu, closeContextMenu: closeContextMenu };
})();

/* v55: sparkline hero tu giao dich that trong ngay (cong don chi tieu) */
(function () {
  function draw() {
    var svg = document.getElementById('v55Spark');
    var box = document.getElementById('transactionsContainer');
    if (!svg || !box) return;
    var vals = [];
    box.querySelectorAll('.tx-amount').forEach(function (el) {
      var n = parseInt((el.textContent || '').replace(/[^\d]/g, ''), 10);
      if (!isNaN(n)) vals.push(el.classList.contains('income') ? -n : n);
    });
    if (vals.length < 2) { svg.innerHTML = ''; return; }
    var cum = [], s = 0;
    vals.forEach(function (v) { s += v; cum.push(s); });
    var max = Math.max.apply(null, cum.concat([1])), min = Math.min.apply(null, cum.concat([0]));
    var pts = cum.map(function (v, i) {
      var x = (i / (cum.length - 1)) * 320;
      var y = 40 - ((v - min) / Math.max(1, max - min)) * 34;
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    svg.innerHTML = '<polyline points="' + pts.join(' ') + '" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<polygon points="0,44 ' + pts.join(' ') + ' 320,44" fill="currentColor" opacity=".14"/>';
  }
  function boot() {
    draw();
    var box = document.getElementById('transactionsContainer');
    if (box && window.MutationObserver) new MutationObserver(draw).observe(box, { childList: true, subtree: true });
  }
  if (document.readyState === 'complete') boot();
  else document.addEventListener('DOMContentLoaded', boot);
})();
