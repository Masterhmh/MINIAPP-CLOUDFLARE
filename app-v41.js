// app-v41.js — Khôi phục giao diện v39 (Hùng phán v40 lỗi 01/01/2027).
// Chỉ giữ: gộp nút Xuất báo cáo + vuốt thẻ Sửa/Xoá làm lại cho rõ nút.
// Không có pill đồng bộ/thẻ gọn/hero thu gọn/tìm kiếm gõ hiện/cài đặt thu gọn.
(function () {
  'use strict';
  function haptic(k) { try { if (typeof window.triggerHaptic === 'function') window.triggerHaptic(k || 'light'); } catch (e) {} }

  // ---------- GỘP NÚT XUẤT BÁO CÁO ----------
  function closeExportSheet() {
    var sh = document.getElementById('v41ExportSheet');
    if (sh) sh.classList.remove('show');
    var ov = document.getElementById('modalOverlay');
    if (ov && !document.querySelector('.modal-sheet.show')) {
      ov.classList.remove('show');
      setTimeout(function () { ov.style.display = 'none'; }, 300);
    }
  }
  function openExportSheet() {
    haptic('light');
    var sh = document.getElementById('v41ExportSheet');
    if (!sh) {
      sh = document.createElement('div');
      sh.id = 'v41ExportSheet';
      sh.className = 'modal-sheet v41-export-sheet';
      sh.innerHTML =
        '<div class="modal-handle"></div>' +
        '<div class="modal-title" style="margin-bottom:6px;">Xuất báo cáo</div>' +
        '<div class="v41-export-sub">Chọn định dạng — xuất đúng kỳ báo cáo đang xem.</div>' +
        '<button type="button" class="v41-export-row" data-fmt="excel"><i class="fas fa-file-excel" style="color:#10B981"></i><span><b>Excel (.xls)</b><small>Giữ mã GD thật, cột như Google Sheet</small></span></button>' +
        '<button type="button" class="v41-export-row" data-fmt="csv"><i class="fas fa-file-csv" style="color:#10B981"></i><span><b>CSV</b><small>Dữ liệu thô theo tháng</small></span></button>' +
        '<button type="button" class="v41-export-row" data-fmt="pdf"><i class="fas fa-file-pdf" style="color:#F43F5E"></i><span><b>PDF</b><small>Báo cáo tổng hợp</small></span></button>' +
        '<button type="button" class="btn-cancel w-full m-0" style="margin-top:10px;">Đóng</button>';
      document.body.appendChild(sh);
      sh.querySelector('.modal-handle').addEventListener('click', closeExportSheet);
      sh.querySelector('.btn-cancel').addEventListener('click', closeExportSheet);
      sh.querySelectorAll('.v41-export-row').forEach(function (row) {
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
    if (typeof orig === 'function' && !orig.__v41) {
      var wrapped = function () { closeExportSheet(); return orig.apply(this, arguments); };
      wrapped.__v41 = true;
      window.closeAllModals = wrapped;
    }
  }

  // ---------- VUỐT THẺ HIỆN SỬA / XOÁ (làm lại) ----------
  // Lỗi v40: thẻ có margin-bottom 12px, wrap cao hơn thẻ nên 2 nút nằm
  // sau thẻ chỉ lộ dải màu ở đáy. Bản này chuyển margin sang wrap, thẻ
  // margin 0, nút cao đúng bằng thẻ, chữ Sửa/Xoá hiện rõ khi vuốt mở.
  var OPEN_X = -144; // 2 nút x 72px
  var swipe = null;
  var openWrap = null;

  function setCardX(card, x, animate) {
    card.style.transition = animate ? 'transform .25s ease' : 'none';
    card.style.transform = x ? 'translateX(' + x + 'px)' : '';
  }
  function closeSwipe(animate) {
    if (!openWrap) return;
    var card = openWrap.querySelector('.tx-card');
    if (card) setCardX(card, 0, animate !== false);
    openWrap.classList.remove('v41-swipe-open');
    openWrap = null;
  }
  function wrapCard(card) {
    if (card.parentElement && card.parentElement.classList.contains('v41-swipe-wrap')) {
      return card.parentElement;
    }
    var cs = window.getComputedStyle(card);
    var wrap = document.createElement('div');
    wrap.className = 'v41-swipe-wrap';
    wrap.style.marginBottom = cs.marginBottom;
    card.parentElement.insertBefore(wrap, card);
    wrap.appendChild(card);
    card.classList.add('v41-swipe-card');
    var actions = document.createElement('div');
    actions.className = 'v41-swipe-actions';
    actions.innerHTML =
      '<button type="button" class="v41-swipe-btn v41-swipe-edit" aria-label="Sửa giao dịch"><i class="fas fa-pen"></i><span>Sửa</span></button>' +
      '<button type="button" class="v41-swipe-btn v41-swipe-del" aria-label="Xoá giao dịch"><i class="fas fa-trash"></i><span>Xoá</span></button>';
    wrap.insertBefore(actions, card); // nút nằm dưới thẻ, lộ ra khi thẻ trượt trái
    function fire(sel) {
      return function (e) {
        e.stopPropagation(); e.preventDefault();
        closeSwipe(false);
        var b = card.querySelector(sel);
        if (b) b.click(); // đúng handler cũ: sửa mở form, xoá vẫn hỏi xác nhận
      };
    }
    actions.querySelector('.v41-swipe-edit').addEventListener('click', fire('.edit-btn'));
    actions.querySelector('.v41-swipe-del').addEventListener('click', fire('.delete-btn'));
    return wrap;
  }

  function initCardSwipe() {
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { swipe = null; return; }
      var t = e.target;
      if (t && t.closest && t.closest('.v41-swipe-btn')) { swipe = null; return; }
      var card = t && t.closest ? t.closest('.tx-card') : null;
      if (!card || card.classList.contains('keyword-group-card')) {
        if (openWrap && !(t.closest && t.closest('.v41-swipe-wrap'))) closeSwipe(true);
        swipe = null; return;
      }
      if (openWrap && !openWrap.contains(card)) closeSwipe(true);
      swipe = {
        card: card, wrap: null,
        startX: e.touches[0].clientX, startY: e.touches[0].clientY,
        x: 0, engaged: false,
        wasOpen: !!(openWrap && openWrap.contains(card))
      };
    }, { passive: true, capture: true });

    document.addEventListener('touchmove', function (e) {
      if (!swipe || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - swipe.startX;
      var dy = e.touches[0].clientY - swipe.startY;
      if (!swipe.engaged) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return; // cuộn dọc
        if (dx > 0 && !swipe.wasOpen) { swipe = null; return; } // vuốt phải: chuyển tab như cũ
        swipe.engaged = true;
        swipe.wrap = wrapCard(swipe.card);
      }
      var base = swipe.wasOpen ? OPEN_X : 0;
      swipe.x = Math.max(OPEN_X, Math.min(0, base + dx));
      setCardX(swipe.card, swipe.x, false);
      swipe.wrap.classList.toggle('v41-swipe-open', swipe.x < -8);
    }, { passive: true, capture: true });

    function endSwipe(e) {
      if (!swipe) return;
      var s = swipe; swipe = null;
      if (!s.engaged) return;
      if (e && e.stopPropagation) e.stopPropagation(); // không chuyển tab
      var open = s.x < OPEN_X / 2;
      setCardX(s.card, open ? OPEN_X : 0, true);
      if (s.wrap) s.wrap.classList.toggle('v41-swipe-open', open);
      openWrap = open ? s.wrap : null;
      if (open) haptic('light');
      s.card.dataset.v41SwipedAt = String(Date.now());
    }
    document.addEventListener('touchend', endSwipe, { passive: true, capture: true });
    document.addEventListener('touchcancel', endSwipe, { passive: true, capture: true });

    // Chạm thẻ đang mở: đóng lại, không mở form sửa
    document.addEventListener('click', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('.tx-card') : null;
      if (!card) return;
      if (card.dataset.v41SwipedAt && Date.now() - Number(card.dataset.v41SwipedAt) < 350) {
        e.stopPropagation(); e.preventDefault();
        delete card.dataset.v41SwipedAt;
        return;
      }
      if (openWrap && openWrap.contains(card)) {
        e.stopPropagation(); e.preventDefault();
        closeSwipe(true);
      }
    }, true);
  }

  function init() { initExport(); initCardSwipe(); }
  if (document.readyState === 'complete') init();
  else document.addEventListener('DOMContentLoaded', init);
  window.__v41Test = { openExportSheet: openExportSheet, wrapCard: wrapCard, OPEN_X: OPEN_X };
})();
