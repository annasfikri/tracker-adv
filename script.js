/* ==========================================================================
   MLBB WR Tracker by Dayy — Logika Aplikasi
   Mendukung penyimpanan localStorage, manajemen hero kustom, kalkulasi WR,
   grafik batang Chart.js dua mode, dan Export/Import JSON v2.
   ========================================================================== */

(function () {
  'use strict';

  // Daftar bawaan 129 hero MLBB
  const BUILTIN_HEROES = [
    'Aamon', 'Akai', 'Aldous', 'Alice', 'Alpha', 'Alucard', 'Angela', 'Argus', 'Arlott', 'Atlas', 'Aulus', 'Aurora',
    'Badang', 'Balmond', 'Bane', 'Barats', 'Baxia', 'Beatrix', 'Belerick', 'Benedetta', 'Brody',
    'Carmilla', 'Cecilion', 'Chang\u2019e', 'Chip', 'Chou', 'Cici', 'Clint', 'Claude', 'Cyclops',
    'Diggie', 'Dyrroth',
    'Edith', 'Esmeralda', 'Estes', 'Eudora',
    'Fanny', 'Faramis', 'Floryn', 'Franco', 'Fredrinn', 'Freya',
    'Gatotkaca', 'Gloo', 'Gord', 'Grock', 'Granger', 'Gusion', 'Guinevere',
    'Hanabi', 'Hanzo', 'Harley', 'Harith', 'Hayabusa', 'Helcurt', 'Hilda', 'Hylos',
    'Irithel', 'Ixia',
    'Jawhead', 'Johnson', 'Joy', 'Julian',
    'Kadita', 'Kagura', 'Kaja', 'Kalea', 'Karina', 'Karrie', 'Khaleed', 'Khufra', 'Kimmy',
    'Lancelot', 'Lapu-Lapu', 'Lesley', 'Leomord', 'Ling', 'Lolita', 'Luo Yi', 'Lukas', 'Lunox', 'Lylia',
    'Marcel', 'Martis', 'Masha', 'Mathilda', 'Melissa', 'Minotaur', 'Miya', 'Moskov',
    'Nana', 'Natan', 'Natalia', 'Nolan', 'Novaria',
    'Obsidia', 'Odette',
    'Paquito', 'Pharsa', 'Phoveus', 'Popol and Kupa',
    'Rafaela', 'Roger', 'Ruby',
    'Saber', 'Selena', 'Silvanna', 'Sora', 'Sun', 'Suyou',
    'Terizla', 'Thamuz', 'Tigreal',
    'Uranus',
    'Valentina', 'Vale', 'Valir', 'Vexana',
    'Wanwan',
    'Xavier', 'X.Borg',
    'Yi Sun-shin', 'Yin', 'Yve', 'Yu Zhong',
    'Zhask', 'Zhuxin', 'Zilong', 'Zetian'
  ];

  // Key localStorage (tetap kompatibel dengan format versi lama "heroes")
  const STORAGE_KEY_HEROES = 'heroes';
  const STORAGE_KEY_CUSTOM_HEROES = 'mlbb_custom_heroes';
  const STORAGE_KEY_LAST_UID = 'mlbb_last_synced_uid';

  // Konfigurasi Firebase Web App (project: trackeradv)
  // Verifikasi ulang apiKey di Firebase Console -> Project settings jika login/sync gagal.
  const FIREBASE_SDK_VERSION = '11.6.1';
  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyDXuoHiIevZyNcXInFslumj_7_H2sY1-qg',
    authDomain: 'trackeradv.firebaseapp.com',
    projectId: 'trackeradv',
    storageBucket: 'trackeradv.firebasestorage.app',
    messagingSenderId: '305080416037',
    appId: '1:305080416037:web:fa8d59f600953ecc12cccc',
    measurementId: 'G-GVWKQ0ZB4R'
  };

  // ID sesi tab unik untuk mencegah gema snapshot dari penulisan sendiri
  const clientSessionId = 's_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now();

  // State Aplikasi
  let heroes = [];
  let customHeroes = [];
  let chartInstance = null;
  let chartMode = 'compare'; // 'compare' | 'history'
  let selectedHeroIndex = 0;
  let searchQuery = '';
  let sortMode = 'default';
  let rosterFilter = 'all'; // 'all' | 'custom' | 'builtin'
  let rosterSearchQuery = '';
  let editingHeroIndex = null;
  let editingCustomHeroIndex = null;
  let confirmCallback = null;

  // State Firebase Cloud Sync
  let fb = null; // { auth, db, authMod, fsMod, provider }
  let currentUser = null;
  let unsubscribeUserDoc = null;
  let isApplyingRemote = false;
  let initialSyncResolved = false;
  let syncWriteTimer = null;
  let hasPendingLocalWrite = false;
  let syncStatusState = 'local'; // 'local' | 'syncing' | 'synced' | 'error'
  let pendingSyncChoiceData = null;
  let syncGen = 0;
  let isSyncConnecting = false;

  // Utilitas Umum
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Normalisasi nama hero untuk mencegah duplikat (termasuk apostrof lurus/lengkung/backtick)
  function normalizeHeroKey(name) {
    return String(name || '')
      .trim()
      .toLowerCase()
      .replace(/[\u2018\u2019\u201A\u201B\u0060]/g, "'")
      .replace(/\s+/g, ' ');
  }

  function cleanHeroName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ');
  }

  // Notifikasi Toast (pengganti alert native)
  function showToast(message, type) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toastType = type || 'info';
    let colorClass = 'border-sky-500/40 bg-slate-900/95 text-sky-200';
    let iconColor = 'text-sky-400';

    if (toastType === 'success') {
      colorClass = 'border-emerald-500/40 bg-slate-900/95 text-emerald-200';
      iconColor = 'text-emerald-400';
    } else if (toastType === 'warning') {
      colorClass = 'border-amber-500/40 bg-slate-900/95 text-amber-200';
      iconColor = 'text-amber-400';
    } else if (toastType === 'error') {
      colorClass = 'border-rose-500/40 bg-slate-900/95 text-rose-200';
      iconColor = 'text-rose-400';
    }

    const el = document.createElement('div');
    el.className = 'animate-toast pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-2xl backdrop-blur-md ' + colorClass;
    el.innerHTML =
      '<span class="h-2 w-2 shrink-0 rounded-full bg-current ' + iconColor + '"></span>' +
      '<span class="flex-1 leading-relaxed">' + escapeHtml(message) + '</span>';

    container.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, toastType === 'error' ? 6000 : 3000);
  }

  // Normalisasi item hero tracker (kompatibel penuh dengan format lama)
  function sanitizeHeroEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = cleanHeroName(raw.hero);
    if (!name) return null;

    const matchAwal = Math.max(0, Math.round(Number(raw.matchAwal) || 0));
    let wrAwal = Number(raw.wrAwal);
    if (!Number.isFinite(wrAwal)) wrAwal = 0;
    if (wrAwal > 1) wrAwal = wrAwal / 100;
    wrAwal = clamp(wrAwal, 0, 1);

    let wrTarget = Number(raw.wrTarget);
    if (!Number.isFinite(wrTarget)) wrTarget = 0.5;
    if (wrTarget > 1) wrTarget = wrTarget / 100;
    wrTarget = clamp(wrTarget, 0, 1);

    const win = Math.max(0, Math.round(Number(raw.win) || 0));
    const lose = Math.max(0, Math.round(Number(raw.lose) || 0));

    let history = [];
    if (Array.isArray(raw.history)) {
      history = raw.history.filter(function (r) {
        return r === 'W' || r === 'L';
      });
    }

    return {
      hero: name,
      matchAwal: matchAwal,
      wrAwal: wrAwal,
      wrTarget: wrTarget,
      win: win,
      lose: lose,
      history: history
    };
  }

  // Normalisasi item hero kustom
  function sanitizeCustomHeroEntry(raw) {
    if (typeof raw === 'string') {
      const nameOnly = cleanHeroName(raw);
      if (!nameOnly) return null;
      return { name: nameOnly, role: '', createdAt: Date.now() };
    }
    if (!raw || typeof raw !== 'object') return null;
    const name = cleanHeroName(raw.name || raw.hero);
    if (!name) return null;
    const allowedRoles = ['Fighter', 'Assassin', 'Mage', 'Marksman', 'Tank', 'Support'];
    const role = allowedRoles.indexOf(raw.role) !== -1 ? raw.role : '';
    return {
      name: name,
      role: role,
      createdAt: Number(raw.createdAt) || Date.now()
    };
  }

  // Muat data dari localStorage dengan penanganan error
  function loadData() {
    try {
      const storedHeroes = JSON.parse(localStorage.getItem(STORAGE_KEY_HEROES) || '[]');
      if (Array.isArray(storedHeroes)) {
        heroes = storedHeroes.map(sanitizeHeroEntry).filter(Boolean);
      } else {
        heroes = [];
      }
    } catch (err) {
      console.error('Gagal membaca data heroes:', err);
      heroes = [];
    }

    try {
      const storedCustom = JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_HEROES) || '[]');
      if (Array.isArray(storedCustom)) {
        const seen = new Set(BUILTIN_HEROES.map(normalizeHeroKey));
        customHeroes = [];
        storedCustom.forEach(function (item) {
          const entry = sanitizeCustomHeroEntry(item);
          if (!entry) return;
          const key = normalizeHeroKey(entry.name);
          if (!seen.has(key)) {
            seen.add(key);
            customHeroes.push(entry);
          }
        });
      } else {
        customHeroes = [];
      }
    } catch (err) {
      console.error('Gagal membaca custom heroes:', err);
      customHeroes = [];
    }

    if (selectedHeroIndex >= heroes.length) {
      selectedHeroIndex = Math.max(0, heroes.length - 1);
    }
  }

  function saveHeroes() {
    try {
      localStorage.setItem(STORAGE_KEY_HEROES, JSON.stringify(heroes));
    } catch (err) {
      showToast('Gagal menyimpan data ke browser (penyimpanan penuh?).', 'error');
    }
    scheduleCloudSync();
  }

  function saveCustomHeroes() {
    try {
      localStorage.setItem(STORAGE_KEY_CUSTOM_HEROES, JSON.stringify(customHeroes));
    } catch (err) {
      showToast('Gagal menyimpan roster kustom ke browser.', 'error');
    }
    scheduleCloudSync();
  }

  // =========================================================================
  // Firebase Authentication (Google) & Cloud Firestore Real-time Sync
  // =========================================================================
  function getLastSyncedUid() {
    try {
      return localStorage.getItem(STORAGE_KEY_LAST_UID) || '';
    } catch (err) {
      return '';
    }
  }

  function setLastSyncedUid(uid) {
    try {
      if (uid) {
        localStorage.setItem(STORAGE_KEY_LAST_UID, uid);
      } else {
        localStorage.removeItem(STORAGE_KEY_LAST_UID);
      }
    } catch (err) {
      // Abaikan error storage privat
    }
  }

  function mapFirebaseError(err) {
    const code = (err && err.code) || '';
    if (code === 'auth/unauthorized-domain') {
      return 'Domain ini belum terdaftar di Firebase Authentication -> Authorized domains (tambahkan annasfikri.github.io).';
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Login Google dibatalkan.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Login Google belum diaktifkan di Firebase Console -> Authentication -> Sign-in method.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Koneksi jaringan bermasalah. Periksa koneksi internet kamu.';
    }
    if (code === 'auth/invalid-api-key') {
      return 'API key Firebase tidak valid. Periksa kembali FIREBASE_CONFIG di script.js.';
    }
    if (code === 'permission-denied') {
      const detail = err && err.message ? ' [' + err.message + ']' : '';
      return 'Akses Firestore ditolak (project: ' + FIREBASE_CONFIG.projectId + '). Pastikan propagasi Security Rules selesai, App Check tidak mengunci Firestore, lalu cek Console (F12).' + detail;
    }
    if (code === 'unavailable') {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return 'Perangkat sedang offline (tidak ada koneksi internet). Periksa Wi-Fi atau data seluler HP kamu.';
      }
      return 'Firestore tidak dapat dijangkau (unavailable). Coba matikan AdBlock/Private DNS/VPN di HP, pastikan database Firestore "(default)" sudah dibuat di Firebase Console, lalu ketuk "Gagal Sync".';
    }
    if (code === 'failed-precondition') {
      return 'Database Firestore belum siap (failed-precondition). Pastikan mode database Native sudah diaktifkan di Firebase Console.';
    }
    if (code === 'not-found') {
      return 'Database Firestore "(default)" belum ditemukan (not-found). Buat database di Firebase Console dengan ID "(default)".';
    }
    if (code === 'deadline-exceeded') {
      return 'Koneksi ke Firestore timeout. Ketuk status "Gagal Sync" untuk mencoba ulang.';
    }
    return (err && err.message)
      ? 'Kendala Cloud Sync' + (code ? ' (' + code + ')' : '') + ': ' + err.message
      : 'Terjadi kendala saat sinkronisasi Cloud.';
  }

  function setSyncStatus(state, label) {
    syncStatusState = state;
    const dot = document.getElementById('cloudSyncDot');
    const text = document.getElementById('cloudSyncLabel');
    const btn = document.getElementById('cloudSyncStatusBtn');
    if (!dot || !text || !btn) return;

    text.textContent = label;
    if (state === 'syncing') {
      dot.className = 'sync-pulse h-2 w-2 rounded-full bg-sky-400';
      btn.className = 'inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300 transition';
    } else if (state === 'synced') {
      dot.className = 'h-2 w-2 rounded-full bg-emerald-400';
      btn.className = 'inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 transition';
    } else if (state === 'error') {
      dot.className = 'h-2 w-2 rounded-full bg-rose-400';
      btn.className = 'inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/25';
    } else {
      dot.className = 'h-2 w-2 rounded-full bg-slate-400';
      btn.className = 'inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300 transition';
    }
  }

  function renderAuthUI(user) {
    const loggedOutBox = document.getElementById('cloudAuthLoggedOut');
    const loggedInBox = document.getElementById('cloudAuthLoggedIn');
    const avatarEl = document.getElementById('cloudUserAvatar');
    const initialEl = document.getElementById('cloudUserInitial');
    const nameEl = document.getElementById('cloudUserName');
    const footerNote = document.getElementById('footerSyncNote');

    if (!loggedOutBox || !loggedInBox) return;

    if (user) {
      loggedOutBox.classList.add('hidden');
      loggedInBox.classList.remove('hidden');
      loggedInBox.classList.add('flex');

      const displayLabel = user.displayName || user.email || 'Pengguna';
      const firstChar = displayLabel.trim().charAt(0).toUpperCase() || 'U';
      if (nameEl) nameEl.textContent = displayLabel;
      if (initialEl) initialEl.textContent = firstChar;

      if (avatarEl && initialEl) {
        if (user.photoURL) {
          avatarEl.onerror = function () {
            avatarEl.classList.add('hidden');
            initialEl.classList.remove('hidden');
          };
          avatarEl.src = user.photoURL;
          avatarEl.classList.remove('hidden');
          initialEl.classList.add('hidden');
        } else {
          avatarEl.classList.add('hidden');
          initialEl.classList.remove('hidden');
        }
      }

      if (footerNote) {
        footerNote.textContent = 'Tersinkronisasi real-time via Firebase Cloud (Google) + cadangan lokal browser.';
      }
    } else {
      loggedOutBox.classList.remove('hidden');
      loggedInBox.classList.add('hidden');
      loggedInBox.classList.remove('flex');
      setSyncStatus('local', 'Lokal');

      if (footerNote) {
        footerNote.textContent = 'Data tersimpan di browser (localStorage). Login Google untuk sinkronisasi otomatis laptop & HP.';
      }
    }
  }

  function buildComparablePayload(hArr, cArr) {
    const cleanH = (Array.isArray(hArr) ? hArr : [])
      .map(sanitizeHeroEntry)
      .filter(Boolean)
      .map(function (h) {
        return {
          hero: h.hero,
          matchAwal: h.matchAwal,
          wrAwal: Number(h.wrAwal.toFixed(6)),
          wrTarget: Number(h.wrTarget.toFixed(6)),
          win: h.win,
          lose: h.lose,
          history: h.history
        };
      });
    const cleanC = (Array.isArray(cArr) ? cArr : [])
      .map(sanitizeCustomHeroEntry)
      .filter(Boolean)
      .map(function (c) {
        return { name: c.name, role: c.role || '' };
      });
    return JSON.stringify({ h: cleanH, c: cleanC });
  }

  function applyRemoteData(data) {
    isApplyingRemote = true;
    try {
      if (Array.isArray(data.heroes)) {
        heroes = data.heroes.map(sanitizeHeroEntry).filter(Boolean);
      } else {
        heroes = [];
      }

      if (Array.isArray(data.customHeroes)) {
        const seen = new Set(BUILTIN_HEROES.map(normalizeHeroKey));
        customHeroes = [];
        data.customHeroes.forEach(function (item) {
          const entry = sanitizeCustomHeroEntry(item);
          if (!entry) return;
          const key = normalizeHeroKey(entry.name);
          if (!seen.has(key)) {
            seen.add(key);
            customHeroes.push(entry);
          }
        });
      } else {
        customHeroes = [];
      }

      if (selectedHeroIndex >= heroes.length) {
        selectedHeroIndex = Math.max(0, heroes.length - 1);
      }
      if (heroes.length === 0) {
        chartMode = 'compare';
      }

      saveHeroes();
      saveCustomHeroes();
      populateDatalist();
      updateRosterIndicators();
      updateNewHeroBanner();
      renderRosterList();
      renderAll();
    } finally {
      isApplyingRemote = false;
    }
  }

  function mergeLocalAndCloud(remoteData) {
    const remoteHeroes = Array.isArray(remoteData.heroes)
      ? remoteData.heroes.map(sanitizeHeroEntry).filter(Boolean)
      : [];
    const remoteCustom = Array.isArray(remoteData.customHeroes)
      ? remoteData.customHeroes.map(sanitizeCustomHeroEntry).filter(Boolean)
      : [];

    const mergedHeroes = remoteHeroes.slice();
    const heroKeys = new Set(mergedHeroes.map(function (h) {
      return normalizeHeroKey(h.hero);
    }));
    heroes.forEach(function (h) {
      const k = normalizeHeroKey(h.hero);
      if (!heroKeys.has(k)) {
        heroKeys.add(k);
        mergedHeroes.push(h);
      }
    });

    const seenCustom = new Set(BUILTIN_HEROES.map(normalizeHeroKey));
    const mergedCustom = [];
    remoteCustom.concat(customHeroes).forEach(function (c) {
      const k = normalizeHeroKey(c.name);
      if (!seenCustom.has(k)) {
        seenCustom.add(k);
        mergedCustom.push(c);
      }
    });

    applyRemoteData({ heroes: mergedHeroes, customHeroes: mergedCustom });
  }

  function openSyncChoiceModal(remoteData) {
    pendingSyncChoiceData = remoteData;
    const cloudH = Array.isArray(remoteData.heroes) ? remoteData.heroes.length : 0;
    const cloudC = Array.isArray(remoteData.customHeroes) ? remoteData.customHeroes.length : 0;
    const cloudNote = cloudC > 0 ? ' (+' + cloudC + ' kustom)' : '';
    const localNote = customHeroes.length > 0 ? ' (+' + customHeroes.length + ' kustom)' : '';

    document.getElementById('syncChoiceCloudCount').textContent = cloudH + ' hero' + cloudNote;
    document.getElementById('syncChoiceLocalCount').textContent = heroes.length + ' hero' + localNote;

    const modal = document.getElementById('modalSyncChoice');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    syncBodyScrollLock();
  }

  function closeSyncChoiceModal() {
    const modal = document.getElementById('modalSyncChoice');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    pendingSyncChoiceData = null;
    syncBodyScrollLock();
  }

  function scheduleCloudSync() {
    if (!currentUser || !fb || isApplyingRemote || !initialSyncResolved) return;
    hasPendingLocalWrite = true;
    setSyncStatus('syncing', 'Menyinkronkan...');
    clearTimeout(syncWriteTimer);
    syncWriteTimer = setTimeout(function () {
      pushDataToCloud(false);
    }, 250);
  }

  function waitMs(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function isRetryableFirestoreError(err) {
    const code = (err && err.code) || '';
    const msg = String((err && err.message) || '').toLowerCase();
    return (
      code === 'unavailable' ||
      code === 'deadline-exceeded' ||
      code === 'resource-exhausted' ||
      code === 'aborted' ||
      msg.indexOf('network') !== -1 ||
      msg.indexOf('offline') !== -1
    );
  }

  async function tryEnableFirestoreNetwork() {
    if (!fb || !fb.db || typeof fb.fsMod.enableNetwork !== 'function') return;
    try {
      await fb.fsMod.enableNetwork(fb.db);
    } catch (err) {
      console.warn('enableNetwork warning:', err);
    }
  }

  // Ambil dokumen dengan retry bertahap agar tahan putus sesaat atau token/propagasi rules baru saat login
  async function getDocWithRetry(userDocRef, myGen, maxAttempts, user) {
    let lastErr = null;
    let refreshedTokenOnce = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (myGen !== syncGen) {
        throw { code: 'cancelled', message: 'Sync cancelled' };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw { code: 'unavailable', message: 'Client is offline' };
      }
      try {
        return await fb.fsMod.getDoc(userDocRef);
      } catch (err) {
        lastErr = err;
        const code = (err && err.code) || '';
        // Jika permission-denied terjadi tepat setelah login/publish rules, refresh token sekali lalu coba ulang
        if (code === 'permission-denied' && !refreshedTokenOnce && attempt < maxAttempts && user && typeof user.getIdToken === 'function') {
          refreshedTokenOnce = true;
          setSyncStatus('syncing', 'Memverifikasi akses...');
          try {
            await user.getIdToken(true);
          } catch (tokErr) {
            console.warn('Refresh token gagal:', tokErr);
          }
          await waitMs(1200);
          continue;
        }
        if (!isRetryableFirestoreError(err) || attempt === maxAttempts) {
          throw err;
        }
        setSyncStatus('syncing', 'Mencoba ulang (' + (attempt + 1) + '/' + maxAttempts + ')...');
        await tryEnableFirestoreNetwork();
        await waitMs(attempt * 1200);
      }
    }
    throw lastErr;
  }

  function stopRealtimeSync() {
    syncGen += 1;
    isSyncConnecting = false;
    initialSyncResolved = false;
    hasPendingLocalWrite = false;
    clearTimeout(syncWriteTimer);
    syncWriteTimer = null;
    if (typeof unsubscribeUserDoc === 'function') {
      try {
        unsubscribeUserDoc();
      } catch (err) {
        console.warn('unsubscribeUserDoc warning:', err);
      }
      unsubscribeUserDoc = null;
    }
  }

  function attachUserDocListener(userDocRef, uid) {
    if (typeof unsubscribeUserDoc === 'function') {
      try {
        unsubscribeUserDoc();
      } catch (err) {
        console.warn('unsubscribeUserDoc warning:', err);
      }
      unsubscribeUserDoc = null;
    }

    const myGen = syncGen;
    unsubscribeUserDoc = fb.fsMod.onSnapshot(
      userDocRef,
      function (snap) {
        if (myGen !== syncGen || !currentUser || currentUser.uid !== uid) return;
        if (!snap.exists()) return;
        const remoteData = snap.data() || {};
        // Abaikan gema perubahan dari sesi tab ini sendiri
        if (remoteData.updatedBy === clientSessionId) return;
        // Jangan timpa jika masih ada penulisan lokal yang tertunda
        if (hasPendingLocalWrite) return;

        const remoteHeroes = Array.isArray(remoteData.heroes) ? remoteData.heroes.map(sanitizeHeroEntry).filter(Boolean) : [];
        const remoteCustom = Array.isArray(remoteData.customHeroes) ? remoteData.customHeroes.map(sanitizeCustomHeroEntry).filter(Boolean) : [];
        const isIdentical = buildComparablePayload(heroes, customHeroes) === buildComparablePayload(remoteHeroes, remoteCustom);
        if (!isIdentical) {
          applyRemoteData({ heroes: remoteHeroes, customHeroes: remoteCustom });
          showToast('Data diperbarui otomatis dari perangkat lain.', 'info');
        }
        setSyncStatus('synced', 'Tersinkron');
      },
      function (err) {
        if (myGen !== syncGen || !currentUser || currentUser.uid !== uid) return;
        console.error('Firestore onSnapshot error:', err);
        setSyncStatus('error', 'Gagal Sync');
      }
    );
  }

  async function pushDataToCloud(silent) {
    if (!currentUser || !fb) return;
    clearTimeout(syncWriteTimer);
    syncWriteTimer = null;

    const myGen = syncGen;
    setSyncStatus('syncing', 'Menyinkronkan...');
    const userDocRef = fb.fsMod.doc(fb.db, 'users', currentUser.uid);
    const payload = {
      version: 2,
      heroes: heroes,
      customHeroes: customHeroes,
      updatedAtMs: Date.now(),
      updatedBy: clientSessionId,
      updatedAt: fb.fsMod.serverTimestamp()
    };

    try {
      await fb.fsMod.setDoc(userDocRef, payload);
      if (myGen !== syncGen) return;
      hasPendingLocalWrite = false;
      setSyncStatus('synced', 'Tersinkron');
    } catch (err) {
      if (myGen !== syncGen) return;
      console.error('Gagal menyimpan data ke Cloud:', err);
      hasPendingLocalWrite = true;
      setSyncStatus('error', 'Gagal Sync');
      if (!silent) {
        showToast(mapFirebaseError(err), 'error');
      }
    }
  }

  async function startRealtimeSync(user) {
    if (!user || !fb) return;
    stopRealtimeSync();
    const myGen = syncGen;
    isSyncConnecting = true;
    setSyncStatus('syncing', 'Menghubungkan...');

    try {
      // Pastikan ID token Firebase Auth siap sebelum membaca dokumen Firestore
      if (typeof user.getIdToken === 'function') {
        try {
          await user.getIdToken(false);
        } catch (tokErr) {
          console.warn('getIdToken warning:', tokErr);
        }
      }
      const userDocRef = fb.fsMod.doc(fb.db, 'users', user.uid);
      const snap = await getDocWithRetry(userDocRef, myGen, 3, user);
      if (myGen !== syncGen || !currentUser || currentUser.uid !== user.uid) return;

      const lastUid = getLastSyncedUid();
      const hasLocal = heroes.length > 0 || customHeroes.length > 0;

      if (!snap.exists()) {
        initialSyncResolved = true;
        setLastSyncedUid(user.uid);
        await pushDataToCloud(true);
        if (myGen !== syncGen || !currentUser || currentUser.uid !== user.uid) return;
        if (hasLocal) {
          showToast('Data lokal berhasil diunggah ke Cloud!', 'success');
        } else {
          showToast('Sinkronisasi Cloud aktif!', 'success');
        }
        attachUserDocListener(userDocRef, user.uid);
        return;
      }

      const remoteData = snap.data() || {};
      const remoteHeroes = Array.isArray(remoteData.heroes) ? remoteData.heroes.map(sanitizeHeroEntry).filter(Boolean) : [];
      const remoteCustom = Array.isArray(remoteData.customHeroes) ? remoteData.customHeroes.map(sanitizeCustomHeroEntry).filter(Boolean) : [];
      const hasRemote = remoteHeroes.length > 0 || remoteCustom.length > 0;

      const sameDeviceAccount = lastUid === user.uid;
      const isIdentical = buildComparablePayload(heroes, customHeroes) === buildComparablePayload(remoteHeroes, remoteCustom);

      if (isIdentical || sameDeviceAccount || !hasLocal) {
        if (!isIdentical) {
          applyRemoteData({ heroes: remoteHeroes, customHeroes: remoteCustom });
          if (!hasLocal && hasRemote) {
            showToast('Data dari Cloud berhasil dimuat (' + remoteHeroes.length + ' hero)!', 'success');
          }
        }
        setLastSyncedUid(user.uid);
        initialSyncResolved = true;
        setSyncStatus('synced', 'Tersinkron');
        attachUserDocListener(userDocRef, user.uid);
      } else if (!hasRemote) {
        setLastSyncedUid(user.uid);
        initialSyncResolved = true;
        await pushDataToCloud(true);
        if (myGen !== syncGen || !currentUser || currentUser.uid !== user.uid) return;
        showToast('Data lokal berhasil disinkronkan ke Cloud!', 'success');
        attachUserDocListener(userDocRef, user.uid);
      } else {
        setSyncStatus('syncing', 'Menunggu Pilihan');
        openSyncChoiceModal({ heroes: remoteHeroes, customHeroes: remoteCustom });
      }
    } catch (err) {
      if (err && err.code === 'cancelled') return;
      if (myGen !== syncGen || !currentUser || currentUser.uid !== user.uid) return;
      console.error('Gagal memuat data Cloud:', {
        code: err && err.code,
        message: err && err.message,
        projectId: FIREBASE_CONFIG.projectId,
        uid: user.uid,
        path: 'users/' + user.uid
      });
      setSyncStatus('error', 'Gagal Sync');
      showToast(mapFirebaseError(err), 'error');
    } finally {
      if (myGen === syncGen) {
        isSyncConnecting = false;
      }
    }
  }

  async function handleGoogleLogin() {
    if (window.location.protocol === 'file:') {
      showToast('Login Google tidak bisa dijalankan dari file://. Gunakan Live Server atau GitHub Pages.', 'warning');
      return;
    }
    if (!fb) {
      showToast('Firebase belum siap. Pastikan koneksi internet aktif lalu muat ulang halaman.', 'warning');
      return;
    }

    const btn = document.getElementById('btnGoogleLogin');
    if (btn) btn.disabled = true;

    try {
      await fb.authMod.signInWithPopup(fb.auth, fb.provider);
    } catch (err) {
      if (err && err.code === 'auth/popup-blocked') {
        showToast('Popup diblokir browser. Mengalihkan ke halaman login Google...', 'info');
        try {
          await fb.authMod.signInWithRedirect(fb.auth, fb.provider);
        } catch (redirErr) {
          showToast(mapFirebaseError(redirErr), 'error');
        }
      } else {
        showToast(mapFirebaseError(err), 'error');
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleGoogleLogout() {
    if (!fb) return;
    stopRealtimeSync();
    try {
      await fb.authMod.signOut(fb.auth);
      setLastSyncedUid('');
      showToast('Berhasil keluar. Data lokal di perangkat ini tetap aman.', 'info');
    } catch (err) {
      showToast(mapFirebaseError(err), 'error');
    }
  }

  async function initFirebase() {
    if (window.location.protocol === 'file:') {
      return;
    }
    try {
      const base = 'https://www.gstatic.com/firebasejs/' + FIREBASE_SDK_VERSION + '/';
      const modules = await Promise.all([
        import(base + 'firebase-app.js'),
        import(base + 'firebase-auth.js'),
        import(base + 'firebase-firestore.js')
      ]);

      const appMod = modules[0];
      const authMod = modules[1];
      const fsMod = modules[2];

      const app = appMod.getApps().length > 0
        ? appMod.getApp()
        : appMod.initializeApp(FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      // Paksa long-polling agar koneksi Firestore stabil di jaringan seluler, proxy ISP, dan Safari/Chrome HP
      let db;
      try {
        db = fsMod.initializeFirestore(app, {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 15 }
        });
      } catch (initDbErr) {
        console.warn('Fallback ke getFirestore:', initDbErr);
        db = fsMod.getFirestore(app);
      }
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      fb = { auth: auth, db: db, authMod: authMod, fsMod: fsMod, provider: provider };

      authMod.getRedirectResult(auth).catch(function (err) {
        if (err) {
          console.error('Redirect auth error:', err);
          showToast(mapFirebaseError(err), 'error');
        }
      });

      authMod.onAuthStateChanged(auth, function (user) {
        currentUser = user || null;
        renderAuthUI(currentUser);
        if (currentUser) {
          startRealtimeSync(currentUser);
        } else {
          stopRealtimeSync();
        }
      });
    } catch (err) {
      console.error('Gagal memuat Firebase SDK:', err);
      fb = null;
      setSyncStatus('local', 'Lokal');
    }
  }

  // Gabungkan roster bawaan + kustom dan urutkan alfabetis
  function getAllRosterItems() {
    const items = [];
    BUILTIN_HEROES.forEach(function (name) {
      items.push({ name: name, role: '', isCustom: false, customIndex: -1 });
    });
    customHeroes.forEach(function (entry, idx) {
      items.push({ name: entry.name, role: entry.role || '', isCustom: true, customIndex: idx });
    });
    items.sort(function (a, b) {
      return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
    });
    return items;
  }

  function findRosterHero(name) {
    const key = normalizeHeroKey(name);
    if (!key) return null;

    for (let i = 0; i < BUILTIN_HEROES.length; i++) {
      if (normalizeHeroKey(BUILTIN_HEROES[i]) === key) {
        return { name: BUILTIN_HEROES[i], isCustom: false, customIndex: -1 };
      }
    }
    for (let j = 0; j < customHeroes.length; j++) {
      if (normalizeHeroKey(customHeroes[j].name) === key) {
        return { name: customHeroes[j].name, isCustom: true, customIndex: j };
      }
    }
    return null;
  }

  function populateDatalist() {
    const datalist = document.getElementById('heroList');
    if (!datalist) return;
    datalist.innerHTML = '';
    const frag = document.createDocumentFragment();
    getAllRosterItems().forEach(function (item) {
      const opt = document.createElement('option');
      opt.value = item.name;
      frag.appendChild(opt);
    });
    datalist.appendChild(frag);
  }

  function updateRosterIndicators() {
    const total = BUILTIN_HEROES.length + customHeroes.length;
    const label = document.getElementById('rosterCountLabel');
    const badge = document.getElementById('rosterModalBadge');
    if (label) {
      if (customHeroes.length > 0) {
        label.textContent = total + ' hero tersedia (+' + customHeroes.length + ' kustom)';
      } else {
        label.textContent = total + ' hero MLBB tersedia';
      }
    }
    if (badge) {
      badge.textContent = total + ' Hero';
    }
  }

  function addCustomHeroToRoster(rawName, role, silent) {
    const name = cleanHeroName(rawName);
    if (!name) {
      return { ok: false, error: 'Nama hero tidak boleh kosong.' };
    }
    if (name.length > 40) {
      return { ok: false, error: 'Nama hero maksimal 40 karakter.' };
    }
    const existing = findRosterHero(name);
    if (existing) {
      return { ok: false, error: '"' + existing.name + '" sudah ada di daftar hero.' };
    }

    const entry = {
      name: name,
      role: role || '',
      createdAt: Date.now()
    };
    customHeroes.push(entry);
    saveCustomHeroes();
    populateDatalist();
    updateRosterIndicators();
    updateNewHeroBanner();

    if (!silent) {
      showToast('Hero "' + name + '" ditambahkan ke roster.', 'success');
    }
    return { ok: true, entry: entry };
  }

  // Banner deteksi otomatis saat user mengetik hero baru di form utama
  function updateNewHeroBanner() {
    const input = document.getElementById('inputHero');
    const banner = document.getElementById('newHeroBanner');
    const nameSpan = document.getElementById('newHeroBannerName');
    if (!input || !banner || !nameSpan) return;

    const typed = cleanHeroName(input.value);
    if (typed.length >= 2 && !findRosterHero(typed)) {
      nameSpan.textContent = typed;
      banner.classList.remove('hidden');
      banner.classList.add('flex');
    } else {
      banner.classList.add('hidden');
      banner.classList.remove('flex');
    }
  }

  // Kalkulasi WR, sisa win beruntun, dan buffer kekalahan
  function computeStats(h) {
    const matchAwal = Math.max(0, Math.round(Number(h.matchAwal) || 0));
    const win = Math.max(0, Math.round(Number(h.win) || 0));
    const lose = Math.max(0, Math.round(Number(h.lose) || 0));
    const wrAwal = clamp(Number(h.wrAwal) || 0, 0, 1);
    const target = clamp(Number(h.wrTarget) || 0, 0, 1);

    const match = matchAwal + win + lose;
    const winTotal = matchAwal * wrAwal + win;
    const wr = match === 0 ? 0 : winTotal / match;

    const impossible = target >= 1 - 1e-9 && match > 0 && winTotal < match - 1e-6;
    const isReached = match > 0 ? wr >= target - 1e-9 : target <= 0;

    let sisa = 0;
    if (!isReached && !impossible) {
      if (target >= 1 - 1e-9) {
        sisa = 1;
      } else {
        sisa = Math.max(1, Math.ceil((target * match - winTotal) / (1 - target) - 1e-9));
      }
    }

    let bufferLose = 0;
    if (isReached && target > 0 && match > 0) {
      bufferLose = Math.max(0, Math.floor(winTotal / target - match + 1e-9));
    }

    return {
      match: match,
      winTotal: winTotal,
      wr: wr,
      target: target,
      sisa: sisa,
      bufferLose: bufferLose,
      isReached: isReached,
      impossible: impossible
    };
  }

  // Bangun riwayat WR per match untuk mode Riwayat Hero Terpilih
  function generateWRHistory(h) {
    const labels = [];
    const values = [];
    const results = [];

    let win = h.matchAwal * h.wrAwal;
    let match = h.matchAwal;

    labels.push('Awal');
    values.push(match === 0 ? 0 : (win / match) * 100);
    results.push('START');

    h.history.forEach(function (res, idx) {
      match += 1;
      if (res === 'W') win += 1;
      labels.push('#' + (idx + 1) + ' ' + res);
      values.push(match === 0 ? 0 : (win / match) * 100);
      results.push(res);
    });

    return { labels: labels, values: values, results: results };
  }

  // Filter & Urutkan daftar hero tracker
  function getFilteredItems() {
    const query = searchQuery.trim().toLowerCase();
    const mapped = heroes
      .map(function (h, index) {
        return { h: h, index: index, stats: computeStats(h) };
      })
      .filter(function (item) {
        if (!query) return true;
        return item.h.hero.toLowerCase().indexOf(query) !== -1;
      });

    if (sortMode === 'wr-desc') {
      mapped.sort(function (a, b) {
        return b.stats.wr - a.stats.wr;
      });
    } else if (sortMode === 'wr-asc') {
      mapped.sort(function (a, b) {
        return a.stats.wr - b.stats.wr;
      });
    } else if (sortMode === 'match-desc') {
      mapped.sort(function (a, b) {
        return b.stats.match - a.stats.match;
      });
    } else if (sortMode === 'sisa-asc') {
      mapped.sort(function (a, b) {
        const aVal = a.stats.impossible ? 999999 : a.stats.sisa;
        const bVal = b.stats.impossible ? 999999 : b.stats.sisa;
        return aVal - bVal;
      });
    }

    return mapped;
  }

  // Kunci scroll body saat modal terbuka agar pengalaman mobile lebih rapi
  function syncBodyScrollLock() {
    const ids = ['modalEdit', 'modalRoster', 'modalConfirm', 'modalSyncChoice'];
    const anyOpen = ids.some(function (id) {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    });
    document.body.classList.toggle('overflow-hidden', anyOpen);
  }

  // Modal Konfirmasi (pengganti confirm native)
  function openConfirmModal(title, message, onConfirm) {
    document.getElementById('modalConfirmTitle').textContent = title;
    document.getElementById('modalConfirmMessage').textContent = message;
    confirmCallback = onConfirm;
    const modal = document.getElementById('modalConfirm');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    syncBodyScrollLock();
  }

  function closeConfirmModal() {
    const modal = document.getElementById('modalConfirm');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    confirmCallback = null;
    syncBodyScrollLock();
  }

  // Modal Edit Hero
  function openEditModal(index) {
    const h = heroes[index];
    if (!h) return;
    editingHeroIndex = index;

    document.getElementById('editHeroName').value = h.hero;
    document.getElementById('editMatchAwal').value = h.matchAwal;
    document.getElementById('editWrAwal').value = (h.wrAwal * 100).toFixed(1);
    document.getElementById('editWrTarget').value = (h.wrTarget * 100).toFixed(1);
    document.getElementById('editError').classList.add('hidden');

    const modal = document.getElementById('modalEdit');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    syncBodyScrollLock();
  }

  function closeEditModal() {
    const modal = document.getElementById('modalEdit');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    editingHeroIndex = null;
    syncBodyScrollLock();
  }

  // Modal Kelola Daftar Hero
  function resetCustomHeroForm() {
    editingCustomHeroIndex = null;
    document.getElementById('customHeroFormTitle').textContent = 'Tambah Hero Rilis Baru';
    document.getElementById('customHeroName').value = '';
    document.getElementById('customHeroRole').value = '';
    document.getElementById('btnSaveCustomHero').textContent = 'Simpan ke Daftar';
    document.getElementById('btnAddAndTrackCustomHero').classList.remove('hidden');
    document.getElementById('btnCancelEditCustomHero').classList.add('hidden');
    document.getElementById('customHeroError').classList.add('hidden');
  }

  function openRosterModal() {
    updateRosterIndicators();
    renderRosterList();
    const modal = document.getElementById('modalRoster');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    syncBodyScrollLock();
    // Hindari auto-popup keyboard di layar HP saat modal baru dibuka
    if (window.innerWidth >= 640) {
      setTimeout(function () {
        document.getElementById('customHeroName').focus();
      }, 50);
    }
  }

  function closeRosterModal() {
    const modal = document.getElementById('modalRoster');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    resetCustomHeroForm();
    syncBodyScrollLock();
  }

  // Render Daftar Roster di Modal
  function renderRosterList() {
    const container = document.getElementById('rosterListContainer');
    const summary = document.getElementById('rosterSummaryInfo');
    if (!container) return;

    const q = rosterSearchQuery.trim().toLowerCase();
    const all = getAllRosterItems();
    const filtered = all.filter(function (item) {
      if (rosterFilter === 'custom' && !item.isCustom) return false;
      if (rosterFilter === 'builtin' && item.isCustom) return false;
      if (q && item.name.toLowerCase().indexOf(q) === -1 && item.role.toLowerCase().indexOf(q) === -1) {
        return false;
      }
      return true;
    });

    if (summary) {
      summary.textContent = 'Menampilkan ' + filtered.length + ' dari ' + all.length + ' hero (' + customHeroes.length + ' kustom, ' + BUILTIN_HEROES.length + ' bawaan).';
    }

    container.innerHTML = '';
    if (filtered.length === 0) {
      const emptyMsg = rosterFilter === 'custom' && customHeroes.length === 0
        ? 'Belum ada hero kustom. Tambahkan hero baru menggunakan formulir di atas.'
        : 'Tidak ada hero yang cocok dengan pencarianmu.';
      container.innerHTML = '<div class="py-8 text-center text-xs text-slate-400">' + escapeHtml(emptyMsg) + '</div>';
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(function (item) {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/75 px-3 py-2';

      const badgeHtml = item.isCustom
        ? '<span class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">Kustom</span>'
        : '<span class="rounded bg-slate-700/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-300">Bawaan</span>';

      const roleHtml = item.role
        ? '<span class="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">' + escapeHtml(item.role) + '</span>'
        : '';

      let actionHtml =
        '<button type="button" data-roster-action="use" data-hero-name="' + escapeHtml(item.name) + '" ' +
        'class="min-h-[30px] rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/20">Pakai</button>';

      if (item.isCustom) {
        actionHtml +=
          '<button type="button" data-roster-action="edit-custom" data-custom-index="' + item.customIndex + '" ' +
          'class="min-h-[30px] rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/20">Edit</button>' +
          '<button type="button" data-roster-action="delete-custom" data-custom-index="' + item.customIndex + '" ' +
          'class="min-h-[30px] rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/20">Hapus</button>';
      }

      row.innerHTML =
        '<div class="flex min-w-0 flex-wrap items-center gap-1.5">' +
          '<span class="truncate text-sm font-semibold text-slate-100">' + escapeHtml(item.name) + '</span>' +
          badgeHtml +
          roleHtml +
        '</div>' +
        '<div class="flex shrink-0 items-center gap-1.5">' + actionHtml + '</div>';

      frag.appendChild(row);
    });

    container.appendChild(frag);
  }

  // Aksi Data Hero Tracker (+W, +L, Undo, Edit Manual, Hapus)
  function addQuickResult(index, result) {
    const h = heroes[index];
    if (!h) return;
    if (result === 'W') {
      h.win += 1;
      h.history.push('W');
      showToast(h.hero + ': +1 Win dicatat!', 'success');
    } else {
      h.lose += 1;
      h.history.push('L');
      showToast(h.hero + ': +1 Lose dicatat.', 'warning');
    }
    selectedHeroIndex = index;
    saveHeroes();
    renderAll();
  }

  function undoLastResult(index) {
    const h = heroes[index];
    if (!h || h.history.length === 0) return;
    const last = h.history.pop();
    if (last === 'W' && h.win > 0) {
      h.win -= 1;
    } else if (last === 'L' && h.lose > 0) {
      h.lose -= 1;
    }
    saveHeroes();
    renderAll();
    showToast(h.hero + ': Undo hasil terakhir (' + last + ').', 'info');
  }

  function updateManualCount(index, type, rawValue) {
    const h = heroes[index];
    if (!h) return;
    const newVal = Math.max(0, Math.round(Number(rawValue) || 0));

    if (type === 'W') {
      const diff = newVal - h.win;
      if (diff > 0) {
        for (let i = 0; i < diff; i++) h.history.push('W');
      } else if (diff < 0) {
        let toRemove = Math.abs(diff);
        for (let j = h.history.length - 1; j >= 0 && toRemove > 0; j--) {
          if (h.history[j] === 'W') {
            h.history.splice(j, 1);
            toRemove -= 1;
          }
        }
      }
      h.win = newVal;
    } else {
      const diff = newVal - h.lose;
      if (diff > 0) {
        for (let i = 0; i < diff; i++) h.history.push('L');
      } else if (diff < 0) {
        let toRemove = Math.abs(diff);
        for (let j = h.history.length - 1; j >= 0 && toRemove > 0; j--) {
          if (h.history[j] === 'L') {
            h.history.splice(j, 1);
            toRemove -= 1;
          }
        }
      }
      h.lose = newVal;
    }

    saveHeroes();
    renderAll();
  }

  function deleteHero(index) {
    const h = heroes[index];
    if (!h) return;
    openConfirmModal(
      'Hapus Hero "' + h.hero + '"?',
      'Seluruh statistik sesi dan riwayat WR untuk hero ini akan dihapus permanen dari tracker.',
      function () {
        heroes.splice(index, 1);
        if (selectedHeroIndex >= heroes.length) {
          selectedHeroIndex = Math.max(0, heroes.length - 1);
        }
        if (heroes.length === 0) {
          chartMode = 'compare';
        }
        saveHeroes();
        renderAll();
        showToast('Hero "' + h.hero + '" berhasil dihapus.', 'info');
      }
    );
  }

  // Render KPI Strip
  function renderKPIs() {
    const totalHero = heroes.length;
    let totalMatch = 0;
    let totalWeightedWins = 0;
    let totalSessionW = 0;
    let totalSessionL = 0;
    let targetHit = 0;

    heroes.forEach(function (h) {
      const s = computeStats(h);
      totalMatch += s.match;
      totalWeightedWins += s.winTotal;
      totalSessionW += h.win;
      totalSessionL += h.lose;
      if (s.isReached) targetHit += 1;
    });

    const avgWR = totalMatch === 0 ? 0 : (totalWeightedWins / totalMatch) * 100;
    const targetPct = totalHero === 0 ? 0 : Math.round((targetHit / totalHero) * 100);

    document.getElementById('kpiTotalHero').textContent = String(totalHero);
    document.getElementById('kpiTotalMatch').textContent = totalMatch.toLocaleString('id-ID');
    document.getElementById('kpiSessionSummary').textContent = '+' + totalSessionW + 'W / -' + totalSessionL + 'L sesi';

    const avgEl = document.getElementById('kpiAvgWR');
    avgEl.textContent = avgWR.toFixed(1) + '%';
    avgEl.className = 'font-mono tabular-nums mt-1.5 text-2xl font-bold sm:mt-2 sm:text-3xl ' +
      (avgWR >= 55 ? 'text-emerald-400' : avgWR >= 48 ? 'text-amber-400' : 'text-rose-400');

    document.getElementById('kpiTargetHit').textContent = targetHit + ' / ' + totalHero;
    document.getElementById('kpiTargetPercent').textContent = targetPct + '% dari total hero';
  }

  // Render Tabel Hero (Desktop) & Kartu Interaktif (Mobile)
  function renderTable() {
    const tbody = document.getElementById('tableBody');
    const mobileList = document.getElementById('mobileCardList');
    const emptyState = document.getElementById('tableEmptyState');
    const items = getFilteredItems();

    tbody.innerHTML = '';
    if (mobileList) mobileList.innerHTML = '';

    if (items.length === 0) {
      emptyState.classList.remove('hidden');
      emptyState.classList.add('flex');
      return;
    }

    emptyState.classList.add('hidden');
    emptyState.classList.remove('flex');

    const fragment = document.createDocumentFragment();
    const mobileFragment = document.createDocumentFragment();

    items.forEach(function (item) {
      const h = item.h;
      const index = item.index;
      const stats = item.stats;
      const isSelected = selectedHeroIndex === index;
      const wrPct = stats.wr * 100;
      const targetPct = stats.target * 100;

      const wrColorClass = stats.isReached
        ? 'text-emerald-400'
        : wrPct >= targetPct - 5
        ? 'text-amber-400'
        : 'text-rose-400';

      const barColorClass = stats.isReached
        ? 'bg-emerald-400'
        : wrPct >= targetPct - 5
        ? 'bg-amber-400'
        : 'bg-rose-400';

      const progressWidth = clamp(targetPct > 0 ? (wrPct / targetPct) * 100 : wrPct, 0, 100);
      const safeHero = escapeHtml(h.hero);

      // Badge sisa win desktop & mobile
      let desktopSisaBadge = '';
      let mobileSisaBadge = '';
      if (stats.impossible) {
        desktopSisaBadge = '<span class="inline-flex items-center rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">Tidak Mungkin</span>';
        mobileSisaBadge = '<span class="inline-flex items-center rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">Tidak Mungkin</span>';
      } else if (stats.isReached) {
        const bufferLabel = stats.target === 0 ? 'OK' : 'Buffer ' + stats.bufferLose + '\u00D7';
        desktopSisaBadge = '<span class="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">Tercapai! (' + bufferLabel + ')</span>';
        mobileSisaBadge = '<span class="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">Tercapai! (' + bufferLabel + ')</span>';
      } else {
        desktopSisaBadge = '<span class="font-mono tabular-nums inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-300">+' + stats.sisa + ' Win</span>';
        mobileSisaBadge = '<span class="font-mono tabular-nums inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-300">+' + stats.sisa + ' Win beruntun</span>';
      }

      const activeBadgeHtml = isSelected
        ? '<span class="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-300">Aktif</span>'
        : '';

      const undoDisabledAttr = h.history.length === 0 ? 'disabled' : '';

      // Baris Tabel Desktop
      const tr = document.createElement('tr');
      tr.className = 'transition hover:bg-slate-800/40 ' + (isSelected ? 'row-active' : '');
      tr.innerHTML =
        '<td class="px-5 py-3.5">' +
          '<button type="button" data-action="select" data-index="' + index + '" class="group flex items-center gap-2 text-left">' +
            '<span class="font-bold ' + (isSelected ? 'text-sky-300' : 'text-sky-400') + ' group-hover:underline">' + safeHero + '</span>' +
            activeBadgeHtml +
          '</button>' +
          '<div class="mt-1.5 h-1.5 w-32 overflow-hidden rounded-full bg-slate-800">' +
            '<div class="h-full rounded-full transition-all duration-300 ' + barColorClass + '" style="width: ' + progressWidth.toFixed(1) + '%"></div>' +
          '</div>' +
        '</td>' +
        '<td class="font-mono tabular-nums px-4 py-3.5 text-slate-200">' +
          '<div class="font-semibold">' + stats.match + '</div>' +
          '<div class="text-[11px] text-slate-500">awal ' + h.matchAwal + '</div>' +
        '</td>' +
        '<td class="font-mono tabular-nums px-4 py-3.5 text-base font-bold ' + wrColorClass + '">' +
          wrPct.toFixed(1) + '%' +
        '</td>' +
        '<td class="font-mono tabular-nums px-4 py-3.5 font-semibold text-amber-400">' +
          targetPct.toFixed(1) + '%' +
        '</td>' +
        '<td class="px-4 py-3.5 text-center">' +
          '<div class="inline-flex items-center gap-1">' +
            '<input type="number" inputmode="numeric" min="0" step="1" value="' + h.win + '" data-action="input-win" data-index="' + index + '" aria-label="Win ' + safeHero + '" class="input-field no-spinner font-mono tabular-nums h-8 w-14 px-1.5 text-center text-xs font-bold text-emerald-300" />' +
            '<button type="button" data-action="add-win" data-index="' + index + '" class="h-8 rounded-lg bg-emerald-500 px-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400 active:scale-95">+W</button>' +
          '</div>' +
        '</td>' +
        '<td class="px-4 py-3.5 text-center">' +
          '<div class="inline-flex items-center gap-1">' +
            '<input type="number" inputmode="numeric" min="0" step="1" value="' + h.lose + '" data-action="input-lose" data-index="' + index + '" aria-label="Lose ' + safeHero + '" class="input-field no-spinner font-mono tabular-nums h-8 w-14 px-1.5 text-center text-xs font-bold text-rose-300" />' +
            '<button type="button" data-action="add-lose" data-index="' + index + '" class="h-8 rounded-lg bg-rose-500 px-2.5 text-xs font-extrabold text-white transition hover:bg-rose-400 active:scale-95">+L</button>' +
          '</div>' +
        '</td>' +
        '<td class="px-4 py-3.5">' + desktopSisaBadge + '</td>' +
        '<td class="px-5 py-3.5 text-right">' +
          '<div class="inline-flex items-center gap-1.5">' +
            '<button type="button" data-action="undo" data-index="' + index + '" title="Undo hasil terakhir" aria-label="Undo riwayat ' + safeHero + '" ' + undoDisabledAttr + ' class="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-35">' +
              '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" /></svg>' +
            '</button>' +
            '<button type="button" data-action="edit" data-index="' + index + '" title="Edit hero" aria-label="Edit ' + safeHero + '" class="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-300 transition hover:border-sky-400 hover:bg-sky-500/20">' +
              '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>' +
            '</button>' +
            '<button type="button" data-action="delete" data-index="' + index + '" title="Hapus hero" aria-label="Hapus ' + safeHero + '" class="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 transition hover:border-rose-400 hover:bg-rose-500/20">' +
              '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>' +
            '</button>' +
          '</div>' +
        '</td>';

      fragment.appendChild(tr);

      // Render Kartu Mobile (< md)
      if (mobileList) {
        const card = document.createElement('article');
        const cardActiveCls = isSelected
          ? 'border-sky-400/60 bg-sky-950/25 shadow-[inset_3px_0_0_#38bdf8]'
          : '';
        card.className = 'surface-elevated p-3.5 transition ' + cardActiveCls;
        card.innerHTML =
          '<div class="mb-2.5 flex items-center justify-between gap-2">' +
            '<button type="button" data-action="select" data-index="' + index + '" class="flex min-w-0 flex-1 items-center gap-2 text-left">' +
              '<span class="truncate text-base font-bold ' + (isSelected ? 'text-sky-300' : 'text-sky-400') + '">' + safeHero + '</span>' +
              activeBadgeHtml +
            '</button>' +
            '<div class="flex shrink-0 items-center gap-1.5">' +
              '<button type="button" data-action="undo" data-index="' + index + '" aria-label="Undo riwayat ' + safeHero + '" ' + undoDisabledAttr + ' class="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-35">' +
                '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" /></svg>' +
              '</button>' +
              '<button type="button" data-action="edit" data-index="' + index + '" aria-label="Edit ' + safeHero + '" class="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-300 transition active:scale-95">' +
                '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>' +
              '</button>' +
              '<button type="button" data-action="delete" data-index="' + index + '" aria-label="Hapus ' + safeHero + '" class="flex h-9 w-9 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 transition active:scale-95">' +
                '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="mb-2.5 flex items-end justify-between gap-3">' +
            '<div>' +
              '<div class="flex items-baseline gap-2">' +
                '<span class="font-mono tabular-nums text-xl font-extrabold ' + wrColorClass + '">' + wrPct.toFixed(1) + '%</span>' +
                '<span class="font-mono tabular-nums text-xs font-semibold text-amber-400">Target ' + targetPct.toFixed(1) + '%</span>' +
              '</div>' +
              '<div class="mt-0.5 font-mono tabular-nums text-[11px] text-slate-400">' +
                stats.match + ' match &bull; <span class="text-emerald-400">+' + h.win + 'W</span> / <span class="text-rose-400">-' + h.lose + 'L</span> sesi' +
              '</div>' +
            '</div>' +
            '<div class="shrink-0 text-right">' + mobileSisaBadge + '</div>' +
          '</div>' +
          '<div class="mb-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">' +
            '<div class="h-full rounded-full transition-all duration-300 ' + barColorClass + '" style="width: ' + progressWidth.toFixed(1) + '%"></div>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2.5">' +
            '<div class="flex items-center gap-1.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-1.5">' +
              '<input type="number" inputmode="numeric" min="0" step="1" value="' + h.win + '" data-action="input-win" data-index="' + index + '" aria-label="Win ' + safeHero + '" class="input-field no-spinner font-mono tabular-nums h-9 w-[4.25rem] shrink-0 px-1.5 text-center text-sm font-bold text-emerald-300" />' +
              '<button type="button" data-action="add-win" data-index="' + index + '" class="flex h-9 flex-1 items-center justify-center rounded-lg bg-emerald-500 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400 active:scale-95">+W</button>' +
            '</div>' +
            '<div class="flex items-center gap-1.5 rounded-xl border border-rose-500/20 bg-rose-500/5 p-1.5">' +
              '<input type="number" inputmode="numeric" min="0" step="1" value="' + h.lose + '" data-action="input-lose" data-index="' + index + '" aria-label="Lose ' + safeHero + '" class="input-field no-spinner font-mono tabular-nums h-9 w-[4.25rem] shrink-0 px-1.5 text-center text-sm font-bold text-rose-300" />' +
              '<button type="button" data-action="add-lose" data-index="' + index + '" class="flex h-9 flex-1 items-center justify-center rounded-lg bg-rose-500 text-xs font-extrabold text-white transition hover:bg-rose-400 active:scale-95">+L</button>' +
            '</div>' +
          '</div>';

        mobileFragment.appendChild(card);
      }
    });

    tbody.appendChild(fragment);
    if (mobileList) mobileList.appendChild(mobileFragment);
  }

  // Render Bar Chart Chart.js (2 Mode: Perbandingan Hero & Riwayat Hero Terpilih)
  function renderChart() {
    const btnCompare = document.getElementById('btnModeCompare');
    const btnHistory = document.getElementById('btnModeHistory');
    const titleEl = document.getElementById('chartTitle');
    const subtitleEl = document.getElementById('chartSubtitle');
    const badgeEl = document.getElementById('chartHeroBadge');
    const legendEl = document.getElementById('chartLegend');
    const streakContainer = document.getElementById('streakContainer');
    const streakBadges = document.getElementById('streakBadges');
    const canvas = document.getElementById('chartWR');
    const emptyState = document.getElementById('chartEmptyState');

    if (!canvas) return;

    // Perbarui tampilan toggle mode grafik
    if (chartMode === 'compare') {
      btnCompare.className = 'flex min-h-[38px] items-center justify-center rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition';
      btnHistory.className = 'flex min-h-[38px] items-center justify-center rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:text-white';
      titleEl.textContent = 'Perbandingan Win Rate vs Target';
      subtitleEl.textContent = 'Grouped bar chart WR Saat Ini dibandingkan WR Target. Ketuk batang atau nama hero untuk melihat riwayat.';
      badgeEl.classList.add('hidden');
      streakContainer.classList.add('hidden');
      streakContainer.classList.remove('flex');
      legendEl.innerHTML =
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-emerald-400"></span>WR Tercapai</span>' +
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-amber-400"></span>Mendekati Target</span>' +
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-rose-400"></span>Di Bawah Target</span>' +
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-slate-500"></span>WR Target</span>';
    } else {
      btnHistory.className = 'flex min-h-[38px] items-center justify-center rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition';
      btnCompare.className = 'flex min-h-[38px] items-center justify-center rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:text-white';
      titleEl.textContent = 'Riwayat Perkembangan WR';

      const activeHero = heroes[selectedHeroIndex];
      if (activeHero) {
        badgeEl.textContent = activeHero.hero;
        badgeEl.classList.remove('hidden');
        subtitleEl.textContent = 'Perubahan WR per match untuk ' + activeHero.hero + ' dibandingkan target ' + (activeHero.wrTarget * 100).toFixed(1) + '%.';

        const recent = activeHero.history.slice(-6);
        if (recent.length > 0) {
          streakContainer.classList.remove('hidden');
          streakContainer.classList.add('flex');
          streakBadges.innerHTML = recent.map(function (res) {
            const cls = res === 'W'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : 'bg-rose-500/20 text-rose-300 border-rose-500/40';
            return '<span class="flex h-5 w-5 items-center justify-center rounded border text-[10px] font-bold ' + cls + '">' + res + '</span>';
          }).join('');
        } else {
          streakContainer.classList.add('hidden');
          streakContainer.classList.remove('flex');
        }
      } else {
        badgeEl.classList.add('hidden');
        streakContainer.classList.add('hidden');
        streakContainer.classList.remove('flex');
        subtitleEl.textContent = 'Pilih hero pada tabel untuk melihat riwayat perubahan WR.';
      }

      legendEl.innerHTML =
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-sky-400"></span>WR Awal</span>' +
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-emerald-400"></span>Match Win (W)</span>' +
        '<span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-rose-400"></span>Match Lose (L)</span>' +
        '<span class="inline-flex items-center gap-1.5"><span class="h-0.5 w-4 bg-amber-400"></span>Garis Target</span>';
    }

    // Hancurkan chart sebelumnya agar tidak tumpang tindih
    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }

    // Empty state
    if (heroes.length === 0 || (chartMode === 'history' && !heroes[selectedHeroIndex])) {
      emptyState.classList.remove('hidden');
      return;
    }

    if (typeof Chart === 'undefined') {
      emptyState.classList.remove('hidden');
      emptyState.querySelector('p').textContent = 'Library grafik (Chart.js) gagal dimuat. Periksa koneksi internet.';
      return;
    }

    emptyState.classList.add('hidden');
    const ctx = canvas.getContext('2d');
    const isMobile = window.innerWidth < 640;

    if (chartMode === 'compare') {
      const labels = heroes.map(function (h) {
        return h.hero;
      });
      const wrData = [];
      const targetData = [];
      const barColors = [];
      const barBorderColors = [];

      heroes.forEach(function (h) {
        const s = computeStats(h);
        const wrPct = Number((s.wr * 100).toFixed(2));
        const targetPct = Number((s.target * 100).toFixed(2));
        wrData.push(wrPct);
        targetData.push(targetPct);

        if (s.isReached) {
          barColors.push('rgba(16, 185, 129, 0.82)');
          barBorderColors.push('#34d399');
        } else if (wrPct >= targetPct - 5) {
          barColors.push('rgba(245, 158, 11, 0.82)');
          barBorderColors.push('#fbbf24');
        } else {
          barColors.push('rgba(244, 63, 94, 0.82)');
          barBorderColors.push('#fb7185');
        }
      });

      chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [
            {
              label: 'WR Saat Ini (%)',
              data: wrData,
              backgroundColor: barColors,
              borderColor: barBorderColors,
              borderWidth: 1.5,
              borderRadius: 6,
              maxBarThickness: 38
            },
            {
              label: 'WR Target (%)',
              data: targetData,
              backgroundColor: 'rgba(100, 116, 139, 0.35)',
              borderColor: 'rgba(148, 163, 184, 0.75)',
              borderWidth: 1.2,
              borderRadius: 6,
              maxBarThickness: 38
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          onHover: function (event, elements) {
            if (event && event.native && event.native.target) {
              event.native.target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
            }
          },
          onClick: function (event, elements) {
            if (elements.length > 0) {
              selectedHeroIndex = elements[0].index;
              chartMode = 'history';
              renderAll();
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: 'rgba(2, 6, 23, 0.94)',
              borderColor: 'rgba(71, 85, 105, 0.7)',
              borderWidth: 1,
              titleColor: '#f8fafc',
              bodyColor: '#cbd5e1',
              padding: 10,
              cornerRadius: 10,
              callbacks: {
                label: function (context) {
                  return ' ' + context.dataset.label + ': ' + Number(context.parsed.y).toFixed(1) + '%';
                }
              }
            }
          },
          scales: {
            x: {
              ticks: {
                color: '#cbd5e1',
                autoSkip: isMobile && heroes.length > 6,
                maxRotation: isMobile ? 45 : 0,
                minRotation: isMobile && heroes.length > 3 ? 25 : 0,
                font: {
                  family: "'Plus Jakarta Sans', sans-serif",
                  weight: '600',
                  size: isMobile ? 10 : 12
                }
              },
              grid: { display: false }
            },
            y: {
              min: 0,
              max: 100,
              ticks: {
                color: '#94a3b8',
                font: { family: "'JetBrains Mono', monospace", size: isMobile ? 10 : 11 },
                callback: function (value) {
                  return value + '%';
                }
              },
              grid: { color: 'rgba(148, 163, 184, 0.1)' }
            }
          }
        }
      });
    } else {
      const activeHero = heroes[selectedHeroIndex];
      const series = generateWRHistory(activeHero);
      const targetPct = Number((activeHero.wrTarget * 100).toFixed(2));
      const targetLine = series.labels.map(function () {
        return targetPct;
      });

      const barBg = series.results.map(function (r) {
        if (r === 'W') return 'rgba(16, 185, 129, 0.85)';
        if (r === 'L') return 'rgba(244, 63, 94, 0.85)';
        return 'rgba(56, 189, 248, 0.8)';
      });

      const barBorder = series.results.map(function (r) {
        if (r === 'W') return '#34d399';
        if (r === 'L') return '#fb7185';
        return '#38bdf8';
      });

      chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: series.labels,
          datasets: [
            {
              type: 'bar',
              label: 'Win Rate (%)',
              data: series.values.map(function (v) {
                return Number(v.toFixed(2));
              }),
              backgroundColor: barBg,
              borderColor: barBorder,
              borderWidth: 1.5,
              borderRadius: 6,
              maxBarThickness: 44
            },
            {
              type: 'line',
              label: 'Target WR (%)',
              data: targetLine,
              borderColor: '#f59e0b',
              borderWidth: 2,
              borderDash: [6, 4],
              pointRadius: 0,
              pointHoverRadius: 4,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: 'rgba(2, 6, 23, 0.94)',
              borderColor: 'rgba(71, 85, 105, 0.7)',
              borderWidth: 1,
              titleColor: '#f8fafc',
              bodyColor: '#cbd5e1',
              padding: 10,
              cornerRadius: 10,
              callbacks: {
                label: function (context) {
                  return ' ' + context.dataset.label + ': ' + Number(context.parsed.y).toFixed(2) + '%';
                }
              }
            }
          },
          scales: {
            x: {
              ticks: {
                color: '#cbd5e1',
                maxRotation: isMobile ? 45 : 0,
                font: { family: "'JetBrains Mono', monospace", size: isMobile ? 10 : 11 }
              },
              grid: { display: false }
            },
            y: {
              min: 0,
              max: 100,
              ticks: {
                color: '#94a3b8',
                font: { family: "'JetBrains Mono', monospace", size: isMobile ? 10 : 11 },
                callback: function (value) {
                  return value + '%';
                }
              },
              grid: { color: 'rgba(148, 163, 184, 0.1)' }
            }
          }
        }
      });
    }
  }

  // Render Seluruh UI
  function renderAll() {
    renderKPIs();
    renderTable();
    renderChart();
    updateRosterIndicators();
  }

  // Muat Data Demo
  function loadDemoData() {
    heroes = [
      { hero: 'Claude', matchAwal: 180, wrAwal: 0.562, wrTarget: 0.60, win: 5, lose: 2, history: ['W', 'W', 'L', 'W', 'W', 'L', 'W'] },
      { hero: 'Fanny', matchAwal: 240, wrAwal: 0.495, wrTarget: 0.55, win: 4, lose: 3, history: ['L', 'W', 'W', 'L', 'W', 'W', 'L'] },
      { hero: 'Ling', matchAwal: 95, wrAwal: 0.610, wrTarget: 0.60, win: 3, lose: 1, history: ['W', 'L', 'W', 'W'] },
      { hero: 'Kagura', matchAwal: 150, wrAwal: 0.533, wrTarget: 0.58, win: 3, lose: 2, history: ['W', 'W', 'L', 'L', 'W'] },
      { hero: 'Beatrix', matchAwal: 110, wrAwal: 0.635, wrTarget: 0.65, win: 2, lose: 0, history: ['W', 'W'] }
    ];
    selectedHeroIndex = 0;
    chartMode = 'compare';
    saveHeroes();
    renderAll();
    showToast('5 hero demo berhasil dimuat!', 'success');
  }

  // Export JSON v2 (heroes + customHeroes)
  function handleExportJSON() {
    try {
      const payload = {
        version: 2,
        app: 'MLBB WR Tracker by Dayy',
        exportedAt: new Date().toISOString(),
        heroes: heroes,
        customHeroes: customHeroes
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = 'mlbb-wr-backup-' + stamp + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Backup JSON berhasil diunduh.', 'success');
    } catch (err) {
      showToast('Gagal mengekspor data JSON.', 'error');
    }
  }

  // Import JSON (mendukung format v2 dan format array lama)
  function handleImportFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (loadEvent) {
      try {
        const parsed = JSON.parse(String(loadEvent.target.result || ''));
        let importedHeroes = [];
        let importedCustom = [];

        if (Array.isArray(parsed)) {
          importedHeroes = parsed.map(sanitizeHeroEntry).filter(Boolean);
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.heroes)) {
            importedHeroes = parsed.heroes.map(sanitizeHeroEntry).filter(Boolean);
          }
          if (Array.isArray(parsed.customHeroes)) {
            importedCustom = parsed.customHeroes.map(sanitizeCustomHeroEntry).filter(Boolean);
          }
        } else {
          throw new Error('Format file tidak valid.');
        }

        if (importedHeroes.length === 0 && importedCustom.length === 0) {
          showToast('File JSON tidak berisi data hero yang valid.', 'warning');
          return;
        }

        let addedCustomCount = 0;
        const seen = new Set(BUILTIN_HEROES.map(normalizeHeroKey));
        customHeroes.forEach(function (c) {
          seen.add(normalizeHeroKey(c.name));
        });

        importedCustom.forEach(function (c) {
          const key = normalizeHeroKey(c.name);
          if (!seen.has(key)) {
            seen.add(key);
            customHeroes.push(c);
            addedCustomCount += 1;
          }
        });

        if (importedHeroes.length > 0) {
          heroes = importedHeroes;
          selectedHeroIndex = 0;
          saveHeroes();
        }

        if (addedCustomCount > 0) {
          saveCustomHeroes();
          populateDatalist();
        }

        renderAll();
        updateNewHeroBanner();

        const customImportNote = addedCustomCount > 0
          ? ' dan ' + addedCustomCount + ' hero kustom baru'
          : '';
        showToast('Berhasil mengimpor ' + importedHeroes.length + ' hero' + customImportNote + '.', 'success');
      } catch (err) {
        showToast('Gagal membaca file JSON. Pastikan formatnya benar.', 'error');
      }
    };
    reader.readAsText(file);
  }

  // Bind semua event listener aplikasi
  function bindEvents() {
    // Cloud Sync (Firebase Auth & Firestore)
    document.getElementById('btnGoogleLogin').addEventListener('click', handleGoogleLogin);
    document.getElementById('btnGoogleLogout').addEventListener('click', handleGoogleLogout);
    document.getElementById('cloudSyncStatusBtn').addEventListener('click', function () {
      if (!currentUser || !fb || isSyncConnecting) return;
      if (syncStatusState === 'error') {
        if (initialSyncResolved) {
          pushDataToCloud(false);
        } else {
          startRealtimeSync(currentUser);
        }
      } else if (syncStatusState === 'synced') {
        showToast('Data sudah tersinkronisasi real-time dengan akun Google kamu.', 'success');
      }
    });

    document.getElementById('btnSyncUseCloud').addEventListener('click', function () {
      if (!currentUser || !fb || !pendingSyncChoiceData) return;
      const chosen = pendingSyncChoiceData;
      closeSyncChoiceModal();
      applyRemoteData(chosen);
      setLastSyncedUid(currentUser.uid);
      initialSyncResolved = true;
      setSyncStatus('synced', 'Tersinkron');
      attachUserDocListener(fb.fsMod.doc(fb.db, 'users', currentUser.uid), currentUser.uid);
      showToast('Data Cloud berhasil diterapkan ke perangkat ini!', 'success');
    });

    document.getElementById('btnSyncMerge').addEventListener('click', async function () {
      if (!currentUser || !fb || !pendingSyncChoiceData) return;
      const chosen = pendingSyncChoiceData;
      closeSyncChoiceModal();
      mergeLocalAndCloud(chosen);
      setLastSyncedUid(currentUser.uid);
      initialSyncResolved = true;
      await pushDataToCloud(false);
      attachUserDocListener(fb.fsMod.doc(fb.db, 'users', currentUser.uid), currentUser.uid);
      showToast('Data lokal dan Cloud berhasil digabungkan!', 'success');
    });

    document.getElementById('btnSyncUseLocal').addEventListener('click', async function () {
      if (!currentUser || !fb) return;
      closeSyncChoiceModal();
      setLastSyncedUid(currentUser.uid);
      initialSyncResolved = true;
      await pushDataToCloud(false);
      if (!currentUser || !fb) return;
      attachUserDocListener(fb.fsMod.doc(fb.db, 'users', currentUser.uid), currentUser.uid);
      if (!hasPendingLocalWrite) {
        showToast('Cloud diperbarui dengan data perangkat ini!', 'success');
      }
    });

    // Tombol batal & klik area luar modal pilihan sinkronisasi
    document.getElementById('btnSyncCancel').addEventListener('click', function () {
      closeSyncChoiceModal();
      handleGoogleLogout();
    });

    document.getElementById('modalSyncChoice').addEventListener('click', function (e) {
      if (e.target.id === 'modalSyncChoice') {
        closeSyncChoiceModal();
        handleGoogleLogout();
      }
    });

    function attemptAutoReconnect() {
      if (!currentUser || !fb || isSyncConnecting) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!initialSyncResolved && syncStatusState === 'error') {
        startRealtimeSync(currentUser);
      } else if (hasPendingLocalWrite && initialSyncResolved) {
        pushDataToCloud(true);
      }
    }

    window.addEventListener('online', attemptAutoReconnect);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        attemptAutoReconnect();
      }
    });

    // Deteksi hero baru saat mengetik di form utama
    const inputHeroEl = document.getElementById('inputHero');
    inputHeroEl.addEventListener('input', updateNewHeroBanner);

    // Simpan cepat dari banner hero baru
    document.getElementById('btnQuickSaveHero').addEventListener('click', function () {
      const name = cleanHeroName(inputHeroEl.value);
      const role = document.getElementById('quickHeroRole').value;
      const res = addCustomHeroToRoster(name, role, false);
      if (!res.ok) {
        showToast(res.error, 'warning');
        return;
      }
      document.getElementById('quickHeroRole').value = '';
      renderRosterList();
    });

    // Form Tambah Hero Utama
    document.getElementById('formAddHero').addEventListener('submit', function (e) {
      e.preventDefault();
      const errEl = document.getElementById('formError');
      errEl.classList.add('hidden');

      const nameRaw = cleanHeroName(document.getElementById('inputHero').value);
      const matchRaw = document.getElementById('inputMatchAwal').value.trim();
      const wrAwalRaw = document.getElementById('inputWrAwal').value.trim();
      const wrTargetRaw = document.getElementById('inputWrTarget').value.trim();

      if (!nameRaw) {
        errEl.textContent = 'Nama hero wajib diisi.';
        errEl.classList.remove('hidden');
        return;
      }

      const matchAwal = matchRaw === '' ? 0 : Number(matchRaw);
      const wrAwalPct = wrAwalRaw === '' ? 0 : Number(wrAwalRaw);
      const wrTargetPct = wrTargetRaw === '' ? 60 : Number(wrTargetRaw);

      if (!Number.isFinite(matchAwal) || matchAwal < 0) {
        errEl.textContent = 'Match Awal harus berupa angka 0 atau lebih.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!Number.isFinite(wrAwalPct) || wrAwalPct < 0 || wrAwalPct > 100) {
        errEl.textContent = 'WR Awal harus berada di antara 0% sampai 100%.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!Number.isFinite(wrTargetPct) || wrTargetPct < 0 || wrTargetPct > 100) {
        errEl.textContent = 'Target WR harus berada di antara 0% sampai 100%.';
        errEl.classList.remove('hidden');
        return;
      }

      // Simpan otomatis ke roster kustom jika hero belum ada
      const matchedRoster = findRosterHero(nameRaw);
      let finalName = nameRaw;
      let autoSavedRoster = false;

      if (matchedRoster) {
        finalName = matchedRoster.name;
      } else {
        const role = document.getElementById('quickHeroRole').value;
        const addRes = addCustomHeroToRoster(nameRaw, role, true);
        if (addRes.ok) {
          finalName = addRes.entry.name;
          autoSavedRoster = true;
        }
      }

      heroes.push({
        hero: finalName,
        matchAwal: Math.round(matchAwal),
        wrAwal: clamp(wrAwalPct / 100, 0, 1),
        wrTarget: clamp(wrTargetPct / 100, 0, 1),
        win: 0,
        lose: 0,
        history: []
      });

      selectedHeroIndex = heroes.length - 1;
      saveHeroes();
      renderAll();

      document.getElementById('formAddHero').reset();
      document.getElementById('quickHeroRole').value = '';
      updateNewHeroBanner();

      if (autoSavedRoster) {
        showToast('Hero baru "' + finalName + '" disimpan ke roster & ditambahkan ke tracker!', 'success');
      } else {
        showToast('Hero "' + finalName + '" berhasil ditambahkan!', 'success');
      }
    });

    // Modal Kelola Roster
    document.getElementById('btnOpenRosterModal').addEventListener('click', openRosterModal);
    document.getElementById('btnCloseRosterModal').addEventListener('click', closeRosterModal);
    document.getElementById('btnCancelEditCustomHero').addEventListener('click', resetCustomHeroForm);

    document.getElementById('modalRoster').addEventListener('click', function (e) {
      if (e.target.id === 'modalRoster') closeRosterModal();
    });

    document.getElementById('formCustomHero').addEventListener('submit', function (e) {
      e.preventDefault();
      const errEl = document.getElementById('customHeroError');
      errEl.classList.add('hidden');

      const name = cleanHeroName(document.getElementById('customHeroName').value);
      const role = document.getElementById('customHeroRole').value;

      if (editingCustomHeroIndex !== null && customHeroes[editingCustomHeroIndex]) {
        if (!name) {
          errEl.textContent = 'Nama hero tidak boleh kosong.';
          errEl.classList.remove('hidden');
          return;
        }
        if (name.length > 40) {
          errEl.textContent = 'Nama hero maksimal 40 karakter.';
          errEl.classList.remove('hidden');
          return;
        }
        const existing = findRosterHero(name);
        if (existing && !(existing.isCustom && existing.customIndex === editingCustomHeroIndex)) {
          errEl.textContent = '"' + existing.name + '" sudah ada di daftar hero.';
          errEl.classList.remove('hidden');
          return;
        }

        const oldName = customHeroes[editingCustomHeroIndex].name;
        customHeroes[editingCustomHeroIndex].name = name;
        customHeroes[editingCustomHeroIndex].role = role;

        // Sinkronkan nama hero di tabel tracker jika sebelumnya dipakai
        const oldKey = normalizeHeroKey(oldName);
        heroes.forEach(function (h) {
          if (normalizeHeroKey(h.hero) === oldKey) {
            h.hero = name;
          }
        });

        saveCustomHeroes();
        saveHeroes();
        populateDatalist();
        resetCustomHeroForm();
        renderRosterList();
        renderAll();
        showToast('Hero kustom diperbarui menjadi "' + name + '".', 'success');
      } else {
        const res = addCustomHeroToRoster(name, role, false);
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.classList.remove('hidden');
          return;
        }
        resetCustomHeroForm();
        renderRosterList();
      }
    });

    document.getElementById('btnAddAndTrackCustomHero').addEventListener('click', function () {
      const errEl = document.getElementById('customHeroError');
      errEl.classList.add('hidden');

      const name = cleanHeroName(document.getElementById('customHeroName').value);
      const role = document.getElementById('customHeroRole').value;
      const res = addCustomHeroToRoster(name, role, false);
      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.classList.remove('hidden');
        return;
      }

      closeRosterModal();
      const heroInput = document.getElementById('inputHero');
      heroInput.value = res.entry.name;
      updateNewHeroBanner();
      heroInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(function () {
        document.getElementById('inputMatchAwal').focus();
      }, 250);
    });

    document.getElementById('inputRosterSearch').addEventListener('input', function (e) {
      rosterSearchQuery = e.target.value;
      renderRosterList();
    });

    document.querySelectorAll('.roster-filter-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        rosterFilter = btn.dataset.rosterFilter;
        document.querySelectorAll('.roster-filter-btn').forEach(function (b) {
          if (b.dataset.rosterFilter === rosterFilter) {
            b.className = 'roster-filter-btn flex min-h-[34px] items-center justify-center rounded-lg bg-sky-500 px-3 py-1 text-xs font-bold text-slate-950 transition';
          } else {
            b.className = 'roster-filter-btn flex min-h-[34px] items-center justify-center rounded-lg px-3 py-1 text-xs font-semibold text-slate-300 transition hover:text-white';
          }
        });
        renderRosterList();
      });
    });

    document.getElementById('rosterListContainer').addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-roster-action]');
      if (!btn) return;
      const action = btn.dataset.rosterAction;

      if (action === 'use') {
        const heroName = btn.dataset.heroName;
        closeRosterModal();
        document.getElementById('inputHero').value = heroName;
        updateNewHeroBanner();
        document.getElementById('inputHero').scrollIntoView({ behavior: 'smooth', block: 'center' });
        showToast('Hero "' + heroName + '" dipilih di form.', 'info');
      } else if (action === 'edit-custom') {
        const idx = Number(btn.dataset.customIndex);
        const item = customHeroes[idx];
        if (!item) return;
        editingCustomHeroIndex = idx;
        document.getElementById('customHeroFormTitle').textContent = 'Edit Hero Kustom';
        document.getElementById('customHeroName').value = item.name;
        document.getElementById('customHeroRole').value = item.role || '';
        document.getElementById('btnSaveCustomHero').textContent = 'Simpan Perubahan';
        document.getElementById('btnAddAndTrackCustomHero').classList.add('hidden');
        document.getElementById('btnCancelEditCustomHero').classList.remove('hidden');
        document.getElementById('customHeroError').classList.add('hidden');
        document.getElementById('customHeroName').focus();
      } else if (action === 'delete-custom') {
        const idx = Number(btn.dataset.customIndex);
        const item = customHeroes[idx];
        if (!item) return;
        openConfirmModal(
          'Hapus "' + item.name + '" dari Roster?',
          'Hero kustom ini akan dihapus dari daftar pilihan. Data match yang sudah ada di tabel tracker tidak akan terhapus.',
          function () {
            customHeroes.splice(idx, 1);
            saveCustomHeroes();
            populateDatalist();
            updateRosterIndicators();
            updateNewHeroBanner();
            renderRosterList();
            showToast('Hero kustom "' + item.name + '" dihapus dari roster.', 'info');
          }
        );
      }
    });

    // Search & Sort Tabel
    document.getElementById('inputSearch').addEventListener('input', function (e) {
      searchQuery = e.target.value;
      renderTable();
    });

    document.getElementById('selectSort').addEventListener('change', function (e) {
      sortMode = e.target.value;
      renderTable();
    });

    // Table & Mobile Card Delegation
    function handleTrackerClick(e) {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const index = Number(btn.dataset.index);

      if (action === 'select') {
        selectedHeroIndex = index;
        chartMode = 'history';
        renderAll();
      } else if (action === 'add-win') {
        addQuickResult(index, 'W');
      } else if (action === 'add-lose') {
        addQuickResult(index, 'L');
      } else if (action === 'undo') {
        undoLastResult(index);
      } else if (action === 'edit') {
        openEditModal(index);
      } else if (action === 'delete') {
        deleteHero(index);
      }
    }

    function handleTrackerChange(e) {
      const input = e.target.closest('input[data-action]');
      if (!input) return;
      const action = input.dataset.action;
      const index = Number(input.dataset.index);

      if (action === 'input-win') {
        updateManualCount(index, 'W', input.value);
      } else if (action === 'input-lose') {
        updateManualCount(index, 'L', input.value);
      }
    }

    const tableBody = document.getElementById('tableBody');
    const mobileCardList = document.getElementById('mobileCardList');
    tableBody.addEventListener('click', handleTrackerClick);
    tableBody.addEventListener('change', handleTrackerChange);
    if (mobileCardList) {
      mobileCardList.addEventListener('click', handleTrackerClick);
      mobileCardList.addEventListener('change', handleTrackerChange);
    }

    // Toggle Mode Grafik
    document.getElementById('btnModeCompare').addEventListener('click', function () {
      chartMode = 'compare';
      renderChart();
    });

    document.getElementById('btnModeHistory').addEventListener('click', function () {
      chartMode = 'history';
      renderChart();
    });

    // Muat Data Demo
    document.getElementById('btnLoadDemo').addEventListener('click', function () {
      if (heroes.length > 0) {
        openConfirmModal(
          'Ganti dengan Data Demo?',
          'Tindakan ini akan mengganti daftar hero tracker yang ada saat ini dengan 5 contoh hero demo. Hero kustom di roster tetap aman.',
          loadDemoData
        );
      } else {
        loadDemoData();
      }
    });

    // Export / Import / Reset
    document.getElementById('btnExport').addEventListener('click', handleExportJSON);
    document.getElementById('btnImportTrigger').addEventListener('click', function () {
      document.getElementById('inputImportFile').click();
    });
    document.getElementById('inputImportFile').addEventListener('change', handleImportFile);

    document.getElementById('btnResetAll').addEventListener('click', function () {
      if (heroes.length === 0) {
        showToast('Belum ada data hero untuk direset.', 'info');
        return;
      }
      openConfirmModal(
        'Reset Semua Data Tracker?',
        'Semua hero dan riwayat WR yang sedang dilacak akan dihapus permanen. Daftar hero kustom di roster tidak akan terhapus.',
        function () {
          heroes = [];
          selectedHeroIndex = 0;
          chartMode = 'compare';
          saveHeroes();
          renderAll();
          showToast('Semua data tracker berhasil direset.', 'info');
        }
      );
    });

    // Modal Edit Events
    document.getElementById('btnCloseEdit').addEventListener('click', closeEditModal);
    document.getElementById('btnCancelEdit').addEventListener('click', closeEditModal);
    document.getElementById('modalEdit').addEventListener('click', function (e) {
      if (e.target.id === 'modalEdit') closeEditModal();
    });

    document.getElementById('formEditHero').addEventListener('submit', function (e) {
      e.preventDefault();
      const errEl = document.getElementById('editError');
      errEl.classList.add('hidden');

      if (editingHeroIndex === null || !heroes[editingHeroIndex]) return;

      const name = cleanHeroName(document.getElementById('editHeroName').value);
      const matchAwal = Number(document.getElementById('editMatchAwal').value);
      const wrAwalPct = Number(document.getElementById('editWrAwal').value);
      const wrTargetPct = Number(document.getElementById('editWrTarget').value);

      if (!name) {
        errEl.textContent = 'Nama hero tidak boleh kosong.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!Number.isFinite(matchAwal) || matchAwal < 0) {
        errEl.textContent = 'Match Awal harus berupa angka 0 atau lebih.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!Number.isFinite(wrAwalPct) || wrAwalPct < 0 || wrAwalPct > 100) {
        errEl.textContent = 'WR Awal harus di antara 0% dan 100%.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!Number.isFinite(wrTargetPct) || wrTargetPct < 0 || wrTargetPct > 100) {
        errEl.textContent = 'Target WR harus di antara 0% dan 100%.';
        errEl.classList.remove('hidden');
        return;
      }

      heroes[editingHeroIndex].hero = name;
      heroes[editingHeroIndex].matchAwal = Math.round(matchAwal);
      heroes[editingHeroIndex].wrAwal = clamp(wrAwalPct / 100, 0, 1);
      heroes[editingHeroIndex].wrTarget = clamp(wrTargetPct / 100, 0, 1);

      saveHeroes();
      closeEditModal();
      renderAll();
      showToast('Data hero "' + name + '" berhasil diperbarui.', 'success');
    });

    // Modal Konfirmasi Events
    document.getElementById('btnCancelConfirm').addEventListener('click', closeConfirmModal);
    document.getElementById('modalConfirm').addEventListener('click', function (e) {
      if (e.target.id === 'modalConfirm') closeConfirmModal();
    });
    document.getElementById('btnExecuteConfirm').addEventListener('click', function () {
      const cb = confirmCallback;
      closeConfirmModal();
      if (typeof cb === 'function') cb();
    });

    // Tutup modal dengan tombol Escape
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!document.getElementById('modalSyncChoice').classList.contains('hidden')) {
        closeSyncChoiceModal();
        handleGoogleLogout();
      } else if (!document.getElementById('modalConfirm').classList.contains('hidden')) {
        closeConfirmModal();
      } else if (!document.getElementById('modalEdit').classList.contains('hidden')) {
        closeEditModal();
      } else if (!document.getElementById('modalRoster').classList.contains('hidden')) {
        closeRosterModal();
      }
    });

    // Sesuaikan ulang label grafik saat orientasi / breakpoint layar berubah
    let lastIsMobile = window.innerWidth < 640;
    let resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        const isNowMobile = window.innerWidth < 640;
        if (isNowMobile !== lastIsMobile) {
          lastIsMobile = isNowMobile;
          renderChart();
        }
      }, 150);
    });
  }

  // Inisialisasi Aplikasi
  function init() {
    try {
      loadData();
      populateDatalist();
      updateRosterIndicators();
      bindEvents();
      renderAll();
      initFirebase();
    } catch (err) {
      console.error('Gagal menginisialisasi aplikasi:', err);
      showToast('Terjadi kendala saat memuat aplikasi. Coba muat ulang halaman.', 'error');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();