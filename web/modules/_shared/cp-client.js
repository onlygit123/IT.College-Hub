/* Общий клиент модулей College Platform (ES5/ES2015, без async/await).
   Единая сессия хаба (localStorage['cp.session']), запросы к Supabase REST/RPC, тема платформы.
   В клиенте используется ТОЛЬКО publishable/anon ключ из /config.js. */
(function (w) {
  'use strict';
  var CFG = w.CP_CONFIG || {};
  var C = w.CPC = { cfg: CFG, demo: !(CFG.supabaseUrl && CFG.supabaseAnonKey) };

  /* ---------- хранилище ---------- */
  function lsGet(k) { try { return w.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { w.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  /* ---------- тема платформы (cp.theme = light | dark, по умолчанию dark) ---------- */
  function applyTheme() {
    var v = lsGet('cp.theme'), t = (v === 'light' || v === 'dark') ? v : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'light' ? '#F4F6FB' : '#050510');
  }
  applyTheme();
  w.addEventListener('storage', function (e) { if (e.key === 'cp.theme') applyTheme(); });
  C.applyTheme = applyTheme;

  /* ---------- сессия ---------- */
  C.session = function () {
    try { var s = JSON.parse(lsGet('cp.session')); return s && s.access_token ? s : null; } catch (e) { return null; }
  };
  C.toHub = function () { w.location.replace('/'); };
  C.userId = function () { var s = C.session(); return s && s.user && s.user.id; };

  var refreshing = null;
  function refresh() {
    if (refreshing) return refreshing;
    var s = C.session();
    if (!s || !s.refresh_token || C.demo || s.demo) { return Promise.reject({ status: 401, message: 'Сессия недоступна' }); }
    refreshing = w.fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: CFG.supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok || !d.access_token) throw { status: 401, message: 'Сессия истекла' };
        var ns = { access_token: d.access_token, refresh_token: d.refresh_token || s.refresh_token,
          expires_at: d.expires_at || (Math.floor(Date.now() / 1000) + (d.expires_in || 3600)),
          user: { id: (d.user && d.user.id) || (s.user && s.user.id), email: (d.user && d.user.email) || (s.user && s.user.email) } };
        lsSet('cp.session', JSON.stringify(ns));
        return ns;
      });
    }).then(function (ns) { refreshing = null; return ns; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }

  /* ---------- REST / RPC ---------- */
  function request(method, path, schema, body, prefer, retried) {
    var s = C.session();
    if (!s) { C.toHub(); return Promise.reject({ status: 401, message: 'Нет сессии' }); }
    var needs = s.expires_at && (s.expires_at - 30) < Math.floor(Date.now() / 1000);
    return (needs ? refresh() : Promise.resolve(s)).then(function (sess) {
      var h = { apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + sess.access_token, 'Content-Type': 'application/json' };
      if (schema && schema !== 'public') h[(method === 'GET' || method === 'HEAD') ? 'Accept-Profile' : 'Content-Profile'] = schema;
      if (prefer) h.Prefer = prefer;
      return w.fetch(CFG.supabaseUrl + '/rest/v1/' + path, { method: method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    }, function (e) { C.toHub(); throw e; }).then(function (r) {
      return r.text().then(function (t) {
        var d = null; try { d = t ? JSON.parse(t) : null; } catch (e) { d = null; }
        if (r.ok) return d;
        if (r.status === 401 && !retried) {
          return refresh().then(function () { return request(method, path, schema, body, prefer, true); }, function (e) { C.toHub(); throw e; });
        }
        throw { status: r.status, code: d && d.code, message: (d && (d.message || d.error_description || d.hint)) || ('Ошибка ' + r.status) };
      });
    }, function (e) {
      if (e && e.status) throw e;
      throw { status: 0, offline: true, message: 'Нет связи с сервером' };
    });
  }
  C.get = function (schema, path) { return request('GET', path, schema); };
  C.post = function (schema, path, body, prefer) { return request('POST', path, schema, body, prefer); };
  C.patch = function (schema, path, body) { return request('PATCH', path, schema, body, 'return=minimal'); };
  C.del = function (schema, path) { return request('DELETE', path, schema, undefined, 'return=minimal'); };
  C.rpc = function (schema, name, args) { return request('POST', 'rpc/' + name, schema, args || {}); };


  /* ---------- Storage (приватные бакеты; только publishable-ключ + JWT пользователя) ---------- */
  function authed(fn) {
    var s = C.session();
    if (!s) { C.toHub(); return Promise.reject({ status: 401, message: 'Нет сессии' }); }
    var needs = s.expires_at && (s.expires_at - 30) < Math.floor(Date.now() / 1000);
    return (needs ? refresh() : Promise.resolve(s)).then(fn);
  }
  function storageErr(r, d) { return { status: r.status, message: (d && (d.message || d.error)) || ('Ошибка ' + r.status) }; }
  function safeName(n) { return String(n || 'file').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80) || 'file'; }
  C.upload = function (bucket, file, prefix) {
    return authed(function (sess) {
      var path = (prefix || C.userId()) + '/' + Date.now() + '-' + safeName(file.name);
      return w.fetch(CFG.supabaseUrl + '/storage/v1/object/' + bucket + '/' + path, {
        method: 'POST',
        headers: { apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + sess.access_token, 'x-upsert': 'false',
          'Content-Type': file.type || 'application/octet-stream' },
        body: file
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok) throw storageErr(r, d);
          return path;
        });
      }, function () { throw { status: 0, offline: true, message: 'Нет связи с сервером' }; });
    });
  };
  C.signedUrl = function (bucket, path, seconds) {
    return authed(function (sess) {
      return w.fetch(CFG.supabaseUrl + '/storage/v1/object/sign/' + bucket + '/' + path, {
        method: 'POST',
        headers: { apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + sess.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: seconds || 300 })
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          if (!r.ok || !d || !d.signedURL) throw storageErr(r, d);
          var u = d.signedURL;
          return /^https?:/.test(u) ? u : CFG.supabaseUrl + '/storage/v1' + (u.charAt(0) === '/' ? '' : '/') + u;
        });
      }, function () { throw { status: 0, offline: true, message: 'Нет связи с сервером' }; });
    });
  };
  C.removeObject = function (bucket, path) {
    return authed(function (sess) {
      return w.fetch(CFG.supabaseUrl + '/storage/v1/object/' + bucket + '/' + path, {
        method: 'DELETE', headers: { apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + sess.access_token } });
    });
  };
  /* Открыть внешнюю/подписанную ссылку в системном браузере.
     В Android-оболочке (UA содержит CollegePlatform/) навигация на внешний https перехватывается
     shouldOverrideUrlLoading и уходит в системный браузер; JS-клик по target=_blank без жеста
     пользователя в WebView блокируется, поэтому там используется location.assign. */
  C.openExternal = function (url) {
    if (!/^https:\/\//i.test(url)) return;
    if (/CollegePlatform\//.test(w.navigator.userAgent || '')) { w.location.assign(url); return; }
    var a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.style.display = 'none'; document.body.appendChild(a); a.click(); document.body.removeChild(a);
  };

  /* ---------- профиль ---------- */
  C.profile = function () {
    if (C.demo) {
      var cached = null; try { cached = JSON.parse(lsGet('cp.profile')); } catch (e) { cached = null; }
      return Promise.resolve(cached || { id: C.userId(), display_name: 'Демо-пользователь', role: 'student', group_name: '2ИП-7-25', enrollment_status: 'active', is_active: true });
    }
    return C.get('public', 'profiles?select=*&id=eq.' + encodeURIComponent(C.userId())).then(function (a) { return a && a[0] || null; });
  };

  /* ---------- утилиты UI ---------- */
  C.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var toastEl = null, toastT = null;
  C.toast = function (msg, isErr) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'cp-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.className = 'cp-toast show' + (isErr ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.className = 'cp-toast'; }, 3800);
  };
  C.errText = function (e) { return (e && e.message) ? e.message : 'Что-то пошло не так'; };
  C.backIcon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';

  if (!C.session()) C.toHub();   // модуль работает только внутри сессии хаба
})(window);
