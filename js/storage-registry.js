/**
 * storage-registry.js
 * 阶段 3A：统一存储模块注册表（只注册，不迁移、不改 key）。
 *
 * 说明：
 * - 这里不直接读写业务数据，只描述模块、key、版本和导出状态。
 * - 删除项保留 retainedButHidden: true，export:false，旧数据不删除。
 * - getManifest() 返回可直接写入备份 payload 的纯 JSON 结构。
 */
(function (global) {
    'use strict';

    var APP_PREFIX = (typeof global.APP_PREFIX === 'string')
        ? global.APP_PREFIX
        : 'CHAT_APP_V3_';

    function storage(type, scope, keys, prefixes, options) {
        options = options || {};
        return {
            type: type,
            scope: scope,
            keys: keys || [],
            prefixes: prefixes || [],
            // 某些 key 用于导出/用量，但不允许按模块清空（例如会话列表）。
            clearable: options.clearable !== false
        };
    }

    var MODULES = [
        {
            id: 'chat',
            name: '聊天 / 会话 / 设置 / 人设',
            sessionScoped: true,
            version: 2,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                // 会话列表用于导出/用量，但清空聊天模块时不能删除，
                // 否则会影响其他会话的入口。
                storage('IndexedDB', 'global', ['sessionList', 'lastSessionId'], [], { clearable: false }),
                storage('IndexedDB', 'session', [
                    'chatMessages',
                    'chatSettings',
                    'partnerPersonas',
                    'showPartnerNameInChat'
                ])
            ]
        },
        {
            id: 'replies',
            name: '自定义回复 / 字卡 / 表情 / 拍一拍 / 状态 / 格言 / 介绍',
            sessionScoped: true,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'session', [
                    'customReplies',
                    'customPokes',
                    'customStatuses',
                    'customMottos',
                    'customIntros',
                    'customEmojis',
                    'customReplyGroups',
                    'customPokeGroups',
                    'customStatusGroups',
                    'stickerLibrary',
                    'myStickerLibrary',
                    'stickerLib',
                    'videoStatuses',
                    'learnedPhrases',
                    'quotedPhrases'
                ]),
                storage('localStorage', 'raw', [
                    'disabledReplyItems',
                    'disabledStickerItems',
                    'pokeSym_my',
                    'pokeSym_partner',
                    'pokeSym_my_custom',
                    'pokeSym_partner_custom'
                ])
            ]
        },
        {
            id: 'appearance',
            name: '主题 / 外观 / 背景 / 头像',
            sessionScoped: true,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'global', ['customThemes', 'themeSchemes', 'playerCover']),
                storage('IndexedDB', 'session', [
                    'backgroundGallery',
                    'chatBackground',
                    'partnerAvatar',
                    'myAvatar',
                    'partnerPersonas'
                ])
            ]
        },
        {
            id: 'mood',
            name: '心情手帐',
            sessionScoped: true,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'session', ['moodCalendar', 'customMoodOptions', 'moodTrash'])
            ]
        },
        {
            id: 'envelope',
            name: '信封投递',
            sessionScoped: true,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'session', ['envelopeData', 'pending_envelope'])
            ]
        },
        {
            id: 'music',
            name: '音乐播放器',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'global', ['customSongs', 'playerCover']),
                // 旧版曾把歌单写到 localStorage：
                // CHAT_APP_V3_customSongs / CHAT_APP_V3_playerCover
                storage('localStorage', 'app', ['customSongs', 'playerCover'])
            ]
        },
        {
            id: 'home-anniversary',
            name: '桌面纪念日',
            sessionScoped: true,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'session', ['homeAnniversary'])
            ]
        },
        {
            id: 'daily-notice',
            name: '每日公告 / 天气',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('localStorage', 'raw', [
                    'dg_custom_data',
                    'dg_status_pool',
                    'dg_header_bg',
                    'dg_overlay_bg',
                    'dg_overlay_bg_tint',
                    '_dgUserSalt'
                ], ['customWeather_'])
            ]
        },
        {
            id: 'call',
            name: '模拟通话',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('localStorage', 'raw', [
                    'callFeatureEnabled',
                    'callWindowPos',
                    'callWindowSize',
                    'callPillPos'
                ]),
                storage('IndexedDB', 'raw', ['callBgImageData'])
            ]
        },
        {
            id: 'preferences',
            name: '引导 / 偏好 / 通知',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: true,
            retainedButHidden: false,
            storage: [
                storage('IndexedDB', 'global', ['tour_seen']),
                storage('localStorage', 'raw', [
                    'notifEnabled',
                    'immersive_mode',
                    'headerAlwaysClear',
                    'keepaliveAudioEnabled',
                    'dailyGreetingShown',
                    'exportReminderLastShown'
                ], ['tiSettings_', 'splashPledgeSigned_'])
            ]
        },

        /* ---------- 删除项：只保留旧数据，不导出 ---------- */
        {
            id: 'anniversary',
            name: '重要日（已移除，仅保留旧数据）',
            sessionScoped: true,
            version: 1,
            migrate: null,
            export: false,
            retainedButHidden: true,
            storage: [
                storage('IndexedDB', 'session', ['anniversaries'], ['annHeaderBg_'])
            ]
        },
        {
            id: 'fortune',
            name: '运势占卜（已移除，仅保留旧数据）',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: false,
            retainedButHidden: true,
            storage: [
                storage('IndexedDB', 'global', ['weekly_fortune', 'daily_fortune_3']),
                storage('localStorage', 'raw', ['diviHistory_v1'], ['dailyFortuneNotes_'])
            ]
        },
        {
            id: 'decision',
            name: '抉择（已移除，无持久化数据）',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: false,
            retainedButHidden: true,
            storage: []
        },
        {
            id: 'gallery',
            name: '外链画廊（已移除，无持久化数据）',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: false,
            retainedButHidden: true,
            storage: []
        },
        {
            id: 'group-chat',
            name: '群聊（已移除，仅保留旧数据）',
            sessionScoped: false,
            version: 1,
            migrate: null,
            export: false,
            retainedButHidden: true,
            storage: [
                storage('localStorage', 'raw', ['groupChatSettings']),
                storage('IndexedDB', 'raw', [], ['gca_'])
            ]
        }
    ];

    /*
     * 删除项导出硬排除规则。
     * match:
     * - contains：key 中包含该字符串（兼容 session 前缀）
     * - prefix：key 以该字符串开头
     */
    var EXCLUDED_PATTERNS = [
        { key: 'anniversaries', match: 'contains' },
        { key: 'annHeaderBg_', match: 'contains' },
        { key: 'weekly_fortune', match: 'contains' },
        { key: 'daily_fortune_3', match: 'contains' },
        { key: 'dailyFortuneNotes_', match: 'contains' },
        { key: 'diviHistory_v1', match: 'contains' },
        { key: 'groupChatSettings', match: 'contains' },
        { key: 'gca_', match: 'prefix' }
    ];

    function getActiveModules() {
        return MODULES.filter(function (m) { return m.export === true; });
    }

    function getExcludedKeys() {
        return EXCLUDED_PATTERNS.map(function (p) {
            return { key: p.key, match: p.match };
        });
    }

    function isExcludedKey(key) {
        if (!key || typeof key !== 'string') return false;
        for (var i = 0; i < EXCLUDED_PATTERNS.length; i++) {
            var p = EXCLUDED_PATTERNS[i];
            if (p.match === 'prefix') {
                if (key.indexOf(p.key) === 0) return true;
            } else if (key.indexOf(p.key) !== -1) {
                return true;
            }
        }
        return false;
    }

    function getManifest() {
        return MODULES.map(function (m) {
            return {
                id: m.id,
                name: m.name,
                version: m.version,
                sessionScoped: !!m.sessionScoped,
                exported: m.export === true,
                retainedButHidden: m.retainedButHidden === true,
                migrations: m.migrate ? [String(m.migrate.name || 'custom')] : [],
                storage: m.storage.map(function (s) {
                    return {
                        type: s.type,
                        scope: s.scope,
                        keys: s.keys.slice(),
                        prefixes: s.prefixes.slice(),
                        clearable: s.clearable !== false
                    };
                })
            };
        });
    }

    function getModuleVersions() {
        var out = {};
        MODULES.forEach(function (m) { out[m.id] = m.version; });
        return out;
    }

    function keyMatchesStorage(key, s) {
        if (!key) return false;
        var i;

        if (s.type === 'localStorage') {
            if (s.scope === 'app') {
                for (i = 0; i < s.keys.length; i++) {
                    if (key === APP_PREFIX + s.keys[i]) return true;
                }
                for (i = 0; i < s.prefixes.length; i++) {
                    if (key.indexOf(APP_PREFIX + s.prefixes[i]) === 0) return true;
                }
                return false;
            }
            for (i = 0; i < s.keys.length; i++) {
                if (key === s.keys[i]) return true;
            }
            for (i = 0; i < s.prefixes.length; i++) {
                if (key.indexOf(s.prefixes[i]) === 0) return true;
            }
            return false;
        }

        // IndexedDB / localforage
        if (s.scope === 'global') {
            for (i = 0; i < s.keys.length; i++) {
                if (key === APP_PREFIX + s.keys[i]) return true;
            }
            for (i = 0; i < s.prefixes.length; i++) {
                if (key.indexOf(APP_PREFIX + s.prefixes[i]) === 0) return true;
            }
            return false;
        }

        if (s.scope === 'session') {
            for (i = 0; i < s.keys.length; i++) {
                if (key.indexOf(APP_PREFIX) === 0 && key.slice(-(s.keys[i].length + 1)) === '_' + s.keys[i]) return true;
            }
            for (i = 0; i < s.prefixes.length; i++) {
                if (key.indexOf(APP_PREFIX) === 0 && key.indexOf('_' + s.prefixes[i]) !== -1) return true;
            }
            return false;
        }

        // raw：callBgImageData、gca_* 等不带 APP_PREFIX 的 localforage key
        for (i = 0; i < s.keys.length; i++) {
            if (key === s.keys[i]) return true;
        }
        for (i = 0; i < s.prefixes.length; i++) {
            if (key.indexOf(s.prefixes[i]) === 0) return true;
        }
        return false;
    }

    function moduleMatchesKey(module, key) {
        if (!module || !key) return false;
        for (var i = 0; i < module.storage.length; i++) {
            if (keyMatchesStorage(key, module.storage[i])) return true;
        }
        return false;
    }

    function estimateBytes(key, value) {
        var str = typeof value === 'string' ? value : JSON.stringify(value);
        if (str === null || str === undefined) str = '';
        // UTF-16 粗略估算，和现有数据管理 UI 的口径一致。
        return (String(key).length + String(str).length) * 2;
    }

    var IMPORT_LABELS = {
        chat: '聊天记录 / 会话 / 设置',
        replies: '自定义回复 / 字卡 / 表情',
        appearance: '外观 / 主题 / 背景',
        mood: '心情手帐',
        envelope: '信封投递',
        music: '音乐播放器',
        'home-anniversary': '桌面纪念日',
        'daily-notice': '每日公告 / 天气',
        call: '模拟通话',
        preferences: '偏好 / 通知 / 引导'
    };

    function uniqueStrings(arr) {
        var seen = {};
        var out = [];
        (arr || []).forEach(function (v) {
            if (!v || seen[v]) return;
            seen[v] = true;
            out.push(v);
        });
        return out;
    }

    /**
     * 供 importAllData() 使用的新版导入分类。
     * 返回结构与旧硬编码分类兼容：
     * { id, label, indexedDBNeedles, localStorageNeedles, localStoragePrefixes }
     */
    function getImportCategories() {
        return getActiveModules().map(function (m) {
            var idbNeedles = [];
            var lsNeedles = [];
            var lsPrefixes = [];

            m.storage.forEach(function (s) {
                if (s.type === 'IndexedDB') {
                    idbNeedles = idbNeedles.concat(s.keys || []);
                    idbNeedles = idbNeedles.concat(s.prefixes || []);
                    return;
                }

                if (s.scope === 'app') {
                    lsNeedles = lsNeedles.concat((s.keys || []).map(function (k) { return APP_PREFIX + k; }));
                    lsPrefixes = lsPrefixes.concat((s.prefixes || []).map(function (p) { return APP_PREFIX + p; }));
                } else {
                    lsNeedles = lsNeedles.concat(s.keys || []);
                    lsPrefixes = lsPrefixes.concat(s.prefixes || []);
                }
            });

            return {
                id: m.id,
                moduleId: m.id,
                label: IMPORT_LABELS[m.id] || m.name,
                indexedDBNeedles: uniqueStrings(idbNeedles),
                localStorageNeedles: uniqueStrings(lsNeedles),
                localStoragePrefixes: uniqueStrings(lsPrefixes)
            };
        });
    }

    /**
     * 迁移入口框架。当前所有模块版本为 1，暂无实际迁移。
     * 后续可给模块增加 migrate 函数，由这里统一执行。
     */
    async function migrateAll(backupData) {
        var report = {
            sourceSchemaVersion: backupData && backupData.schemaVersion ? backupData.schemaVersion : 1,
            applied: []
        };
        for (var i = 0; i < MODULES.length; i++) {
            var m = MODULES[i];
            if (typeof m.migrate !== 'function') continue;
            try {
                await m.migrate(backupData);
                report.applied.push(m.id);
            } catch (e) {
                report.applied.push(m.id + ':failed');
                console.warn('[storage-registry] 模块迁移失败:', m.id, e);
            }
        }
        return report;
    }

    /**
     * 只清空指定模块登记的 key/key 前缀。
     * - retainedButHidden 的删除项禁止清空。
     * - session 级 key 只清当前 SESSION_ID。
     * - clearable:false 的 key（如 sessionList）跳过。
     */
    async function clearModule(moduleId) {
        var module = null;
        for (var mi = 0; mi < MODULES.length; mi++) {
            if (MODULES[mi].id === moduleId) { module = MODULES[mi]; break; }
        }
        if (!module) return { ok: false, reason: 'not-found', removed: [] };
        if (module.retainedButHidden || module.export === false) {
            return { ok: false, reason: 'retained', removed: [] };
        }

        var sid = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : null;
        var idbExact = [];
        var idbPrefixes = [];
        var lsExact = [];
        var lsPrefixes = [];

        module.storage.forEach(function (s) {
            if (s.clearable === false) return;

            if (s.type === 'IndexedDB') {
                if (s.scope === 'session') {
                    if (!sid) return;
                    (s.keys || []).forEach(function (k) { idbExact.push(APP_PREFIX + sid + '_' + k); });
                    (s.prefixes || []).forEach(function (p) { idbPrefixes.push(APP_PREFIX + sid + '_' + p); });
                } else if (s.scope === 'global') {
                    (s.keys || []).forEach(function (k) { idbExact.push(APP_PREFIX + k); });
                    (s.prefixes || []).forEach(function (p) { idbPrefixes.push(APP_PREFIX + p); });
                } else {
                    (s.keys || []).forEach(function (k) { idbExact.push(k); });
                    (s.prefixes || []).forEach(function (p) { idbPrefixes.push(p); });
                }
            } else {
                if (s.scope === 'app') {
                    (s.keys || []).forEach(function (k) { lsExact.push(APP_PREFIX + k); });
                    (s.prefixes || []).forEach(function (p) { lsPrefixes.push(APP_PREFIX + p); });
                } else {
                    (s.keys || []).forEach(function (k) { lsExact.push(k); });
                    (s.prefixes || []).forEach(function (p) { lsPrefixes.push(p); });
                }
            }
        });

        function matchesExact(key, list) {
            return list.some(function (x) { return key === x; });
        }
        function matchesPrefix(key, list) {
            return list.some(function (x) { return key.indexOf(x) === 0; });
        }

        var removed = [];

        if (global.localforage && (idbExact.length || idbPrefixes.length)) {
            try {
                var idbKeys = await global.localforage.keys();
                for (var i = 0; i < idbKeys.length; i++) {
                    var ik = idbKeys[i];
                    if (matchesExact(ik, idbExact) || matchesPrefix(ik, idbPrefixes)) {
                        try {
                            await global.localforage.removeItem(ik);
                            removed.push('IndexedDB:' + ik);
                        } catch (eRemove) {
                            console.warn('[storage-registry] 删除 IndexedDB key 失败:', ik, eRemove);
                        }
                    }
                }
            } catch (eIdb) {
                console.warn('[storage-registry] 清空模块 IndexedDB 失败:', eIdb);
            }
        }

        if (lsExact.length || lsPrefixes.length) {
            try {
                var lsKeys = [];
                for (var j = 0; j < localStorage.length; j++) {
                    var lk = localStorage.key(j);
                    if (lk) lsKeys.push(lk);
                }
                lsKeys.forEach(function (key) {
                    if (matchesExact(key, lsExact) || matchesPrefix(key, lsPrefixes)) {
                        try {
                            localStorage.removeItem(key);
                            removed.push('localStorage:' + key);
                        } catch (eRemoveLs) {
                            console.warn('[storage-registry] 删除 localStorage key 失败:', key, eRemoveLs);
                        }
                    }
                });
            } catch (eLs) {
                console.warn('[storage-registry] 清空模块 localStorage 失败:', eLs);
            }
        }

        return {
            ok: true,
            moduleId: module.id,
            moduleName: module.name,
            removed: removed,
            removedCount: removed.length
        };
    }

    async function getModuleUsage() {
        var entries = [];

        try {
            if (global.localforage) {
                var idbKeys = await global.localforage.keys();
                for (var i = 0; i < idbKeys.length; i++) {
                    var k = idbKeys[i];
                    try {
                        var v = await global.localforage.getItem(k);
                        entries.push({ key: k, bytes: estimateBytes(k, v) });
                    } catch (e) {
                        entries.push({ key: k, bytes: String(k).length * 2 });
                    }
                }
            }
        } catch (eIdb) {
            console.warn('[storage-registry] 读取 IndexedDB 用量失败:', eIdb);
        }

        try {
            for (var j = 0; j < localStorage.length; j++) {
                var lk = localStorage.key(j);
                if (!lk) continue;
                var lv = localStorage.getItem(lk);
                entries.push({ key: lk, bytes: estimateBytes(lk, lv) });
            }
        } catch (eLs) {
            console.warn('[storage-registry] 读取 localStorage 用量失败:', eLs);
        }

        return MODULES.map(function (m) {
            var bytes = 0;
            var keyCount = 0;
            entries.forEach(function (entry) {
                if (moduleMatchesKey(m, entry.key)) {
                    bytes += entry.bytes;
                    keyCount++;
                }
            });
            return {
                id: m.id,
                name: m.name,
                bytes: bytes,
                keyCount: keyCount,
                exported: m.export === true,
                retainedButHidden: m.retainedButHidden === true
            };
        });
    }

    global.StorageRegistry = {
        getActiveModules: getActiveModules,
        getExcludedKeys: getExcludedKeys,
        getImportCategories: getImportCategories,
        getModuleUsage: getModuleUsage,
        getManifest: getManifest,
        getModuleVersions: getModuleVersions,
        isExcludedKey: isExcludedKey,
        migrateAll: migrateAll,
        clearModule: clearModule,
        modules: MODULES
    };
})(typeof window !== 'undefined' ? window : this);
