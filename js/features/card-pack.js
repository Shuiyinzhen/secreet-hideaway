/**
 * card-pack.js
 * 4B-1：字卡库卡包 UI + 【用户字卡】管理。
 *
 * 约束：
 * - 只操作 customReplies / customReplyGroups / disabledReplyItems。
 * - 不修改聊天触发逻辑。
 * - 屏蔽只写入状态，不删除任何字卡文本。
 */
(function () {
    'use strict';

    var CP_GROUP_COLORS = [
        '#FF6B6B', '#FF8E53', '#FFC542', '#51CF66',
        '#20C997', '#4DABF7', '#748FFC', '#DA77F2',
        '#F783AC', '#FF922B', '#A9E34B', '#38D9A9'
    ];

    var CP_CATEGORIES = [
        { name: '用户字卡', kicker: 'USER CARDS', icon: 'fa-comment-dots' },
        { name: 'emoji / 颜文字', kicker: 'EMOJI', icon: 'fa-face-smile' },
        { name: '表情包', kicker: 'STICKERS', icon: 'fa-images' },
        { name: '视频状态', kicker: 'VIDEO STATUS', icon: 'fa-video' },
        { name: '学你说话', kicker: 'ECHO', icon: 'fa-comment-dots' },
        { name: '摘句', kicker: 'QUOTES', icon: 'fa-quote-right' }
    ];

    var state = {
        active: 0,
        search: '',
        groupFilter: 'all',
        selected: new Set(),
        cardKeys: [],
        focusSearch: false,
        initialized: false,
        stickers: [],
        videoStatuses: [],
        learnedPhrases: [],
        quotedPhrases: [],
        newDataLoaded: false,
        newDataLoading: null
    };

    var modal = null;
    var root = null;
    var opening = false;
    var rendering = false;

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getGroups() {
        if (!Array.isArray(window.customReplyGroups)) window.customReplyGroups = [];
        return window.customReplyGroups;
    }

    function ensureItems() {
        if (!Array.isArray(customReplies)) customReplies = [];
        return customReplies;
    }

    function getDisabledSet() {
        try {
            var raw = localStorage.getItem('disabledReplyItems');
            return raw ? new Set(JSON.parse(raw)) : new Set();
        } catch (e) {
            return new Set();
        }
    }

    function saveDisabledSet(set) {
        try {
            localStorage.setItem('disabledReplyItems', JSON.stringify(Array.from(set)));
        } catch (e) {
            console.warn('[card-pack] 保存屏蔽状态失败:', e);
        }
    }

    function saveAll() {
        window._customReplies = customReplies;
        if (typeof throttledSaveData === 'function') throttledSaveData();
    }

    function notify(text, type) {
        if (typeof showNotification === 'function') showNotification(text, type || 'success');
    }

    function groupForText(text) {
        var groups = getGroups();
        for (var i = 0; i < groups.length; i++) {
            if (Array.isArray(groups[i].items) && groups[i].items.indexOf(text) !== -1) return groups[i];
        }
        return null;
    }

    function groupById(id) {
        var groups = getGroups();
        for (var i = 0; i < groups.length; i++) {
            if (String(groups[i].id) === String(id)) return groups[i];
        }
        return null;
    }

    function removeFromAllGroups(text) {
        getGroups().forEach(function (g) {
            if (Array.isArray(g.items)) g.items = g.items.filter(function (t) { return t !== text; });
        });
    }

    function buildShell() {
        root.innerHTML = ''
            + '<div class="cp-header">'
            +   '<div>'
            +     '<div class="cp-title">卡包</div>'
            +     '<div class="cp-subtitle">点按或左右滑动切换</div>'
            +   '</div>'
            +   '<button type="button" class="cp-close" id="cp-close" aria-label="关闭">×</button>'
            + '</div>'
            + '<div class="cp-stage"><div class="cp-deck" id="cp-deck"></div></div>'
            + '<div class="cp-tabs" id="cp-tabs"></div>'
            + '<div class="cp-data-actions">'
            +   '<button type="button" class="cp-btn" id="cp-export-library"><i class="fas fa-download"></i> 导出字卡库</button>'
            +   '<button type="button" class="cp-btn" id="cp-import-library"><i class="fas fa-upload"></i> 导入字卡库</button>'
            +   '<input type="file" id="cp-import-file" accept=".json,application/json" style="display:none">'
            + '</div>'
            + '<div class="cp-body" id="cp-body"></div>';
    }

    function bindSwipe() {
        var deck = root.querySelector('#cp-deck');
        if (!deck || deck.dataset.swipeBound) return;
        deck.dataset.swipeBound = 'true';
        var startX = null;
        var startY = 0;
        deck.addEventListener('touchstart', function (e) {
            if (!e.touches || !e.touches.length) return;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
        }, { passive: true });
        deck.addEventListener('touchend', function (e) {
            if (startX === null || !e.changedTouches || !e.changedTouches.length) return;
            var dx = e.changedTouches[0].clientX - startX;
            var dy = e.changedTouches[0].clientY - startY;
            startX = null;
            if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) {
                setActive(state.active + (dx < 0 ? 1 : -1));
            }
        }, { passive: true });
    }

    function bindRoot() {
        if (!root || root.dataset.bound) return;
        root.dataset.bound = 'true';

        root.addEventListener('click', function (e) {
            var closeBtn = e.target.closest('#cp-close');
            if (closeBtn) {
                if (typeof hideModal === 'function') hideModal(modal);
                return;
            }

            var deckCard = e.target.closest('[data-cp-card]');
            if (deckCard) {
                setActive(parseInt(deckCard.getAttribute('data-cp-card'), 10));
                return;
            }

            var tab = e.target.closest('[data-cp-tab]');
            if (tab) {
                setActive(parseInt(tab.getAttribute('data-cp-tab'), 10));
                return;
            }

            var filter = e.target.closest('[data-cp-filter]');
            if (filter) {
                state.groupFilter = filter.getAttribute('data-cp-filter');
                state.selected.clear();
                render();
                return;
            }

            var groupAction = e.target.closest('[data-cp-group-action]');
            if (groupAction) {
                handleGroupAction(groupAction.getAttribute('data-cp-group-action'), groupAction.getAttribute('data-cp-group-id'));
                return;
            }

            var selectBtn = e.target.closest('[data-cp-select]');
            if (selectBtn) {
                var selectKey = parseInt(selectBtn.getAttribute('data-cp-select'), 10);
                toggleSelect(selectKey);
                return;
            }

            var cardAction = e.target.closest('[data-cp-card-action]');
            if (cardAction) {
                handleCardAction(cardAction.getAttribute('data-cp-card-action'), parseInt(cardAction.getAttribute('data-cp-key'), 10));
                return;
            }

            if (e.target.closest('#cp-new-group')) { createGroup(); return; }
            if (e.target.closest('#cp-dedup')) { dedupe(); return; }
            if (e.target.closest('#cp-batch-add')) { showBatchAdd(); return; }
            if (e.target.closest('#cp-clear-select')) { state.selected.clear(); render(); return; }
            if (e.target.closest('#cp-batch-delete')) { batchDelete(); return; }
            if (e.target.closest('#cp-batch-move')) { batchMove(); return; }

            if (e.target.closest('#cp-export-library')) { exportCardPack(); return; }
            if (e.target.closest('#cp-import-library')) {
                var importFile = document.getElementById('cp-import-file');
                if (importFile) importFile.click();
                return;
            }
            if (e.target.closest('[data-cp-text-add]')) { addTextItem(state.active); return; }
            if (e.target.closest('[data-cp-text-batch]')) { showTextBatchAdd(state.active); return; }
            var textDelete = e.target.closest('[data-cp-text-delete]');
            if (textDelete) {
                deleteTextItem(state.active, parseInt(textDelete.getAttribute('data-cp-text-delete'), 10));
                return;
            }
            if (e.target.closest('[data-cp-sticker-upload]')) {
                var stickerInput = document.getElementById('cp-sticker-file');
                if (stickerInput) stickerInput.click();
                return;
            }
            var stickerPreview = e.target.closest('[data-cp-sticker-preview]');
            if (stickerPreview) {
                previewSticker(parseInt(stickerPreview.getAttribute('data-cp-sticker-preview'), 10));
                return;
            }
            var stickerTag = e.target.closest('[data-cp-sticker-tag]');
            if (stickerTag) {
                editStickerTag(parseInt(stickerTag.getAttribute('data-cp-sticker-tag'), 10));
                return;
            }
            var stickerDelete = e.target.closest('[data-cp-sticker-delete]');
            if (stickerDelete) {
                deleteSticker(parseInt(stickerDelete.getAttribute('data-cp-sticker-delete'), 10));
                return;
            }
        });

        root.addEventListener('input', function (e) {
            if (!e.target) return;
            if (e.target.id === 'cp-search-input' || e.target.id === 'cp-category-search') {
                state.search = e.target.value || '';
                state.focusSearch = true;
                render();
            }
        });

        root.addEventListener('change', function (e) {
            if (!e.target) return;
            if (e.target.id === 'cp-import-file') {
                var f = e.target.files && e.target.files[0];
                if (f) importCardPackFile(f);
                e.target.value = '';
                return;
            }
            if (e.target.id === 'cp-sticker-file') {
                handleStickerFiles(e.target.files);
                e.target.value = '';
            }
        });

        bindSwipe();
    }

    function setActive(index) {
        var next = Math.max(0, Math.min(CP_CATEGORIES.length - 1, index));
        if (next !== state.active) {
            state.active = next;
            state.search = '';
            state.selected.clear();
        }
        render();
    }

    function renderDeck() {
        var deck = root.querySelector('#cp-deck');
        if (!deck) return;
        deck.innerHTML = CP_CATEGORIES.map(function (c, i) {
            var offset = i - state.active;
            var abs = Math.abs(offset);
            var countText = categoryCountText(i);
            return '<button type="button" class="cp-deck-card cp-card-' + i
                + (i === state.active ? ' active' : '')
                + '" data-cp-card="' + i + '" style="--cp-offset:' + offset + ';--cp-abs:' + abs + ';">'
                + '<span class="cp-deck-kicker">' + esc(c.kicker) + '</span>'
                + '<span class="cp-deck-name">' + esc(c.name) + '</span>'
                + '<span class="cp-deck-count">' + esc(countText) + '</span>'
                + '<i class="fas ' + c.icon + ' cp-deck-mark"></i>'
                + '</button>';
        }).join('');
    }

    function categoryCountText(index) {
        if (index === 0) return ensureItems().length + ' 张字卡';
        if (index === 1) return (customEmojis || []).length + ' 条';
        if (index === 2) return state.stickers.length + ' 张图片';
        if (index === 3) return state.videoStatuses.length + ' 条';
        if (index === 4) return state.learnedPhrases.length + ' 条';
        if (index === 5) return state.quotedPhrases.length + ' 条';
        return '';
    }

    function renderTabs() {
        var tabs = root.querySelector('#cp-tabs');
        if (!tabs) return;
        tabs.innerHTML = CP_CATEGORIES.map(function (c, i) {
            return '<button type="button" class="cp-tab' + (i === state.active ? ' active' : '') + '" data-cp-tab="' + i + '">'
                + esc(c.name) + '</button>';
        }).join('');
    }

    function groupItemsCount(group) {
        var items = ensureItems();
        return (Array.isArray(group.items) ? group.items : []).filter(function (t) {
            return items.indexOf(t) !== -1;
        }).length;
    }

    function renderUserBody() {
        var items = ensureItems();
        var groups = getGroups();
        var disabledSet = getDisabledSet();
        var body = root.querySelector('#cp-body');
        if (!body) return;

        var groupChips = '<div class="cp-group-chips">'
            + '<div class="cp-group-chip' + (state.groupFilter === 'all' ? ' active' : '') + '">'
            +   '<button type="button" class="cp-group-filter" data-cp-filter="all">全部 ' + items.length + '</button>'
            + '</div>'
            + '<div class="cp-group-chip' + (state.groupFilter === 'ungrouped' ? ' active' : '') + '">'
            +   '<button type="button" class="cp-group-filter" data-cp-filter="ungrouped">未分组</button>'
            + '</div>'
            + groups.map(function (g) {
                var active = String(state.groupFilter) === String(g.id);
                return '<div class="cp-group-chip' + (active ? ' active' : '') + (g.disabled ? ' disabled' : '') + '">'
                    + '<button type="button" class="cp-group-filter" data-cp-filter="' + esc(g.id) + '">'
                    +   '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + esc(g.color || '#aaa') + ';margin-right:4px;"></span>'
                    +   esc(g.name) + ' ' + groupItemsCount(g)
                    + '</button>'
                    + '<button type="button" class="cp-group-action" data-cp-group-action="toggle" data-cp-group-id="' + esc(g.id) + '" title="' + (g.disabled ? '取消屏蔽分组' : '屏蔽分组') + '"><i class="fas ' + (g.disabled ? 'fa-eye-slash' : 'fa-eye') + '"></i></button>'
                    + '<button type="button" class="cp-group-action" data-cp-group-action="rename" data-cp-group-id="' + esc(g.id) + '" title="重命名"><i class="fas fa-pen"></i></button>'
                    + '<button type="button" class="cp-group-action danger" data-cp-group-action="delete" data-cp-group-id="' + esc(g.id) + '" title="删除分组"><i class="fas fa-trash"></i></button>'
                    + '</div>';
            }).join('')
            + '</div>';

        var selection = '';
        if (state.selected.size > 0) {
            selection = '<div class="cp-selection">已选 <strong>' + state.selected.size + '</strong> 条'
                + '<button type="button" class="cp-btn" id="cp-clear-select">取消选择</button>'
                + '<button type="button" class="cp-btn" id="cp-batch-move">移动至分组</button>'
                + '<button type="button" class="cp-btn danger" id="cp-batch-delete">批量删除</button>'
                + '</div>';
        }

        var sections = buildSections(items, groups);
        var cardsHtml = sections.map(function (section) {
            return renderSection(section, disabledSet);
        }).join('');

        if (!sections.length) {
            cardsHtml = '<div class="cp-empty">还没有字卡。<br>点击「批量添加」开始吧。</div>';
        }

        body.innerHTML = ''
            + '<div class="cp-toolbar">'
            +   '<div class="cp-search"><i class="fas fa-magnifying-glass"></i><input id="cp-search-input" type="text" placeholder="搜索字卡…" value="' + esc(state.search) + '" autocomplete="off"></div>'
            +   '<div class="cp-actions">'
            +     '<button type="button" class="cp-btn primary" id="cp-batch-add"><i class="fas fa-plus"></i> 批量添加</button>'
            +     '<button type="button" class="cp-btn" id="cp-new-group"><i class="fas fa-folder-plus"></i> 新建分组</button>'
            +     '<button type="button" class="cp-btn" id="cp-dedup"><i class="fas fa-broom"></i> 一键去重</button>'
            +   '</div>'
            + '</div>'
            + groupChips
            + selection
            + cardsHtml;

        if (state.focusSearch) {
            state.focusSearch = false;
            var input = body.querySelector('#cp-search-input');
            if (input) {
                input.focus();
                try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
            }
        }
    }

    function matchesSearch(text) {
        if (!state.search) return true;
        return String(text).toLowerCase().indexOf(state.search.toLowerCase()) !== -1;
    }

    function buildSections(items, groups) {
        var sections = [];
        var inGroup = new Set();
        groups.forEach(function (g) {
            (g.items || []).forEach(function (t) { inGroup.add(t); });
        });

        if (state.groupFilter === 'all') {
            groups.forEach(function (g) {
                var list = (g.items || []).filter(function (t) {
                    return items.indexOf(t) !== -1 && matchesSearch(t);
                });
                if (list.length === 0) return;
                sections.push({ id: String(g.id), name: g.name, group: g, items: list });
            });
        } else if (state.groupFilter !== 'ungrouped') {
            var selectedGroup = groupById(state.groupFilter);
            if (selectedGroup) {
                var selectedList = (selectedGroup.items || []).filter(function (t) {
                    return items.indexOf(t) !== -1 && matchesSearch(t);
                });
                sections.push({ id: String(selectedGroup.id), name: selectedGroup.name, group: selectedGroup, items: selectedList });
            }
        }

        if (state.groupFilter === 'all' || state.groupFilter === 'ungrouped') {
            var ungrouped = items.filter(function (t) {
                return !inGroup.has(t) && matchesSearch(t);
            });
            if (ungrouped.length > 0 || state.groupFilter === 'ungrouped') {
                sections.push({ id: 'ungrouped', name: '未分组', group: null, items: ungrouped });
            }
        }

        return sections;
    }

    function renderSection(section, disabledSet) {
        var group = section.group;
        var head = '<div class="cp-section-head">'
            + '<span style="width:7px;height:7px;border-radius:50%;background:' + esc((group && group.color) || '#868E96') + ';flex-shrink:0;"></span>'
            + '<span class="cp-section-name">' + esc(section.name) + '</span>'
            + '<span class="cp-section-count">' + section.items.length + ' 条</span>'
            + (group
                ? '<button type="button" class="cp-section-eye" data-cp-group-action="toggle" data-cp-group-id="' + esc(group.id) + '" title="' + (group.disabled ? '取消屏蔽分组' : '屏蔽分组') + '"><i class="fas ' + (group.disabled ? 'fa-eye-slash' : 'fa-eye') + '"></i></button>'
                : '')
            + '</div>';

        var rows = section.items.map(function (text, i) {
            var key = state.cardKeys.length;
            state.cardKeys.push({ text: text, groupId: group ? String(group.id) : null });
            var itemDisabled = disabledSet.has(text);
            var effectivelyDisabled = itemDisabled || !!(group && group.disabled);
            var selected = state.selected.has(text);
            return '<div class="cp-card-row' + (effectivelyDisabled ? ' is-disabled' : '') + (selected ? ' is-selected' : '') + '">'
                + '<button type="button" class="cp-check' + (selected ? ' checked' : '') + '" data-cp-select="' + key + '" aria-label="选择字卡">' + (selected ? '✓' : '') + '</button>'
                + '<div class="cp-card-main">'
                +   '<div class="cp-card-text">' + esc(text) + '</div>'
                +   '<div class="cp-card-meta">' + (effectivelyDisabled ? '已屏蔽' : '') + (group && group.disabled ? ' · 分组已屏蔽' : '') + '</div>'
                + '</div>'
                + '<div class="cp-card-actions">'
                +   '<button type="button" class="cp-icon-btn" data-cp-card-action="up" data-cp-key="' + key + '" title="上移" ' + (i === 0 ? 'disabled' : '') + '><i class="fas fa-chevron-up"></i></button>'
                +   '<button type="button" class="cp-icon-btn" data-cp-card-action="down" data-cp-key="' + key + '" title="下移" ' + (i === section.items.length - 1 ? 'disabled' : '') + '><i class="fas fa-chevron-down"></i></button>'
                +   '<button type="button" class="cp-icon-btn" data-cp-card-action="toggle" data-cp-key="' + key + '" title="' + (itemDisabled ? '取消屏蔽' : '屏蔽') + '"><i class="fas ' + (itemDisabled ? 'fa-eye-slash' : 'fa-eye') + '"></i></button>'
                +   '<button type="button" class="cp-icon-btn" data-cp-card-action="edit" data-cp-key="' + key + '" title="编辑"><i class="fas fa-pen"></i></button>'
                +   '<button type="button" class="cp-icon-btn danger" data-cp-card-action="delete" data-cp-key="' + key + '" title="删除"><i class="fas fa-trash"></i></button>'
                + '</div>'
                + '</div>';
        }).join('');

        return '<div class="cp-section' + (group && group.disabled ? ' disabled' : '') + '">'
            + head
            + (rows || '<div class="cp-empty" style="padding:12px;">此分组暂无匹配字卡</div>')
            + '</div>';
    }

    function renderPlaceholder() {
        var body = root.querySelector('#cp-body');
        if (!body) return;
        var c = CP_CATEGORIES[state.active];
        body.innerHTML = '<div class="cp-placeholder">'
            + '<div class="cp-placeholder-icon"><i class="fas ' + c.icon + '"></i></div>'
            + '<div class="cp-placeholder-title">' + esc(c.name) + '</div>'
            + '<div class="cp-placeholder-text">开发中，敬请期待。</div>'
            + '</div>';
    }

    function render() {
        if (!root || rendering) return;
        rendering = true;
        try {
            state.cardKeys = [];
            renderDeck();
            renderTabs();
            if (state.active === 0) renderUserBody();
            else if (state.active === 1) renderTextCategory('emoji');
            else if (state.active === 2) renderStickerCategory();
            else if (state.active === 3) renderTextCategory('video');
            else if (state.active === 4) renderTextCategory('learned');
            else if (state.active === 5) renderTextCategory('quote');
            else renderPlaceholder();
        } finally {
            rendering = false;
        }
    }

    function storageReady() {
        return typeof localforage !== 'undefined'
            && typeof getStorageKey === 'function'
            && typeof SESSION_ID !== 'undefined'
            && !!SESSION_ID;
    }

    function loadNewData() {
        if (state.newDataLoaded) return Promise.resolve();
        if (state.newDataLoading) return state.newDataLoading;
        state.newDataLoading = (async function () {
            if (!storageReady()) return;
            async function read(base, fallback) {
                try {
                    var value = await localforage.getItem(getStorageKey(base));
                    return value === null || value === undefined ? fallback : value;
                } catch (e) {
                    console.warn('[card-pack] 读取失败:', base, e);
                    return fallback;
                }
            }
            var stickers = await read('stickerLib', []);
            state.stickers = Array.isArray(stickers) ? stickers.filter(function (s) { return s && s.data; }) : [];

            var videos = await read('videoStatuses', []);
            state.videoStatuses = Array.isArray(videos) ? videos.map(String) : [];

            var learned = await read('learnedPhrases', []);
            state.learnedPhrases = Array.isArray(learned) ? learned.map(String) : [];

            var quotes = await read('quotedPhrases', []);
            state.quotedPhrases = Array.isArray(quotes) ? quotes.map(normalizeQuote).filter(function (q) { return q.text; }) : [];

            state.newDataLoaded = true;
        })();
        return state.newDataLoading;
    }

    function saveNewKey(base, value) {
        if (!storageReady()) return Promise.resolve(false);
        try {
            return localforage.setItem(getStorageKey(base), value).then(function () { return true; }).catch(function (e) {
                console.warn('[card-pack] 保存失败:', base, e);
                return false;
            });
        } catch (e) {
            console.warn('[card-pack] 保存失败:', base, e);
            return Promise.resolve(false);
        }
    }

    function saveNewData() {
        return Promise.all([
            saveNewKey('stickerLib', state.stickers),
            saveNewKey('videoStatuses', state.videoStatuses),
            saveNewKey('learnedPhrases', state.learnedPhrases),
            saveNewKey('quotedPhrases', state.quotedPhrases)
        ]);
    }

    function normalizeQuote(q) {
        if (typeof q === 'string') return { text: q, source: '', createdAt: Date.now() };
        if (!q || typeof q !== 'object') return { text: '', source: '', createdAt: Date.now() };
        return {
            text: String(q.text || ''),
            source: String(q.source || ''),
            createdAt: q.createdAt || Date.now()
        };
    }

    function textOfItem(item, type) {
        return type === 'quote' ? String((item && item.text) || '') : String(item || '');
    }

    function getTextConfig(type) {
        if (type === 1) type = 'emoji';
        else if (type === 3) type = 'video';
        else if (type === 4) type = 'learned';
        else if (type === 5) type = 'quote';
        if (type === 'emoji') {
            if (!Array.isArray(customEmojis)) customEmojis = [];
            return {
                type: 'emoji',
                title: 'emoji / 颜文字',
                placeholder: '输入 emoji 或颜文字',
                items: customEmojis,
                source: false,
                persist: function () { saveAll(); }
            };
        }
        if (type === 'video') {
            return {
                type: 'video',
                title: '视频状态',
                placeholder: '输入一条视频状态',
                items: state.videoStatuses,
                source: false,
                persist: function () { return saveNewKey('videoStatuses', state.videoStatuses); }
            };
        }
        if (type === 'learned') {
            return {
                type: 'learned',
                title: '学你说话',
                placeholder: '输入一条学说话短语',
                items: state.learnedPhrases,
                source: false,
                persist: function () { return saveNewKey('learnedPhrases', state.learnedPhrases); }
            };
        }
        return {
            type: 'quote',
            title: '摘句',
            placeholder: '输入摘句内容',
            items: state.quotedPhrases,
            source: true,
            persist: function () { return saveNewKey('quotedPhrases', state.quotedPhrases); }
        };
    }

    function itemMatchesSearch(item, type) {
        if (!state.search) return true;
        var q = state.search.toLowerCase();
        var text = textOfItem(item, type);
        var source = type === 'quote' ? String((item && item.source) || '') : '';
        return (text + ' ' + source).toLowerCase().indexOf(q) !== -1;
    }

    function renderTextCategory(type) {
        var cfg = getTextConfig(type);
        var body = root.querySelector('#cp-body');
        if (!body) return;
        var filtered = cfg.items.map(function (item, index) {
            return { item: item, index: index };
        }).filter(function (x) { return itemMatchesSearch(x.item, type); });

        var rows = filtered.map(function (x) {
            var text = textOfItem(x.item, type);
            var source = type === 'quote' ? String(x.item.source || '') : '';
            return '<div class="cp-text-row">'
                + '<div class="cp-text-main">'
                +   '<div class="cp-text-text">' + esc(text) + '</div>'
                +   (source ? '<div class="cp-text-source">— ' + esc(source) + '</div>' : '')
                + '</div>'
                + '<button type="button" class="cp-icon-btn danger" data-cp-text-delete="' + x.index + '" title="删除"><i class="fas fa-trash"></i></button>'
                + '</div>';
        }).join('');

        body.innerHTML = ''
            + '<div class="cp-toolbar">'
            +   '<div class="cp-search"><i class="fas fa-magnifying-glass"></i><input id="cp-category-search" type="text" placeholder="搜索' + esc(cfg.title) + '…" value="' + esc(state.search) + '" autocomplete="off"></div>'
            +   '<div class="cp-add-row">'
            +     '<input id="cp-category-add-input" type="text" placeholder="' + esc(cfg.placeholder) + '" autocomplete="off">'
            +     (cfg.source ? '<input id="cp-category-add-source" type="text" placeholder="来源（可选）" autocomplete="off">' : '')
            +     '<button type="button" class="cp-btn primary" data-cp-text-add><i class="fas fa-plus"></i> 添加</button>'
            +     '<button type="button" class="cp-btn" data-cp-text-batch><i class="fas fa-layer-group"></i> 批量</button>'
            +   '</div>'
            + '</div>'
            + '<div class="cp-text-list">'
            +   (rows || '<div class="cp-empty">还没有内容。<br>在上方输入后点击「添加」。</div>')
            + '</div>';

        if (state.focusSearch) {
            state.focusSearch = false;
            var search = body.querySelector('#cp-category-search');
            if (search) {
                search.focus();
                try { search.setSelectionRange(search.value.length, search.value.length); } catch (e) {}
            }
        }
    }

    function addTextItem(type) {
        var cfg = getTextConfig(type);
        var input = document.getElementById('cp-category-add-input');
        var sourceInput = document.getElementById('cp-category-add-source');
        var text = (input ? input.value : '').trim();
        var source = (sourceInput ? sourceInput.value : '').trim();
        if (!text) { notify('请输入内容', 'warning'); return; }

        if (cfg.type === 'quote') {
            if (cfg.items.some(function (q) { return q.text === text && (q.source || '') === source; })) {
                notify('已存在相同的摘句', 'warning');
                return;
            }
            cfg.items.push({ text: text, source: source, createdAt: Date.now() });
        } else {
            if (cfg.items.indexOf(text) !== -1) { notify('已存在相同内容', 'warning'); return; }
            cfg.items.push(text);
        }
        cfg.persist();
        render();
        notify('已添加', 'success');
    }

    function showTextBatchAdd(type) {
        var cfg = getTextConfig(type);
        showSheet(
            '<div class="cp-sheet-title">批量添加 · ' + esc(cfg.title) + '</div>'
            + '<div class="cp-sheet-desc">每行一条。重复内容会自动跳过。</div>'
            + '<textarea id="cp-text-batch-input" placeholder="第一行&#10;第二行&#10;…"></textarea>'
            + (cfg.source ? '<div class="cp-sheet-row"><label class="cp-sheet-label">统一来源（可选）</label><input id="cp-text-batch-source" type="text" placeholder="例如：某本书 / 某段对话"></div>' : '')
            + '<div class="cp-sheet-actions">'
            +   '<button type="button" class="cp-sheet-cancel" data-cp-cancel>取消</button>'
            +   '<button type="button" class="cp-sheet-confirm" data-cp-text-batch-add>添加</button>'
            + '</div>',
            function (ov) {
                ov.addEventListener('click', function (e) {
                    if (e.target.closest('[data-cp-cancel]')) { ov.remove(); return; }
                    if (!e.target.closest('[data-cp-text-batch-add]')) return;
                    var ta = ov.querySelector('#cp-text-batch-input');
                    var src = ov.querySelector('#cp-text-batch-source');
                    var source = src ? src.value.trim() : '';
                    var lines = (ta ? ta.value : '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
                    var added = 0;
                    lines.forEach(function (line) {
                        if (cfg.type === 'quote') {
                            if (cfg.items.some(function (q) { return q.text === line && (q.source || '') === source; })) return;
                            cfg.items.push({ text: line, source: source, createdAt: Date.now() });
                        } else {
                            if (cfg.items.indexOf(line) !== -1) return;
                            cfg.items.push(line);
                        }
                        added++;
                    });
                    if (!added) { notify('没有新增内容', 'info'); return; }
                    cfg.persist();
                    render();
                    ov.remove();
                    notify('已添加 ' + added + ' 条', 'success');
                });
            }
        );
    }

    function deleteTextItem(type, index) {
        var cfg = getTextConfig(type);
        if (!cfg.items[index]) return;
        var label = textOfItem(cfg.items[index], cfg.type);
        if (!confirm('确定删除「' + label.slice(0, 30) + (label.length > 30 ? '…' : '') + '」吗？')) return;
        cfg.items.splice(index, 1);
        cfg.persist();
        render();
        notify('已删除', 'success');
    }

    function renderStickerCategory() {
        var body = root.querySelector('#cp-body');
        if (!body) return;
        var filtered = state.stickers.map(function (s, index) {
            return { s: s, index: index };
        }).filter(function (x) {
            if (!state.search) return true;
            var q = state.search.toLowerCase();
            return ((x.s.name || '') + ' ' + (x.s.tags || '')).toLowerCase().indexOf(q) !== -1;
        });

        var grid = filtered.map(function (x) {
            var s = x.s;
            return '<div class="cp-sticker-card">'
                + '<button type="button" class="cp-sticker-preview" data-cp-sticker-preview="' + x.index + '" title="点击预览">'
                +   '<img src="' + esc(s.data) + '" alt="' + esc(s.name || '表情包') + '">'
                + '</button>'
                + '<div class="cp-sticker-name">' + esc(s.name || '未命名') + '</div>'
                + '<div class="cp-sticker-tags">' + esc(s.tags || '无标签') + '</div>'
                + '<div class="cp-sticker-actions">'
                +   '<button type="button" class="cp-icon-btn" data-cp-sticker-tag="' + x.index + '" title="编辑标签"><i class="fas fa-tag"></i></button>'
                +   '<button type="button" class="cp-icon-btn danger" data-cp-sticker-delete="' + x.index + '" title="删除"><i class="fas fa-trash"></i></button>'
                + '</div>'
                + '</div>';
        }).join('');

        body.innerHTML = ''
            + '<div class="cp-toolbar">'
            +   '<div class="cp-search"><i class="fas fa-magnifying-glass"></i><input id="cp-category-search" type="text" placeholder="搜索名称或标签…" value="' + esc(state.search) + '" autocomplete="off"></div>'
            +   '<div class="cp-actions">'
            +     '<button type="button" class="cp-btn primary" data-cp-sticker-upload><i class="fas fa-image"></i> 上传图片</button>'
            +     '<input type="file" id="cp-sticker-file" accept="image/jpeg,image/png,image/webp" multiple style="display:none">'
            +   '</div>'
            + '</div>'
            + '<div class="cp-sticker-grid">'
            +   (grid || '<div class="cp-empty" style="grid-column:1/-1;">还没有表情包。<br>点击「上传图片」从相册添加。</div>')
            + '</div>';

        if (state.focusSearch) {
            state.focusSearch = false;
            var search = body.querySelector('#cp-category-search');
            if (search) {
                search.focus();
                try { search.setSelectionRange(search.value.length, search.value.length); } catch (e) {}
            }
        }
    }

    function compressImageFile(file) {
        return new Promise(function (resolve, reject) {
            if (!file) { reject(new Error('没有文件')); return; }
            if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
                reject(new Error('仅支持 JPG / PNG / WebP 图片'));
                return;
            }
            if (file.size > 8 * 1024 * 1024) {
                reject(new Error('图片超过 8MB，请先压缩'));
                return;
            }
            var reader = new FileReader();
            reader.onerror = function () { reject(new Error('读取图片失败')); };
            reader.onload = function (e) {
                var img = new Image();
                img.onerror = function () { reject(new Error('图片解析失败')); };
                img.onload = function () {
                    function draw(maxSide, quality) {
                        var canvas = document.createElement('canvas');
                        var ctx = canvas.getContext('2d');
                        var w = img.width;
                        var h = img.height;
                        if (w > h && w > maxSide) {
                            h = Math.round(h * maxSide / w);
                            w = maxSide;
                        } else if (h >= w && h > maxSide) {
                            w = Math.round(w * maxSide / h);
                            h = maxSide;
                        }
                        canvas.width = w;
                        canvas.height = h;
                        ctx.drawImage(img, 0, 0, w, h);
                        var mime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
                        return canvas.toDataURL(mime, quality);
                    }
                    var data = draw(720, 0.82);
                    if (data.length > 2.2 * 1024 * 1024) data = draw(480, 0.65);
                    if (data.length > 3.5 * 1024 * 1024) {
                        reject(new Error('图片压缩后仍过大，请换一张更小的图片'));
                        return;
                    }
                    resolve(data);
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    async function handleStickerFiles(fileList) {
        var files = fileList ? Array.prototype.slice.call(fileList) : [];
        if (!files.length) return;
        await loadNewData();
        var added = 0;
        var failed = 0;
        for (var i = 0; i < files.length; i++) {
            try {
                var data = await compressImageFile(files[i]);
                var baseName = String(files[i].name || '表情包').replace(/\.[^.]+$/, '').slice(0, 40);
                state.stickers.unshift({
                    id: 'sticker_' + Date.now() + '_' + i,
                    name: baseName || '表情包',
                    tags: '',
                    data: data,
                    createdAt: Date.now()
                });
                added++;
            } catch (e) {
                console.warn('[card-pack] 图片处理失败:', e);
                failed++;
            }
        }
        if (added) {
            await saveNewKey('stickerLib', state.stickers);
            render();
        }
        if (added || failed) {
            notify('已添加 ' + added + ' 张' + (failed ? '，' + failed + ' 张失败' : ''), failed ? 'warning' : 'success');
        }
    }

    function previewSticker(index) {
        var s = state.stickers[index];
        if (!s || !s.data) return;
        if (typeof viewImage === 'function') {
            viewImage(s.data);
            return;
        }
        var overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,.9);display:flex;align-items:center;justify-content:center;padding:20px;';
        overlay.innerHTML = '<img src="' + esc(s.data) + '" style="max-width:100%;max-height:100%;object-fit:contain;">';
        overlay.addEventListener('click', function () { overlay.remove(); });
        document.body.appendChild(overlay);
    }

    async function editStickerTag(index) {
        var s = state.stickers[index];
        if (!s) return;
        var tag = prompt('编辑图片标签（用于搜索）', s.tags || '');
        if (tag === null) return;
        s.tags = tag.trim().slice(0, 40);
        await saveNewKey('stickerLib', state.stickers);
        render();
        notify('标签已更新', 'success');
    }

    async function deleteSticker(index) {
        var s = state.stickers[index];
        if (!s) return;
        if (!confirm('确定删除这张表情包吗？')) return;
        state.stickers.splice(index, 1);
        await saveNewKey('stickerLib', state.stickers);
        render();
        notify('已删除表情包', 'success');
    }

    function collectCardPackData() {
        return {
            userCards: {
                replies: ensureItems().slice(),
                groups: JSON.parse(JSON.stringify(getGroups())),
                disabledItems: Array.from(getDisabledSet())
            },
            emojis: (customEmojis || []).slice(),
            stickers: JSON.parse(JSON.stringify(state.stickers)),
            videoStatuses: state.videoStatuses.slice(),
            learnedPhrases: state.learnedPhrases.slice(),
            quotedPhrases: JSON.parse(JSON.stringify(state.quotedPhrases))
        };
    }

    async function exportCardPack() {
        await loadNewData();
        try {
            var payload = {
                type: 'cardpack-backup',
                schemaVersion: 1,
                exportedAt: new Date().toISOString(),
                sessionId: (typeof SESSION_ID !== 'undefined' ? SESSION_ID : null),
                appPrefix: (typeof APP_PREFIX !== 'undefined' ? APP_PREFIX : null),
                data: collectCardPackData()
            };
            var str = JSON.stringify(payload);
            var dateStr = new Date().toISOString().slice(0, 10);
            var fileName = 'cardpack-backup-' + dateStr + '.json';
            var blob = new Blob([str], { type: 'application/json;charset=utf-8' });
            if (typeof downloadFileFallback === 'function') {
                downloadFileFallback(blob, fileName);
            } else {
                var url = URL.createObjectURL(blob);
                var a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
            }
            notify('字卡库已导出', 'success');
        } catch (e) {
            console.error('[card-pack] 导出失败:', e);
            notify('导出失败，请重试', 'error');
        }
    }

    function importCardPackFile(file) {
        var reader = new FileReader();
        reader.onerror = function () { notify('文件读取失败', 'error'); };
        reader.onload = function (e) {
            try {
                var raw = e.target.result;
                if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
                var payload = JSON.parse(raw);
                if (!payload || (!payload.data && !payload.userCards)) throw new Error('不是字卡库备份文件');
                showImportModeSheet(payload, file.name || '');
            } catch (err) {
                console.error('[card-pack] 导入解析失败:', err);
                notify('文件格式错误或已损坏', 'error');
            }
        };
        reader.readAsText(file);
    }

    function showImportModeSheet(payload, fileName) {
        showSheet(
            '<div class="cp-sheet-title">导入字卡库</div>'
            + '<div class="cp-sheet-desc">' + esc(fileName) + '<br>请选择覆盖或合并。覆盖会替换六张卡片的全部数据。</div>'
            + '<div class="cp-sheet-actions">'
            +   '<button type="button" class="cp-sheet-cancel" data-cp-import-mode="cancel">取消</button>'
            +   '<button type="button" class="cp-sheet-confirm" data-cp-import-mode="merge">合并</button>'
            +   '<button type="button" class="cp-sheet-confirm" data-cp-import-mode="overwrite" style="background:#e05050;border-color:#e05050;">覆盖</button>'
            + '</div>',
            function (ov) {
                ov.addEventListener('click', function (e) {
                    var btn = e.target.closest('[data-cp-import-mode]');
                    if (!btn) return;
                    var mode = btn.getAttribute('data-cp-import-mode');
                    ov.remove();
                    if (mode === 'cancel') return;
                    applyCardPackImport(payload, mode);
                });
            }
        );
    }

    function normalizeGroups(list) {
        if (!Array.isArray(list)) return [];
        return list.filter(function (g) { return g && g.name; }).map(function (g, i) {
            return {
                id: g.id || (Date.now() + i),
                name: String(g.name),
                color: g.color || CP_GROUP_COLORS[i % CP_GROUP_COLORS.length],
                disabled: !!g.disabled,
                items: Array.isArray(g.items) ? g.items.map(String) : []
            };
        });
    }

    async function applyCardPackImport(payload, mode) {
        await loadNewData();
        var d = payload.data || payload || {};
        var incomingUser = d.userCards || {};
        var incomingReplies = Array.isArray(incomingUser.replies) ? incomingUser.replies.map(String) : (Array.isArray(d.replies) ? d.replies.map(String) : []);
        var incomingGroups = normalizeGroups(incomingUser.groups || d.groups);
        var incomingDisabled = Array.isArray(incomingUser.disabledItems) ? incomingUser.disabledItems.map(String) : (Array.isArray(d.disabledItems) ? d.disabledItems.map(String) : []);
        var incomingEmojis = Array.isArray(d.emojis) ? d.emojis.map(String) : [];
        var incomingStickers = Array.isArray(d.stickers) ? d.stickers.filter(function (s) { return s && s.data; }) : [];
        var incomingVideos = Array.isArray(d.videoStatuses) ? d.videoStatuses.map(String) : [];
        var incomingLearned = Array.isArray(d.learnedPhrases) ? d.learnedPhrases.map(String) : [];
        var incomingQuotes = Array.isArray(d.quotedPhrases) ? d.quotedPhrases.map(normalizeQuote).filter(function (q) { return q.text; }) : [];

        function union(a, b) {
            var out = a.slice();
            var seen = new Set(out);
            b.forEach(function (v) { if (!seen.has(v)) { seen.add(v); out.push(v); } });
            return out;
        }

        if (mode === 'overwrite') {
            customReplies = incomingReplies;
            window.customReplyGroups = incomingGroups;
            customEmojis = incomingEmojis;
            state.stickers = incomingStickers;
            state.videoStatuses = incomingVideos;
            state.learnedPhrases = incomingLearned;
            state.quotedPhrases = incomingQuotes;
            saveDisabledSet(new Set(incomingDisabled));
        } else {
            customReplies = union(ensureItems().slice(), incomingReplies);
            var groups = getGroups();
            incomingGroups.forEach(function (g) {
                var existing = groups.find(function (x) { return x.name === g.name; });
                if (!existing) {
                    groups.push(JSON.parse(JSON.stringify(g)));
                    return;
                }
                if (!Array.isArray(existing.items)) existing.items = [];
                g.items.forEach(function (t) { if (existing.items.indexOf(t) === -1) existing.items.push(t); });
                if (g.disabled) existing.disabled = true;
            });
            customEmojis = union(customEmojis || [], incomingEmojis);
            var stickerSeen = new Set(state.stickers.map(function (s) { return s.id || s.data; }));
            incomingStickers.forEach(function (s) {
                var key = s.id || s.data;
                if (!stickerSeen.has(key)) { stickerSeen.add(key); state.stickers.push(s); }
            });
            state.videoStatuses = union(state.videoStatuses, incomingVideos);
            state.learnedPhrases = union(state.learnedPhrases, incomingLearned);
            var quoteSeen = new Set(state.quotedPhrases.map(function (q) { return q.text + '|' + (q.source || ''); }));
            incomingQuotes.forEach(function (q) {
                var key = q.text + '|' + (q.source || '');
                if (!quoteSeen.has(key)) { quoteSeen.add(key); state.quotedPhrases.push(q); }
            });
            var ds = getDisabledSet();
            incomingDisabled.forEach(function (t) { ds.add(t); });
            saveDisabledSet(ds);
        }

        window._customReplies = customReplies;
        saveAll();
        await saveNewData();
        state.newDataLoaded = true;
        render();
        notify(mode === 'overwrite' ? '字卡库已覆盖导入' : '字卡库已合并导入', 'success');
    }

    window.addLearnedPhrase = async function (text) {
        await loadNewData();
        if (!storageReady()) return false;
        var t = String(text || '').trim();
        if (!t) return false;
        if (state.learnedPhrases.indexOf(t) === -1) {
            state.learnedPhrases.push(t);
            await saveNewKey('learnedPhrases', state.learnedPhrases);
            if (state.initialized) render();
        }
        return true;
    };

    window.addQuotedPhrase = async function (text, source) {
        await loadNewData();
        if (!storageReady()) return false;
        var t = String(text || '').trim();
        if (!t) return false;
        var s = String(source || '').trim();
        if (!state.quotedPhrases.some(function (q) { return q.text === t && (q.source || '') === s; })) {
            state.quotedPhrases.push({ text: t, source: s, createdAt: Date.now() });
            await saveNewKey('quotedPhrases', state.quotedPhrases);
            if (state.initialized) render();
        }
        return true;
    };

    function handleGroupAction(action, id) {
        var group = groupById(id);
        if (!group) return;
        if (action === 'toggle') {
            group.disabled = !group.disabled;
            saveAll();
            render();
            notify(group.disabled ? '已屏蔽分组「' + group.name + '」' : '已取消屏蔽分组「' + group.name + '」', group.disabled ? 'info' : 'success');
            return;
        }
        if (action === 'rename') {
            var newName = prompt('重命名分组', group.name);
            if (newName === null) return;
            newName = newName.trim();
            if (!newName) { notify('分组名不能为空', 'warning'); return; }
            if (getGroups().some(function (g) { return g !== group && g.name === newName; })) {
                notify('已存在同名分组', 'warning');
                return;
            }
            group.name = newName;
            saveAll();
            render();
            notify('分组已重命名', 'success');
            return;
        }
        if (action === 'delete') {
            if (!confirm('确定删除分组「' + group.name + '」吗？\n\n分组内的字卡会保留并变为未分组。')) return;
            window.customReplyGroups = getGroups().filter(function (g) { return g !== group; });
            if (String(state.groupFilter) === String(id)) state.groupFilter = 'all';
            saveAll();
            render();
            notify('分组已删除', 'success');
        }
    }

    function createGroup() {
        var name = prompt('新建分组名称');
        if (name === null) return;
        name = name.trim();
        if (!name) { notify('分组名不能为空', 'warning'); return; }
        if (getGroups().some(function (g) { return g.name === name; })) {
            notify('已存在同名分组', 'warning');
            return;
        }
        var groups = getGroups();
        groups.push({
            id: Date.now(),
            name: name,
            color: CP_GROUP_COLORS[groups.length % CP_GROUP_COLORS.length],
            disabled: false,
            items: []
        });
        saveAll();
        render();
        notify('分组已创建', 'success');
    }

    function handleCardAction(action, key) {
        var meta = state.cardKeys[key];
        if (!meta) return;
        var text = meta.text;
        var items = ensureItems();

        if (action === 'toggle') {
            var set = getDisabledSet();
            if (set.has(text)) { set.delete(text); notify('已取消屏蔽', 'success'); }
            else { set.add(text); notify('已屏蔽（不会出现在随机回复中）', 'info'); }
            saveDisabledSet(set);
            render();
            return;
        }

        if (action === 'edit') {
            var next = prompt('编辑字卡', text);
            if (next === null) return;
            next = next.trim();
            if (!next || next === text) return;
            if (items.some(function (t) { return t === next; })) {
                notify('已存在完全相同的字卡', 'warning');
                return;
            }
            var idx = items.indexOf(text);
            if (idx === -1) return;
            items[idx] = next;
            getGroups().forEach(function (g) {
                if (!Array.isArray(g.items)) return;
                g.items = g.items.map(function (t) { return t === text ? next : t; });
            });
            var set2 = getDisabledSet();
            if (set2.has(text)) { set2.delete(text); set2.add(next); saveDisabledSet(set2); }
            if (state.selected.has(text)) { state.selected.delete(text); state.selected.add(next); }
            saveAll();
            render();
            notify('字卡已更新', 'success');
            return;
        }

        if (action === 'delete') {
            if (!confirm('确定删除这条字卡吗？\n\n「' + text.slice(0, 24) + (text.length > 24 ? '…' : '') + '」')) return;
            var di = items.indexOf(text);
            if (di !== -1) items.splice(di, 1);
            removeFromAllGroups(text);
            var ds = getDisabledSet();
            ds.delete(text);
            saveDisabledSet(ds);
            state.selected.delete(text);
            saveAll();
            render();
            notify('字卡已删除', 'success');
            return;
        }

        if (action === 'up' || action === 'down') {
            moveCard(meta, action === 'up' ? -1 : 1);
        }
    }

    function moveCard(meta, dir) {
        var items = ensureItems();
        var text = meta.text;
        var group = meta.groupId != null ? groupById(meta.groupId) : null;
        var arr = group && Array.isArray(group.items) ? group.items : items;
        var idx = arr.indexOf(text);
        if (idx === -1) return;
        var targetIdx = idx + dir;
        if (targetIdx < 0 || targetIdx >= arr.length) return;
        var other = arr[targetIdx];
        arr[idx] = other;
        arr[targetIdx] = text;

        // 保持 customReplies 与分组顺序的弱同步，便于触发池与旧 UI 兼容。
        if (group) {
            var gi = items.indexOf(text);
            var oi = items.indexOf(other);
            if (gi !== -1 && oi !== -1) {
                items[gi] = other;
                items[oi] = text;
            }
        }
        saveAll();
        render();
    }

    function toggleSelect(key) {
        var meta = state.cardKeys[key];
        if (!meta) return;
        if (state.selected.has(meta.text)) state.selected.delete(meta.text);
        else state.selected.add(meta.text);
        render();
    }

    function batchDelete() {
        if (state.selected.size === 0) return;
        if (!confirm('确定删除选中的 ' + state.selected.size + ' 条字卡吗？此操作不可逆。')) return;
        var selected = new Set(state.selected);
        customReplies = ensureItems().filter(function (t) { return !selected.has(t); });
        getGroups().forEach(function (g) {
            if (Array.isArray(g.items)) g.items = g.items.filter(function (t) { return !selected.has(t); });
        });
        var ds = getDisabledSet();
        selected.forEach(function (t) { ds.delete(t); });
        saveDisabledSet(ds);
        state.selected.clear();
        saveAll();
        render();
        notify('已删除 ' + selected.size + ' 条字卡', 'success');
    }

    function batchMove() {
        if (state.selected.size === 0) return;
        showGroupPicker('移动至分组', function (groupId) {
            var selected = new Set(state.selected);
            getGroups().forEach(function (g) {
                if (Array.isArray(g.items)) g.items = g.items.filter(function (t) { return !selected.has(t); });
            });
            if (groupId !== null) {
                var target = groupById(groupId);
                if (target) {
                    if (!Array.isArray(target.items)) target.items = [];
                    selected.forEach(function (t) {
                        if (target.items.indexOf(t) === -1) target.items.push(t);
                    });
                }
            }
            state.selected.clear();
            saveAll();
            render();
            notify('已移动 ' + selected.size + ' 条字卡', 'success');
        });
    }

    function dedupe() {
        var items = ensureItems();
        var seen = new Set();
        var kept = [];
        items.forEach(function (t) {
            if (!seen.has(t)) { seen.add(t); kept.push(t); }
        });
        var removed = items.length - kept.length;
        if (removed <= 0) { notify('没有重复字卡', 'info'); return; }
        customReplies = kept;
        getGroups().forEach(function (g) {
            if (!Array.isArray(g.items)) return;
            var localSeen = new Set();
            g.items = g.items.filter(function (t) {
                if (!seen.has(t) || localSeen.has(t)) return false;
                localSeen.add(t);
                return true;
            });
        });
        var ds = getDisabledSet();
        Array.from(ds).forEach(function (t) { if (!seen.has(t)) ds.delete(t); });
        saveDisabledSet(ds);
        state.selected.forEach(function (t) { if (!seen.has(t)) state.selected.delete(t); });
        saveAll();
        render();
        notify('已清理 ' + removed + ' 条重复字卡', 'success');
    }

    function showSheet(innerHtml, onMount) {
        var overlay = document.createElement('div');
        overlay.className = 'cp-sheet-overlay';
        overlay.innerHTML = '<div class="cp-sheet"><div class="cp-sheet-handle"></div>' + innerHtml + '</div>';
        document.body.appendChild(overlay);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
        if (onMount) onMount(overlay);
        return overlay;
    }

    function showGroupPicker(title, onPick) {
        var groups = getGroups();
        var options = '<div style="display:flex;flex-direction:column;gap:7px;">'
            + '<button type="button" class="cp-btn" data-cp-pick="" style="justify-content:flex-start;padding:11px 12px;">不分组 / 移出所有分组</button>'
            + groups.map(function (g) {
                return '<button type="button" class="cp-btn" data-cp-pick="' + esc(g.id) + '" style="justify-content:flex-start;padding:11px 12px;">'
                    + '<span style="width:8px;height:8px;border-radius:50%;background:' + esc(g.color || '#aaa') + ';"></span>'
                    + esc(g.name) + ' <span style="margin-left:auto;color:var(--text-secondary);">' + groupItemsCount(g) + '</span>'
                    + '</button>';
            }).join('')
            + '</div>';

        var overlay = showSheet(
            '<div class="cp-sheet-title">' + esc(title) + '</div>'
            + '<div class="cp-sheet-desc">选择目标分组。字卡文本不会被复制。</div>'
            + options
            + '<div class="cp-sheet-actions"><button type="button" class="cp-sheet-cancel" data-cp-cancel>取消</button></div>',
            function (ov) {
                ov.addEventListener('click', function (e) {
                    var pick = e.target.closest('[data-cp-pick]');
                    if (pick) {
                        var raw = pick.getAttribute('data-cp-pick');
                        ov.remove();
                        onPick(raw === '' ? null : raw);
                        return;
                    }
                    if (e.target.closest('[data-cp-cancel]')) ov.remove();
                });
            }
        );
        return overlay;
    }

    function showBatchAdd() {
        var groups = getGroups();
        var options = '<option value="">不分组</option>'
            + groups.map(function (g) {
                return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>';
            }).join('');

        showSheet(
            '<div class="cp-sheet-title">批量添加字卡</div>'
            + '<div class="cp-sheet-desc">每行一条。已存在完全相同的字卡会自动跳过。</div>'
            + '<textarea id="cp-batch-add-text" placeholder="第一句想说的话&#10;第二句想说的话&#10;…"></textarea>'
            + '<div class="cp-sheet-row"><label class="cp-sheet-label">归入分组</label><select id="cp-batch-add-group">' + options + '</select></div>'
            + '<div class="cp-sheet-actions">'
            +   '<button type="button" class="cp-sheet-cancel" data-cp-cancel>取消</button>'
            +   '<button type="button" class="cp-sheet-confirm" data-cp-add>添加</button>'
            + '</div>',
            function (ov) {
                ov.addEventListener('click', function (e) {
                    if (e.target.closest('[data-cp-cancel]')) { ov.remove(); return; }
                    if (!e.target.closest('[data-cp-add]')) return;
                    var ta = ov.querySelector('#cp-batch-add-text');
                    var sel = ov.querySelector('#cp-batch-add-group');
                    var lines = (ta ? ta.value : '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
                    if (!lines.length) { notify('请输入至少一条字卡', 'warning'); return; }
                    var items = ensureItems();
                    var added = 0;
                    var groupId = sel && sel.value ? sel.value : null;
                    var target = groupId ? groupById(groupId) : null;
                    if (target && !Array.isArray(target.items)) target.items = [];
                    var existing = new Set(items);
                    lines.forEach(function (line) {
                        if (existing.has(line)) return;
                        existing.add(line);
                        items.push(line);
                        if (target) target.items.push(line);
                        added++;
                    });
                    if (!added) { notify('没有新增内容（可能全部重复）', 'info'); return; }
                    saveAll();
                    render();
                    ov.remove();
                    notify('已添加 ' + added + ' 条字卡', 'success');
                });
            }
        );
    }

    function open() {
        if (!modal || !root || opening) return;
        if (getComputedStyle(modal).display === 'none') return;
        opening = true;
        try {
            var sidebar = modal.querySelector('.modal-sidebar');
            var mainView = modal.querySelector('.modal-main-view');
            if (sidebar) sidebar.style.display = 'none';
            if (mainView) mainView.style.display = 'none';
            root.style.display = 'flex';
            if (!state.initialized) {
                state.initialized = true;
                buildShell();
                bindRoot();
            }
            // 兼容从“表情/贴纸管理”入口打开时，对应到占位分类。
            if (typeof currentSubTab !== 'undefined') {
                if (currentSubTab === 'emojis') state.active = 1;
                else if (currentSubTab === 'stickers') state.active = 2;
                else if (currentMajorTab === 'reply') state.active = 0;
            }
            render();
            if (!state.newDataLoaded) {
                loadNewData().then(function () {
                    if (state.initialized) render();
                });
            }
        } finally {
            opening = false;
        }
    }

    function init() {
        modal = document.getElementById('custom-replies-modal');
        root = document.getElementById('card-pack-app');
        if (!modal || !root) return;

        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(function () {
                if (getComputedStyle(modal).display !== 'none') open();
            }).observe(modal, { attributes: true, attributeFilter: ['style', 'class'] });
        }
        if (getComputedStyle(modal).display !== 'none') open();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.CardPack = {
        open: open,
        render: render
    };
})();
