/**
 * video-call-overlay.js
 * 4C-2：独立全屏视频通话覆盖层 + 视频状态弹幕 + 通话记录。
 */
(function () {
    'use strict';

    var state = {
        open: false,
        incoming: false,
        startTime: 0,
        timer: null,
        barrageTimer: null,
        videoStatuses: [],
        partnerName: ''
    };

    function esc(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmtDuration(seconds) {
        seconds = Math.max(0, Math.floor(seconds || 0));
        var m = Math.floor(seconds / 60);
        var s = seconds % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function getPartnerName() {
        return (typeof settings !== 'undefined' && settings.partnerName) || '对方';
    }

    function getMyName() {
        return (typeof settings !== 'undefined' && settings.myName) || '我';
    }

    function avatarHtml(selector, fallbackIcon) {
        var img = document.querySelector(selector + ' img');
        if (img && img.src) return '<img src="' + esc(img.src) + '" alt="">';
        return '<i class="fas ' + (fallbackIcon || 'fa-user') + '"></i>';
    }

    function notify(text, type) {
        if (typeof showNotification === 'function') showNotification(text, type || 'info');
    }

    function buildOverlay() {
        var old = document.getElementById('vc-overlay');
        if (old) old.remove();

        var overlay = document.createElement('div');
        overlay.id = 'vc-overlay';
        overlay.className = 'vc-overlay';
        overlay.innerHTML = ''
            + '<div class="vc-bg"><span class="vc-orb vc-orb-a"></span><span class="vc-orb vc-orb-b"></span><span class="vc-orb vc-orb-c"></span></div>'
            + '<div class="vc-topbar">'
            +   '<div class="vc-live-badge"><span class="vc-live-dot"></span><span id="vc-timer">00:00</span></div>'
            +   '<div class="vc-top-hint">视频通话</div>'
            + '</div>'
            + '<div class="vc-main">'
            +   '<div class="vc-partner-avatar" id="vc-partner-avatar">' + avatarHtml('#partner-avatar', 'fa-user') + '</div>'
            +   '<div class="vc-partner-name" id="vc-partner-name">' + esc(getPartnerName()) + '</div>'
            +   '<div class="vc-status" id="vc-status">视频通话中</div>'
            +   '<div class="vc-self-avatar" id="vc-self-avatar" title="点击模拟对方来电">' + avatarHtml('#my-avatar', 'fa-user') + '</div>'
            +   '<div class="vc-incoming-actions" id="vc-incoming-actions" style="display:none;">'
            +     '<button type="button" class="vc-answer-btn" id="vc-accept-btn"><i class="fas fa-video"></i><span>接听</span></button>'
            +     '<button type="button" class="vc-reject-btn" id="vc-reject-btn"><i class="fas fa-phone-slash"></i><span>拒绝</span></button>'
            +   '</div>'
            +   '<button type="button" class="vc-invite-test" id="vc-simulate-incoming"><i class="fas fa-bell"></i> 模拟对方来电</button>'
            + '</div>'
            + '<div class="vc-controls">'
            +   '<button type="button" class="vc-hangup-btn" id="vc-hangup-btn"><i class="fas fa-phone-slash"></i><span>挂断</span></button>'
            + '</div>';

        document.body.appendChild(overlay);
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) return;
        });
        overlay.querySelector('#vc-hangup-btn').addEventListener('click', function () {
            if (state.incoming) rejectIncoming();
            else endCall();
        });
        overlay.querySelector('#vc-accept-btn').addEventListener('click', acceptIncoming);
        overlay.querySelector('#vc-reject-btn').addEventListener('click', rejectIncoming);
        overlay.querySelector('#vc-simulate-incoming').addEventListener('click', function () {
            if (state.incoming) return;
            simulateIncoming();
        });
        overlay.querySelector('#vc-self-avatar').addEventListener('click', function () {
            if (state.incoming) return;
            if (confirm('模拟对方打来视频通话？')) simulateIncoming();
        });
        return overlay;
    }

    function getOverlay() {
        return document.getElementById('vc-overlay');
    }

    function loadVideoStatuses() {
        state.videoStatuses = [];
        if (typeof localforage === 'undefined' || typeof getStorageKey !== 'function') return;
        try {
            localforage.getItem(getStorageKey('videoStatuses')).then(function (value) {
                if (Array.isArray(value)) {
                    state.videoStatuses = value.map(String).filter(Boolean);
                }
            }).catch(function () {});
        } catch (e) {}
    }

    function startTimer() {
        stopTimer();
        state.startTime = Date.now();
        var timerEl = document.getElementById('vc-timer');
        if (timerEl) timerEl.textContent = '00:00';
        state.timer = setInterval(function () {
            var el = document.getElementById('vc-timer');
            if (el) el.textContent = fmtDuration((Date.now() - state.startTime) / 1000);
        }, 1000);
    }

    function stopTimer() {
        if (state.timer) {
            clearInterval(state.timer);
            state.timer = null;
        }
    }

    function spawnBarrage() {
        var overlay = getOverlay();
        if (!overlay || !state.open || state.incoming) return;
        var pool = state.videoStatuses.length > 0
            ? state.videoStatuses
            : ['想你了', '在听', '今天也辛苦了', '靠近一点', '看着你呢'];
        var text = pool[Math.floor(Math.random() * pool.length)];
        var el = document.createElement('div');
        el.className = 'vc-barrage';
        el.textContent = text;
        el.style.top = (18 + Math.random() * 58) + '%';
        el.style.animationDuration = (6.5 + Math.random() * 3) + 's';
        overlay.appendChild(el);
        setTimeout(function () { el.remove(); }, 11000);
    }

    function scheduleBarrage() {
        stopBarrage();
        var delay = 3000 + Math.random() * 2000;
        state.barrageTimer = setTimeout(function () {
            if (!state.open || state.incoming) return;
            spawnBarrage();
            scheduleBarrage();
        }, delay);
    }

    function stopBarrage() {
        if (state.barrageTimer) {
            clearTimeout(state.barrageTimer);
            state.barrageTimer = null;
        }
    }

    function setIncomingUI(incoming) {
        state.incoming = !!incoming;
        var overlay = getOverlay();
        if (!overlay) return;
        var status = document.getElementById('vc-status');
        var actions = document.getElementById('vc-incoming-actions');
        var invite = document.getElementById('vc-simulate-incoming');
        if (status) status.textContent = incoming ? '邀请你视频通话' : '视频通话中';
        if (actions) actions.style.display = incoming ? 'flex' : 'none';
        if (invite) invite.style.display = incoming ? 'none' : 'inline-flex';
        var timer = document.getElementById('vc-timer');
        if (timer) timer.textContent = incoming ? '00:00' : timer.textContent;
    }

    function simulateIncoming() {
        if (!state.open) return;
        stopTimer();
        stopBarrage();
        setIncomingUI(true);
        notify('对方发起了视频通话', 'info', 2200);
    }

    function acceptIncoming() {
        if (!state.open) return;
        setIncomingUI(false);
        startTimer();
        scheduleBarrage();
    }

    function rejectIncoming() {
        if (!state.open) return;
        addCallRecord('missed', 0, '视频通话未接听');
        closeOverlay();
    }

    function addCallRecord(status, seconds, textOverride) {
        if (typeof addMessage !== 'function') return;
        var isMissed = status === 'missed';
        addMessage({
            id: Date.now(),
            sender: 'system',
            text: textOverride || (isMissed ? '视频通话未接听' : '视频通话已结束'),
            timestamp: new Date(),
            status: 'received',
            favorited: false,
            note: null,
            isRecalled: false,
            isDeleted: false,
            type: 'call',
            callIcon: isMissed ? 'fa-phone-slash' : 'fa-video',
            callDetail: isMissed ? null : fmtDuration(seconds),
            callDuration: Math.max(0, Math.floor(seconds || 0)),
            callStatus: status || 'completed'
        });
        if (typeof throttledSaveData === 'function') throttledSaveData();
        if (typeof renderMessages === 'function') renderMessages(true);
    }

    function closeOverlay() {
        stopTimer();
        stopBarrage();
        state.open = false;
        state.incoming = false;
        var overlay = getOverlay();
        if (overlay) overlay.remove();
    }

    function endCall() {
        if (!state.open) return;
        var seconds = state.startTime ? (Date.now() - state.startTime) / 1000 : 0;
        addCallRecord('completed', seconds, '视频通话已结束');
        closeOverlay();
        notify('视频通话已结束 · ' + fmtDuration(seconds), 'success', 2200);
    }

    function openVideoCallOverlay() {
        if (localStorage.getItem('callFeatureEnabled') === 'false') {
            notify('视频通话功能已在聊天设置中关闭', 'warning');
            return;
        }
        if (state.open) return;

        state.open = true;
        state.incoming = false;
        state.partnerName = getPartnerName();
        buildOverlay();
        loadVideoStatuses();
        startTimer();
        scheduleBarrage();
        notify('视频通话已接通', 'success', 1800);
    }

    window.openVideoCallOverlay = openVideoCallOverlay;
    window.VideoCallOverlay = {
        open: openVideoCallOverlay,
        close: endCall,
        simulateIncoming: simulateIncoming
    };
})();
