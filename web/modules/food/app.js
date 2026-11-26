/* Кампус Фуд — модуль College Platform. Данные: схема food (products, cart_items, orders) + public.my_shab_balance.
   Оформление заказа и списание Шабурят выполняет сервер (food.place_order). ES2015, без async/await. */
(function () {
  'use strict';
  var C = window.CPC, SCHEMA = 'food';
  var DEMO_PRODUCTS = [
    { id: 1, name: 'Сосиска в тесте', category: 'Выпечка', description: 'Слоёное тесто · 120 г', price: 65, emoji: '🌭' },
    { id: 2, name: 'Пирожок с картошкой', category: 'Выпечка', description: 'Домашняя выпечка · 100 г', price: 45, emoji: '🥟' },
    { id: 3, name: 'Пюре с котлетой', category: 'Горячее', description: 'Картофельное пюре · 250 г', price: 140, emoji: '🍛' },
    { id: 4, name: 'Куриная котлета', category: 'Горячее', description: 'С гарниром · 220 г', price: 155, emoji: '🍗' },
    { id: 5, name: 'Чай листовой', category: 'Напитки', description: 'Чёрный или зелёный · 250 мл', price: 30, emoji: '🍵' },
    { id: 6, name: 'Сок яблочный', category: 'Напитки', description: 'Освежающий напиток · 200 мл', price: 55, emoji: '🧃' }
  ];

  /* ---------- API: Supabase или демо (в памяти, когда config.js пуст) ---------- */
  var demo = { cart: {}, balance: 500, order: null, n: 101 };
  var api = {
    products: function () {
      if (C.demo) return Promise.resolve(DEMO_PRODUCTS);
      return C.get(SCHEMA, 'products?select=id,name,category,description,price,emoji,image_url&is_available=eq.true&order=sort_order.asc,id.asc');
    },
    cart: function () {
      if (C.demo) return Promise.resolve(demo.cart);
      return C.get(SCHEMA, 'cart_items?select=product_id,quantity').then(function (rows) {
        var m = {}; (rows || []).forEach(function (r) { m[r.product_id] = r.quantity; }); return m;
      });
    },
    setQty: function (pid, q) {
      if (C.demo) { if (q > 0) demo.cart[pid] = q; else delete demo.cart[pid]; return Promise.resolve(); }
      if (q > 0) return C.post(SCHEMA, 'cart_items?on_conflict=user_id,product_id', { product_id: pid, quantity: q }, 'resolution=merge-duplicates,return=minimal');
      return C.del(SCHEMA, 'cart_items?product_id=eq.' + pid);
    },
    balance: function () {
      if (C.demo) return Promise.resolve(demo.balance);
      return C.rpc('public', 'my_shab_balance').then(function (v) { return typeof v === 'number' ? v : 0; });
    },
    week: function () {
      if (C.demo) return Promise.resolve([]);
      return C.rpc('public', 'my_shab_week');
    },
    place: function (a) {
      if (C.demo) {
        var sub = 0, k; for (k in demo.cart) { sub += priceOf(+k) * demo.cart[k]; }
        var bonus = a.use ? Math.min(demo.balance, Math.floor(sub * 0.3)) : 0;
        demo.n++; demo.balance -= bonus; demo.cart = {};
        demo.order = { id: demo.n, building: a.building, room: a.room, delivery_time: a.time, subtotal: sub, bonus_spent: bonus, total: sub - bonus, status: 'accepted' };
        return Promise.resolve(demo.n);
      }
      return C.rpc(SCHEMA, 'place_order', { p_building: a.building, p_room: a.room, p_delivery_time: a.time, p_use_bonus: !!a.use, p_payment_method: 'card' });
    },
    lastOrder: function () {
      if (C.demo) return Promise.resolve(demo.order);
      return C.get(SCHEMA, 'orders?select=id,building,room,delivery_time,subtotal,bonus_spent,total,status&order=created_at.desc&limit=1')
        .then(function (a) { return a && a[0] || null; });
    }
  };

  /* ---------- состояние ---------- */
  var products = [], cart = {}, category = 'Все', searchQuery = '', balance = 0, activePage = 'menu';
  var order = null, loadedOk = false, paying = false, pollT = null, writeChain = Promise.resolve();

  function $(id) { return document.getElementById(id); }
  function priceOf(id) { for (var i = 0; i < products.length; i++) if (products[i].id === id) return products[i].price; return (DEMO_PRODUCTS[id - 1] || {}).price || 0; }
  function count() { var n = 0, k; for (k in cart) n += cart[k]; return n; }
  function total() { var s = 0, i; for (i = 0; i < products.length; i++) s += products[i].price * (cart[products[i].id] || 0); return s; }
  function plural(n) { return n === 1 ? 'блюдо' : (n > 1 && n < 5 ? 'блюда' : 'блюд'); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function updateBalancesUI() {
    $('header-shab-count').textContent = balance;
    $('home-shab-balance').textContent = balance;
    $('shab-balance').textContent = balance;
  }

  function updateFloatingBar() {
    var c = count(), bar = $('floating-cart');
    $('head-count').textContent = c;
    $('nav-dot').style.display = c ? 'block' : 'none';
    $('fc-count').textContent = c;
    $('fc-total').textContent = total() + ' ₽';
    bar.classList.toggle('visible', c > 0 && activePage === 'menu');
  }

  function thumbHtml(p) {
    if (p.image_url) return '<img class="product-img" src="' + C.esc(p.image_url) + '" alt="" onerror="this.style.display=\'none\'">';
    return '<span>' + C.esc(p.emoji || '🍽') + '</span>';
  }

  function renderProducts() {
    var grid = $('products');
    if (!loadedOk) return;
    var filtered = products.filter(function (p) {
      var okCat = category === 'Все' || p.category === category;
      var okSearch = !searchQuery || p.name.toLowerCase().indexOf(searchQuery) !== -1 || (p.description || '').toLowerCase().indexOf(searchQuery) !== -1;
      return okCat && okSearch;
    });
    $('items-found').textContent = filtered.length + ' ' + plural(filtered.length);
    if (!filtered.length) {
      grid.innerHTML = '<div class="empty-state grid-all"><h3>Ничего не найдено</h3><p>Попробуйте изменить поисковый запрос или категорию.</p></div>';
      return;
    }
    grid.innerHTML = filtered.map(function (p, idx) {
      var qty = cart[p.id] || 0;
      var ctl = qty > 0
        ? '<div class="inline-stepper"><button data-dec="' + p.id + '" type="button" aria-label="Меньше">−</button><span class="num">' + qty + '</span><button data-add="' + p.id + '" type="button" aria-label="Больше">+</button></div>'
        : '<button class="btn-add-item" data-add="' + p.id + '" type="button">+ В заказ</button>';
      return '<article class="product" style="animation-delay:' + (idx * 35) + 'ms"><div><div class="product-thumb"><span class="product-cat-tag">' + C.esc(p.category) + '</span>' + thumbHtml(p) + '</div>' +
        '<h3>' + C.esc(p.name) + '</h3><p class="desc">' + C.esc(p.description) + '</p></div>' +
        '<div class="price-row"><span class="price num">' + p.price + ' ₽</span>' + ctl + '</div></article>';
    }).join('');
  }

  function renderCart() {
    var items = products.filter(function (p) { return cart[p.id]; });
    updateFloatingBar();
    if (!items.length) {
      $('cart-content').innerHTML = '<div class="empty-state"><div class="empty-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg></div>' +
        '<h3>Корзина пуста</h3><p>Добавьте блюда из каталога, чтобы оформить предзаказ.</p><button class="btn-primary" data-page="menu" type="button">Перейти в каталог</button></div>';
      return;
    }
    $('cart-content').innerHTML = '<div class="card-panel">' + items.map(function (p) {
      return '<div class="cart-row"><div class="cart-thumb">' + C.esc(p.emoji || '🍽') + '</div><div class="cart-info"><b>' + C.esc(p.name) + '</b><small class="num">' + p.price + ' ₽ × ' + cart[p.id] + ' шт.</small></div>' +
        '<div class="qty-control"><button data-dec="' + p.id + '" type="button" aria-label="Меньше">−</button><b class="num">' + cart[p.id] + '</b><button data-add="' + p.id + '" type="button" aria-label="Больше">+</button></div></div>';
    }).join('') + '<div class="cart-summary"><span>Итого</span><span class="num">' + total() + ' ₽</span></div>' +
      '<div class="actions-stack" style="margin-top:16px;"><button class="btn-primary full" data-page="checkout" type="button">Продолжить оформление</button>' +
      '<button class="btn-ghost full" data-page="menu" type="button">Добавить ещё блюда</button></div></div>';
  }

  function calc() {
    var subtotal = total(), maxAllowed = Math.min(balance, Math.floor(subtotal * 0.3));
    var use = $('use-shab-toggle').checked && maxAllowed > 0;
    return { subtotal: subtotal, maxAllowed: maxAllowed, use: use, discount: use ? maxAllowed : 0, pay: subtotal - (use ? maxAllowed : 0) };
  }
  function updatePaymentScreen() {
    var r = calc();
    updateBalancesUI();
    $('payment-subtotal').textContent = r.subtotal + ' ₽';
    $('max-shab-pay').textContent = r.maxAllowed;
    $('shab-discount-rub').textContent = r.maxAllowed;
    $('receipt-discount').textContent = '−' + r.discount + ' ₽';
    $('receipt-discount-row').style.opacity = r.use ? '1' : '0.4';
    $('shab-calc-note').textContent = r.use ? 'Будет списано ' + r.discount + ' баллов (−' + r.discount + ' ₽)' : 'Списание баллов отключено — оплата 100% картой';
    $('payment-total').textContent = r.pay + ' ₽';
    $('btn-pay-amount').textContent = r.pay + ' ₽';
  }

  /* ---------- статус заказа ---------- */
  var STATUS = {
    accepted:   { title: 'Заказ передан на кухню', text: 'Ожидайте подтверждения приготовления.', done: 1, active: 1 },
    cooking:    { title: 'Заказ готовится', text: 'Сотрудник кафе собирает ваш заказ.', done: 1, active: 1 },
    delivering: { title: 'Заказ передан в доставку', text: 'Курьер направляется в указанную аудиторию.', done: 2, active: 2 },
    delivered:  { title: 'Заказ доставлен', text: 'Приятного аппетита!', done: 4, active: -1 },
    cancelled:  { title: 'Заказ отменён', text: 'Списанные Шабурята возвращены на баланс.', done: 0, active: -1 }
  };
  function renderStatus() {
    var empty = !order;
    $('status-empty').hidden = !empty; $('status-body').hidden = empty;
    if (empty) return;
    var st = STATUS[order.status] || STATUS.accepted;
    $('order-number').textContent = order.id;
    $('order-title').textContent = st.title;
    var pay = order.bonus_spent > 0 ? 'оплачено ' + order.total + ' ₽ картой + ' + order.bonus_spent + ' Шабурят' : 'оплачено ' + order.total + ' ₽ картой';
    $('order-description').textContent = order.building + ', ' + order.room + ' · ' + order.delivery_time + ' (' + pay + '). ' + st.text;
    all('#timeline .step').forEach(function (li, i) {
      li.classList.remove('done', 'active', 'cancelled');
      if (order.status === 'cancelled') { li.classList.add('cancelled'); return; }
      if (i < st.done && i !== st.active) li.classList.add('done');
      if (i === st.active) li.classList.add('active');
    });
    $('legal-note').className = 'legal-note' + (order.status === 'cancelled' ? ' cancelled' : '');
  }
  function loadOrder() {
    return api.lastOrder().then(function (o) { order = o; renderStatus(); }, function () { /* оставляем прежний статус */ });
  }
  function startPoll() {
    stopPoll();
    pollT = setInterval(function () { if (!document.hidden) loadOrder(); }, 20000);
  }
  function stopPoll() { if (pollT) { clearInterval(pollT); pollT = null; } }

  /* ---------- навигация ---------- */
  function showPage(name) {
    activePage = name;
    all('.page').forEach(function (x) {
      x.classList.remove('active');
      if (x.id === 'page-' + name) { void x.offsetWidth; x.classList.add('active'); }
    });
    all('.nav-item').forEach(function (x) { x.classList.toggle('active', x.dataset.page === name); });
    if (name === 'menu') renderProducts();
    if (name === 'cart') renderCart();
    if (name === 'payment') updatePaymentScreen();
    if (name === 'status') { loadOrder(); startPoll(); } else { stopPoll(); }
    updateFloatingBar();
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }

  function bumpCart() {
    var btn = document.querySelector('.cart-btn');
    if (!btn) return;
    btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump');
  }

  /* изменение корзины: сразу в интерфейсе, на сервер — по очереди; при ошибке откат */
  function changeQty(id, delta) {
    var prev = cart[id] || 0, next = Math.max(0, Math.min(99, prev + delta));
    if (next === prev) return;
    if (next > 0) cart[id] = next; else delete cart[id];
    renderProducts(); renderCart();
    if (delta > 0) bumpCart();
    writeChain = writeChain.then(function () { return api.setQty(id, next); }).catch(function (e) {
      if (prev > 0) cart[id] = prev; else delete cart[id];
      renderProducts(); renderCart();
      C.toast('Не удалось обновить корзину: ' + C.errText(e), true);
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target, add = t.closest('[data-add]');
    if (add) { changeQty(+add.dataset.add, 1); return; }
    var dec = t.closest('[data-dec]');
    if (dec) { changeQty(+dec.dataset.dec, -1); return; }
    var page = t.closest('[data-page]');
    if (page) { showPage(page.dataset.page); return; }
    var cat = t.closest('[data-category]');
    if (cat) {
      category = cat.dataset.category;
      all('.chip').forEach(function (x) { x.classList.toggle('selected', x === cat); });
      renderProducts();
    }
  });

  $('search-input').addEventListener('input', function (e) { searchQuery = e.target.value.trim().toLowerCase(); renderProducts(); });
  $('use-shab-toggle').addEventListener('change', updatePaymentScreen);

  $('to-payment').addEventListener('click', function () {
    if (!$('room').value.trim()) { C.toast('Укажите аудиторию или точку выдачи.', true); $('room').focus(); return; }
    // баланс мог измениться (начисления в других модулях) — обновляем перед оплатой
    api.balance().then(function (b) { balance = b; }, function () { /* используем последнее известное */ }).then(function () { showPage('payment'); });
  });

  $('pay-confirm').addEventListener('click', function () {
    if (paying) return;
    if (!count()) { C.toast('Корзина пуста.', true); return; }
    paying = true; var btn = $('pay-confirm'); btn.disabled = true;
    var r = calc();
    writeChain.then(function () {
      return api.place({ building: $('building').value, room: $('room').value.trim(), time: $('delivery').value, use: r.use });
    }).then(function () {
      cart = {};
      return Promise.all([api.balance().then(function (b) { balance = b; }, function () {}), loadOrder()]);
    }).then(function () {
      updateBalancesUI(); renderCart(); showPage('status');
    }, function (e) {
      C.toast(C.errText(e), true);
      // состав корзины мог измениться на сервере — перечитываем
      api.cart().then(function (m) { cart = m; renderProducts(); renderCart(); }, function () {});
    }).then(function () { paying = false; btn.disabled = false; });
  });

  $('new-order').addEventListener('click', function () { showPage('menu'); });

  /* ---------- модальное окно правил Шабурят ---------- */
  function toggleModal(open) {
    var m = $('shab-modal');
    m.classList.toggle('open', open);
    m.setAttribute('aria-hidden', String(!open));
    if (open) loadWeek();
  }
  function loadWeek() {
    api.week().then(function (rows) {
      var g = null; (rows || []).forEach(function (r) { if (r.rule === '_global') g = r; });
      var el = $('modal-week');
      if (!g) { el.hidden = true; return; }
      el.textContent = 'Начислено на этой неделе: ' + g.earned + ' из ' + g.weekly_cap + ' баллов.';
      el.hidden = false;
    }, function () { /* необязательная информация */ });
  }
  $('open-shab-info').addEventListener('click', function () { toggleModal(true); });
  $('hero-wallet-card').addEventListener('click', function () { toggleModal(true); });
  $('hero-wallet-card').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleModal(true); } });
  $('close-shab-modal').addEventListener('click', function () { toggleModal(false); });
  $('shab-modal').addEventListener('click', function (e) { if (e.target === $('shab-modal')) toggleModal(false); });

  /* ---------- загрузка ---------- */
  function loadAll() {
    $('products').innerHTML = '<div class="empty-state grid-all"><p>Загрузка меню…</p></div>';
    return Promise.all([api.products(), api.cart(), api.balance()]).then(function (r) {
      products = r[0] || []; cart = r[1] || {}; balance = r[2] || 0; loadedOk = true;
      // позиции, снятые с продажи, из корзины убираем (ограничения RLS)
      var ids = {}; products.forEach(function (p) { ids[p.id] = 1; });
      Object.keys(cart).forEach(function (k) { if (!ids[k]) delete cart[k]; });
      updateBalancesUI(); renderProducts(); renderCart();
    }, function (e) {
      $('products').innerHTML = '<div class="empty-state grid-all"><h3>Не удалось загрузить меню</h3><p>' + C.esc(C.errText(e)) + '</p><button class="btn-primary" id="retry-load" type="button">Повторить</button></div>';
      $('retry-load').addEventListener('click', loadAll);
    });
  }
  if (C.demo) C.toast('Демо-режим: Supabase не настроен, данные не сохраняются.');
  updateFloatingBar();
  loadAll();
})();
