/**
 * questionnaire.js
 * 4C-2：问卷消息、问卷发起器、作答与模拟对方问卷。
 */
(function () {
    'use strict';

    function esc(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function makeId() {
        return 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    }

    function normalizeQuestion(q) {
        if (!q || typeof q !== 'object') return null;
        var text = String(q.text || '').trim();
        if (!text) return null;
        var type = q.type === 'multiple' ? 'multiple' : (q.type === 'free' ? 'free' : 'single');
        var options = type === 'free' ? [] : (Array.isArray(q.options) ? q.options.map(function (o) { return String(o || '').trim(); }).filter(Boolean) : []);
        return { text: text.slice(0, 120), type: type, options: options.slice(0, 12) };
    }

    function makeSummary(questions, answers) {
        var parts = [];
        questions.forEach(function (q, i) {
            var a = answers[i];
            if (Array.isArray(a)) {
                if (a.length) parts.push(a.join('、'));
            } else if (a) {
                parts.push(String(a));
            }
        });
        return parts.join('，');
    }

    function pickAnswers(questions) {
        var answers = {};
        questions.forEach(function (q, i) {
            if (q.type === 'free') {
                answers[i] = '已阅读并作答';
            } else if (q.type === 'multiple') {
                var count = Math.min(q.options.length, Math.random() < 0.5 ? 1 : 2);
                var shuffled = q.options.slice().sort(function () { return Math.random() - 0.5; });
                answers[i] = shuffled.slice(0, Math.max(1, count));
            } else {
                answers[i] = q.options[Math.floor(Math.random() * q.options.length)] || '';
            }
        });
        return answers;
    }

    function schedulePartnerAnswer(msg) {
        setTimeout(function () {
            if (!msg || msg.answered || msg.isDeleted) return;
            var answers = pickAnswers(msg.questions || []);
            var summary = makeSummary(msg.questions || [], answers);
            msg.answered = true;
            msg.answeredBy = 'partner';
            msg.answers = answers;
            msg.answerSummary = summary;
            if (typeof throttledSaveData === 'function') throttledSaveData();
            if (typeof renderMessages === 'function') renderMessages(true);
            if (typeof addMessage === 'function') {
                addMessage({
                    id: Date.now(),
                    sender: (typeof settings !== 'undefined' && settings.partnerName) || '对方',
                    text: '我已作答：' + summary,
                    timestamp: new Date(),
                    status: 'received',
                    favorited: false,
                    note: null,
                    isRecalled: false,
                    isDeleted: false,
                    type: 'normal'
                });
            }
        }, 2200 + Math.random() * 2600);
    }

    function addQuestionnaireMessage(options) {
        options = options || {};
        var questions = (Array.isArray(options.questions) ? options.questions : [])
            .map(normalizeQuestion)
            .filter(Boolean);
        if (!questions.length) {
            if (typeof showNotification === 'function') showNotification('问卷至少需要一道题目', 'warning');
            return null;
        }
        var isUser = options.sender === 'user';
        var sender = isUser ? 'user' : (options.sender || (typeof settings !== 'undefined' && settings.partnerName) || '对方');
        var title = String(options.title || '未命名问卷').trim().slice(0, 80) || '未命名问卷';
        var msg = {
            id: makeId(),
            sender: sender,
            title: title,
            questions: questions,
            type: 'questionnaire',
            text: '[问卷] ' + title,
            timestamp: new Date(),
            status: isUser ? 'sent' : 'received',
            favorited: false,
            note: null,
            isRecalled: false,
            isDeleted: false,
            answered: false,
            answeredBy: null,
            answers: {},
            answerSummary: ''
        };
        if (typeof addMessage === 'function') addMessage(msg);
        if (isUser) schedulePartnerAnswer(msg);
        return msg;
    }

    window.addQuestionnaireMessage = addQuestionnaireMessage;

    window.triggerPartnerQuestionnaire = function () {
        return addQuestionnaireMessage({
            sender: (typeof settings !== 'undefined' && settings.partnerName) || '对方',
            title: '今天的小问卷',
            questions: [
                {
                    text: '今天的心情怎么样？',
                    type: 'single',
                    options: ['很好', '还不错', '有点累', '想你了']
                },
                {
                    text: '有什么想对我说的吗？',
                    type: 'free',
                    options: []
                }
            ]
        });
    };

    function collectAnswers(msg, card) {
        var answers = {};
        var missing = false;
        (msg.questions || []).forEach(function (q, i) {
            if (q.type === 'free') {
                var ta = card.querySelector('textarea[data-q-index="' + i + '"]');
                var val = ta ? ta.value.trim() : '';
                if (!val) missing = true;
                answers[i] = val;
                return;
            }
            var checked = Array.prototype.slice.call(card.querySelectorAll('input[data-q-index="' + i + '"]:checked'))
                .map(function (input) { return input.value; });
            if (!checked.length) missing = true;
            answers[i] = q.type === 'multiple' ? checked : (checked[0] || '');
        });
        return { answers: answers, missing: missing };
    }

    function bindAnswerDelegation() {
        var container = typeof DOMElements !== 'undefined' && DOMElements.chatContainer;
        if (!container || container.dataset.questionnaireBound) return;
        container.dataset.questionnaireBound = 'true';

        container.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-questionnaire-submit]');
            if (!btn) return;
            var wrap = btn.closest('.questionnaire-message');
            if (!wrap) return;
            var id = wrap.dataset.id;
            var msg = (typeof messages !== 'undefined' ? messages : []).find(function (m) {
                return String(m.id) === String(id);
            });
            if (!msg || msg.answered) return;

            var card = wrap.querySelector('.questionnaire-card');
            var result = collectAnswers(msg, card);
            if (result.missing) {
                if (typeof showNotification === 'function') showNotification('请完成所有题目后再提交', 'warning');
                return;
            }

            var summary = makeSummary(msg.questions || [], result.answers);
            msg.answered = true;
            msg.answeredBy = 'user';
            msg.answers = result.answers;
            msg.answerSummary = summary;

            if (typeof addMessage === 'function') {
                addMessage({
                    id: Date.now(),
                    sender: 'user',
                    text: '我已作答：' + summary,
                    timestamp: new Date(),
                    status: 'sent',
                    favorited: false,
                    note: null,
                    isRecalled: false,
                    isDeleted: false,
                    type: 'normal'
                });
            }
            if (typeof throttledSaveData === 'function') throttledSaveData();
            if (typeof renderMessages === 'function') renderMessages(true);
            if (typeof showNotification === 'function') showNotification('问卷已提交', 'success');
        });
    }

    function makeQuestionRow() {
        var row = document.createElement('div');
        row.className = 'qc-question-row';
        row.innerHTML = ''
            + '<input class="modal-input qc-question-text" type="text" placeholder="题目内容" maxlength="120">'
            + '<div class="qc-question-controls">'
            +   '<select class="qc-question-type">'
            +     '<option value="single">单选</option>'
            +     '<option value="multiple">多选</option>'
            +     '<option value="free">自由回复</option>'
            +   '</select>'
            +   '<button type="button" class="qc-remove-question" title="删除题目">×</button>'
            + '</div>'
            + '<input class="modal-input qc-question-options" type="text" placeholder="选项，用逗号分隔（自由回复留空）" maxlength="200">';
        row.querySelector('.qc-question-type').addEventListener('change', function () {
            var type = this.value;
            var optionsInput = row.querySelector('.qc-question-options');
            if (type === 'free') {
                optionsInput.value = '';
                optionsInput.disabled = true;
                optionsInput.placeholder = '自由回复题目无需选项';
            } else {
                optionsInput.disabled = false;
                optionsInput.placeholder = '选项，用逗号分隔';
            }
        });
        row.querySelector('.qc-remove-question').addEventListener('click', function () {
            row.remove();
        });
        return row;
    }

    window.openQuestionnaireComposer = function () {
        var old = document.getElementById('questionnaire-composer-overlay');
        if (old) old.remove();

        var overlay = document.createElement('div');
        overlay.id = 'questionnaire-composer-overlay';
        overlay.className = 'modal questionnaire-composer-overlay';
        overlay.style.zIndex = '7000';
        overlay.innerHTML = ''
            + '<div class="modal-content">'
            +   '<div class="modal-title"><i class="fas fa-clipboard-list"></i><span>发起问卷</span></div>'
            +   '<input id="qc-title" class="modal-input" type="text" maxlength="80" placeholder="问卷标题，例如：今天的小调查">'
            +   '<div id="qc-questions"></div>'
            +   '<button type="button" id="qc-add-question" class="qc-add-question"><i class="fas fa-plus"></i> 添加题目</button>'
            +   '<div class="modal-buttons">'
            +     '<button type="button" id="qc-cancel" class="modal-btn modal-btn-secondary">取消</button>'
            +     '<button type="button" id="qc-send" class="modal-btn modal-btn-primary">发送问卷</button>'
            +   '</div>'
            + '</div>';

        document.body.appendChild(overlay);
        if (typeof showModal === 'function') showModal(overlay);

        var list = overlay.querySelector('#qc-questions');
        list.appendChild(makeQuestionRow());

        overlay.querySelector('#qc-add-question').addEventListener('click', function () {
            list.appendChild(makeQuestionRow());
        });
        overlay.querySelector('#qc-cancel').addEventListener('click', function () {
            if (typeof hideModal === 'function') hideModal(overlay);
            overlay.remove();
        });
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) {
                if (typeof hideModal === 'function') hideModal(overlay);
                overlay.remove();
            }
        });
        overlay.querySelector('#qc-send').addEventListener('click', function () {
            var title = (overlay.querySelector('#qc-title').value || '').trim() || '小问卷';
            var questions = [];
            overlay.querySelectorAll('.qc-question-row').forEach(function (row) {
                var text = (row.querySelector('.qc-question-text').value || '').trim();
                if (!text) return;
                var type = row.querySelector('.qc-question-type').value;
                var optionsInput = row.querySelector('.qc-question-options');
                var options = type === 'free' ? [] : (optionsInput.value || '').split(/[,，\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
                if (type !== 'free' && options.length < 2) {
                    if (typeof showNotification === 'function') showNotification('选择题至少需要两个选项', 'warning');
                    optionsInput.focus();
                    questions = null;
                    return;
                }
                if (questions === null) return;
                questions.push({ text: text, type: type, options: options });
            });
            if (questions === null) return;
            if (!questions.length) {
                if (typeof showNotification === 'function') showNotification('请至少填写一道题目', 'warning');
                return;
            }
            addQuestionnaireMessage({ sender: 'user', title: title, questions: questions });
            if (typeof hideModal === 'function') hideModal(overlay);
            setTimeout(function () { overlay.remove(); }, 320);
            if (typeof showNotification === 'function') showNotification('问卷已发送', 'success');
        });
    };

    function init() {
        bindAnswerDelegation();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
