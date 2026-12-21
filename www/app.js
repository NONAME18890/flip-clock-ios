(function () {
  'use strict';

  const STORAGE_KEY = 'flip-clock-settings-v1';
  const FLIP_MS = 560;
  const THEMES = ['midnight', 'paper', 'ocean'];
  const THEME_COLORS = {
    midnight: '#070707',
    paper: '#ede6d8',
    ocean: '#05171c'
  };
  const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  const el = {
    html: document.documentElement,
    body: document.body,
    themeMeta: document.querySelector('meta[name="theme-color"]'),
    statusBarMeta: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'),
    clock: document.getElementById('clock'),
    clockShell: document.getElementById('clockShell'),
    metaRow: document.getElementById('metaRow'),
    dateLine: document.getElementById('dateLine'),
    dateText: document.getElementById('dateText'),
    weekdayText: document.getElementById('weekdayText'),
    period: document.getElementById('period'),
    colons: Array.from(document.querySelectorAll('[data-colon]')),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    fullscreenAction: document.getElementById('fullscreenAction'),
    fullscreenActionTitle: document.getElementById('fullscreenActionTitle'),
    installAction: document.getElementById('installAction'),
    drawer: document.getElementById('drawer'),
    scrim: document.getElementById('scrim'),
    closeDrawerBtn: document.getElementById('closeDrawerBtn'),
    themeButtons: Array.from(document.querySelectorAll('[data-theme-choice]')),
    formatButtons: Array.from(document.querySelectorAll('[data-hour12]')),
    switchButtons: Array.from(document.querySelectorAll('[data-setting]')),
    toast: document.getElementById('toast')
  };

  const cards = { hours: [], minutes: [], seconds: [] };
  let settings = loadSettings();
  let timerId = null;
  let lastTitle = '';
  let toastTimer = null;
  let audioContext = null;
  let noiseBuffer = null;
  let wakeLock = null;
  let drawerOpen = false;
  let previousFocus = null;
  let idleTimer = null;
  let deferredInstallPrompt = null;
  let nativeAwakeActive = false;

  /* ----------------------------- native shell ------------------------- */

  function isNativePlatform() {
    return Boolean(
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform()
    );
  }

  function getNativePlugin(name) {
    if (!isNativePlatform()) return null;
    const cap = window.Capacitor;
    if (!cap || typeof cap.registerPlugin !== 'function') return null;
    try {
      if (typeof cap.isPluginAvailable === 'function' && !cap.isPluginAvailable(name)) {
        return null;
      }
      if (cap.Plugins && cap.Plugins[name]) return cap.Plugins[name];
      return cap.registerPlugin(name);
    } catch (error) {
      return null;
    }
  }

  function applyNativePlatformClass() {
    if (isNativePlatform()) el.html.classList.add('native-app');
  }

  function syncNativeStatusBar() {
    applyNativePlatformClass();
    const statusBar = getNativePlugin('StatusBar');
    if (!statusBar) return;
    const style = settings.theme === 'paper' ? 'LIGHT' : 'DARK';
    try {
      const result = statusBar.setStyle({ style: style });
      if (result && typeof result.catch === 'function') result.catch(function () {});
    } catch (error) {
      /* the status bar is non-critical */
    }
  }

  function wakeLockAvailable() {
    return Boolean(getNativePlugin('KeepAwake')) || 'wakeLock' in navigator;
  }

  /* ----------------------------- settings ----------------------------- */

  function loadSettings() {
    let stored = {};
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (parsed && typeof parsed === 'object') stored = parsed;
    } catch (error) {
      stored = {};
    }
    return {
      hour12: stored.hour12 === true,
      showSeconds: stored.showSeconds !== false,
      showDate: stored.showDate !== false,
      sound: stored.sound === true,
      keepAwake: stored.keepAwake === true,
      theme: THEMES.indexOf(stored.theme) !== -1 ? stored.theme : 'midnight'
    };
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (error) {
      /* private mode or storage disabled: the app still works for this visit */
    }
  }

  function syncSettingsUI() {
    el.html.dataset.theme = settings.theme;
    el.html.classList.toggle('seconds-off', !settings.showSeconds);
    if (el.themeMeta) el.themeMeta.setAttribute('content', THEME_COLORS[settings.theme]);
    if (el.statusBarMeta) {
      el.statusBarMeta.setAttribute(
        'content',
        settings.theme === 'paper' ? 'default' : 'black-translucent'
      );
    }
    el.themeButtons.forEach(function (button) {
      button.setAttribute(
        'aria-pressed',
        String(button.dataset.themeChoice === settings.theme)
      );
    });
    el.formatButtons.forEach(function (button) {
      button.setAttribute(
        'aria-pressed',
        String((button.dataset.hour12 === 'true') === settings.hour12)
      );
    });
    el.switchButtons.forEach(function (button) {
      button.setAttribute(
        'aria-checked',
        String(Boolean(settings[button.dataset.setting]))
      );
    });
    syncNativeStatusBar();
  }

  /* ------------------------------- clock ------------------------------ */

  function createCard(digit) {
    const card = document.createElement('div');
    card.className = 'flip-card';
    card.dataset.value = digit;
    card.innerHTML =
      '<div class="half top"><span class="digit">' + digit + '</span></div>' +
      '<div class="half bottom"><span class="digit">' + digit + '</span></div>' +
      '<div class="leaf leaf-top"><span class="digit">' + digit + '</span></div>' +
      '<div class="leaf leaf-bottom"><span class="digit">' + digit + '</span></div>' +
      '<span class="seam" aria-hidden="true"></span>' +
      '<span class="hinge hinge-left" aria-hidden="true"></span>' +
      '<span class="hinge hinge-right" aria-hidden="true"></span>';
    card._refs = {
      top: card.querySelector('.half.top .digit'),
      bottom: card.querySelector('.half.bottom .digit'),
      leafTop: card.querySelector('.leaf-top .digit'),
      leafBottom: card.querySelector('.leaf-bottom .digit')
    };
    return card;
  }

  function buildClock() {
    el.clock.querySelectorAll('.time-group').forEach(function (group) {
      const unit = group.dataset.unit;
      if (!cards[unit]) return;
      for (let i = 0; i < 2; i += 1) {
        const card = createCard('0');
        group.appendChild(card);
        cards[unit].push(card);
      }
    });
  }

  function setCardDigit(card, digit, shouldAnimate) {
    const oldDigit = card.dataset.value;
    if (oldDigit === digit) return;

    const refs = card._refs;
    if (card._timer) {
      window.clearTimeout(card._timer);
      card._timer = null;
    }
    card.classList.remove('is-flipping');
    card.dataset.value = digit;
    refs.top.textContent = digit;

    if (!shouldAnimate) {
      refs.bottom.textContent = digit;
      refs.leafTop.textContent = digit;
      refs.leafBottom.textContent = digit;
      return;
    }

    refs.bottom.textContent = oldDigit;
    refs.leafTop.textContent = oldDigit;
    refs.leafBottom.textContent = digit;

    /* Force a style flush so a new flip can start every second. */
    void card.offsetWidth;
    card.classList.add('is-flipping');
    card._timer = window.setTimeout(function () {
      card._timer = null;
      refs.bottom.textContent = digit;
      card.classList.remove('is-flipping');
    }, FLIP_MS + 20);
  }

  function setGroup(cardList, text, shouldAnimate) {
    let changed = false;
    for (let i = 0; i < 2; i += 1) {
      const digit = text.charAt(i);
      if (cardList[i].dataset.value !== digit) {
        changed = true;
        setCardDigit(cardList[i], digit, shouldAnimate);
      }
    }
    return changed;
  }

  function settleCards() {
    Object.keys(cards).forEach(function (unit) {
      cards[unit].forEach(function (card) {
        if (card._timer) {
          window.clearTimeout(card._timer);
          card._timer = null;
        }
        card.classList.remove('is-flipping');
        const value = card.dataset.value;
        card._refs.top.textContent = value;
        card._refs.bottom.textContent = value;
        card._refs.leafTop.textContent = value;
        card._refs.leafBottom.textContent = value;
      });
    });
  }

  function getTimeParts(now) {
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();
    const hourText = String(settings.hour12 ? hours % 12 || 12 : hours).padStart(2, '0');
    const minuteText = String(minutes).padStart(2, '0');
    const secondText = String(seconds).padStart(2, '0');
    return {
      hourText: hourText,
      minuteText: minuteText,
      secondText: secondText,
      dateText:
        now.getFullYear() + '年' + (now.getMonth() + 1) + '月' + now.getDate() + '日',
      weekday: WEEKDAYS[now.getDay()],
      period: hours < 12 ? '上午' : '下午'
    };
  }

  function render(now, shouldAnimate) {
    const animate = shouldAnimate !== false && !motionQuery.matches;
    const time = getTimeParts(now);

    const hoursChanged = setGroup(cards.hours, time.hourText, animate);
    const minutesChanged = setGroup(cards.minutes, time.minuteText, animate);
    const secondsChanged = setGroup(
      cards.seconds,
      time.secondText,
      animate && settings.showSeconds
    );
    const visibleChanged =
      hoursChanged || minutesChanged || (settings.showSeconds && secondsChanged);

    el.dateText.textContent = time.dateText;
    el.weekdayText.textContent = time.weekday;
    el.period.textContent = time.period;
    el.period.hidden = !settings.hour12;
    el.dateLine.hidden = !settings.showDate;
    el.metaRow.hidden = !(settings.showDate || settings.hour12);

    const clockLabel =
      (settings.hour12 ? '当前时间 ' + time.period + ' ' : '当前时间 ') +
      time.hourText +
      ':' +
      time.minuteText +
      (settings.showSeconds ? ':' + time.secondText : '');
    el.clock.setAttribute('aria-label', clockLabel);

    const title =
      (settings.hour12 ? time.period + ' ' : '') +
      time.hourText +
      ':' +
      time.minuteText +
      ' · 翻页时钟';
    if (title !== lastTitle) {
      document.title = title;
      lastTitle = title;
    }

    if (animate && visibleChanged) {
      pulseColons();
      playFlipSound();
    }
  }

  function scheduleTick() {
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (document.hidden) return;
    const delay = 1000 - (Date.now() % 1000) + 8;
    timerId = window.setTimeout(function () {
      timerId = null;
      render(new Date(), true);
      scheduleTick();
    }, delay);
  }

  function syncNow() {
    render(new Date(), true);
    scheduleTick();
  }

  function pulseColons() {
    el.colons.forEach(function (colon) {
      colon.classList.remove('is-ticking');
      void colon.offsetWidth;
      colon.classList.add('is-ticking');
    });
  }

  /* ------------------------------- sound ------------------------------ */

  function ensureAudio() {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    if (!audioContext) {
      try {
        audioContext = new AudioCtor();
        const length = Math.floor(audioContext.sampleRate * 0.06);
        noiseBuffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) {
          const decay = Math.pow(1 - i / length, 2.2);
          data[i] = (Math.random() * 2 - 1) * decay;
        }
      } catch (error) {
        audioContext = null;
        noiseBuffer = null;
        return false;
      }
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(function () {});
    }
    return true;
  }

  function scheduleClick(time, peak, frequency) {
    const source = audioContext.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = audioContext.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency, time);
    filter.Q.setValueAtTime(0.9, time);
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioContext.destination);
    source.start(time);
    source.stop(time + 0.055);
  }

  function scheduleThump(time, peak) {
    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(150, time);
    oscillator.frequency.exponentialRampToValueAtTime(70, time + 0.055);
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(time);
    oscillator.stop(time + 0.07);
  }

  function playFlipSound() {
    if (
      !settings.sound ||
      !audioContext ||
      audioContext.state !== 'running' ||
      !noiseBuffer
    ) {
      return;
    }
    const now = audioContext.currentTime;
    const half = FLIP_MS / 2000;
    scheduleClick(now, 0.055, 1750);
    scheduleThump(now, 0.02);
    scheduleClick(now + half, 0.032, 1200);
    scheduleThump(now + half, 0.012);
  }

  function unlockAudio() {
    if (settings.sound) ensureAudio();
  }

  /* ----------------------------- wake lock ---------------------------- */

  async function acquireWakeLock() {
    if (nativeAwakeActive) return true;
    const nativeKeepAwake = getNativePlugin('KeepAwake');
    if (nativeKeepAwake) {
      try {
        await nativeKeepAwake.keepAwake();
        nativeAwakeActive = true;
        return true;
      } catch (error) {
        nativeAwakeActive = false;
        return false;
      }
    }
    if (!('wakeLock' in navigator)) return false;
    if (wakeLock) return true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      wakeLock = lock;
      lock.addEventListener('release', function () {
        if (wakeLock === lock) wakeLock = null;
      });
      return true;
    } catch (error) {
      wakeLock = null;
      return false;
    }
  }

  function releaseWakeLock() {
    if (nativeAwakeActive) {
      nativeAwakeActive = false;
      const nativeKeepAwake = getNativePlugin('KeepAwake');
      if (nativeKeepAwake && typeof nativeKeepAwake.allowSleep === 'function') {
        try {
          const result = nativeKeepAwake.allowSleep();
          if (result && typeof result.catch === 'function') result.catch(function () {});
        } catch (error) {
          /* the OS also releases the idle timer when the app is backgrounded */
        }
      }
    }
    const lock = wakeLock;
    wakeLock = null;
    if (lock) {
      try {
        lock.release().catch(function () {});
      } catch (error) {
        /* already released */
      }
    }
  }

  async function setKeepAwake(enabled) {
    if (enabled) {
      if (!wakeLockAvailable()) {
        showToast('当前环境不支持屏幕常亮');
        return;
      }
      const acquired = await acquireWakeLock();
      if (!acquired) {
        showToast('无法开启屏幕常亮，请稍后重试');
        return;
      }
    } else {
      releaseWakeLock();
    }
    settings.keepAwake = enabled;
    saveSettings();
    syncSettingsUI();
  }

  async function restoreWakeLockPreference() {
    if (!settings.keepAwake || document.hidden) return;
    /* Keep the preference if acquisition fails for now; it will be retried
       when the page becomes visible again or when the app shell is ready. */
    if (!wakeLockAvailable()) return;
    await acquireWakeLock();
  }

  /* ----------------------------- fullscreen --------------------------- */

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function supportsFullscreen() {
    const root = document.documentElement;
    return Boolean(root.requestFullscreen || root.webkitRequestFullscreen);
  }

  function syncFullscreenUI() {
    const active = Boolean(fullscreenElement());
    el.body.classList.toggle('is-fullscreen', active);
    el.fullscreenBtn.setAttribute('aria-label', active ? '退出全屏' : '进入全屏');
    el.fullscreenBtn.title = active ? '退出全屏 (Esc)' : '全屏 (F)';
    el.fullscreenActionTitle.textContent = active ? '退出全屏' : '进入全屏';

    if (active) {
      wakeUI();
    } else {
      el.body.classList.remove('ui-hidden');
      if (idleTimer) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    }
  }

  async function toggleFullscreen() {
    if (isNativePlatform()) return;
    try {
      if (fullscreenElement()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        return;
      }
      const root = document.documentElement;
      if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' });
      } else if (root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
      } else {
        showToast('当前浏览器不支持全屏模式');
      }
    } catch (error) {
      showToast('无法进入全屏，请再试一次');
    }
  }

  function wakeUI() {
    if (!fullscreenElement()) return;
    el.body.classList.remove('ui-hidden');
    if (idleTimer) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (drawerOpen) return;
    idleTimer = window.setTimeout(function () {
      if (fullscreenElement() && !drawerOpen) {
        el.body.classList.add('ui-hidden');
      }
    }, 3200);
  }

  /* -------------------------------- drawer ---------------------------- */

  function getFocusable(container) {
    return Array.from(
      container.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter(function (node) {
      return node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
    });
  }

  function openDrawer() {
    if (drawerOpen) return;
    drawerOpen = true;
    previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : el.settingsBtn;
    el.drawer.inert = false;
    el.drawer.classList.add('is-open');
    el.drawer.setAttribute('aria-hidden', 'false');
    el.scrim.classList.add('is-open');
    el.settingsBtn.setAttribute('aria-expanded', 'true');
    el.body.classList.add('drawer-open');
    el.body.classList.remove('ui-hidden');
    if (idleTimer) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }
    const background = document.querySelectorAll('.topbar, .stage');
    background.forEach(function (node) {
      node.inert = true;
    });
    window.setTimeout(function () {
      if (drawerOpen) el.drawer.focus({ preventScroll: true });
    }, 90);
  }

  function closeDrawer() {
    if (!drawerOpen) return;
    drawerOpen = false;
    el.drawer.classList.remove('is-open');
    el.scrim.classList.remove('is-open');
    el.settingsBtn.setAttribute('aria-expanded', 'false');
    el.body.classList.remove('drawer-open');
    const background = document.querySelectorAll('.topbar, .stage');
    background.forEach(function (node) {
      node.inert = false;
    });
    const returnTarget =
      previousFocus && document.contains(previousFocus) ? previousFocus : el.settingsBtn;
    previousFocus = null;
    el.drawer.inert = true;
    el.drawer.setAttribute('aria-hidden', 'true');
    if (returnTarget && typeof returnTarget.focus === 'function') {
      returnTarget.focus({ preventScroll: true });
    }
    wakeUI();
  }

  function trapDrawerFocus(event) {
    if (event.key !== 'Tab') return;
    const focusable = getFocusable(el.drawer);
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    const inside = el.drawer.contains(active);
    if (active === el.drawer) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey) {
      if (!inside || active === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* -------------------------------- toast ----------------------------- */

  function showToast(message) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.classList.add('is-showing');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      el.toast.classList.remove('is-showing');
      toastTimer = null;
    }, 3000);
  }

  /* --------------------------------- PWA ------------------------------ */

  function isStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.navigator.standalone === true
    );
  }

  function updateInstallEntry() {
    if (el.installAction) el.installAction.hidden = isStandalone();
  }

  async function installApp() {
    if (isNativePlatform()) return;
    if (isStandalone()) {
      showToast('已在独立窗口中运行');
      return;
    }
    if (location.protocol === 'file:') {
      showToast('请通过本地服务或 HTTPS 地址打开后再安装');
      return;
    }
    if (!deferredInstallPrompt) {
      const touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
      const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || touchMac;
      showToast(
        isIOS
          ? '请点击浏览器分享按钮，选择“添加到主屏幕”'
          : '请在浏览器菜单中选择“安装应用”或“添加到主屏幕”'
      );
      return;
    }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('正在安装，请在桌面查看');
      }
    } catch (error) {
      showToast('安装未能完成，请稍后再试');
    }
  }

  function setupPwa() {
    updateInstallEntry();
    /* Native shells use bundled assets; install prompts and service workers
       are web-only concerns. */
    if (isNativePlatform()) return;
    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      deferredInstallPrompt = event;
    });
    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      if (el.installAction) el.installAction.hidden = true;
      showToast('已添加到桌面');
    });
    if (
      'serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ) {
      window.addEventListener('load', function () {
        if (isNativePlatform()) return;
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  /* -------------------------------- events ---------------------------- */

  function bindEvents() {
    el.fullscreenBtn.addEventListener('click', toggleFullscreen);
    el.fullscreenAction.addEventListener('click', function () {
      closeDrawer();
      toggleFullscreen();
    });
    el.settingsBtn.addEventListener('click', openDrawer);
    el.closeDrawerBtn.addEventListener('click', closeDrawer);
    el.scrim.addEventListener('click', closeDrawer);
    el.installAction.addEventListener('click', installApp);

    el.themeButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        const theme = button.dataset.themeChoice;
        if (theme === settings.theme) return;
        settings.theme = theme;
        saveSettings();
        syncSettingsUI();
      });
    });

    el.formatButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        const hour12 = button.dataset.hour12 === 'true';
        if (hour12 === settings.hour12) return;
        settings.hour12 = hour12;
        saveSettings();
        syncSettingsUI();
        settleCards();
        render(new Date(), false);
      });
    });

    el.switchButtons.forEach(function (button) {
      button.addEventListener('click', async function () {
        const key = button.dataset.setting;
        const next = button.getAttribute('aria-checked') !== 'true';

        if (key === 'keepAwake') {
          await setKeepAwake(next);
          return;
        }

        if (key === 'sound' && next && !ensureAudio()) {
          showToast('当前浏览器不支持音效');
          return;
        }

        settings[key] = next;
        saveSettings();
        syncSettingsUI();

        if (key === 'showSeconds' || key === 'showDate') {
          settleCards();
          render(new Date(), false);
        }
      });
    });

    el.clockShell.addEventListener('dblclick', function (event) {
      if (isNativePlatform() || !supportsFullscreen()) return;
      if (event.target.closest('button, a')) return;
      toggleFullscreen();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && drawerOpen) {
        event.preventDefault();
        closeDrawer();
        return;
      }
      if (drawerOpen) {
        trapDrawerFocus(event);
        return;
      }
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'f') {
        event.preventDefault();
        toggleFullscreen();
      } else if (key === 's') {
        event.preventDefault();
        openDrawer();
      }
    });

    ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (name) {
      document.addEventListener(name, syncFullscreenUI);
    });

    window.addEventListener('pointermove', wakeUI, { passive: true });
    window.addEventListener('pointerdown', wakeUI, { passive: true });
    window.addEventListener('keydown', wakeUI);

    document.addEventListener('pointerdown', unlockAudio, { passive: true });
    document.addEventListener('keydown', unlockAudio);

    window.addEventListener('load', function () {
      if (!isNativePlatform()) return;
      applyNativePlatformClass();
      syncNativeStatusBar();
      if (settings.keepAwake) restoreWakeLockPreference();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (timerId) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        releaseWakeLock();
        return;
      }
      syncNow();
      wakeUI();
      restoreWakeLockPreference();
    });

    window.addEventListener('focus', syncNow);
    window.addEventListener('pageshow', function () {
      if (!document.hidden) syncNow();
    });
    window.addEventListener('pagehide', function () {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    });
  }

  /* --------------------------------- init ----------------------------- */

  function init() {
    buildClock();
    syncSettingsUI();
    syncFullscreenUI();
    render(new Date(), false);
    bindEvents();
    setupPwa();
    scheduleTick();
    restoreWakeLockPreference();
  }

  init();
})();
