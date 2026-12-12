/**
 * 阶段 1：手机主屏幕外壳 / APP 路由 / 桌面纪念日 / 音乐 APP 模式
 *
 * 设计原则：
 * - 不改聊天、字卡、手账、信封等模块内部逻辑。
 * - 主屏幕只负责显示/隐藏、路由和 APP 外层。
 * - 现有 modal 直接复用，仅加 app-modal 全屏类。
 * - 桌面纪念日使用会话级 key：<sid>_homeAnniversary，与 getStorageKey() 一致。
 */
(function () {
    'use strict';

    var APP_META = {
        chat: { title: '聊天', type: 'chat' },
        'card-library': { title: '字卡库', modal: 'custom-replies-modal', trigger: 'custom-replies-function' },
        settings: { title: '设置', type: 'settings' },
        beautify: { title: '美化', modal: 'appearance-modal', trigger: 'appearance-settings' },
        'listen-together': { title: '一起听', type: 'music' },
        'exchange-diary': { title: '交换日记', modal: 'mood-modal', trigger: 'mood-function' },
        letter: { title: '信', modal: 'envelope-modal', trigger: 'envelope-function' },
        'read-together': { title: '一起读', type: 'placeholder', icon: 'fa-book-open-reader' },
        'study-room': { title: '自习室', type: 'placeholder', icon: 'fa-graduation-cap' },
        sleep: { title: '睡眠', type: 'placeholder', icon: 'fa-moon' }
    };

    var initialized = false;
    var activeApp = null;
    var activeModal = null;
    var modalObserver = null;
    var anniversary = null;
    var playerWasCollapsed = false;
    var anniversaryStorageKey = null;
    var activeSettingsTab = 'general';

    var els = {};
    var pageScrollFrame = 0;

    function $(id) {
        return document.getElementById(id);
    }

    function pad2(n) {
        return String(n).padStart(2, '0');
    }

    function localDateValue(date) {
        var d = date || new Date();
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    function parseDateValue(value) {
        if (!value || typeof value !== 'string') return null;
        var parts = value.split('-').map(Number);
        if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
        var d = new Date(parts[0], parts[1] - 1, parts[2]);
        return isNaN(d.getTime()) ? null : d;
    }

    function formatDateDisplay(value) {
        var d = parseDateValue(value);
        if (!d) return '----.--.--';
        return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
    }

    function startOfDay(date) {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate());
    }

    function defaultAnniversary() {
        return {
            name: '我们的纪念日',
            date: localDateValue(new Date()),
            text: '把属于我们的日子，放在这里。',
            version: 1
        };
    }

    function normalizeAnniversary(raw) {
        var value = raw;
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (e) { value = null; }
        }
        if (!value || typeof value !== 'object') return defaultAnniversary();
        return {
            name: (typeof value.name === 'string' && value.name.trim()) ? value.name.trim().slice(0, 24) : '我们的纪念日',
            date: parseDateValue(value.date) ? value.date : localDateValue(new Date()),
            text: typeof value.text === 'string' ? value.text.slice(0, 120) : '',
            version: 1
        };
    }

    function canUseSessionStorage() {
        return typeof SESSION_ID !== 'undefined' && SESSION_ID && typeof getStorageKey === 'function';
    }

    function renderAnniversary() {
        if (!anniversary || !els.anniversaryDays) return;

        var target = parseDateValue(anniversary.date) || startOfDay(new Date());
        var today = startOfDay(new Date());
        var diff = Math.round((today.getTime() - startOfDay(target).getTime()) / 86400000);
        var count = Math.abs(diff);
        var caption = '相伴的日子';

        if (diff === 0) {
            caption = '就是今天';
        } else if (diff < 0) {
            caption = '距离那一天还有';
        }

        els.anniversaryDays.textContent = String(count);
        els.anniversaryDaysUnit.textContent = '天';
        els.anniversaryCaption.textContent = caption;
        els.anniversaryName.textContent = anniversary.name || '我们的纪念日';
        els.anniversaryText.textContent = anniversary.text || '把属于我们的日子，放在这里。';
        els.anniversaryDate.textContent = formatDateDisplay(anniversary.date);
    }

    function populateAnniversaryForm() {
        if (!anniversary) return;
        els.anniversaryInputName.value = anniversary.name || '';
        els.anniversaryInputDate.value = anniversary.date || localDateValue(new Date());
        els.anniversaryInputText.value = anniversary.text || '';
    }

    function showAnniversaryForm(show) {
        if (!els.anniversaryForm || !els.anniversaryView) return;
        if (show) {
            populateAnniversaryForm();
            els.anniversaryView.hidden = true;
            els.anniversaryForm.hidden = false;
            setTimeout(function () {
                if (els.anniversaryInputName) els.anniversaryInputName.focus();
            }, 60);
        } else {
            els.anniversaryForm.hidden = true;
            els.anniversaryView.hidden = false;
        }
    }

    async function loadAnniversary() {
        if (!canUseSessionStorage()) return;
        anniversaryStorageKey = getStorageKey('homeAnniversary');
        try {
            var stored = await localforage.getItem(anniversaryStorageKey);
            anniversary = normalizeAnniversary(stored);
        } catch (e) {
            console.warn('[home] 读取桌面纪念日失败，使用默认值:', e);
            anniversary = defaultAnniversary();
        }
        renderAnniversary();
    }

    async function saveAnniversary() {
        if (!anniversaryStorageKey && canUseSessionStorage()) {
            anniversaryStorageKey = getStorageKey('homeAnniversary');
        }
        if (!anniversaryStorageKey) return;

        var name = (els.anniversaryInputName.value || '').trim();
        var date = els.anniversaryInputDate.value;
        var text = (els.anniversaryInputText.value || '').trim();

        if (!name) {
            if (typeof showNotification === 'function') showNotification('请填写纪念日名称', 'warning');
            els.anniversaryInputName.focus();
            return;
        }
        if (!parseDateValue(date)) {
            if (typeof showNotification === 'function') showNotification('请选择有效日期', 'warning');
            els.anniversaryInputDate.focus();
            return;
        }

        var next = {
            name: name.slice(0, 24),
            date: date,
            text: text.slice(0, 120),
            version: 1
        };

        try {
            await localforage.setItem(anniversaryStorageKey, next);
            anniversary = next;
            renderAnniversary();
            showAnniversaryForm(false);
            if (typeof showNotification === 'function') showNotification('纪念日已保存', 'success');
        } catch (e) {
            console.error('[home] 保存桌面纪念日失败:', e);
            if (typeof showNotification === 'function') showNotification('保存失败，请重试', 'error');
        }
    }

    function updatePageDots() {
        if (!els.homePages || !els.pageDots || !els.pageDots.length) return;
        var width = els.homePages.clientWidth || 1;
        var page = Math.max(0, Math.min(els.pageDots.length - 1, Math.round(els.homePages.scrollLeft / width)));
        for (var i = 0; i < els.pageDots.length; i++) {
            els.pageDots[i].classList.toggle('active', i === page);
        }
    }

    function getModal(id) {
        return document.getElementById(id);
    }

    function isModalShown(modal) {
        if (!modal) return false;
        if (modal.hidden) return false;
        return getComputedStyle(modal).display !== 'none';
    }

    function waitForModal(modal, timeout) {
        timeout = timeout || 1600;
        return new Promise(function (resolve) {
            var start = Date.now();
            (function tick() {
                if (isModalShown(modal)) return resolve(true);
                if (Date.now() - start >= timeout) return resolve(false);
                setTimeout(tick, 40);
            })();
        });
    }

    function watchModal(modal) {
        if (modalObserver) {
            modalObserver.disconnect();
            modalObserver = null;
        }
        if (!modal || typeof MutationObserver === 'undefined') return;
        modalObserver = new MutationObserver(function () {
            if (activeModal === modal && !isModalShown(modal)) {
                closeApp({ modalAlreadyHidden: true, fromObserver: true });
            }
        });
        modalObserver.observe(modal, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }

    function enterAppShell(title, appId) {
        if (els.homeScreen) els.homeScreen.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('home-mode');
        document.body.classList.add('app-mode');
        document.body.classList.toggle('app-chat', appId === 'chat');
        document.body.classList.toggle('app-settings', appId === 'settings');
        if (els.appTopbar) {
            els.appTopbar.hidden = false;
            els.appTitle.textContent = title || '应用';
        }
        if (els.settingsTabs) {
            els.settingsTabs.hidden = appId !== 'settings';
        }
    }

    function updateSettingsTabs(tab) {
        activeSettingsTab = tab || 'general';
        if (!els.settingsTabs) return;
        var buttons = els.settingsTabs.querySelectorAll('[data-settings-tab]');
        buttons.forEach(function (btn) {
            btn.classList.toggle('active', btn.dataset.settingsTab === activeSettingsTab);
        });
    }

    function openPlaceholder(meta, appId) {
        var modal = getModal('home-placeholder-modal');
        if (!modal) return;
        var icon = $('home-placeholder-icon');
        var title = $('home-placeholder-title');
        var text = $('home-placeholder-text');
        if (icon) icon.className = 'fas ' + (meta.icon || 'fa-seedling');
        if (title) title.textContent = meta.title || '功能开发中';
        if (text) text.textContent = '功能开发中，敬请期待。';

        activeApp = appId;
        activeModal = modal;
        modal.classList.add('app-modal');
        if (typeof showModal === 'function') showModal(modal);
        watchModal(modal);
        enterAppShell(meta.title, appId);
    }

    async function openSettingsTab(tab) {
        var targets = {
            general: { modal: 'chat-modal', trigger: 'chat-settings' },
            data: { modal: 'data-modal', trigger: 'data-settings' },
            stats: { modal: 'stats-modal', trigger: 'stats-function' }
        };
        var target = targets[tab];
        if (!target) return false;

        if (activeApp !== 'settings') return false;

        // 已在目标页时只更新切换栏。
        if (activeModal && activeModal.id === target.modal && isModalShown(activeModal)) {
            updateSettingsTabs(tab);
            return true;
        }

        // 切换子页时不能触发 closeApp：先断开当前 modal 的关闭监听。
        if (modalObserver) {
            modalObserver.disconnect();
            modalObserver = null;
        }
        if (activeModal) {
            var prev = activeModal;
            activeModal = null;
            if (typeof hideModal === 'function') hideModal(prev);
            setTimeout(function () { prev.classList.remove('app-modal'); }, 340);
        }

        var modal = getModal(target.modal);
        if (!modal) return false;

        var trigger = getModal(target.trigger);
        if (trigger) {
            trigger.click();
        } else if (typeof showModal === 'function') {
            showModal(modal);
        }

        var shown = await waitForModal(modal, 1800);
        if (!shown) {
            if (typeof showModal === 'function') showModal(modal);
            shown = await waitForModal(modal, 700);
        }
        if (!shown) {
            if (typeof showNotification === 'function') showNotification('设置页面打开失败，请重试', 'error');
            if (activeApp === 'settings') closeApp();
            return false;
        }

        activeModal = modal;
        modal.classList.add('app-modal');
        watchModal(modal);
        updateSettingsTabs(tab);
        enterAppShell('设置', 'settings');
        return true;
    }

    function openMusicApp() {
        var player = $('player');
        if (!player) return;
        playerWasCollapsed = player.classList.contains('collapsed');
        player.classList.remove('collapsed');
        player.classList.add('visible', 'app-mode');
        var playlist = $('playlist');
        if (playlist) playlist.classList.remove('active');
    }

    function closeMusicApp() {
        var player = $('player');
        if (!player) return;
        player.classList.remove('app-mode');
        if (playerWasCollapsed) {
            player.classList.add('collapsed');
        } else {
            player.classList.remove('collapsed');
        }
        var playlist = $('playlist');
        if (playlist) playlist.classList.remove('active');
        var keepMini = (typeof settings !== 'undefined' && settings && settings.musicPlayerEnabled);
        player.classList.toggle('visible', !!keepMini);
    }

    async function openApp(appId) {
        var meta = APP_META[appId];
        if (!meta) return;

        // 如果已有 APP，先静默退出，避免状态叠加
        if (activeApp) {
            closeApp({ silent: true, skipHome: true });
        }

        if (meta.type === 'chat') {
            activeApp = 'chat';
            activeModal = null;
            enterAppShell(meta.title, 'chat');
            return;
        }

        if (meta.type === 'music') {
            activeApp = 'listen-together';
            activeModal = null;
            openMusicApp();
            enterAppShell(meta.title, 'listen-together');
            return;
        }

        if (meta.type === 'settings') {
            activeApp = 'settings';
            activeModal = null;
            enterAppShell(meta.title, 'settings');
            updateSettingsTabs('general');
            await openSettingsTab('general');
            return;
        }

        if (meta.type === 'placeholder') {
            openPlaceholder(meta, appId);
            return;
        }

        var modal = getModal(meta.modal);
        if (!modal) {
            console.warn('[home] 找不到 APP 容器:', appId, meta.modal);
            if (typeof showNotification === 'function') showNotification('该功能尚未加载完成', 'warning');
            return;
        }

        var trigger = getModal(meta.trigger);
        if (trigger) {
            trigger.click();
        } else if (typeof showModal === 'function') {
            showModal(modal);
        }

        var shown = await waitForModal(modal, 1800);
        if (!shown) {
            if (typeof showModal === 'function') showModal(modal);
            shown = await waitForModal(modal, 700);
        }
        if (!shown) {
            if (typeof showNotification === 'function') showNotification('页面打开失败，请重试', 'error');
            return;
        }

        activeApp = appId;
        activeModal = modal;
        modal.classList.add('app-modal');
        watchModal(modal);
        enterAppShell(meta.title, appId);
    }

    function closeApp(options) {
        options = options || {};
        var appId = activeApp;
        if (!appId) return;

        if (modalObserver) {
            modalObserver.disconnect();
            modalObserver = null;
        }

        var modal = activeModal;
        activeApp = null;
        activeModal = null;

        if (modal) {
            if (!options.modalAlreadyHidden && typeof hideModal === 'function') {
                hideModal(modal);
                setTimeout(function () { modal.classList.remove('app-modal'); }, 340);
            } else {
                modal.classList.remove('app-modal');
            }
        }

        if (appId === 'listen-together' || appId === 'music') {
            closeMusicApp();
        }

        document.body.classList.remove('app-mode', 'app-chat', 'app-settings');
        if (els.settingsTabs) els.settingsTabs.hidden = true;
        if (!options.skipHome) {
            document.body.classList.add('home-mode');
            if (els.homeScreen) els.homeScreen.setAttribute('aria-hidden', 'false');
        }
        if (els.appTopbar) els.appTopbar.hidden = true;
        updatePageDots();
    }

    function bindAnniversary() {
        if (els.anniversaryEdit) {
            els.anniversaryEdit.addEventListener('click', function () {
                showAnniversaryForm(true);
            });
        }
        if (els.anniversaryCancel) {
            els.anniversaryCancel.addEventListener('click', function () {
                showAnniversaryForm(false);
                populateAnniversaryForm();
            });
        }
        if (els.anniversaryForm) {
            els.anniversaryForm.addEventListener('submit', function (e) {
                e.preventDefault();
                saveAnniversary();
            });
        }
    }

    function bindNavigation() {
        var buttons = document.querySelectorAll('[data-app]');
        buttons.forEach(function (btn) {
            if (!btn.dataset.homeBound) {
                btn.dataset.homeBound = 'true';
                btn.addEventListener('click', function (e) {
                    e.preventDefault();
                    var appId = btn.dataset.app;
                    if (appId) openApp(appId);
                });
            }
        });

        if (els.appBack) {
            els.appBack.addEventListener('click', function () {
                closeApp();
            });
        }

        if (els.settingsTabs) {
            els.settingsTabs.querySelectorAll('[data-settings-tab]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    if (activeApp !== 'settings') return;
                    openSettingsTab(btn.dataset.settingsTab);
                });
            });
        }

        // APP 模式下，把“返回设置”类按钮改为回主屏幕。
        // 这些按钮带有 inline onclick，必须在 document 捕获阶段拦截，
        // 否则 inline 处理器会先执行并打开设置 modal。
        document.addEventListener('click', function (e) {
            if (!activeApp) return;
            var backBtn = e.target.closest('#back-chat, #back-appearance, #back-data');
            if (!backBtn) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            closeApp();
        }, true);

        if (els.homePages) {
            els.homePages.addEventListener('scroll', function () {
                if (pageScrollFrame) return;
                pageScrollFrame = requestAnimationFrame(function () {
                    pageScrollFrame = 0;
                    updatePageDots();
                });
            }, { passive: true });
            els.homePages.addEventListener('scrollend', updatePageDots, { passive: true });
        }

        window.addEventListener('resize', function () {
            updatePageDots();
        });
    }

    function bindTourGuard() {
        var tour = $('tour-overlay');
        if (!tour) return;
        var sync = function () {
            var active = tour.classList.contains('active');
            document.body.classList.toggle('tour-active', active);
            if (active && activeApp) {
                // 新手引导需要原聊天页作为高亮目标，先退出 APP。
                closeApp({ skipHome: true });
            }
        };
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(sync).observe(tour, { attributes: true, attributeFilter: ['class', 'style'] });
        }
        sync();
    }

    function initHome() {
        if (initialized) return;
        if (!canUseSessionStorage()) return;

        els.homeScreen = $('home-screen');
        if (!els.homeScreen) return;

        els.homePages = $('home-pages');
        els.pageDots = document.querySelectorAll('#home-screen .home-page-dots span');
        els.appTopbar = $('app-topbar');
        els.appTitle = $('app-topbar-title');
        els.appBack = $('app-topbar-back');
        els.settingsTabs = $('settings-app-tabs');

        els.anniversaryDays = $('home-anniversary-days');
        els.anniversaryDaysUnit = $('home-anniversary-days-unit');
        els.anniversaryCaption = $('home-anniversary-caption');
        els.anniversaryName = $('home-anniversary-name');
        els.anniversaryText = $('home-anniversary-text');
        els.anniversaryDate = $('home-anniversary-date');
        els.anniversaryView = $('home-anniversary-view');
        els.anniversaryForm = $('home-anniversary-form');
        els.anniversaryEdit = $('home-anniversary-edit');
        els.anniversaryInputName = $('home-anniversary-input-name');
        els.anniversaryInputDate = $('home-anniversary-input-date');
        els.anniversaryInputText = $('home-anniversary-input-text');
        els.anniversaryCancel = $('home-anniversary-cancel');
        els.anniversarySave = $('home-anniversary-save');

        initialized = true;
        document.body.classList.add('home-mode');
        els.homeScreen.setAttribute('aria-hidden', 'false');

        bindAnniversary();
        bindNavigation();
        bindTourGuard();
        updatePageDots();
        loadAnniversary();

        // 顶部栏默认收起；只有进入 APP 时显示。
        if (els.appTopbar) els.appTopbar.hidden = true;
        if (els.settingsTabs) els.settingsTabs.hidden = true;
    }

    document.addEventListener('app:ready', initHome);

    // 兜底：如果启动流程异常，至少不要让主屏幕永远无法挂载。
    window.addEventListener('load', function () {
        setTimeout(initHome, 4000);
    });

    window.HomeScreen = {
        openApp: openApp,
        closeApp: closeApp,
        isOpen: function (appId) { return activeApp === appId; }
    };
})();
