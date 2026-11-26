/* Медиацентр: слой данных (схема media + public.*). Только publishable-ключ + JWT пользователя.
   Кредитование Шабурят происходит на сервере (RPC answer_quiz / триггер отзыва) — клиент баланс не меняет. */
(function (w) {
  'use strict';
  var C = w.CPC, M = w.MediaApi = {};
  var S = 'media';
  var BUCKET = 'media-orders';
  var MAX_FILE = 10 * 1024 * 1024;

  function q(v) { return encodeURIComponent(v); }

  /* Сотрудник модуля — по ответу сервера (public.is_module_staff), а не по полю в клиенте */
  M.checkStaff = function () {
    return C.rpc('public', 'is_module_staff', { p_module: 'media' }).then(function (r) { return r === true; }, function () { return false; });
  };

  M.center = function () { return C.get(S, 'center_status?select=state&id=eq.1').then(function (a) { return a && a[0] ? a[0].state : 0; }); };
  M.setCenter = function (state) { return C.patch(S, 'center_status?id=eq.1', { state: state }); };

  /* ---- каталог ---- */
  M.items = function () {
    return Promise.all([
      C.get(S, 'items?select=id,title,author,description,category,keywords,resource_url,symbol,color&order=created_at.desc'),
      C.get(S, 'ratings?select=media_item_id,average_rating,review_count')
    ]).then(function (r) {
      var map = {}; (r[1] || []).forEach(function (x) { map[x.media_item_id] = x; });
      return (r[0] || []).map(function (i) {
        var x = map[i.id]; i.avg = x ? Number(x.average_rating) : 0; i.count = x ? Number(x.review_count) : 0; return i;
      });
    });
  };
  M.reviews = function (itemId) {
    return C.get(S, 'reviews?select=id,student_id,rating,comment,status,created_at&media_item_id=eq.' + q(itemId) + '&order=created_at.desc');
  };
  M.myReviews = function () {
    return C.get(S, 'reviews?select=id,media_item_id,rating,comment,status,created_at&student_id=eq.' + q(C.userId()) + '&order=created_at.desc');
  };
  M.saveReview = function (itemId, rating, comment, existingId) {
    if (existingId) return C.patch(S, 'reviews?id=eq.' + q(existingId), { rating: rating, comment: comment });
    return C.post(S, 'reviews', { media_item_id: itemId, rating: rating, comment: comment }, 'return=minimal');
  };
  M.deleteReview = function (id) { return C.del(S, 'reviews?id=eq.' + q(id)); };
  M.hideReview = function (id, reason) { return C.rpc(S, 'hide_review', { review_id: id, reason: reason }); };
  M.addItem = function (it) { return C.post(S, 'items', it, 'return=minimal'); };
  M.deleteItem = function (id) { return C.del(S, 'items?id=eq.' + q(id)); };

  /* ---- заказы ---- */
  M.orders = function (staff) {
    return C.get(S, 'service_orders?select=id,owner_id,kind,status,summary,file_path,file_name,created_at&order=id.desc&limit=100');
  };
  M.advance = function (id, status) { return C.rpc(S, 'advance_order', { p_id: id, p_status: status }); };

  function validateFile(file, kind) {
    if (!file || !file.size) throw { message: 'Выберите файл.' };
    if (file.size > MAX_FILE) throw { message: 'Размер файла должен быть до 10 МБ.' };
    var re = kind === 'print' ? /\.(pdf|docx)$/i : /\.(jpe?g|png|webp)$/i;
    if (!re.test(file.name || '')) throw { message: kind === 'print' ? 'Нужен файл PDF или DOCX.' : 'Нужно фото JPEG, PNG или WebP.' };
  }
  function summaryOf(kind, f) {
    if (kind === 'booking') return 'ПК №' + f.pc + ' · ' + f.date + ' ' + f.time + ' (МСК), 1 час';
    if (kind === 'copy') return 'Страниц: ' + f.pages;
    if (kind === 'print') return f.format + ' · копий: ' + f.copies + ' · ' + f.color;
    return f.format + ' см · ретушь';
  }
  /* kind: booking|print|photo|copy; f — значения полей; file — File|null */
  M.createOrder = function (kind, f, file) {
    var row = { kind: kind, summary: '' };
    try {
      if (kind === 'booking') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date || '') || ['1', '2', '3', '4'].indexOf(f.pc) < 0 || !/^(09|1[0-7]):00$/.test(f.time || '')) throw { message: 'Выберите дату, час (09:00–17:00) и компьютер.' };
        var start = new Date(f.date + 'T' + f.time + ':00+03:00');
        if (!isFinite(+start) || +start <= Date.now()) throw { message: 'Выберите будущий час с 09:00 до 18:00 по Москве.' };
        row.pc = f.pc; row.slot = start.toISOString();
      } else if (kind === 'copy') {
        var p = Number(f.pages); if (!(p >= 1 && p <= 500 && p % 1 === 0)) throw { message: 'Укажите количество страниц от 1 до 500.' };
        row.pages = p;
      } else if (kind === 'print' || kind === 'photo') {
        validateFile(file, kind);
        if (kind === 'print') {
          var c = Number(f.copies); if (!(c >= 1 && c <= 100 && c % 1 === 0)) throw { message: 'Копий — от 1 до 100.' };
          if (['A4', 'A3'].indexOf(f.format) < 0 || ['Ч/б', 'Цветная'].indexOf(f.color) < 0) throw { message: 'Выберите формат и цветность.' };
          row.copies = c; row.color = f.color;
        } else if (['3×4', '4×6'].indexOf(f.format) < 0) throw { message: 'Выберите формат фото.' };
        row.format = f.format;
      } else throw { message: 'Услуга не найдена.' };
    } catch (e) { return Promise.reject(e); }
    row.summary = summaryOf(kind, f);
    var step = file ? C.upload(BUCKET, file) : Promise.resolve(null);
    return step.then(function (path) {
      if (path) { row.file_path = path; row.file_name = file.name.slice(-255); row.file_size = file.size; }
      return C.post(S, 'service_orders', row, 'return=minimal').then(null, function (e) {
        if (path) { try { C.removeObject(BUCKET, path); } catch (x) { /* ignore */ } }
        if (e && (e.code === '23505')) throw { message: 'Этот компьютер уже забронирован на выбранный час.' };
        throw e;
      });
    });
  };
  /* Вложение открывается подписанной ссылкой во внешнем (системном) браузере */
  M.openAttachment = function (path) {
    return C.signedUrl(BUCKET, path, 300).then(function (url) { C.openExternal(url); });
  };

  /* ---- чат ---- */
  M.messages = function (threadId) {
    return C.get(S, 'messages?select=id,thread_id,sender_id,is_staff,body,created_at&thread_id=eq.' + q(threadId) + '&order=created_at.asc&limit=200');
  };
  M.threads = function () { return C.rpc(S, 'threads', {}); };
  M.send = function (threadId, body, staff) {
    return C.post(S, 'messages', { thread_id: threadId, body: body, is_staff: !!staff }, 'return=minimal');
  };

  /* ---- викторина / значки / Шабурята ---- */
  M.wallet = function () {
    return Promise.all([
      C.rpc('public', 'my_shab_balance', {}),
      C.get(S, 'quiz_questions?select=id,title,options&order=sort_order.asc'),
      C.get(S, 'quiz_answers?select=question_id'),
      C.get(S, 'badges?select=id,title,mark,price&order=price.asc'),
      C.get(S, 'user_badges?select=badge_id,is_active'),
      C.get('public', 'shab_transactions?select=reason,amount,created_at&order=created_at.desc&limit=20'),
      C.rpc('public', 'my_shab_week', {}).then(null, function () { return []; })
    ]).then(function (r) {
      var done = {}; (r[2] || []).forEach(function (a) { done[a.question_id] = true; });
      var own = {}, active = null; (r[4] || []).forEach(function (b) { own[b.badge_id] = true; if (b.is_active) active = b.badge_id; });
      var rule = null; (r[6] || []).forEach(function (x) { if (x.rule === 'media_quiz') rule = x; });
      return {
        balance: Number(r[0]) || 0,
        questions: (r[1] || []).map(function (x) { x.done = !!done[x.id]; return x; }),
        badges: (r[3] || []).map(function (b) { b.owned = !!own[b.id]; b.active = active === b.id; return b; }),
        history: r[5] || [], quizRule: rule
      };
    });
  };
  M.answer = function (qid, opt) { return C.rpc(S, 'answer_quiz', { p_question: qid, p_option: opt }); };
  M.buyBadge = function (id) { return C.rpc(S, 'buy_badge', { p_badge: id }); };
  M.equipBadge = function (id) { return C.rpc(S, 'equip_badge', { p_badge: id }); };
})(window);
