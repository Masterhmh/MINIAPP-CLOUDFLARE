// ============================================================================
// app-v38.js — PHẦN B v38 (nạp CUỐI CÙNG, sau app-upgrade.js)
// ----------------------------------------------------------------------------
// Tính năng mới nằm gọn trong file này + UI tối thiểu trong index.html.
// KHÔNG sửa app-crud.js / app-core.js / functions / sw.js (agent khác phụ
// trách; sw.js cần agent chính thêm './app-v38.js' vào APP_SHELL + bump
// CACHE_VERSION khi push gộp).
//
// 1) Tìm kiếm: phạm vi Tất cả / năm chỉ định, bỏ dấu tiếng Việt, khớp nội
//    dung/ghi chú/danh mục/loại/mã/ngày/số tiền. Tải theo năm qua
//    secureFetch('/transactions/{năm}.json') (fetchYearData của
//    app-upgrade.js, đổ vào monthDataCache dùng chung).
// 2) Báo cáo xuyên năm: bounds điều hướng quét cả năm trước (app-upgrade.js)
//    nên tháng 1 lùi được tháng 12 năm trước; tuần ISO biên năm đúng
//    (app-reports.js); Tùy chọn khoảng tháng xuyên năm (chọn năm bắt đầu/
//    kết thúc); export chặn khi cachedChartData không khớp kỳ đang chọn.
// 3) Ngân sách danh mục: trần tháng/danh mục, localStorage + đồng bộ
//    Firebase /budgets.json qua secureFetch; cảnh báo 80%/100%.
// 4) Nhập nhanh: tiền xử lý 2ty/500ng/không dấu/dấu câu TRƯỚC parser gốc
//    (app-crud.js không sửa) + gợi ý danh mục từ từ khóa (bỏ dấu) và lịch
//    sử giao dịch gần đây khi parser gốc không khớp từ khóa.
// 5) Ảnh tổng kết năm (canvas) tải/chia sẻ.
// 6) Xuất Excel .xls (bảng HTML — không có thư viện xlsx trong repo; Excel/
//    Google Sheets mở được, giữ mã GD thật, cột như Sheet).
// 7) Nhắc ghi chi tiêu cuối ngày trong app (giờ cấu hình, mặc định 21:00).
//    Nhắc qua bot Telegram khi app đóng nằm NGOÀI repo này (Worker/bot cần
//    cấu hình riêng) — miniapp không tự gửi được khi đã đóng.
// 8) Đối chiếu miniapp ↔ Sheet: code hiện tại KHÔNG có action đọc giao dịch
//    từ Sheet (chỉ getKeywords/getCategories/backupTelegram + ghi
//    add/update/deleteTransaction...). Nút đối chiếu thử đúng 1 action đọc
//    ứng viên và kiểm chứng hình dạng dữ liệu chặt chẽ; không đạt thì báo
//    rõ điểm chặn + đặc tả action GAS cần bổ sung, không bịa kết quả. Khi
//    đọc được: liệt kê thiếu/thừa, bù phần thiếu chỉ sau xác nhận, qua
//    postToSheetWithRetry sẵn có.
// ============================================================================
(function () {
  'use strict';

  // ---------------- tiện ích thuần (test được) ----------------
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
  }
  function esc(s) {
    if (typeof escapeHTML === 'function') return escapeHTML(String(s == null ? '' : s));
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, type) { try { if (typeof showToast === 'function') showToast(msg, type || 'info'); } catch (e) {} }
  function haptic(k) { try { if (typeof triggerHaptic === 'function') triggerHaptic(k || 'light'); } catch (e) {} }
  function money(n) {
    try {
      var f = window.formatCurrencyWithUnit(Math.abs(Math.round(Number(n) || 0)));
      return (Number(n) < 0 ? '−' : '') + f.val + f.unit;
    } catch (e) { return (Math.round(Number(n) || 0)).toLocaleString('vi-VN') + ' ₫'; }
  }
  function txDateKey(t) {
    var p = String((t && t.date) || '').split('/');
    if (p.length !== 3) return 0;
    return (parseInt(p[2], 10) || 0) * 10000 + (parseInt(p[1], 10) || 0) * 100 + (parseInt(p[0], 10) || 0);
  }
  function parseDMY(s) {
    var p = String(s || '').split('/');
    if (p.length !== 3) return null;
    return { d: parseInt(p[0], 10), m: parseInt(p[1], 10), y: parseInt(p[2], 10) };
  }

  // Tìm kiếm: mỗi từ phải khớp (bỏ dấu) trong nội dung/ghi chú/danh mục/
  // loại/mã/ngày, HOẶC là số tiền đúng bằng amount (50k, 1tr5, 50.000...).
  function searchMatch(tx, rawQuery) {
    var terms = norm(rawQuery).split(' ').filter(Boolean);
    if (!terms.length) return false;
    var hay = norm([tx.content, tx.note, tx.category, tx.type, tx.id, tx.date].join(' '));
    var words = hay.split(' ');
    var amount = Math.abs(Number(tx.amount) || 0);
    return terms.every(function (term) {
      // Khớp đầu từ (tránh "an uong" khớp oan "luong thang"); truy vấn
      // 1 từ vẫn cho khớp chuỗi con như tìm kiếm cũ.
      if (words.some(function (w) { return w.indexOf(term) === 0; })) return true;
      if (terms.length === 1 && hay.indexOf(term) !== -1) return true;
      try {
        var n = (typeof window.parseNumber === 'function') ? window.parseNumber(term) : null;
        if (n !== null && n > 0 && n === amount) return true;
      } catch (e) {}
      return false;
    });
  }
  function filterSearch(txs, rawQuery) {
    return (txs || []).filter(function (t) { return t && searchMatch(t, rawQuery); })
      .sort(function (a, b) {
        var dk = txDateKey(b) - txDateKey(a);
        if (dk) return dk;
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
  }

  // Nhập nhanh: tiền xử lý KHÔNG phá parser gốc — chỉ đổi các dạng parser
  // gốc chưa hiểu sang dạng nó đã hiểu (2ty -> 2000tr, 500ng -> 500k),
  // bỏ dấu câu thừa, tách đoạn theo ';'. 1m5/1tr4/50k giữ nguyên.
  function qePreprocess(text) {
    var t = String(text || '');
    // loại giao dịch không dấu ở đầu đoạn/dòng
    t = t.replace(/(^|\n)\s*thu\s+nhap\b/gi, '$1thu nhập');
    t = t.replace(/(^|\n)\s*chi\s+tieu\b/gi, '$1chi tiêu');
    // dạng X<đơn vị>Y cho tỷ/nghìn viết tắt: 1ty5, 1ng5 (parser gốc chỉ có m/tr/k/nghìn/triệu)
    t = t.replace(/(\d+)\s*(?:ty|tỷ|ti)\s*(\d+)(?![0-9a-zà-ỹ])/gi, function (_, a, b) {
      return String(Math.round(parseFloat(a + '.' + b) * 1000)) + 'tr';
    });
    t = t.replace(/(\d+)\s*ng\s*(\d+)(?![0-9a-zà-ỹ])/gi, '$1k$2');
    // 2ty / 2 tỷ / 1,5ty -> ...tr ; 500ng / 500 ngàn / 500 nghìn(giữ) -> 500k
    t = t.replace(/(\d+(?:[.,]\d+)?)\s*(?:ty|tỷ|ti)(?![0-9a-zà-ỹ])/gi, function (_, a) {
      return String(Math.round(parseFloat(a.replace(',', '.')) * 1000)) + 'tr';
    });
    t = t.replace(/(\d+(?:[.,]\d+)?)\s*(?:ng|ngàn|ngan)(?![0-9a-zà-ỹ])/gi, '$1k');
    // dấu câu: ';'/'•' tách khoản như xuống dòng; ',' ':' ';' dính sau số
    // tiền và '!' '?' cuối đoạn là dấu câu, không phải nội dung.
    t = t.replace(/[;•]/g, '\n');
    // ':' phân cách nội dung/số tiền bỏ đi, nhưng giữ giờ dạng 12:30
    t = t.replace(/\s*:\s*/g, function (m, off, str) {
      var prev = str.charAt(off - 1), next = str.charAt(off + m.length);
      return (/\d/.test(prev) && /\d/.test(next)) ? ':' : ' ';
    });
    t = t.replace(/(\d(?:[\d.,]*\d)?\s*(?:k|tr|m|nghìn|triệu|đ|₫)?)\s*[,;:](?=\s|$)/gi, '$1 ');
    t = t.replace(/[!?]+(?=\s|$)/g, '');
    t = t.replace(/(^|\n)\s*[-–—:]\s+/g, '$1');
    return t;
  }

  // Gợi ý danh mục: (a) từ khóa bỏ dấu khớp nội dung bỏ dấu; (b) lịch sử
  // gần đây: nội dung trùng/khớp nhiều từ nhất -> danh mục của giao dịch đó.
  function suggestCategory(content, entries, history) {
    var c = norm(content);
    if (!c) return '';
    var best = '', bestScore = 0;
    (entries || []).forEach(function (e) {
      if (!e || !e.category) return;
      String(e.keywords || '').split(',').forEach(function (kw) {
        var k = norm(kw);
        if (!k) return;
        var re = new RegExp('(^|\\s)' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)');
        if (re.test(c)) {
          var score = k.split(' ').length * 10 + k.length / 100;
          if (score > bestScore) { bestScore = score; best = String(e.category).trim(); }
        }
      });
    });
    if (best) return best;
    var cWords = {};
    c.split(' ').forEach(function (w) { if (w.length >= 2) cWords[w] = true; });
    var histBest = '', histScore = 0;
    (history || []).forEach(function (t) {
      if (!t || !t.category) return;
      var hc = norm(t.content);
      if (!hc) return;
      var score = 0;
      if (hc === c) score = 100;
      else {
        var shared = 0, total = 0;
        hc.split(' ').forEach(function (w) {
          if (w.length < 2) return;
          total++;
          if (cWords[w]) shared++;
        });
        if (total && shared) score = shared * 10 - Math.abs(total - Object.keys(cWords).length);
      }
      // lịch sử đưa vào theo thứ tự mới -> cũ: hòa thì giữ bản mới hơn (gặp trước)
      if (score > histScore) { histScore = score; histBest = String(t.category).trim(); }
    });
    return histScore >= 10 ? histBest : '';
  }

  // Kỳ đang chọn (để đối chiếu cachedChartData trước khi export)
  function customRangeFromUI() {
    var sm = document.getElementById('startMonth'), em = document.getElementById('endMonth');
    var sy = document.getElementById('startYear'), ey = document.getElementById('endYear');
    var curY = new Date().getFullYear();
    return {
      startMonth: sm ? parseInt(sm.value, 10) || 1 : 1,
      endMonth: em ? parseInt(em.value, 10) || 1 : 1,
      startYear: sy ? parseInt(sy.value, 10) || curY : curY,
      endYear: ey ? parseInt(ey.value, 10) || curY : curY
    };
  }
  function rangeKey(sy, sm, ey, em) {
    return sy + '-' + String(sm).padStart(2, '0') + '_' + ey + '-' + String(em).padStart(2, '0');
  }
  // cachedChartData.periodStr có 3 dạng: tuần '2026-W53', tháng '2027-01',
  // custom cũ '1-12-2027' (loadCustomReport), custom v38 '2026-11_2027-02'.
  function cachedPeriodKey(cached) {
    if (!cached) return null;
    if (cached.__v38Key) return cached.__v38Key;
    var ps = String(cached.periodStr || '');
    if (/^\d{4}-W\d{2}$/.test(ps)) return 'weekly:' + ps;
    if (/^\d{4}-\d{2}$/.test(ps)) return 'monthly:' + ps;
    var m = ps.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (m) return 'range:' + rangeKey(+m[3], +m[1], +m[3], +m[2]);
    if (/^\d{4}-\d{2}_\d{4}-\d{2}$/.test(ps)) return 'range:' + ps;
    return null;
  }
  function expectedPeriodKey() {
    var mode = (typeof currentFilterMode !== 'undefined') ? currentFilterMode : '';
    var apd = (typeof activePeriodDate !== 'undefined' && activePeriodDate) ? activePeriodDate : new Date();
    if (mode === 'weekly') {
      return 'weekly:' + ((typeof formatWeekInput === 'function') ? formatWeekInput(apd) : '');
    }
    if (mode === 'monthly') {
      return 'monthly:' + apd.getFullYear() + '-' + String(apd.getMonth() + 1).padStart(2, '0');
    }
    if (mode === 'yearly') return 'range:' + rangeKey(apd.getFullYear(), 1, apd.getFullYear(), 12);
    if (mode === 'custom') {
      var r = customRangeFromUI();
      return 'range:' + rangeKey(r.startYear, r.startMonth, r.endYear, r.endMonth);
    }
    return null;
  }

  // ---------------- CSS tối thiểu cho UI v38 ----------------
  function injectCss() {
    if (document.getElementById('v38-css')) return;
    var st = document.createElement('style');
    st.id = 'v38-css';
    st.textContent = [
      '.v38-row{display:flex;gap:8px;flex-wrap:wrap;box-sizing:border-box}',
      '.v38-row>*{min-width:0;box-sizing:border-box}',
      '#customFilterContainer{flex-wrap:wrap}',
      '#customFilterContainer select.field-input{flex:1 1 56px;min-width:0;padding-left:8px !important;padding-right:18px !important;font-size:15px;background-position:right 4px center !important;background-size:12px !important}',
      '#customFilterContainer .filter-separator{flex:0 0 auto}',
      '.v38-strip{margin:0 0 12px;padding:10px 12px;border-radius:12px;font-size:.82rem;line-height:1.5;background:var(--bg-card);border:1px solid var(--border-color);box-sizing:border-box;overflow-wrap:anywhere}',
      '.v38-strip .v38-warn{color:#D97706;font-weight:700}',
      '.v38-strip .v38-over{color:#E11D48;font-weight:700}',
      '.v38-banner{margin:0 0 12px;padding:12px;border-radius:12px;background:var(--bg-card);border:1px solid var(--border-color);font-size:.88rem;line-height:1.5;box-sizing:border-box}',
      '.v38-banner .v38-row{margin-top:8px}',
      '.v38-note{font-size:.74rem;color:var(--text-3);line-height:1.45;margin-top:6px;overflow-wrap:anywhere}',
      '.v38-list{font-size:.84rem;line-height:1.6;overflow-wrap:anywhere}',
      '.v38-list .v38-del{border:none;background:none;color:#E11D48;cursor:pointer;padding:2px 6px;font-size:.9rem}',
      '#settingsPage .v38-inline{display:flex;gap:8px;flex-wrap:wrap}',
      '#settingsPage .v38-inline>*{flex:1 1 120px;min-width:0;box-sizing:border-box}',
      '#settingsPage .v38-inline .btn-soft{flex:0 0 auto}',
      '.v38-result{white-space:pre-wrap;font-size:.82rem;line-height:1.55;overflow-wrap:anywhere;margin-top:8px}',
      '#yearImagePreview{position:fixed;inset:0;z-index:9999;background:rgba(15,10,40,.82);display:none;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}',
      '#yearImagePreview.show{display:flex}',
      '.v39-preview-card{background:var(--bg-card,#fff);border-radius:20px;padding:16px;max-width:420px;width:100%;max-height:94dvh;overflow:auto;box-sizing:border-box;text-align:center}',
      '.v39-preview-card h3{margin:0 0 12px;font-size:1rem}',
      '.v39-preview-card img{width:100%;height:auto;max-height:62dvh;object-fit:contain;border-radius:12px;display:block}',
      '.v39-preview-actions{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}',
      '.v39-preview-actions button{flex:1 1 30%;min-width:96px;padding:12px 8px;border-radius:12px;border:1px solid var(--border-color,#ddd);background:var(--bg-card,#fff);font-weight:700;cursor:pointer;box-sizing:border-box}',
      '.v39-preview-actions .v39-primary{background:#6C5CE7;color:#fff;border-color:#6C5CE7}'
    ].join('\n');
    document.head.appendChild(st);
  }

  // ---------------- tải dữ liệu theo năm (cache dùng chung) ----------------
  function yearTxsFromCache(year) {
    var out = [];
    if (!window.monthDataCache) return out;
    for (var m = 1; m <= 12; m++) {
      var arr = window.monthDataCache[year + '_' + m];
      if (Array.isArray(arr)) out = out.concat(arr);
    }
    return out;
  }
  function yearCached(year) {
    if (!window.monthDataCache) return false;
    for (var m = 1; m <= 12; m++) if (!((year + '_' + m) in window.monthDataCache)) return false;
    return true;
  }
  async function loadYearTxs(year) {
    var y = parseInt(year, 10);
    if (typeof window.fetchYearData === 'function') {
      await window.fetchYearData(y); // secureFetch('/transactions/{y}.json') + monthDataCache
      return yearTxsFromCache(y);
    }
    var data = await window.secureFetch('/transactions/' + y + '.json');
    var out = [];
    if (data) Object.keys(data).forEach(function (mk) {
      var node = data[mk];
      if (node) Object.values(node).forEach(function (t) { if (t) out.push(t); });
    });
    return out;
  }
  // Phạm vi "Tất cả": lùi dần từ năm hiện tại, dừng sau 2 năm trống liên
  // tiếp (tối đa 12 năm) — dữ liệu đã tải nằm trong monthDataCache nên các
  // lần sau không gọi mạng lại.
  async function loadAllYearsTxs() {
    var curY = new Date().getFullYear();
    var all = [], emptyStreak = 0;
    for (var y = curY; y >= curY - 11; y--) {
      var txs = await loadYearTxs(y);
      if (txs.length) { all = all.concat(txs); emptyStreak = 0; }
      else { emptyStreak++; if (emptyStreak >= 2 && y < curY) break; }
    }
    return all;
  }

  // ---------------- 1) TÌM KIẾM ----------------
  async function runSearch() {
    haptic('light');
    var qEl = document.getElementById('searchQuery');
    var raw = qEl ? qEl.value.trim() : '';
    if (!raw) return toast('Nhập nội dung hoặc số tiền để tìm', 'warning');
    var scopeEl = document.getElementById('searchScopeYear');
    var scope = scopeEl ? scopeEl.value : 'all';
    var loading = document.getElementById('loadingSearch');
    if (loading) loading.style.display = 'block';
    try {
      var pool = (scope === 'all') ? await loadAllYearsTxs() : await loadYearTxs(parseInt(scope, 10));
      cachedSearchResults = filterSearch(pool, raw);
      currentPageSearch = 1;
      window.__searchHasRun = true;
      if (typeof displaySearchResults === 'function') displaySearchResults();
    } catch (e) {
      toast('Lỗi tìm kiếm: ' + (e && e.message ? e.message : e), 'error');
    } finally {
      if (loading) loading.style.display = 'none';
    }
  }

  // ---------------- 2) BÁO CÁO XUYÊN NĂM ----------------
  var reportLoadingKey = null; // kỳ đang tải — export phải chờ/chặn
  function wrapLoader(name, keyOf) {
    var orig = window[name];
    if (typeof orig !== 'function' || orig.__v38) return;
    var wrapped = function () {
      var key = null;
      try { key = keyOf.apply(null, arguments); } catch (e) {}
      reportLoadingKey = key;
      var p;
      try { p = orig.apply(this, arguments); } catch (e) { reportLoadingKey = null; throw e; }
      var done = function () {
        if (reportLoadingKey === key) reportLoadingKey = null;
        try {
          if (typeof cachedChartData !== 'undefined' && cachedChartData && key) cachedChartData.__v38Key = key;
        } catch (e) {}
        try { renderBudgetStrip(); } catch (e) {}
        try { syncYearImageBtn(); } catch (e) {}
      };
      if (p && typeof p.then === 'function') p.then(done, done); else done();
      return p;
    };
    wrapped.__v38 = true;
    window[name] = wrapped;
  }

  // Tùy chọn khoảng tháng xuyên năm (vd 11/2026 -> 02/2027)
  async function loadCustomRangeReport(r) {
    var startDate = new Date(r.startYear, r.startMonth - 1, 1);
    var endDate = new Date(r.endYear, r.endMonth, 0);
    if (startDate > endDate) { toast('Tháng bắt đầu phải nhỏ hơn hoặc bằng tháng kết thúc', 'warning'); return; }
    if (typeof showLoading === 'function') showLoading(true, 'tab2');
    var cc = document.querySelector('#tab2 .chart-container');
    if (cc) cc.style.display = 'none';
    var ph = document.getElementById('placeholderTab2');
    if (ph) ph.style.display = 'none';
    reportLoadingKey = 'range:' + rangeKey(r.startYear, r.startMonth, r.endYear, r.endMonth);
    try {
      var lenDays = Math.max(1, Math.round((endDate - startDate) / 86400000) + 1);
      var prevEnd = new Date(startDate); prevEnd.setDate(prevEnd.getDate() - 1);
      var prevStart = new Date(prevEnd); prevStart.setDate(prevStart.getDate() - lenDays + 1);
      var pair = await Promise.all([
        getTransactionsInRange(startDate, endDate),
        getTransactionsInRange(prevStart, prevEnd)
      ]);
      var currentTx = pair[0], prevTx = pair[1];
      var crossYear = r.startYear !== r.endYear;
      var title = document.getElementById('chartTitleTab2');
      if (title) title.textContent = 'Thu nhập & Chi tiêu (T' + r.startMonth + '/' + r.startYear +
        ' - T' + r.endMonth + '/' + r.endYear + ')';
      var labels = [], incs = [], exps = [];
      var y = r.startYear, m = r.startMonth;
      while (y < r.endYear || (y === r.endYear && m <= r.endMonth)) {
        labels.push(crossYear ? ('Tháng ' + m + '/' + y) : ('Tháng ' + m));
        var inc = 0, exp = 0;
        currentTx.forEach(function (t) {
          var p = parseDMY(t.date);
          if (p && p.m === m && p.y === y) { if (t.type === 'Thu nhập') inc += t.amount; else exp += t.amount; }
        });
        incs.push(inc); exps.push(exp);
        m++; if (m > 12) { m = 1; y++; }
      }
      var cal = document.getElementById('calendarStatbox');
      if (cal) cal.style.display = 'none';
      window.__cmpText = 'so với kỳ trước';
      processReportData(currentTx, prevTx, labels, incs, exps);
      cachedChartData = {
        mode: 'custom', txs: currentTx,
        periodStr: rangeKey(r.startYear, r.startMonth, r.endYear, r.endMonth),
        __v38Key: reportLoadingKey
      };
    } catch (e) {
      toast(e && e.message ? e.message : 'Lỗi tải báo cáo', 'error');
    } finally {
      reportLoadingKey = null;
      if (typeof showLoading === 'function') showLoading(false, 'tab2');
      try { renderBudgetStrip(); } catch (e) {}
    }
  }

  // Export: chặn khi dữ liệu cache không khớp kỳ đang chọn / đang tải dở.
  function exportGuard() {
    var tab2 = document.getElementById('tab2');
    var isTab2 = !!(tab2 && tab2.classList.contains('active'));
    if (!isTab2) {
      // Tab 1: cache phải đúng ngày đang chọn
      var inp = document.getElementById('transactionDate');
      if (inp && inp.value && typeof cachedTransactions !== 'undefined' && cachedTransactions) {
        var p = inp.value.split('-');
        var want = p[2] + '/' + p[1] + '/' + p[0];
        if (cachedTransactions.cacheKey && cachedTransactions.cacheKey !== want) {
          toast('Dữ liệu ngày đang chọn chưa tải xong — chờ tải xong rồi xuất lại.', 'warning');
          return false;
        }
      }
      return true;
    }
    if (reportLoadingKey) {
      toast('Báo cáo kỳ này đang tải — chờ tải xong rồi xuất để không lấy nhầm dữ liệu kỳ cũ.', 'warning');
      return false;
    }
    var expected = expectedPeriodKey();
    var cached = (typeof cachedChartData !== 'undefined') ? cachedChartData : null;
    if (!cached || !Array.isArray(cached.txs)) {
      toast('Chưa có dữ liệu báo cáo của kỳ đang chọn — bấm tải báo cáo trước khi xuất.', 'warning');
      return false;
    }
    if (expected && cachedPeriodKey(cached) !== expected) {
      toast('Dữ liệu đang hiển thị chưa khớp kỳ đang chọn — bấm tải báo cáo của kỳ này rồi xuất lại.', 'warning');
      return false;
    }
    return true;
  }
  function wrapExport(name) {
    var orig = window[name];
    if (typeof orig !== 'function' || orig.__v38) return;
    var wrapped = function () {
      if (!exportGuard()) return;
      return orig.apply(this, arguments);
    };
    wrapped.__v38 = true;
    window[name] = wrapped;
  }

  // ---------------- 3) NGÂN SÁCH DANH MỤC ----------------
  var BUDGET_KEY = 'hmh_budgets_v38';
  var budgets = {};
  try { budgets = JSON.parse(localStorage.getItem(BUDGET_KEY) || '{}') || {}; } catch (e) { budgets = {}; }
  var budgetSaveTimer = null;
  function saveBudgetsLocal() {
    try { localStorage.setItem(BUDGET_KEY, JSON.stringify(budgets)); } catch (e) {}
  }
  function syncBudgetsFirebase() {
    clearTimeout(budgetSaveTimer);
    budgetSaveTimer = setTimeout(function () {
      try {
        var payload = Object.assign({}, budgets, { _updatedAt: Date.now() });
        window.secureFetch('/budgets.json', 'PUT', payload).catch(function () {});
      } catch (e) {}
    }, 400);
  }
  async function loadBudgets() {
    try {
      var remote = await window.secureFetch('/budgets.json');
      if (remote && typeof remote === 'object') {
        var clean = {};
        Object.keys(remote).forEach(function (k) {
          if (k !== '_updatedAt' && typeof remote[k] === 'number' && remote[k] > 0) clean[k] = remote[k];
        });
        if (Object.keys(clean).length) { budgets = clean; saveBudgetsLocal(); }
        else if (Object.keys(budgets).length) syncBudgetsFirebase();
      }
    } catch (e) { /* offline: dùng localStorage */ }
    renderBudgetList();
    renderBudgetStrip();
  }
  function budgetWarnings(txs) {
    var spent = {};
    (txs || []).forEach(function (t) {
      if (t && t.type === 'Chi tiêu') spent[t.category] = (spent[t.category] || 0) + (Number(t.amount) || 0);
    });
    var out = [];
    Object.keys(budgets).forEach(function (cat) {
      var limit = Number(budgets[cat]) || 0;
      if (limit <= 0) return;
      var s = spent[cat] || 0;
      var pct = Math.round(s / limit * 100);
      if (pct >= 80) out.push({ category: cat, spent: s, limit: limit, pct: pct, over: pct >= 100 });
    });
    return out.sort(function (a, b) { return b.pct - a.pct; });
  }
  function renderBudgetStrip() {
    var el = document.getElementById('budgetStrip');
    if (!el) return;
    var mode = (typeof currentFilterMode !== 'undefined') ? currentFilterMode : '';
    var cached = (typeof cachedChartData !== 'undefined') ? cachedChartData : null;
    if (mode !== 'monthly' || !cached || !Array.isArray(cached.txs) ||
        cachedPeriodKey(cached) !== expectedPeriodKey() || !Object.keys(budgets).length) {
      el.style.display = 'none'; el.innerHTML = ''; return;
    }
    var warns = budgetWarnings(cached.txs);
    if (!warns.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
    var priv = (typeof isPrivacyActive !== 'undefined' && isPrivacyActive);
    el.innerHTML = '<strong>Ngân sách tháng này:</strong> ' + warns.map(function (w) {
      var cls = w.over ? 'v38-over' : 'v38-warn';
      var detail = priv ? '***' : (money(w.spent) + ' / ' + money(w.limit) + ' (' + w.pct + '%)');
      return '<span class="' + cls + '">' + esc(w.category) + ' ' + detail +
        (w.over ? ' — đã vượt trần' : ' — sắp chạm trần') + '</span>';
    }).join(' · ');
    el.style.display = 'block';
  }
  function renderBudgetList() {
    var el = document.getElementById('budgetList');
    if (!el) return;
    var cats = Object.keys(budgets).sort(function (a, b) { return a.localeCompare(b, 'vi'); });
    if (!cats.length) { el.innerHTML = '<div class="v38-note">Chưa đặt trần cho danh mục nào.</div>'; return; }
    el.innerHTML = cats.map(function (cat) {
      return '<div>' + esc(cat) + ': <strong>' + esc(money(budgets[cat])) + '/tháng</strong>' +
        '<button type="button" class="v38-del" data-budget-del="' + esc(cat) + '" aria-label="Xóa trần ' + esc(cat) + '">✕</button></div>';
    }).join('');
    el.querySelectorAll('[data-budget-del]').forEach(function (btn) {
      btn.onclick = function () {
        delete budgets[btn.getAttribute('data-budget-del')];
        saveBudgetsLocal(); syncBudgetsFirebase(); renderBudgetList(); renderBudgetStrip();
        toast('Đã xóa trần ngân sách', 'success');
      };
    });
  }
  async function fillCategoryOptions(selectId) {
    var sel = document.getElementById(selectId);
    if (!sel) return;
    var cats = [];
    try {
      if (typeof cachedKeywords !== 'undefined' && Array.isArray(cachedKeywords) && cachedKeywords.length) {
        cats = cachedKeywords.map(function (k) { return k && k.category; }).filter(Boolean);
      }
    } catch (e) {}
    if (!cats.length) {
      try {
        var raw = await window.secureFetch('/categories.json');
        if (raw && typeof raw === 'object') cats = Array.isArray(raw) ? raw.filter(Boolean) : Object.keys(raw);
      } catch (e) {}
    }
    cats = cats.map(function (c) { return String(c).trim(); }).filter(Boolean)
      .sort(function (a, b) { return a.localeCompare(b, 'vi'); });
    var cur = sel.value;
    sel.innerHTML = cats.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('') || '<option value="">Chưa có danh mục</option>';
    if (cur && cats.indexOf(cur) !== -1) sel.value = cur;
  }
  // Cảnh báo khi vừa thêm chi tiêu chạm 80%/100% trần (mỗi mức 1 lần/ngày/danh mục)
  async function budgetToastAfterAdd(tx) {
    try {
      if (!tx || tx.type !== 'Chi tiêu' || !(Number(budgets[tx.category]) > 0)) return;
      var p = parseDMY(tx.date);
      var now = new Date();
      if (!p || p.m !== now.getMonth() + 1 || p.y !== now.getFullYear()) return;
      var monthTxs = (typeof fetchMonthData === 'function')
        ? await fetchMonthData(p.m, p.y) : yearTxsFromCache(p.y);
      var w = budgetWarnings(monthTxs).filter(function (x) { return x.category === tx.category; })[0];
      if (!w) return;
      var flagKey = 'hmh_budget_warned_' + now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate() +
        '_' + tx.category + '_' + (w.over ? '100' : '80');
      if (localStorage.getItem(flagKey)) return;
      localStorage.setItem(flagKey, '1');
      toast((w.over ? 'Đã vượt trần ngân sách ' : 'Sắp chạm trần ngân sách ') + tx.category +
        ': ' + money(w.spent) + ' / ' + money(w.limit) + ' (' + w.pct + '%)', 'warning');
    } catch (e) {}
  }

  // ---------------- 4) NHẬP NHANH THÔNG MINH HƠN ----------------
  var qeEntriesCache = null, qeHistoryCache = null, qeHistoryAt = 0;
  async function qeEntries() {
    if (qeEntriesCache) return qeEntriesCache;
    var entries = [];
    try {
      if (typeof cachedKeywords !== 'undefined' && Array.isArray(cachedKeywords) && cachedKeywords.length) {
        entries = cachedKeywords;
      } else {
        var raw = await window.secureFetch('/categories.json');
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          entries = Object.keys(raw).map(function (cat) {
            return { category: cat, keywords: (raw[cat] && raw[cat].keywords) || '' };
          });
        }
      }
    } catch (e) {}
    qeEntriesCache = entries;
    return entries;
  }
  async function qeHistory() {
    if (qeHistoryCache && Date.now() - qeHistoryAt < 60000) return qeHistoryCache;
    var now = new Date();
    var txs = [];
    try {
      var cur = (typeof fetchMonthData === 'function') ? await fetchMonthData(now.getMonth() + 1, now.getFullYear()) : [];
      var prevD = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      var prev = (typeof fetchMonthData === 'function') ? await fetchMonthData(prevD.getMonth() + 1, prevD.getFullYear()) : [];
      txs = (cur || []).concat(prev || []);
    } catch (e) {}
    txs.sort(function (a, b) { return txDateKey(b) - txDateKey(a); });
    qeHistoryCache = txs.slice(0, 300);
    qeHistoryAt = Date.now();
    return qeHistoryCache;
  }
  async function qeSuggestMissing() {
    try {
      var api = window.__quickEntryTest;
      if (!api || typeof api.getItems !== 'function') return;
      var items = api.getItems().filter(function (it) { return it.ok && !it.category; });
      if (!items.length) return;
      var pair = await Promise.all([qeEntries(), qeHistory()]);
      var changed = false;
      items.forEach(function (it) {
        var s = suggestCategory(it.content, pair[0], pair[1]);
        if (s) { it.category = s; it._v38Suggested = true; changed = true; }
      });
      if (changed && typeof api.renderThread === 'function') api.renderThread();
    } catch (e) {}
  }

  // ---------------- 5) ẢNH TỔNG KẾT NĂM ----------------
  function yearSummary(txs, year) {
    var inc = 0, exp = 0, byCat = {}, byMonth = {};
    (txs || []).forEach(function (t) {
      var p = parseDMY(t && t.date);
      if (!p || p.y !== year) return;
      var amt = Number(t.amount) || 0;
      if (t.type === 'Thu nhập') inc += amt;
      else {
        exp += amt;
        byCat[t.category || 'Khác'] = (byCat[t.category || 'Khác'] || 0) + amt;
        byMonth[p.m] = (byMonth[p.m] || 0) + amt;
      }
    });
    var topCats = Object.keys(byCat).map(function (c) { return { category: c, amount: byCat[c] }; })
      .sort(function (a, b) { return b.amount - a.amount; }).slice(0, 5);
    var topMonth = null;
    Object.keys(byMonth).forEach(function (m) {
      if (!topMonth || byMonth[m] > topMonth.amount) topMonth = { month: parseInt(m, 10), amount: byMonth[m] };
    });
    return { year: year, income: inc, expense: exp, balance: inc - exp, topCats: topCats, topMonth: topMonth };
  }
  function drawYearImage(sum) {
    var W = 1080, H = 1350;
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#6C5CE7'); grad.addColorStop(1, '#4834D4');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.arc(W - 120, 140, 260, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(60, H - 120, 200, 0, Math.PI * 2); ctx.fill();
    var font = '"Be Vietnam Pro", system-ui, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = '700 44px ' + font;
    ctx.fillText('TỔNG KẾT NĂM ' + sum.year, 72, 118);
    ctx.font = '500 30px ' + font;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText('Thu nhập · Chi tiêu · Số dư', 72, 168);
    var rows = [
      ['Thu nhập', sum.income, '#34D399'],
      ['Chi tiêu', sum.expense, '#FB7185'],
      ['Số dư', sum.balance, '#FFFFFF']
    ];
    var y = 252;
    rows.forEach(function (r) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(72, y - 46, W - 144, 92, 24); else ctx.rect(72, y - 46, W - 144, 92);
      ctx.fill();
      ctx.font = '600 32px ' + font; ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(r[0], 104, y + 12);
      ctx.font = '800 42px ' + font; ctx.fillStyle = r[2]; ctx.textAlign = 'right';
      ctx.fillText(money(r[1]), W - 104, y + 14);
      ctx.textAlign = 'left';
      y += 116;
    });
    y += 44;
    ctx.font = '700 36px ' + font; ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Chi nhiều nhất theo danh mục', 72, y);
    y += 30;
    var maxCat = sum.topCats.length ? sum.topCats[0].amount : 1;
    if (!sum.topCats.length) {
      ctx.font = '500 30px ' + font; ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText('Chưa có chi tiêu trong năm này', 72, y + 44);
      y += 90;
    }
    sum.topCats.forEach(function (c, i) {
      y += 54;
      ctx.font = '600 30px ' + font; ctx.fillStyle = '#FFFFFF';
      ctx.fillText((i + 1) + '. ' + c.category, 72, y);
      ctx.textAlign = 'right'; ctx.font = '700 30px ' + font;
      ctx.fillText(money(c.amount), W - 72, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(72, y + 14, W - 144, 12);
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(72, y + 14, Math.max(12, (W - 144) * c.amount / maxCat), 12);
      y += 22;
    });
    y += 64;
    ctx.font = '700 36px ' + font; ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Tháng chi nhiều nhất', 72, y);
    ctx.font = '600 34px ' + font; ctx.fillStyle = '#FDE68A';
    ctx.fillText(sum.topMonth
      ? ('Tháng ' + sum.topMonth.month + '/' + sum.year + ' — ' + money(sum.topMonth.amount))
      : '—', 72, y + 54);
    ctx.font = '500 26px ' + font; ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('MiniApp Quản Lý Tài Chính ©masterhmh', 72, H - 48);
    return canvas;
  }
  function shareOrDownload(blob, fileName, mime) {
    var platform = ((window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.platform) || '').toLowerCase();
    var isMobile = ['android', 'android_x', 'ios'].indexOf(platform) !== -1;
    if (isMobile && navigator.canShare) {
      try {
        var file = new File([blob], fileName, { type: mime });
        if (navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], title: fileName }).then(function () { return true; });
        }
      } catch (e) {}
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    return Promise.resolve(true);
  }
  var yearPreviewUrl = null;
  function closeYearImagePreview() {
    var el = document.getElementById('yearImagePreview');
    if (el) el.classList.remove('show');
    if (yearPreviewUrl) { URL.revokeObjectURL(yearPreviewUrl); yearPreviewUrl = null; }
  }
  function showYearImagePreview(blob, fileName, year) {
    injectCss();
    var el = document.getElementById('yearImagePreview');
    if (!el) {
      el = document.createElement('div');
      el.id = 'yearImagePreview';
      el.innerHTML = '<div class="v39-preview-card">' +
        '<h3>Ảnh tổng kết năm <span id="yearPreviewYear"></span></h3>' +
        '<img id="yearPreviewImg" alt="Ảnh tổng kết năm">' +
        '<div class="v39-preview-actions">' +
        '<button type="button" id="yearPreviewSave" class="v39-primary">Lưu về máy</button>' +
        '<button type="button" id="yearPreviewShare">Chia sẻ</button>' +
        '<button type="button" id="yearPreviewClose">Đóng</button>' +
        '</div></div>';
      document.body.appendChild(el);
      el.addEventListener('click', function (e) { if (e.target === el) closeYearImagePreview(); });
      document.getElementById('yearPreviewClose').onclick = closeYearImagePreview;
    }
    if (yearPreviewUrl) URL.revokeObjectURL(yearPreviewUrl);
    yearPreviewUrl = URL.createObjectURL(blob);
    document.getElementById('yearPreviewYear').textContent = year;
    document.getElementById('yearPreviewImg').src = yearPreviewUrl;
    document.getElementById('yearPreviewSave').onclick = function () {
      var a = document.createElement('a');
      a.href = yearPreviewUrl; a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      toast('Đã lưu ảnh tổng kết năm ' + year + '!', 'success');
    };
    document.getElementById('yearPreviewShare').onclick = async function () {
      try { await shareOrDownload(blob, fileName, 'image/png'); }
      catch (e) { if (!e || e.name !== 'AbortError') toast('Không chia sẻ được ảnh', 'error'); }
    };
    el.classList.add('show');
  }
  async function exportYearImage() {
    if (typeof isPrivacyActive !== 'undefined' && isPrivacyActive) {
      return toast('Số tiền đang bị ẩn! Hãy hiện số dư trước khi tạo ảnh tổng kết.', 'warning');
    }
    var apd = (typeof activePeriodDate !== 'undefined' && activePeriodDate) ? activePeriodDate : new Date();
    var year = apd.getFullYear();
    haptic('medium');
    toast('Đang tạo ảnh tổng kết năm ' + year + '...', 'info');
    try {
      var txs;
      var cached = (typeof cachedChartData !== 'undefined') ? cachedChartData : null;
      if (cached && Array.isArray(cached.txs) &&
          cachedPeriodKey(cached) === 'range:' + rangeKey(year, 1, year, 12)) {
        txs = cached.txs;
      } else {
        txs = await loadYearTxs(year);
      }
      var canvas = drawYearImage(yearSummary(txs, year));
      var blob = await new Promise(function (res) { canvas.toBlob(res, 'image/png'); });
      if (!blob) throw new Error('Không tạo được ảnh');
      showYearImagePreview(blob, 'Tong_Ket_Nam_' + year + '.png', year);
    } catch (e) {
      toast('Lỗi tạo ảnh: ' + (e && e.message ? e.message : e), 'error');
    }
  }
  function syncYearImageBtn() {
    var btn = document.getElementById('yearImageBtn');
    if (!btn) return;
    var mode = (typeof currentFilterMode !== 'undefined') ? currentFilterMode : '';
    btn.style.display = (mode === 'yearly') ? '' : 'none';
  }

  // ---------------- 6) XUẤT EXCEL (.xls bảng HTML, mã GD thật) ----------------
  var SHEET_HEADERS = ['NGÀY', 'PHÂN LOẠI', 'ID', 'DANH MỤC', 'SỐ TIỀN',
    'PHÂN LOẠI CHI TIẾT', 'GHI CHÚ', 'TỔNG THU NHẬP', 'TỔNG CHI TIÊU', 'MAX ID'];
  function buildExcelHtml(txs) {
    var sorted = (txs || []).slice().sort(function (a, b) {
      var dk = txDateKey(a) - txDateKey(b);
      if (dk) return dk;
      return String(a.id || '').localeCompare(String(b.id || ''), undefined, { numeric: true });
    });
    var groups = {}, order = [];
    sorted.forEach(function (t) {
      var p = parseDMY(t.date);
      var key = p ? (p.y + '-' + p.m) : 'khac';
      if (!groups[key]) { groups[key] = { p: p, txs: [] }; order.push(key); }
      groups[key].txs.push(t);
    });
    function cell(v, numeric) {
      var s = (v == null ? '' : String(v));
      if (!numeric && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // chống formula injection
      return '<td' + (numeric ? ' style="mso-number-format:#,##0"' : '') + '>' + esc(s) + '</td>';
    }
    var rows = '';
    order.forEach(function (key) {
      var g = groups[key];
      var label = g.p ? ('THÁNG ' + String(g.p.m).padStart(2, '0') + '/' + g.p.y) : 'KHÁC';
      rows += '<tr><td colspan="10"><b>' + esc(label) + '</b></td></tr>';
      rows += '<tr>' + SHEET_HEADERS.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>';
      var inc = 0, exp = 0, maxId = '', maxNum = -1;
      g.txs.forEach(function (t) {
        var amt = Number(t.amount) || 0;
        if (t.type === 'Thu nhập') inc += amt; else if (t.type === 'Chi tiêu') exp += amt;
        var num = parseInt(String(t.id || '').replace(/\D/g, ''), 10);
        if (!isNaN(num) && num > maxNum) { maxNum = num; maxId = String(t.id); }
      });
      rows += '<tr>' + cell('') + cell('') + cell('') + cell('') + cell('') + cell('') + cell('') +
        cell(inc, true) + cell(exp, true) + cell(maxId) + '</tr>';
      g.txs.forEach(function (t) {
        rows += '<tr>' + cell(t.date || '') + cell(t.type || '') + cell(t.id || '') +
          cell(t.category || '') + cell(Number(t.amount) || 0, true) + cell(t.content || '') +
          cell(t.note || '') + cell('') + cell('') + cell('') + '</tr>';
      });
      rows += '<tr><td colspan="10"></td></tr>';
    });
    return '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"></head>' +
      '<body><table border="1">' + rows + '</table></body></html>';
  }
  async function exportToExcel() {
    if (typeof isPrivacyActive !== 'undefined' && isPrivacyActive) {
      return toast('Số tiền đang bị ẩn! Hãy hiện số dư trước khi xuất Excel.', 'warning');
    }
    if (!exportGuard()) return;
    var tab2 = document.getElementById('tab2');
    var isTab2 = !!(tab2 && tab2.classList.contains('active'));
    var data = isTab2
      ? ((typeof cachedChartData !== 'undefined' && cachedChartData && cachedChartData.txs) || [])
      : ((typeof cachedTransactions !== 'undefined' && cachedTransactions && cachedTransactions.data) || []);
    if (!data.length) return toast('Không có dữ liệu giao dịch để xuất!', 'warning');
    haptic('light');
    var name = isTab2
      ? ((typeof cachedChartData !== 'undefined' && cachedChartData && cachedChartData.periodStr) || 'Bao_Cao')
      : ((typeof formatDateToYYYYMMDD === 'function') ? formatDateToYYYYMMDD(new Date()) : 'Ngay');
    var blob = new Blob(['\uFEFF' + buildExcelHtml(data)],
      { type: 'application/vnd.ms-excel;charset=utf-8' });
    await shareOrDownload(blob, 'Giao_Dich_' + name + '.xls', 'application/vnd.ms-excel');
    toast('Đã xuất Excel (.xls, giữ mã GD thật)!', 'success');
  }

  // ---------------- 7) NHẮC GHI CHI TIÊU CUỐI NGÀY ----------------
  function reminderConfig() {
    return {
      enabled: localStorage.getItem('settingReminderEnabled') !== 'false',
      time: localStorage.getItem('settingReminderTime') || '21:00'
    };
  }
  function reminderDue(now, cfg) {
    if (!cfg.enabled) return false;
    var p = String(cfg.time || '21:00').split(':');
    var hh = parseInt(p[0], 10), mm = parseInt(p[1], 10);
    if (isNaN(hh) || isNaN(mm)) return false;
    return (now.getHours() * 60 + now.getMinutes()) >= (hh * 60 + mm);
  }
  var reminderChecking = false;
  async function checkReminder() {
    if (reminderChecking) return;
    var now = new Date();
    if (!reminderDue(now, reminderConfig())) return;
    var dayKey = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
    if (localStorage.getItem('hmh_reminder_shown') === dayKey) return;
    reminderChecking = true;
    try {
      var monthTxs = (typeof fetchMonthData === 'function')
        ? await fetchMonthData(now.getMonth() + 1, now.getFullYear()) : [];
      var todayStr = String(now.getDate()).padStart(2, '0') + '/' +
        String(now.getMonth() + 1).padStart(2, '0') + '/' + now.getFullYear();
      var hasToday = (monthTxs || []).some(function (t) {
        var p = parseDMY(t && t.date);
        return p && p.d === now.getDate() && p.m === now.getMonth() + 1 && p.y === now.getFullYear();
      });
      if (hasToday) return;
      localStorage.setItem('hmh_reminder_shown', dayKey);
      showReminderBanner(todayStr);
      toast('Hôm nay chưa ghi giao dịch nào — ghi nhanh trước khi quên nhé!', 'warning');
    } catch (e) { /* offline: lần mở sau kiểm lại */ }
    finally { reminderChecking = false; }
  }
  function showReminderBanner(todayStr) {
    var tab1 = document.getElementById('tab1');
    if (!tab1 || document.getElementById('reminderBanner')) return;
    var div = document.createElement('div');
    div.id = 'reminderBanner';
    div.className = 'v38-banner';
    div.innerHTML = '<strong>Nhắc ghi chi tiêu:</strong> hôm nay (' + esc(todayStr) +
      ') chưa có giao dịch nào được ghi.' +
      '<div class="v38-row">' +
      '<button type="button" class="btn-save flex-1 m-0" id="reminderAddBtn">Ghi ngay</button>' +
      '<button type="button" class="btn-cancel flex-1 m-0" id="reminderLaterBtn">Để sau</button></div>';
    var hero = tab1.querySelector('.hero-card');
    if (hero && hero.nextSibling) tab1.insertBefore(div, hero.nextSibling);
    else tab1.insertBefore(div, tab1.firstChild);
    document.getElementById('reminderAddBtn').onclick = function () {
      div.remove();
      if (typeof window.openQuickEntry === 'function') window.openQuickEntry();
    };
    document.getElementById('reminderLaterBtn').onclick = function () { div.remove(); };
  }

  // ---------------- 8) ĐỐI CHIẾU MINIAPP ↔ SHEET ----------------
  // Apps Script (deploy v32, 01/01/2027) có action getTransactions trong
  // doPost — PHẢI gọi POST, gọi GET sẽ lỗi vì GAS không có doGet.
  // Mỗi năm một spreadsheet riêng: sheetId trong URL là của năm hiện tại,
  // đối chiếu năm khác phải dùng đúng sheetId của năm đó.
  var SHEET_ID_BY_YEAR = {
    2025: '16ZqGb_MaOToAtYwTIAjg07hWPa-byeMSPpbCea39Fk4',
    2026: '1UYDsSbfG3ImJE5_R2kZz1w9qLTGBS9LFwJhVsjw-A8U',
    2027: '1HyoHb20mnxW4aJzKKYpWg2LzH3NtUGNTFJgexaVn_I0'
  };
  function sheetIdForYear(year) {
    return SHEET_ID_BY_YEAR[year] || sheetId;
  }
  function normalizeSheetTxs(raw) {
    var arr = null;
    if (Array.isArray(raw)) arr = raw;
    else if (raw && Array.isArray(raw.transactions)) arr = raw.transactions;
    else if (raw && Array.isArray(raw.data)) arr = raw.data;
    if (!arr) return null;
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var t = arr[i];
      if (!t || typeof t !== 'object') return null;
      var id = t.id != null ? String(t.id) : '';
      var date = t.date != null ? String(t.date) : '';
      var amount = Number(t.amount);
      if (!id || !parseDMY(date) || isNaN(amount)) return null;
      out.push({
        id: id, date: date, type: t.type || '', category: t.category || '',
        content: t.content || '', amount: amount, note: t.note || ''
      });
    }
    return out;
  }
  function diffReconcile(appTxs, sheetTxs, year) {
    function key(t) {
      var p = parseDMY(t.date);
      return (p ? (p.y + '-' + p.m) : '?') + '|' + String(t.id);
    }
    var inYear = function (t) { var p = parseDMY(t.date); return p && p.y === year; };
    var sheetMap = {}, appMap = {};
    (sheetTxs || []).filter(inYear).forEach(function (t) { sheetMap[key(t)] = t; });
    (appTxs || []).filter(inYear).forEach(function (t) { appMap[key(t)] = t; });
    var missingInSheet = Object.keys(appMap).filter(function (k) { return !sheetMap[k]; })
      .map(function (k) { return appMap[k]; });
    var extraInSheet = Object.keys(sheetMap).filter(function (k) { return !appMap[k]; })
      .map(function (k) { return sheetMap[k]; });
    var sortFn = function (a, b) { return txDateKey(a) - txDateKey(b); };
    return {
      missingInSheet: missingInSheet.sort(sortFn),
      extraInSheet: extraInSheet.sort(sortFn),
      appCount: Object.keys(appMap).length,
      sheetCount: Object.keys(sheetMap).length
    };
  }
  var lastReconcile = null;
  var reconcileRunning = false;
  async function runReconcile() {
    if (reconcileRunning) return;
    reconcileRunning = true;
    var recBtn = document.getElementById('reconcileBtn');
    var yearSel0 = document.getElementById('reconcileYear');
    var fixBtn0 = document.getElementById('reconcileFixBtn');
    var out0 = document.getElementById('reconcileResult');
    var btnHtml = recBtn ? recBtn.innerHTML : '';
    var year0 = yearSel0 ? yearSel0.value : '';
    if (recBtn) { recBtn.disabled = true; recBtn.innerHTML = '<span class="btn-spinner btn-spinner-dark"></span>Đang đối chiếu...'; }
    if (yearSel0) yearSel0.disabled = true;
    if (fixBtn0) fixBtn0.disabled = true;
    if (out0) out0.innerHTML = '<span class="btn-spinner btn-spinner-dark"></span>Đang đối chiếu năm ' + esc(year0) + '...';
    try { await runReconcileInner(); }
    finally {
      reconcileRunning = false;
      if (recBtn) { recBtn.disabled = false; recBtn.innerHTML = btnHtml || 'Đối chiếu'; }
      if (yearSel0) yearSel0.disabled = false;
      if (fixBtn0) fixBtn0.disabled = false;
    }
  }
  async function runReconcileInner() {
    var out = document.getElementById('reconcileResult');
    var fixBtn = document.getElementById('reconcileFixBtn');
    var yearSel = document.getElementById('reconcileYear');
    var year = yearSel ? parseInt(yearSel.value, 10) : new Date().getFullYear();
    if (fixBtn) fixBtn.style.display = 'none';
    lastReconcile = null;
    if (typeof apiUrl === 'undefined' || !apiUrl || typeof sheetId === 'undefined' || !sheetId) {
      if (out) out.textContent = 'Thiếu thông tin API/Sheet ID trong link mở app — không đối chiếu được.';
      return;
    }
    if (out) out.innerHTML = '<span class="btn-spinner btn-spinner-dark"></span>Đang đọc dữ liệu Sheet năm ' + year + '...';
    var sheetTxs = null, probeError = '';
    try {
      var res = await fetch(proxyUrl + encodeURIComponent(apiUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'getTransactions', year: year, sheetId: sheetIdForYear(year)
        })
      });
      var rawText = await res.text();
      var raw = null;
      try { raw = JSON.parse(rawText); } catch (e) { /* raw giữ null */ }
      if (!res.ok) {
        probeError = 'Apps Script trả lỗi HTTP ' + res.status + '.';
      } else if (!raw) {
        probeError = 'Apps Script trả về không phải JSON.';
      } else if (raw.success === false) {
        probeError = 'Apps Script báo lỗi: ' + (raw.error || 'không rõ nguyên nhân') + '.';
      } else {
        sheetTxs = normalizeSheetTxs(raw);
        if (!sheetTxs) probeError = 'Apps Script trả dữ liệu sai định dạng giao dịch.';
      }
    } catch (e) {
      probeError = 'Không gọi được Apps Script: ' + (e && e.message ? e.message : e);
    }
    if (!sheetTxs) {
      if (out) {
        var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
        out.innerHTML = '<div class="v42-reconcile-msg">Chưa đối chiếu được lúc này. Đồng bộ ghi giao dịch vẫn bình thường, anh thử lại sau ít phút.</div>' +
          '<details class="v42-reconcile-details"><summary>Chi tiết kỹ thuật</summary><div>' +
          esc(probeError) + '\nĐã gọi POST action=getTransactions, year=' + year +
          ', sheetId=' + sheetIdForYear(year) + '.' +
          '</div></details>';
      }
      return;
    }
    try {
      var appTxs = await loadYearTxs(year);
      var diff = diffReconcile(appTxs, sheetTxs, year);
      lastReconcile = { year: year, diff: diff };
      var lines = ['Năm ' + year + ': miniapp ' + diff.appCount + ' giao dịch · Sheet ' + diff.sheetCount + ' giao dịch.'];
      if (!diff.missingInSheet.length && !diff.extraInSheet.length) {
        lines.push('Khớp hoàn toàn — không thiếu, không thừa.');
      }
      if (diff.missingInSheet.length) {
        lines.push('Thiếu trên Sheet (' + diff.missingInSheet.length + '):');
        diff.missingInSheet.slice(0, 20).forEach(function (t) {
          lines.push('• ' + t.date + ' ' + t.id + ' ' + t.content + ' — ' + money(t.amount));
        });
        if (diff.missingInSheet.length > 20) lines.push('… và ' + (diff.missingInSheet.length - 20) + ' giao dịch nữa.');
      }
      if (diff.extraInSheet.length) {
        lines.push('Thừa trên Sheet (' + diff.extraInSheet.length + ') — chỉ liệt kê, không tự xóa:');
        diff.extraInSheet.slice(0, 20).forEach(function (t) {
          lines.push('• ' + t.date + ' ' + t.id + ' ' + t.content + ' — ' + money(t.amount));
        });
        if (diff.extraInSheet.length > 20) lines.push('… và ' + (diff.extraInSheet.length - 20) + ' giao dịch nữa.');
      }
      if (out) out.textContent = lines.join('\n');
      if (fixBtn && diff.missingInSheet.length) fixBtn.style.display = '';
    } catch (e) {
      if (out) out.textContent = 'Chưa đối chiếu được lúc này. Anh thử lại sau ít phút.';
    }
  }
  var reconcileFixing = false;
  function fixReconcile() {
    if (reconcileFixing || !lastReconcile || !lastReconcile.diff.missingInSheet.length) return;
    var missing = lastReconcile.diff.missingInSheet;
    var year = lastReconcile.year;
    var doFix = async function () {
      if (reconcileFixing) return;
      reconcileFixing = true;
      var fixBtn = document.getElementById('reconcileFixBtn');
      var recBtn = document.getElementById('reconcileBtn');
      var yearSel = document.getElementById('reconcileYear');
      var out = document.getElementById('reconcileResult');
      var fixBtnHtml = fixBtn ? fixBtn.innerHTML : '';
      if (fixBtn) { fixBtn.disabled = true; fixBtn.style.display = ''; }
      if (recBtn) recBtn.disabled = true;
      if (yearSel) yearSel.disabled = true;
      var overlay = document.createElement('div');
      overlay.className = 'reconcile-progress-overlay';
      overlay.innerHTML = '<div class="reconcile-progress-modal" role="status" aria-live="polite">' +
        '<div class="reconcile-spinner"></div>' +
        '<h3 class="reconcile-progress-title">Đang bù giao dịch lên Sheet</h3>' +
        '<p class="reconcile-progress-text" id="reconcileProgressText">Đang bù 0/' + missing.length + ' giao dịch...</p>' +
        '<div class="reconcile-progress-track"><div class="reconcile-progress-bar" id="reconcileProgressBar"></div></div></div>';
      document.body.appendChild(overlay);
      var setProgress = function (done) {
        var txt = 'Đang bù ' + done + '/' + missing.length + ' giao dịch...';
        var el = document.getElementById('reconcileProgressText');
        var bar = document.getElementById('reconcileProgressBar');
        if (el) el.textContent = txt;
        if (bar) bar.style.width = Math.round(done / missing.length * 100) + '%';
        if (fixBtn) fixBtn.innerHTML = '<span class="btn-spinner"></span>' + txt;
        if (out) out.textContent = txt + ' Anh giữ nguyên màn hình này, đừng bấm lại.';
      };
      setProgress(0);
      var ok = 0, fail = 0;
      for (var i = 0; i < missing.length; i++) {
        var t = missing[i];
        var payload = {
          action: 'addTransaction', id: t.id, date: t.date, type: t.type,
          category: t.category, content: t.content, amount: t.amount,
          note: t.note || '', sheetId: sheetIdForYear(year)
        };
        var done = false;
        try {
          if (typeof window.postToSheetWithRetry === 'function') done = await window.postToSheetWithRetry(payload);
          else if (typeof postToSheetWithRetry === 'function') done = await postToSheetWithRetry(payload);
        } catch (e) { done = false; }
        if (done) ok++; else fail++;
        setProgress(i + 1);
      }
      overlay.remove();
      reconcileFixing = false;
      if (fixBtn) { fixBtn.disabled = false; fixBtn.innerHTML = fixBtnHtml; }
      if (recBtn) recBtn.disabled = false;
      if (yearSel) yearSel.disabled = false;
      toast('Đã bù ' + ok + '/' + missing.length + ' giao dịch lên Sheet' +
        (fail ? (' — ' + fail + ' giao dịch chưa bù được, thử lại sau') : ''), fail ? 'warning' : 'success');
      runReconcile();
    };
    if (typeof window.showCustomConfirm === 'function') {
      window.showCustomConfirm('Bù giao dịch lên Sheet',
        'Gửi ' + missing.length + ' giao dịch đang thiếu trên Sheet (năm ' + lastReconcile.year +
        ') qua đồng bộ Sheet sẵn có? Giao dịch thừa trên Sheet sẽ không bị xóa.',
        'Bù ngay', doFix);
    }
  }

  // ---------------- bọc hàm sẵn có (ngay khi nạp) ----------------
  wrapLoader('loadWeeklyReport', function (weekStr) { return 'weekly:' + weekStr; });
  wrapLoader('loadMonthlyReport', function (monthStr) { return 'monthly:' + monthStr; });
  wrapLoader('loadCustomReport', function (sm, em, y) {
    return 'range:' + rangeKey(y, sm, y, em);
  });
  wrapExport('exportToCSV');
  wrapExport('exportToPDF');
  window.exportToExcel = exportToExcel;
  window.exportYearImage = exportYearImage;
  window.loadCustomRangeReport = loadCustomRangeReport;

  // updateTimeNavUI: custom -> đặt năm mặc định + hiện/ẩn nút ảnh năm
  var origUpdateTimeNavUI = window.updateTimeNavUI;
  if (typeof origUpdateTimeNavUI === 'function' && !origUpdateTimeNavUI.__v38) {
    var wrappedUpdate = function () {
      var r = origUpdateTimeNavUI.apply(this, arguments);
      try {
        var mode = (typeof currentFilterMode !== 'undefined') ? currentFilterMode : '';
        if (mode === 'custom') {
          var curY = new Date().getFullYear();
          var sy = document.getElementById('startYear'), ey = document.getElementById('endYear');
          // bản gốc vừa reset startMonth=1/endMonth=tháng hiện tại -> năm cũng về năm hiện tại
          if (sy) sy.value = String(curY);
          if (ey) ey.value = String(curY);
        }
        syncYearImageBtn();
        renderBudgetStrip();
      } catch (e) {}
      return r;
    };
    wrappedUpdate.__v38 = true;
    window.updateTimeNavUI = wrappedUpdate;
  }

  // submitTx: cảnh báo ngân sách sau khi thêm chi tiêu thành công
  var origSubmitTx = window.submitTx;
  if (typeof origSubmitTx === 'function' && !origSubmitTx.__v38) {
    var wrappedSubmit = function (tx, opts) {
      var p = origSubmitTx.apply(this, arguments);
      if (p && typeof p.then === 'function') {
        p.then(function (ok) { if (ok) budgetToastAfterAdd(tx); });
      }
      return p;
    };
    wrappedSubmit.__v38 = true;
    window.submitTx = wrappedSubmit;
  }

  // Nhập nhanh: tiền xử lý + gợi ý danh mục (không sửa app-crud.js)
  var origQeSend = window.quickEntrySend;
  if (typeof origQeSend === 'function' && !origQeSend.__v38) {
    var wrappedQeSend = async function () {
      var inp = document.getElementById('quickEntryInput');
      if (inp && inp.value) inp.value = qePreprocess(inp.value);
      var r = await origQeSend.apply(this, arguments);
      qeSuggestMissing();
      return r;
    };
    wrappedQeSend.__v38 = true;
    window.quickEntrySend = wrappedQeSend;
  }
  var origQeSaveEdit = window.quickEntrySaveEdit;
  if (typeof origQeSaveEdit === 'function' && !origQeSaveEdit.__v38) {
    var wrappedQeSaveEdit = async function (id) {
      var ta = document.getElementById('qeEditInput_' + id) ||
        document.querySelector('#quickEntryThread textarea');
      if (ta && ta.value) ta.value = qePreprocess(ta.value);
      var r = await origQeSaveEdit.apply(this, arguments);
      qeSuggestMissing();
      return r;
    };
    wrappedQeSaveEdit.__v38 = true;
    window.quickEntrySaveEdit = wrappedQeSaveEdit;
  }

  // ---------------- khởi tạo UI ----------------
  function fillYearSelect(sel, includeAll, shortLabel) {
    if (!sel || sel.options.length > (includeAll ? 1 : 0)) return;
    var curY = new Date().getFullYear();
    var html = includeAll ? '<option value="all">Tất cả các năm</option>' : '';
    for (var y = curY; y >= curY - 11; y--) {
      html += '<option value="' + y + '">' + (shortLabel ? y : 'Năm ' + y) + '</option>';
    }
    sel.innerHTML = html;
    sel.value = includeAll ? 'all' : String(curY);
  }
  // Năm tìm kiếm: chỉ những năm thật sự có giao dịch. Hỏi Firebase
  // shallow (1 request nhẹ, trả {2026:true,2027:true}); lỗi thì dùng
  // các năm đã có trong monthDataCache + năm hiện tại.
  async function yearsWithData() {
    var years = [];
    try {
      var data = await window.secureFetch('/transactions.json?shallow=true');
      if (data && typeof data === 'object') {
        years = Object.keys(data).map(function (k) { return parseInt(k, 10); })
          .filter(function (y) { return y >= 2000 && y <= 2100; })
          .sort(function (a, b) { return b - a; });
      }
    } catch (e) {}
    if (!years.length) {
      var seen = {};
      if (window.monthDataCache) Object.keys(window.monthDataCache).forEach(function (k) {
        var y = parseInt(k.split('_')[0], 10);
        if (y && window.monthDataCache[k] && window.monthDataCache[k].length) seen[y] = true;
      });
      seen[new Date().getFullYear()] = true;
      years = Object.keys(seen).map(Number).sort(function (a, b) { return b - a; });
    }
    return years;
  }
  async function fillSearchYears() {
    var sel = document.getElementById('searchScopeYear');
    if (!sel) return;
    var prev = sel.value || 'all';
    var years = await yearsWithData();
    sel.innerHTML = '<option value="all">Tất cả các năm</option>' + years.map(function (y) {
      return '<option value="' + y + '">Năm ' + y + '</option>';
    }).join('');
    sel.value = (prev === 'all' || years.indexOf(parseInt(prev, 10)) !== -1) ? prev : 'all';
  }
  // Đối chiếu: chỉ những năm có dữ liệu, mặc định năm hiện tại nếu có.
  async function fillReconcileYears() {
    var sel = document.getElementById('reconcileYear');
    if (!sel || reconcileRunning) return;
    var prev = parseInt(sel.value, 10);
    var years = await yearsWithData();
    if (!years.length) return;
    sel.innerHTML = years.map(function (y) {
      return '<option value="' + y + '">Năm ' + y + '</option>';
    }).join('');
    var curY = new Date().getFullYear();
    sel.value = String(years.indexOf(prev) !== -1 ? prev
      : (years.indexOf(curY) !== -1 ? curY : years[0]));
  }
  function init() {
    injectCss();
    fillSearchYears();
    fillYearSelect(document.getElementById('startYear'), false, true);
    fillYearSelect(document.getElementById('endYear'), false, true);
    fillReconcileYears();

    var searchBtn = document.getElementById('searchTransactionsBtn');
    if (searchBtn) searchBtn.onclick = runSearch;
    var searchInput = document.getElementById('searchQuery');
    if (searchInput) searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); runSearch(); }
    });

    ['startMonth', 'endMonth'].forEach(function (id) {
      var sel = document.getElementById(id);
      if (sel) Array.prototype.forEach.call(sel.options, function (o) { o.textContent = 'T' + o.value; });
    });
    var fetchBtn = document.getElementById('fetchCustomDataBtn');
    if (fetchBtn) fetchBtn.onclick = function () {
      haptic('light');
      loadCustomRangeReport(customRangeFromUI());
    };

    // Ngân sách
    fillCategoryOptions('budgetCategory');
    renderBudgetList();
    loadBudgets();
    var budgetSave = document.getElementById('budgetSaveBtn');
    if (budgetSave) budgetSave.onclick = function () {
      var catSel = document.getElementById('budgetCategory');
      var amtEl = document.getElementById('budgetAmount');
      var cat = catSel ? catSel.value : '';
      var amt = amtEl ? window.parseNumber(amtEl.value) : null;
      if (!cat) return toast('Chọn danh mục trước', 'warning');
      if (!amt || amt <= 0) return toast('Nhập trần tháng hợp lệ (vd 3tr, 500k)', 'warning');
      budgets[cat] = amt;
      saveBudgetsLocal(); syncBudgetsFirebase(); renderBudgetList(); renderBudgetStrip();
      if (amtEl) amtEl.value = '';
      toast('Đã đặt trần ' + cat + ': ' + money(amt) + '/tháng', 'success');
    };

    // Nhắc cuối ngày
    var cfg = reminderConfig();
    var timeEl = document.getElementById('settingReminderTime');
    var enEl = document.getElementById('settingReminderEnabled');
    if (timeEl) {
      timeEl.value = cfg.time;
      timeEl.onchange = function () {
        localStorage.setItem('settingReminderTime', timeEl.value || '21:00');
        toast('Giờ nhắc ghi chi tiêu: ' + (timeEl.value || '21:00'), 'success');
      };
    }
    if (enEl) {
      enEl.checked = cfg.enabled;
      enEl.onchange = function () {
        localStorage.setItem('settingReminderEnabled', enEl.checked ? 'true' : 'false');
      };
    }
    setTimeout(checkReminder, 2500);
    setInterval(checkReminder, 60000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) checkReminder();
    });

    // Đối chiếu Sheet
    var recBtn = document.getElementById('reconcileBtn');
    if (recBtn) recBtn.onclick = function () { haptic('light'); runReconcile(); };
    var fixBtn = document.getElementById('reconcileFixBtn');
    if (fixBtn) fixBtn.onclick = fixReconcile;

    // Mở Cài đặt: làm mới danh mục ngân sách (phòng khi danh mục vừa đổi)
    var origOpenFs = window.openFullscreen;
    if (typeof origOpenFs === 'function' && !origOpenFs.__v38) {
      var wrappedOpenFs = function (id) {
        var r = origOpenFs.apply(this, arguments);
        if (id === 'settingsPage') { fillCategoryOptions('budgetCategory'); renderBudgetList(); fillReconcileYears(); }
        return r;
      };
      wrappedOpenFs.__v38 = true;
      window.openFullscreen = wrappedOpenFs;
    }

    syncYearImageBtn();
    var origOpenSearch = window.openSearchModal;
    if (typeof origOpenSearch === 'function' && !origOpenSearch.__v39) {
      var wrappedOpenSearch = function () {
        var r = origOpenSearch.apply(this, arguments);
        fillSearchYears();
        return r;
      };
      wrappedOpenSearch.__v39 = true;
      window.openSearchModal = wrappedOpenSearch;
    }
  }
  // Script defer chạy khi readyState='interactive', TRƯỚC DOMContentLoaded:
  // phải chờ sự kiện này (đăng ký sau app-init/app-upgrade) để ghi đè đúng
  // handler tìm kiếm/tùy chọn mà app-init gắn trong DOMContentLoaded của nó.
  if (document.readyState === 'complete') init();
  else document.addEventListener('DOMContentLoaded', init);

  // Bề mặt test thuần (không chạm dữ liệu thật)
  window.__v38Test = {
    norm: norm,
    searchMatch: searchMatch,
    filterSearch: filterSearch,
    qePreprocess: qePreprocess,
    suggestCategory: suggestCategory,
    cachedPeriodKey: cachedPeriodKey,
    rangeKey: rangeKey,
    budgetWarnings: function (txs, b) {
      var keep = budgets; budgets = b || {}; var r = budgetWarnings(txs); budgets = keep; return r;
    },
    yearSummary: yearSummary,
    buildExcelHtml: buildExcelHtml,
    normalizeSheetTxs: normalizeSheetTxs,
    diffReconcile: diffReconcile,
    reminderDue: reminderDue,
    drawYearImage: drawYearImage,
    fillSearchYears: fillSearchYears
  };
})();
