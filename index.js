

console.log("[ThemeBinding-Debug] 插件脚本开始执行");

// 插件基本信息
const MODULE_NAME = "character_theme_binding_debug";
const MAX_CONTEXT_RETRIES = 10; // 最大重试次数
const CONTEXT_RETRY_DELAY = 500; // 重试延迟 (毫秒)
const MAX_EVENT_SYSTEM_RETRIES = 20; // 最大事件系统重试次数
const EVENT_SYSTEM_RETRY_DELAY = 200; // 事件系统重试延迟 (毫秒)
const MAX_CHARACTER_ID_RETRIES = 10; // 获取角色卡ID的最大重试次数
const CHARACTER_ID_RETRY_DELAY = 100; // 获取角色卡ID的重试延迟 (毫秒)

// 通知防抖机制
let lastNotificationTime = 0;
let lastNotificationMessage = '';
const NOTIFICATION_DEBOUNCE_TIME = 2000; // 2秒内不重复显示相同通知

// 全局主题切换防冲突机制
let isThemeSwitching = false;
let initializationComplete = false; // 添加初始化完成标志
let lastAppliedCharacterId = null; // 全局追踪最后应用主题的角色ID

// 更新绑定按钮的状态和文本
function updateBindingButton(hasBinding) {
    const saveBtn = document.getElementById("save-bindings-btn");
    const statusSpan = document.getElementById("binding-status");
    
    if (saveBtn) {
        if (hasBinding) {
            saveBtn.textContent = "解除绑定";
            saveBtn.classList.add("unbind-mode");
            saveBtn.title = "点击解除当前角色的主题绑定";
        } else {
            saveBtn.textContent = "保存绑定";
            saveBtn.classList.remove("unbind-mode");
            saveBtn.title = "点击保存当前角色与所选主题的绑定";
        }
    }
    
    if (statusSpan) {
        if (hasBinding) {
            statusSpan.textContent = "✓ 已绑定";
            statusSpan.className = "binding-status bound";
            statusSpan.title = "该角色已绑定主题";
        } else {
            statusSpan.textContent = "○ 未绑定";
            statusSpan.className = "binding-status unbound";
            statusSpan.title = "该角色未绑定主题";
        }
    }
}

function showNotification(message, type = 'success') {
    const now = Date.now();
    const showNotifications = document.getElementById("show-notifications-checkbox")?.checked;
    
    if (!showNotifications) return;
    
    // 防抖：如果是相同消息且在防抖时间内，则忽略
    if (message === lastNotificationMessage && (now - lastNotificationTime) < NOTIFICATION_DEBOUNCE_TIME) {
        console.log(`[ThemeBinding-Debug] 通知被防抖过滤: ${message}`);
        return;
    }
    
    lastNotificationTime = now;
    lastNotificationMessage = message;
    
    if (type === 'success') {
        toastr.success(message);
    } else if (type === 'error') {
        toastr.error(message);
    }
    
    console.log(`[ThemeBinding-Debug] 显示通知: ${message}`);
}

// 简单的初始化函数
async function simpleInit() {
    console.log("[ThemeBinding-Debug] 开始简单初始化");

    try {
        if (!window.SillyTavern) {
            console.error("[ThemeBinding-Debug] SillyTavern未找到");
            return false;
        }

        let context = null;
        let retries = 0;
        while (!context && retries < MAX_CONTEXT_RETRIES) {
            console.log(
                `[ThemeBinding-Debug] 尝试获取上下文 (第 ${
                    retries + 1
                } 次尝试)...`
            );
            context = SillyTavern.getContext();
            if (!context) {
                retries++;
                await new Promise((resolve) =>
                    setTimeout(resolve, CONTEXT_RETRY_DELAY)
                );
            }
        }

        if (!context) {
            console.error("[ThemeBinding-Debug] 无法在多次尝试后获取上下文。");
            return false;
        }

        console.log("[ThemeBinding-Debug] SillyTavern上下文获取成功");
        console.log(
            "[ThemeBinding-Debug] SillyTavern Context Object (最终获取):",
            context
        ); // 打印最终获取的 context 对象

        // 现在使用获取到的 context 加载绑定
        loadBindings(context);

        // 创建简单的设置面板
        createSimplePanel(context); // 传递 context

        // NEW: 等待 eventSource 和 CHAT_CHANGED 事件类型就绪
        console.log("[ThemeBinding-Debug] 等待事件系统就绪...");
        const eventSystemReady = await waitForEventSystem(context);
        if (!eventSystemReady) {
            console.error(
                "[ThemeBinding-Debug] 错误: 事件系统未能在指定时间内就绪，自动切换功能将受影响。"
            );
        }

        // 注册事件监听器，确保在APP_READY和角色卡加载完成后填充下拉框
        console.log("[ThemeBinding-Debug] 检查 APP_READY 事件监听器条件...");
        console.log(
            "[ThemeBinding-Debug] context.eventSource 存在:",
            !!context.eventSource
        );
        console.log(
            "[ThemeBinding-Debug] context.eventTypes.APP_READY 存在:",
            !!context.eventTypes?.APP_READY
        );
        if (context.eventSource && context.eventTypes.APP_READY) {
            context.eventSource.on(context.eventTypes.APP_READY, async () => {
                console.log("[ThemeBinding-Debug] <<< APP_READY 事件触发 >>>"); // NEW: 更明显的日志
                console.trace(
                    "[ThemeBinding-Debug] APP_READY 事件触发的调用栈:"
                ); // NEW: 添加调用栈追踪
                console.log(
                    "[ThemeBinding-Debug] APP_READY: context.characters 状态 (立即检查):",
                    context.characters,
                    "长度:",
                    context.characters?.length
                );
                // 确保 populateCharacterSelect 在 APP_READY 后被调用
                await populateCharacterSelect(context); // 传递 context
                // 由于 populateThemeSelect 内部会调用 scanAvailableThemes，这里不需要重复调用
                populateThemeSelect(context); // 传递 context
            });
        } else {
            console.warn(
                "[ThemeBinding-Debug] 无法监听 APP_READY 事件。这可能意味着 SillyTavern 的 eventSource 或 APP_READY 事件尚未就绪。"
            );
        }

        console.log(
            "[ThemeBinding-Debug] 检查 CHARACTER_PAGE_LOADED 事件监听器条件..."
        );
        console.log(
            "[ThemeBinding-Debug] context.eventSource 存在:",
            !!context.eventSource
        );
        console.log(
            "[ThemeBinding-Debug] context.eventTypes.CHARACTER_PAGE_LOADED 存在:",
            !!context.eventTypes?.CHARACTER_PAGE_LOADED
        );
        if (context.eventSource && context.eventTypes.CHARACTER_PAGE_LOADED) {
            context.eventSource.on(
                context.eventTypes.CHARACTER_PAGE_LOADED,
                async () => {
                    console.log(
                        "[ThemeBinding-Debug] <<< CHARACTER_PAGE_LOADED 事件触发 >>>"
                    ); // NEW: 更明显的日志
                    console.trace(
                        "[ThemeBinding-Debug] CHARACTER_PAGE_LOADED 事件触发的调用栈:"
                    ); // NEW: 添加调用栈追踪
                    console.log(
                        "[ThemeBinding-Debug] CHARACTER_PAGE_LOADED: context.characters 状态 (立即检查):",
                        context.characters,
                        "长度:",
                        context.characters?.length
                    );
                    // 确保 populateCharacterSelect 在 CHARACTER_PAGE_LOADED 后被调用
                    await populateCharacterSelect(context); // 传递 context
                    // 由于 populateThemeSelect 内部会调用 scanAvailableThemes，这里不需要重复调用
                    populateThemeSelect(context); // 传递 context
                }
            );
        } else {
            console.warn(
                "[ThemeBinding-Debug] 无法监听 CHARACTER_PAGE_LOADED 事件。将尝试延迟填充。"
            );
            // 如果无法监听事件，尝试在初始化后延迟填充，作为备用方案
            setTimeout(async () => {
                console.log(
                    "[ThemeBinding-Debug] 延迟填充角色卡和主题 (Fallback)。"
                );
                // 再次尝试获取 context，以防 setTimeout 导致 context 失效
                const currentContext = SillyTavern.getContext();
                if (currentContext) {
                    await scanAvailableThemes(currentContext); // 传递 currentContext
                    populateThemeSelect(currentContext); // 传递 currentContext
                    await populateCharacterSelect(currentContext); // 传递 currentContext
                } else {
                    console.error(
                        "[ThemeBinding-Debug] 延迟填充失败：无法获取上下文。"
                    );
                }
            }, 3500); // 增加延迟时间，确保SillyTavern有足够时间加载数据
        }

        // NEW: 监听 CHAT_CHANGED 事件以实现自动切换主题
        // NEW: 调试日志 - 检查 eventSource 和 CHAT_CHANGED 事件类型
        console.log(
            "[ThemeBinding-Debug] 检查 eventSource:",
            context.eventSource
        );
        console.log(
            "[ThemeBinding-Debug] 检查 CHAT_CHANGED 事件类型:",
            context.eventTypes?.CHAT_CHANGED
        );

        if (
            eventSystemReady &&
            context.eventSource &&
            context.eventTypes.CHAT_CHANGED
        ) {
            // 增加 eventSystemReady 检查
            context.eventSource.on(
                context.eventTypes.CHAT_CHANGED,
                async (event) => {
                    console.log(
                        "[ThemeBinding-Debug] !!! CHAT_CHANGED 事件被触发 !!!"
                    ); // 新增日志
                    console.log(
                        "[ThemeBinding-Debug] CHAT_CHANGED 事件的原始参数:",
                        event
                    ); // 打印原始事件参数
                    console.log(
                        "[ThemeBinding-Debug] CHAT_CHANGED 事件的参数类型:",
                        typeof event
                    ); // 打印参数类型
                    try {
                        // 检查全局锁和初始化状态，避免与定时检查冲突
                        if (isThemeSwitching) {
                            console.log("[ThemeBinding-Debug] CHAT_CHANGED 事件被全局锁阻止，跳过处理");
                            return;
                        }
                        
                        if (!initializationComplete) {
                            console.log("[ThemeBinding-Debug] CHAT_CHANGED 事件在初始化期间触发，跳过自动切换");
                            return;
                        }
                        
                        // NEW: 添加 try...catch 块来规避外部错误
                        // await new Promise(resolve => setTimeout(resolve, 100)); // 移除之前的延迟
                        let newCharId = undefined;
                        let charIdRetries = 0;
                        while (
                            (newCharId === undefined || newCharId === -1) &&
                            charIdRetries < MAX_CHARACTER_ID_RETRIES
                        ) {
                            console.log(
                                `[ThemeBinding-Debug] 尝试从 context 获取角色卡ID (第 ${
                                    charIdRetries + 1
                                } 次尝试)...`
                            );
                            newCharId = SillyTavern.getContext().characterId; // 每次重试都重新获取 context
                            if (newCharId === undefined || newCharId === -1) {
                                charIdRetries++;
                                await new Promise((resolve) =>
                                    setTimeout(
                                        resolve,
                                        CHARACTER_ID_RETRY_DELAY
                                    )
                                );
                            }
                        }

                        console.log(
                            `[ThemeBinding-Debug] 接收到 CHAT_CHANGED 事件。从 context 获取到的新角色卡 ID: ${newCharId}`
                        );

                        if (newCharId === undefined || newCharId === -1) {
                            console.warn(
                                "[ThemeBinding-Debug] CHAT_CHANGED 事件触发后，无法在多次尝试后从 context.characterId 获取有效角色 ID。"
                            );
                            return; // 如果无法获取有效 ID，则退出
                        }

                        // 确保绑定已加载，如果未加载则尝试加载
                        if (Object.keys(characterThemeBindings).length === 0) {
                            console.warn(
                                "[ThemeBinding-Debug] CHAT_CHANGED 事件触发时绑定为空，尝试重新加载绑定。"
                            );
                            loadBindings(context); // 重新加载绑定
                        }

                        // NEW: 调试日志 - 检查绑定状态
                        // 重新加载绑定数据，确保最新数据
                        loadBindings(context);
                        
                        console.log(
                            `[ThemeBinding-Debug] CHAT_CHANGED: 角色卡 ${newCharId} 的绑定状态: ${
                                characterThemeBindings[newCharId]
                                    ? "已绑定"
                                    : "未绑定"
                            }`
                        );
                        console.log(`[ThemeBinding-Debug] 当前所有绑定:`, characterThemeBindings);

                        // 检查自动切换是否启用和防冲突机制
                        const autoSwitchEnabled = document.getElementById("auto-switch-checkbox")?.checked;
                        console.log(`[ThemeBinding-Debug] 自动切换状态: ${autoSwitchEnabled}`);
                        console.log(`[ThemeBinding-Debug] 主题切换锁状态: ${isThemeSwitching}`);
                        
                        if (autoSwitchEnabled && characterThemeBindings[newCharId] && !isThemeSwitching) {
                            // 设置锁，防止冲突
                            isThemeSwitching = true;
                            
                            try {
                                const boundTheme = characterThemeBindings[newCharId];
                                console.log(
                                    `[ThemeBinding-Debug] 角色卡 ${newCharId} 绑定主题: ${boundTheme}。尝试应用。`
                                );
                                await applyTheme(boundTheme, context); // 应用绑定主题
                                lastAppliedCharacterId = newCharId; // 更新全局追踪
                                console.log(
                                    `[ThemeBinding-Debug] applyTheme 调用完成，尝试更新UI主题选择器。`
                                );

                                // 更新插件UI中的主题选择器，使其反映当前应用的主题
                                const themeSelect =
                                    document.getElementById("theme-select");
                                if (themeSelect) {
                                    themeSelect.value = boundTheme;
                                    console.log(
                                        `[ThemeBinding-Debug] UI主题选择器更新为: ${boundTheme}`
                                    );
                                }

                                // 同时更新插件UI中的角色选择器，使其与当前活跃角色同步
                                const charSelect = document.getElementById("char-select");
                                if (charSelect) {
                                    const currentContext = SillyTavern.getContext();
                                    const characters = currentContext.characters;
                                    
                                    if (characters && characters.length > 0) {
                                        // 增强的角色同步逻辑
                                        let matchingIndex = await findCharacterIndex(newCharId, characters);
                                        
                                        if (matchingIndex !== -1) {
                                            console.log(`[ThemeBinding-Debug] CHAT_CHANGED - 同步UI到索引: ${matchingIndex} (${characters[matchingIndex].name})`);
                                            charSelect.value = matchingIndex;
                                            currentSelectedCharacterForBinding = matchingIndex;
                                            updateBindingButton(true); // 已绑定状态
                                        }
                                    }
                                }
                            } catch (error) {
                                console.error(`[ThemeBinding-Debug] CHAT_CHANGED 事件处理应用主题失败:`, error);
                            } finally {
                                // 延迟解锁，避免立即冲突
                                setTimeout(() => {
                                    isThemeSwitching = false;
                                    console.log(`[ThemeBinding-Debug] 主题切换锁已解除`);
                                }, 1000);
                            }
                        } else {
                            console.log(
                                `[ThemeBinding-Debug] 角色卡 ${newCharId} 没有绑定主题。`
                            );
                            // 如果没有绑定主题，则将主题选择器清空
                            const themeSelect =
                                document.getElementById("theme-select");
                            if (themeSelect) {
                                themeSelect.value = "";
                            }
                        }

                        // 同时，更新插件UI中的角色卡选择器，使其反映当前激活的角色卡
                        const charSelect =
                            document.getElementById("char-select");
                        if (charSelect) {
                            charSelect.value = newCharId;
                            currentSelectedCharacterForBinding = newCharId; // 更新插件内部追踪的ID
                        }
                    } catch (eventError) {
                        console.error(
                            "[ThemeBinding-Debug] CHAT_CHANGED 事件处理中发生错误:",
                            eventError
                        );
                    }
                }
            );
        } else {
            console.warn(
                "[ThemeBinding-Debug] 无法监听 CHAT_CHANGED 事件，自动切换主题功能可能受影响。"
            );
        }

        // 额外添加: 监听 CHARACTER_SELECTED 事件 (如果存在)
        if (
            eventSystemReady &&
            context.eventSource &&
            context.eventTypes.CHARACTER_SELECTED
        ) {
            console.log("[ThemeBinding-Debug] 注册 CHARACTER_SELECTED 事件监听器...");
            context.eventSource.on(
                context.eventTypes.CHARACTER_SELECTED,
                async (characterData) => {
                    console.log(
                        "[ThemeBinding-Debug] CHARACTER_SELECTED 事件被触发:",
                        characterData
                    );
                    try {
                        // 检查初始化状态和全局锁
                        if (!initializationComplete) {
                            console.log("[ThemeBinding-Debug] CHARACTER_SELECTED 事件在初始化期间触发，跳过自动切换");
                            return;
                        }
                        
                        if (isThemeSwitching) {
                            console.log("[ThemeBinding-Debug] CHARACTER_SELECTED 事件被全局锁阻止，跳过处理");
                            return;
                        }
                        
                        const autoSwitchEnabled = document.getElementById("auto-switch-checkbox")?.checked;
                        if (!autoSwitchEnabled) {
                            console.log("[ThemeBinding-Debug] 自动切换已禁用，跳过。");
                            return;
                        }

                        let charId = characterData?.id || characterData?.characterId;
                        if (!charId) {
                            charId = SillyTavern.getContext().characterId;
                        }

                        console.log(`[ThemeBinding-Debug] CHARACTER_SELECTED: 角色ID = ${charId}`);

                        if (charId && characterThemeBindings[charId]) {
                            const boundTheme = characterThemeBindings[charId];
                            console.log(
                                `[ThemeBinding-Debug] 角色 ${charId} 绑定主题: ${boundTheme}`
                            );
                            await applyTheme(boundTheme, context);
                            
                            // 同步插件UI选择器
                            const charSelect = document.getElementById("char-select");
                            if (charSelect) {
                                const currentContext = SillyTavern.getContext();
                                const characters = currentContext.characters;
                                
                                if (characters && characters.length > 0) {
                                    let matchingIndex = await findCharacterIndex(charId, characters);
                                    
                                    if (matchingIndex !== -1) {
                                        console.log(`[ThemeBinding-Debug] CHARACTER_SELECTED - 同步UI到索引: ${matchingIndex} (${characters[matchingIndex].name})`);
                                        charSelect.value = matchingIndex;
                                        currentSelectedCharacterForBinding = matchingIndex;
                                        
                                        const themeSelect = document.getElementById("theme-select");
                                        if (themeSelect) {
                                            themeSelect.value = boundTheme;
                                        }
                                        updateBindingButton(true);
                                    }
                                }
                            }
                        }
                    } catch (error) {
                        console.error(
                            "[ThemeBinding-Debug] CHARACTER_SELECTED 事件处理错误:",
                            error
                        );
                    }
                }
            );
        }

        // 额外添加一个延迟的角色检测机制，处理角色信息加载较慢的情况
        setTimeout(async () => {
            if (initializationComplete) {
                console.log("[ThemeBinding-Debug] 执行延迟角色检测和UI同步");
                const currentContext = SillyTavern.getContext();
                const detectedCharacter = await detectCurrentCharacter();
                
                if (detectedCharacter && currentContext.characters && currentContext.characters.length > 0) {
                    const matchingIndex = await findCharacterIndex(detectedCharacter, currentContext.characters);
                    if (matchingIndex !== -1) {
                        const charSelect = document.getElementById("char-select");
                        const themeSelect = document.getElementById("theme-select");
                        
                        if (charSelect && charSelect.value != matchingIndex) {
                            console.log(`[ThemeBinding-Debug] 延迟检测 - 更新UI到角色: ${matchingIndex} (${currentContext.characters[matchingIndex].name})`);
                            charSelect.value = matchingIndex;
                            currentSelectedCharacterForBinding = matchingIndex;
                            
                            // 重新加载绑定并更新主题选择器
                            loadBindings(currentContext);
                            const boundThemes = [
                                characterThemeBindings[matchingIndex],
                                characterThemeBindings[detectedCharacter],
                                characterThemeBindings[currentContext.characters[matchingIndex].avatar],
                                characterThemeBindings[currentContext.characters[matchingIndex].name]
                            ].find(theme => theme);
                            
                            if (boundThemes && themeSelect) {
                                themeSelect.value = boundThemes;
                                updateBindingButton(true);
                                console.log(`[ThemeBinding-Debug] 延迟检测 - 找到绑定主题: ${boundThemes}`);
                            } else if (themeSelect) {
                                themeSelect.value = "";
                                updateBindingButton(false);
                            }
                        }
                    }
                }
            }
        }, 10000); // 10秒后执行延迟检测

        // 添加定时检查作为后备机制 - 修复characterId undefined问题
        let lastCharacterId = null;
        
        // 延迟启动定时检查，给初始化更多时间
        setTimeout(() => {
            initializationComplete = true;
            console.log("[ThemeBinding-Debug] 初始化完成，启用定时检查");
        }, 5000); // 5秒后才开始定时检查
        
        setInterval(async () => {
            const autoSwitchEnabled = document.getElementById("auto-switch-checkbox")?.checked;
            if (!autoSwitchEnabled || isThemeSwitching || !initializationComplete) return; // 增加初始化检查
            
            const currentContext = SillyTavern.getContext();
            let currentCharId = currentContext?.characterId;
            
            // 如果从context获取失败，使用增强检测
            if (currentCharId === undefined || currentCharId === null || currentCharId === -1) {
                currentCharId = await detectCurrentCharacter();
            }
            
            // 修复：只有当characterId存在且不为undefined/-1时才处理
            if (currentCharId === undefined || currentCharId === null || currentCharId === -1 || currentCharId === "") {
                // 只在调试模式下显示这个日志，避免过多输出
                if (lastCharacterId !== null) {
                    console.log(`[ThemeBinding-Debug] 定时检查 - 当前无有效角色ID (${currentCharId})，重置追踪`);
                    lastCharacterId = null;
                }
                return;
            }
            
            if (currentCharId !== lastCharacterId) {
                console.log(`[ThemeBinding-Debug] 定时检查发现角色变化: ${lastCharacterId} -> ${currentCharId}`);
                lastCharacterId = currentCharId;
                
                // 设置全局锁防止重复执行
                isThemeSwitching = true;
                
                try {
                    // 重新加载绑定数据
                    loadBindings(currentContext);
                    console.log(`[ThemeBinding-Debug] 定时检查 - 当前所有绑定:`, characterThemeBindings);
                    
                    // 尝试多种方式查找绑定
                    const characters = currentContext.characters || [];
                    let boundTheme = null;
                    let matchingIndex = -1;
                    
                    if (characters.length > 0) {
                        matchingIndex = await findCharacterIndex(currentCharId, characters);
                        if (matchingIndex !== -1) {
                            // 尝试多种绑定键查找
                            boundTheme = characterThemeBindings[matchingIndex] ||
                                       characterThemeBindings[currentCharId] ||
                                       characterThemeBindings[characters[matchingIndex].avatar] ||
                                       characterThemeBindings[characters[matchingIndex].name];
                        }
                    }
                    
                    if (!boundTheme) {
                        // 直接用currentCharId查找
                        boundTheme = characterThemeBindings[currentCharId];
                    }
                    
                    if (boundTheme) {
                        console.log(`[ThemeBinding-Debug] 定时检查触发主题切换: ${boundTheme}`);
                        await applyTheme(boundTheme, currentContext);
                        lastAppliedCharacterId = currentCharId; // 更新全局追踪
                        
                        // 同步插件UI
                        if (matchingIndex !== -1) {
                            const charSelect = document.getElementById("char-select");
                            const themeSelect = document.getElementById("theme-select");
                            if (charSelect) {
                                charSelect.value = matchingIndex;
                                currentSelectedCharacterForBinding = matchingIndex;
                            }
                            if (themeSelect) {
                                themeSelect.value = boundTheme;
                            }
                            updateBindingButton(true);
                        }
                    } else {
                        console.log(`[ThemeBinding-Debug] 定时检查 - 角色 ${currentCharId} 没有绑定主题`);
                    }
                } catch (error) {
                    console.error("[ThemeBinding-Debug] 定时检查应用主题失败:", error);
                } finally {
                    // 延迟重置全局锁，避免立即触发
                    setTimeout(() => {
                        isThemeSwitching = false;
                        console.log(`[ThemeBinding-Debug] 定时检查主题切换锁已解除`);
                    }, 1500);
                }
            }
        }, 5000); // 增加检查间隔到5秒，进一步减少冲突

        console.log("[ThemeBinding-Debug] 简单初始化完成");
        return true;
    } catch (error) {
        console.error("[ThemeBinding-Debug] 初始化错误:", error);
        return false;
    }
}

// 创建简单的设置面板
function createSimplePanel(context) {
    // 接收 context
    try {
        const extensionSettingsDiv = document.getElementById(
            "extensions_settings"
        );
        if (!extensionSettingsDiv) {
            console.error("[ThemeBinding-Debug] 找不到扩展设置区域");
            return;
        }

        // 检查是否已存在
        if (document.getElementById("theme-binding-panel")) {
            // 检查新的 ID
            console.log("[ThemeBinding-Debug] 面板已存在，跳过创建");
            return;
        }

        // 创建简单面板
        const panel = document.createElement("div");
        panel.id = "theme-binding-panel"; // 将 ID 从 theme-binding-debug-panel 改为 theme-binding-panel
        panel.innerHTML = `
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <strong>角色主题绑定</strong>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <!-- 设置选项 -->
                    <div class="setting-group">
                        <label class="flex-container">
                            <input type="checkbox" id="auto-switch-checkbox" checked>
                            <span>启用自动切换主题</span>
                        </label>
                    </div>
                    
                    <div class="setting-group">
                        <label class="flex-container">
                            <input type="checkbox" id="show-notifications-checkbox" checked>
                            <span>显示切换通知</span>
                        </label>
                    </div>
                    
                    <hr class="sysHR">
                    
                    <!-- 角色绑定管理 -->
                    <div class="setting-group">
                        <label for="char-select">选择角色卡:</label>
                        <select id="char-select" class="text_pole"></select>
                        <span id="binding-status" class="binding-status"></span>
                    </div>
                    <div class="setting-group">
                        <label for="theme-select">选择美化主题:</label>
                        <select id="theme-select" class="text_pole"></select>
                    </div>
                    
                    <div class="buttons-container">
                        <button id="save-bindings-btn" class="menu_button primary-action">
                            保存绑定
                        </button>
                        <div class="secondary-buttons">
                            <button id="sync-current-char-btn" class="menu_button secondary-action" title="立即同步当前角色到插件UI">
                                🔄 同步
                            </button>
                            <button id="debug-test-btn" class="menu_button secondary-action" title="测试插件功能">
                                🔧 测试
                            </button>
                            <button id="unbind-all-btn" class="menu_button secondary-action danger" title="清除所有角色的主题绑定">
                                🗑️ 一键解绑
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // 添加到扩展设置区域
        extensionSettingsDiv.appendChild(panel);

        // 添加面板展开时的自动同步功能
        const observer = new MutationObserver(async (mutations) => {
            mutations.forEach(async (mutation) => {
                if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
                    const panelContent = panel.querySelector('.setting-group');
                    if (panelContent && panelContent.offsetParent !== null) {
                        // 面板刚被展开
                        console.log("[ThemeBinding-Debug] 设置面板展开，执行自动同步");
                        await syncCurrentCharacterToUI(context);
                    }
                }
            });
        });

        // 观察面板的显示状态变化
        observer.observe(panel, { attributes: true, subtree: true });

        // 填充角色卡下拉框
        // populateCharacterSelect(context); // 移除直接调用

        // 绑定角色卡选择事件
        document
            .getElementById("char-select")
            .addEventListener("change", async (event) => {
                const selectedCharId = event.target.value;
                console.log(
                    `[ThemeBinding-Debug] 角色卡选择器中选中了 ID: ${selectedCharId} (用于绑定设置)`
                ); // 修改日志，明确这是用于绑定设置

                // 注意：我们不在这里调用 SillyTavern.getContext().selectCharacterById() 来切换正在玩的回合，
                // 这个下拉框仅用于选择要绑定主题的角色卡。
                // 当前实际活跃的角色卡仍由 SillyTavern 自身控制。

                // 将选中的角色卡 ID 存储起来，作为我们进行主题绑定的目标角色卡
                // 我们需要一个全局变量来追踪当前在插件UI中选中的"要配置主题"的角色卡
                currentSelectedCharacterForBinding = selectedCharId;

                // 查找并应用绑定的主题到主题选择器
                if (
                    characterThemeBindings[currentSelectedCharacterForBinding]
                ) {
                    const themeToApply =
                        characterThemeBindings[
                            currentSelectedCharacterForBinding
                        ];
                    console.log(
                        `[ThemeBinding-Debug] 为角色卡 ${currentSelectedCharacterForBinding} 找到绑定主题: ${themeToApply}`
                    );
                    document.getElementById("theme-select").value =
                        themeToApply;
                    // 更新按钮状态为"解除绑定"
                    updateBindingButton(true);
                } else {
                    console.log(
                        `[ThemeBinding-Debug] 角色卡 ${currentSelectedCharacterForBinding} 没有绑定主题。`
                    );
                    document.getElementById("theme-select").value = "";
                    // 更新按钮状态为"保存绑定"
                    updateBindingButton(false);
                }
            });

        // 填充主题下拉框
        // populateThemeSelect(context); // 移除直接调用

        // 绑定主题选择事件 - 仅用于预览，不自动应用
        document
            .getElementById("theme-select")
            .addEventListener("change", async (event) => {
                const selectedThemeName = event.target.value;
                console.log(
                    `[ThemeBinding-Debug] 用户在下拉框中选择了主题: ${selectedThemeName} (仅用于绑定，不自动应用)`
                );
                // 移除自动应用主题的逻辑
                // await applyTheme(selectedThemeName, context); // 已禁用
            });

        // 绑定保存绑定按钮事件
        document
            .getElementById("save-bindings-btn")
            .addEventListener("click", () => {
                const saveBtn = document.getElementById("save-bindings-btn");
                const isUnbindMode = saveBtn.classList.contains("unbind-mode");
                
                if (isUnbindMode) {
                    // 解除绑定模式
                    unbindTheme(context);
                } else {
                    // 保存绑定模式
                    saveBindings(context);
                }
            });

        // 绑定同步按钮事件
        document
            .getElementById("sync-current-char-btn")
            .addEventListener("click", async () => {
                console.log("[ThemeBinding-Debug] 手动同步按钮被点击");
                const success = await syncCurrentCharacterToUI(context, true); // 强制刷新
                if (success) {
                    toastr.success("角色同步完成！");
                } else {
                    toastr.warning("角色同步失败，请查看控制台了解详情");
                }
            });

        // 绑定一键解绑按钮事件
        document
            .getElementById("unbind-all-btn")
            .addEventListener("click", () => {
                console.log("[ThemeBinding-Debug] 一键解绑按钮被点击");
                unbindAllThemes(context);
            });

        // 绑定测试按钮事件
        const testBtn = document.getElementById("debug-test-btn");
        if (testBtn) {
            testBtn.addEventListener("click", async function () {
                console.log("[ThemeBinding-Debug] 测试按钮被点击");
                
                // 测试当前状态
                const currentContext = SillyTavern.getContext();
                const currentCharId = currentContext.characterId;
                const autoSwitchEnabled = document.getElementById("auto-switch-checkbox")?.checked;
                const showNotifications = document.getElementById("show-notifications-checkbox")?.checked;
                
                console.log(`[ThemeBinding-Debug] === 测试按钮诊断开始 ===`);
                console.log(`[ThemeBinding-Debug] 测试 - context.characterId: ${currentCharId}`);
                console.log(`[ThemeBinding-Debug] 测试 - context.characterId类型: ${typeof currentCharId}`);
                console.log(`[ThemeBinding-Debug] 测试 - 自动切换启用: ${autoSwitchEnabled}`);
                console.log(`[ThemeBinding-Debug] 测试 - 显示通知启用: ${showNotifications}`);
                
                // 添加 window.this_chid 检查
                console.log(`[ThemeBinding-Debug] 测试 - window.this_chid: ${window.this_chid}`);
                console.log(`[ThemeBinding-Debug] 测试 - window.this_chid类型: ${typeof window.this_chid}`);
                
                // 检查当前 context 的完整属性
                console.log(`[ThemeBinding-Debug] 测试 - context对象属性:`, Object.keys(currentContext));
                console.log(`[ThemeBinding-Debug] 测试 - context.characters长度:`, currentContext.characters?.length);
                
                // 执行增强角色检测
                const detectedCharacter = await detectCurrentCharacter();
                console.log(`[ThemeBinding-Debug] 测试 - 增强检测结果: ${detectedCharacter}`);
                
                // 重新加载绑定
                loadBindings(context);
                console.log(`[ThemeBinding-Debug] 测试 - 当前所有绑定:`, characterThemeBindings);
                
                if (detectedCharacter) {
                    console.log(`[ThemeBinding-Debug] 测试 - 检测角色的绑定:`, characterThemeBindings[detectedCharacter]);
                }
                
                // 检查主题选择器
                const themeSelect = document.querySelector('#themes');
                if (themeSelect) {
                    console.log(`[ThemeBinding-Debug] 测试 - 找到主题选择器，当前值: ${themeSelect.value}`);
                    console.log(`[ThemeBinding-Debug] 测试 - 主题选择器选项数量: ${themeSelect.options.length}`);
                    console.log(`[ThemeBinding-Debug] 测试 - 主题选择器所有选项:`, Array.from(themeSelect.options).map(opt => opt.value));
                } else {
                    console.log(`[ThemeBinding-Debug] 测试 - 未找到主题选择器`);
                }
                
                // 检查角色选择器状态
                const charSelect = document.getElementById("char-select");
                if (charSelect) {
                    console.log(`[ThemeBinding-Debug] 测试 - 插件角色选择器当前值: ${charSelect.value}`);
                    console.log(`[ThemeBinding-Debug] 测试 - 插件角色选择器选项数量: ${charSelect.options.length}`);
                    console.log(`[ThemeBinding-Debug] 测试 - currentSelectedCharacterForBinding: ${currentSelectedCharacterForBinding}`);
                }
                
                // 尝试执行角色匹配
                if (detectedCharacter && currentContext.characters && currentContext.characters.length > 0) {
                    const matchingIndex = await findCharacterIndex(detectedCharacter, currentContext.characters);
                    console.log(`[ThemeBinding-Debug] 测试 - 角色匹配结果: ${matchingIndex}`);
                    if (matchingIndex !== -1) {
                        console.log(`[ThemeBinding-Debug] 测试 - 匹配的角色信息:`, currentContext.characters[matchingIndex]);
                    }
                }
                
                console.log(`[ThemeBinding-Debug] === 测试按钮诊断结束 ===`);
                
                // 如果检测到角色，尝试应用（如果有绑定）
                if (detectedCharacter && characterThemeBindings[detectedCharacter]) {
                    const boundTheme = characterThemeBindings[detectedCharacter];
                    console.log(`[ThemeBinding-Debug] 测试 - 尝试应用检测角色的绑定主题: ${boundTheme}`);
                    const result = await applyTheme(boundTheme, context);
                    console.log(`[ThemeBinding-Debug] 测试 - 应用结果: ${result}`);
                    alert(`测试完成！检测到角色: ${detectedCharacter}，绑定主题: ${boundTheme}，应用结果: ${result ? '成功' : '失败'}`);
                } else {
                    alert(`测试完成！检测到角色: ${detectedCharacter || '无'}，没有绑定主题。请查看控制台了解详细诊断信息。`);
                }
            });
        }

        console.log("[ThemeBinding-Debug] 简单面板创建成功");
    } catch (error) {
        console.error("[ThemeBinding-Debug] 创建面板失败:", error);
    }
}

// 同步当前角色到插件UI的函数
async function syncCurrentCharacterToUI(context, forceRefresh = false) {
    console.log("[ThemeBinding-Debug] === 开始同步当前角色到UI ===");
    
    // 如果需要强制刷新，重新获取最新的 context
    if (forceRefresh) {
        context = SillyTavern.getContext();
        console.log("[ThemeBinding-Debug] 同步 - 强制刷新context");
    }
    
    // 执行角色检测
    const detectedCharacter = await detectCurrentCharacter();
    console.log(`[ThemeBinding-Debug] 同步 - 检测到角色: ${detectedCharacter}`);
    
    if (!detectedCharacter || detectedCharacter === '') {
        console.warn("[ThemeBinding-Debug] 同步 - 未能检测到有效角色，跳过同步");
        return false;
    }
    
    const characters = context.characters || [];
    if (characters.length === 0) {
        console.warn("[ThemeBinding-Debug] 同步 - 角色列表为空，先填充角色列表");
        await populateCharacterSelect(context);
        // 填充后再次尝试获取 characters
        const newContext = SillyTavern.getContext();
        const newCharacters = newContext.characters || [];
        if (newCharacters.length === 0) {
            return false;
        }
    }
    
    // 使用最新的 characters 数据
    const currentCharacters = SillyTavern.getContext().characters || characters;
    
    // 查找匹配的角色索引
    const matchingIndex = await findCharacterIndex(detectedCharacter, currentCharacters);
    console.log(`[ThemeBinding-Debug] 同步 - 角色匹配索引: ${matchingIndex}`);
    
    if (matchingIndex === -1) {
        console.warn("[ThemeBinding-Debug] 同步 - 无法在角色列表中找到匹配项");
        // 尝试直接根据检测到的角色更新 UI（可能是角色名称）
        const charSelect = document.getElementById("char-select");
        if (charSelect && currentCharacters.length > 0) {
            // 根据角色名称查找
            const nameMatch = currentCharacters.findIndex(char => char.name === detectedCharacter);
            if (nameMatch !== -1) {
                console.log(`[ThemeBinding-Debug] 同步 - 通过名称找到匹配: ${nameMatch}`);
                charSelect.value = nameMatch;
                currentSelectedCharacterForBinding = nameMatch;
                
                // 更新主题选择器
                loadBindings(SillyTavern.getContext());
                const boundTheme = findBoundThemeForCharacter(nameMatch, currentCharacters[nameMatch], detectedCharacter);
                updateThemeSelector(boundTheme);
                return true;
            }
        }
        return false;
    }
    
    // 更新插件UI
    const charSelect = document.getElementById("char-select");
    
    if (charSelect) {
        console.log(`[ThemeBinding-Debug] 同步 - 更新角色选择器到: ${matchingIndex} (${currentCharacters[matchingIndex].name})`);
        charSelect.value = matchingIndex;
        currentSelectedCharacterForBinding = matchingIndex;
    }
    
    // 重新加载绑定数据
    loadBindings(SillyTavern.getContext());
    
    // 使用新的函数查找正确的绑定主题
    const boundTheme = findBoundThemeForCharacter(matchingIndex, currentCharacters[matchingIndex], detectedCharacter);
    updateThemeSelector(boundTheme);
    
    console.log("[ThemeBinding-Debug] === 角色UI同步完成 ===");
    return true;
}

// 为特定角色查找绑定主题的函数（避免多个角色绑定同一主题时的混乱）
function findBoundThemeForCharacter(characterIndex, characterData, detectedCharacter) {
    // 按优先级查找绑定
    const searchKeys = [
        characterIndex,                    // 优先级1: 索引
        detectedCharacter,                 // 优先级2: 检测到的原始ID
        characterData?.avatar,             // 优先级3: avatar字段
        characterData?.name                // 优先级4: name字段
    ].filter(key => key !== undefined && key !== null && key !== '');
    
    console.log(`[ThemeBinding-Debug] 查找角色绑定 - 搜索键: [${searchKeys.join(', ')}]`);
    
    for (const key of searchKeys) {
        if (characterThemeBindings[key]) {
            console.log(`[ThemeBinding-Debug] 找到绑定: ${key} -> ${characterThemeBindings[key]}`);
            return characterThemeBindings[key];
        }
    }
    
    console.log(`[ThemeBinding-Debug] 未找到任何绑定`);
    return null;
}

// 更新主题选择器的函数
function updateThemeSelector(boundTheme) {
    const themeSelect = document.getElementById("theme-select");
    
    if (themeSelect) {
        if (boundTheme) {
            console.log(`[ThemeBinding-Debug] 更新主题选择器到: ${boundTheme}`);
            themeSelect.value = boundTheme;
            updateBindingButton(true);
        } else {
            console.log(`[ThemeBinding-Debug] 角色没有绑定主题，清空主题选择器`);
            themeSelect.value = "";
            updateBindingButton(false);
        }
    }
}

let availableThemes = []; // 用于存储可用主题的全局变量
let characterThemeBindings = {}; // 用于存储角色卡与主题的绑定关系
let currentSelectedCharacterForBinding = null; // 增加一个全局变量来追踪当前在插件UI中选中的角色卡，用于绑定

// NEW: 等待事件系统就绪的辅助函数
async function waitForEventSystem(context) {
    let retries = 0;
    while (retries < MAX_EVENT_SYSTEM_RETRIES) {
        console.log(
            `[ThemeBinding-Debug] 等待事件系统 (第 ${retries + 1} 次尝试)...`
        );
        if (context.eventSource && context.eventTypes?.CHAT_CHANGED) {
            // 修改为检查 CHAT_CHANGED
            console.log("[ThemeBinding-Debug] 事件系统已就绪！");
            return true;
        }
        retries++;
        await new Promise((resolve) =>
            setTimeout(resolve, EVENT_SYSTEM_RETRY_DELAY)
        );
    }
    console.warn(
        "[ThemeBinding-Debug] 警告: 达到最大重试次数，事件系统未就绪。"
    );
    return false;
}

// 加载绑定关系
function loadBindings(context) {
    // 接收 context
    if (
        context.extensionSettings[MODULE_NAME] &&
        context.extensionSettings[MODULE_NAME].themeBindings
    ) {
        characterThemeBindings =
            context.extensionSettings[MODULE_NAME].themeBindings;
        console.log("[ThemeBinding-Debug] 已加载绑定:", characterThemeBindings);
    } else {
        characterThemeBindings = {};
        console.log("[ThemeBinding-Debug] 未找到现有绑定，初始化为空。");
    }
}

// 解除绑定关系
function unbindTheme(context) {
    if (currentSelectedCharacterForBinding === null) {
        toastr.error("请先选择一个角色卡！");
        return;
    }

    const characters = context.characters || [];
    const selectedCharacterIndex = currentSelectedCharacterForBinding;
    
    // 获取角色的多种标识符
    const bindingKeys = [selectedCharacterIndex]; // 主键：索引
    if (characters[selectedCharacterIndex]) {
        const char = characters[selectedCharacterIndex];
        if (char.avatar) bindingKeys.push(char.avatar); // 备用键1：avatar
        if (char.name) bindingKeys.push(char.name);     // 备用键2：name
    }
    
    // 检查是否有任何绑定存在
    const hasAnyBinding = bindingKeys.some(key => characterThemeBindings[key]);
    if (!hasAnyBinding) {
        toastr.warning("该角色还没有绑定主题！");
        return;
    }

    // 从所有可能的键中移除绑定
    bindingKeys.forEach(key => {
        if (characterThemeBindings[key]) {
            delete characterThemeBindings[key];
        }
    });
    
    // 保存到扩展设置
    if (!context.extensionSettings[MODULE_NAME]) {
        context.extensionSettings[MODULE_NAME] = {};
    }
    context.extensionSettings[MODULE_NAME].themeBindings = characterThemeBindings;
    context.saveSettingsDebounced();
    
    console.log(
        `[ThemeBinding-Debug] 角色卡 ${selectedCharacterIndex} 的主题绑定已从所有键中解除。`
    );
    
    // 更新UI
    document.getElementById("theme-select").value = "";
    updateBindingButton(false); // 切换回"保存绑定"模式
    
    showNotification("主题绑定已解除！");
    console.log("[ThemeBinding-Debug] 当前绑定:", characterThemeBindings);
}

// 一键解绑所有主题
function unbindAllThemes(context) {
    // 检查是否有任何绑定
    if (Object.keys(characterThemeBindings).length === 0) {
        toastr.info("当前没有任何绑定需要清除");
        return;
    }
    
    // 确认操作
    const bindingCount = Object.keys(characterThemeBindings).length;
    if (!confirm(`确定要清除所有 ${bindingCount} 个主题绑定吗？\n此操作不可撤销！`)) {
        return;
    }
    
    // 清空所有绑定
    characterThemeBindings = {};
    
    // 保存到扩展设置
    if (!context.extensionSettings[MODULE_NAME]) {
        context.extensionSettings[MODULE_NAME] = {};
    }
    context.extensionSettings[MODULE_NAME].themeBindings = characterThemeBindings;
    context.saveSettingsDebounced();
    
    // 更新UI
    document.getElementById("theme-select").value = "";
    updateBindingButton(false); // 切换回"保存绑定"模式
    
    console.log("[ThemeBinding-Debug] 所有主题绑定已清除");
    showNotification(`已清除所有 ${bindingCount} 个主题绑定！`);
}

// 保存绑定关系
function saveBindings(context) {
    // 接收 context
    if (currentSelectedCharacterForBinding === null) {
        toastr.error("请先选择一个角色卡进行绑定！");
        return;
    }
    // const context = SillyTavern.getContext(); // 移除重复获取 context
    if (!context.extensionSettings[MODULE_NAME]) {
        context.extensionSettings[MODULE_NAME] = {};
    }
    
    const selectedTheme = document.getElementById("theme-select").value;
    const characters = context.characters || [];
    const selectedCharacterIndex = currentSelectedCharacterForBinding;
    
    // 获取角色的多种标识符用于绑定存储
    const bindingKeys = [selectedCharacterIndex]; // 主键：索引
    if (characters[selectedCharacterIndex]) {
        const char = characters[selectedCharacterIndex];
        if (char.avatar) bindingKeys.push(char.avatar); // 备用键1：avatar
        if (char.name) bindingKeys.push(char.name);     // 备用键2：name
    }
    
    if (selectedTheme === "") {
        // 如果选择的是"不绑定主题"，则从所有可能的键中移除绑定
        bindingKeys.forEach(key => {
            if (characterThemeBindings[key]) {
                delete characterThemeBindings[key];
            }
        });
        console.log(
            `[ThemeBinding-Debug] 角色卡 ${selectedCharacterIndex} 的主题绑定已从所有键中移除。`
        );
        updateBindingButton(false); // 更新按钮状态
        toastr.info("角色主题绑定已移除。");
    } else {
        // 保存到主键（索引），同时为了兼容性也保存到其他标识符
        bindingKeys.forEach(key => {
            characterThemeBindings[key] = selectedTheme;
        });
        console.log(
            `[ThemeBinding-Debug] 角色卡 ${selectedCharacterIndex} 绑定到主题: ${selectedTheme}，键: [${bindingKeys.join(', ')}]`
        );
        updateBindingButton(true); // 更新按钮状态
        showNotification("角色主题绑定已保存！"); // 使用防抖通知
    }
    context.extensionSettings[MODULE_NAME].themeBindings =
        characterThemeBindings;
    context.saveSettingsDebounced();
    console.log("[ThemeBinding-Debug] 绑定已保存:", characterThemeBindings);
}

/**
 * 扫描可用主题 (现在从 SillyTavern 上下文获取)
 */
async function scanAvailableThemes(context) {
    // 接收 context
    console.log("[ThemeBinding-Debug] 扫描可用主题...");
    try {
        // const context = SillyTavern.getContext(); // 移除重复获取 context
        console.log(
            "[ThemeBinding-Debug] scanAvailableThemes: 内部 context 对象:",
            context
        ); // 打印完整的 context 对象
        console.log(
            "[ThemeBinding-Debug] scanAvailableThemes: 当前 context.settings 实际值:",
            context.settings
        );
        // 遍历所有顶层属性，打印它们的名称和值
        for (const key in context) {
            if (Object.prototype.hasOwnProperty.call(context, key)) {
                console.log(
                    `[ThemeBinding-Debug] context.${key}:`,
                    context[key]
                );
            }
        }

        // 额外的日志：打印 window.SillyTavern 的所有属性
        console.log(
            "[ThemeBinding-Debug] scanAvailableThemes: window.SillyTavern 对象（所有属性）:",
            window.SillyTavern
        );
        for (const key in window.SillyTavern) {
            if (Object.prototype.hasOwnProperty.call(window.SillyTavern, key)) {
                console.log(
                    `[ThemeBinding-Debug] window.SillyTavern.${key}:`,
                    window.SillyTavern[key]
                );
            }
        }

        let themesData = null;

        // NEW: 尝试从 ID 为 'themes' 的 <select> 元素获取主题 (参考日夜切换脚本)
        try {
            const themeSelectElement = document.getElementById("themes");
            if (
                themeSelectElement &&
                themeSelectElement.tagName.toLowerCase() === "select"
            ) {
                const themesFromSelect = Array.from(themeSelectElement.options)
                    .map((option) => option.value)
                    .filter((value) => value);
                if (themesFromSelect.length > 0) {
                    console.log(
                        `[ThemeBinding-Debug] 从 #themes <select> 元素找到 ${themesFromSelect.length} 个主题。`
                    );
                    themesData = themesFromSelect;
                }
            } else {
                console.log(
                    '[ThemeBinding-Debug] 未找到 ID 为 "themes" 的 <select> 元素，或其不是 <select> 标签。'
                );
            }
        } catch (e) {
            console.error(
                "[ThemeBinding-Debug] 尝试从 #themes 获取主题时发生错误:",
                e
            );
        }

        // 如果已经从 #themes 获取到数据，则不再尝试其他路径
        if (themesData && themesData.length > 0) {
            availableThemes = themesData
                .map((theme) => String(theme))
                .filter(Boolean);
            console.log(
                "[ThemeBinding-Debug] 从 #themes 获取到可用主题:",
                availableThemes
            );
            return true; // 指示成功
        }

        // 尝试从 context.settings.themes 获取（我们知道它目前是 undefined，但保留以防万一）
        themesData = context.settings?.themes;

        // 如果 context.settings.themes 未找到，尝试在 context.powerUserSettings 中寻找
        if (!themesData && context.powerUserSettings) {
            console.log(
                "[ThemeBinding-Debug] 尝试从 context.powerUserSettings 中寻找主题列表..."
            );
            for (const key in context.powerUserSettings) {
                if (
                    Object.prototype.hasOwnProperty.call(
                        context.powerUserSettings,
                        key
                    ) &&
                    Array.isArray(context.powerUserSettings[key]) &&
                    context.powerUserSettings[key].every(
                        (item) => typeof item === "string"
                    )
                ) {
                    console.log(
                        `[ThemeBinding-Debug] 在 context.powerUserSettings.${key} 中找到潜在主题列表:`,
                        context.powerUserSettings[key]
                    );
                    themesData = context.powerUserSettings[key];
                    break;
                }
            }
        }

        // 如果仍然没有找到，尝试直接从 window.SillyTavern.getThemes() 获取
        if (
            !themesData &&
            window.SillyTavern &&
            typeof window.SillyTavern.getThemes === "function"
        ) {
            console.log(
                "[ThemeBinding-Debug] 尝试从 window.SillyTavern.getThemes() 获取主题列表..."
            );
            themesData = await window.SillyTavern.getThemes();
        }

        // 如果仍然没有找到，尝试从 window.SillyTavern.themes 获取
        if (
            !themesData &&
            window.SillyTavern &&
            Array.isArray(window.SillyTavern.themes)
        ) {
            console.log(
                "[ThemeBinding-Debug] 尝试从 window.SillyTavern.themes 获取主题列表..."
            );
            themesData = window.SillyTavern.themes;
        }

        // 如果仍然没有找到，尝试从全局 window.themes 获取
        if (!themesData && window.themes && Array.isArray(window.themes)) {
            console.log(
                "[ThemeBinding-Debug] 尝试从 window.themes 获取主题列表..."
            );
            themesData = window.themes;
        }

        if (themesData && Array.isArray(themesData)) {
            availableThemes = themesData
                .map((theme) => {
                    if (typeof theme === "string") {
                        return theme;
                    }
                    return null;
                })
                .filter(Boolean);
            console.log("[ThemeBinding-Debug] 可用主题:", availableThemes);
            return true; // 指示成功
        } else {
            console.warn(
                "[ThemeBinding-Debug] 未能从任何已知路径找到主题列表。将稍后重试。"
            );
            setTimeout(() => scanAvailableThemes(context), 1000); // 1秒后重试，并传递 context
            availableThemes = [];
            return false; // 指示失败
        }
    } catch (error) {
        console.error("[ThemeBinding-Debug] 扫描主题错误:", error);
        setTimeout(() => scanAvailableThemes(context), 1000); // 错误时也重试，并传递 context
        return false; // 指示失败
    }
}

/**
 * 填充主题下拉框
 */
async function populateThemeSelect(context) {
    // 接收 context
    const themeSelect = document.getElementById("theme-select");
    if (!themeSelect) {
        console.error("[ThemeBinding-Debug] 找不到主题选择下拉框");
        return;
    }

    themeSelect.innerHTML = '<option value="">加载中...</option>'; // 显示加载提示

    // 等待 scanAvailableThemes 成功获取主题列表
    const themesLoaded = await scanAvailableThemes(context); // 传递 context

    if (!themesLoaded || availableThemes.length === 0) {
        // 如果主题未加载或为空，显示相应提示
        console.warn("[ThemeBinding-Debug] 未找到主题。");
        themeSelect.innerHTML = '<option value="">无可用主题</option>'; // 显示无可用主题提示
        return;
    }

    themeSelect.innerHTML = ""; // 清空现有选项
    // 添加一个“不绑定”或“默认”选项
    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = "不绑定主题";
    themeSelect.appendChild(defaultOption);

    availableThemes.forEach((themeName) => {
        const option = document.createElement("option");
        option.value = themeName;
        option.textContent = themeName;
        themeSelect.appendChild(option);
    });
    console.log("[ThemeBinding-Debug] 主题下拉框填充完成");

    // 设置主题选择器的初始值
    // const context = SillyTavern.getContext(); // 移除重复获取 context
    const currentSillyTavernTheme = context.powerUserSettings?.theme;

    if (
        currentSelectedCharacterForBinding !== null &&
        characterThemeBindings[currentSelectedCharacterForBinding]
    ) {
        // 如果当前选中的角色卡有绑定主题，则选中绑定主题
        const boundTheme =
            characterThemeBindings[currentSelectedCharacterForBinding];
        if (availableThemes.includes(boundTheme)) {
            themeSelect.value = boundTheme;
        } else {
            themeSelect.value = ""; // 如果绑定主题不存在，则不绑定
        }
    } else if (
        currentSillyTavernTheme &&
        availableThemes.includes(currentSillyTavernTheme)
    ) {
        // 如果没有绑定主题，则选中 SillyTavern 当前激活的主题
        themeSelect.value = currentSillyTavernTheme;
    } else {
        themeSelect.value = ""; // 默认不绑定主题
    }
}

/**
 * 应用主题
 * @param {string} themeName - 要应用的主题名称
 */
async function applyTheme(themeName, context) {
    // 添加调用栈追踪
    console.log(`[ThemeBinding-Debug] applyTheme 被调用，主题: ${themeName}`);
    console.log(`[ThemeBinding-Debug] 当前状态 - 初始化完成: ${initializationComplete}, 全局锁: ${isThemeSwitching}`);
    console.trace(`[ThemeBinding-Debug] applyTheme 调用栈:`);
    
    // 方法1: 查找并使用SillyTavern的主题选择器
    const themeSelectors = [
        '#themes',  // 主要的主题选择器
        '#theme_name_select', 
        'select[name="theme"]',
        '.theme-selector'
    ];
    
    for (const selector of themeSelectors) {
        const themeSelect = document.querySelector(selector);
        if (themeSelect) {
            try {
                console.log(`[ThemeBinding-Debug] 找到主题选择器: ${selector}`);
                
                // 检查主题是否存在
                const themeOption = Array.from(themeSelect.options).find(option => 
                    option.value === themeName || option.textContent === themeName
                );
                
                if (!themeOption) {
                    console.warn(`[ThemeBinding-Debug] 在选择器中找不到主题: ${themeName}`);
                    continue;
                }
                
                console.log(`[ThemeBinding-Debug] 设置主题选择器值: ${themeName}`);
                themeSelect.value = themeName;
                
                // 触发change事件
                const changeEvent = new Event('change', { bubbles: true, cancelable: true });
                themeSelect.dispatchEvent(changeEvent);
                
                // 也试试input事件
                const inputEvent = new Event('input', { bubbles: true, cancelable: true });
                themeSelect.dispatchEvent(inputEvent);
                
                console.log(`[ThemeBinding-Debug] 主题 '${themeName}' 应用成功 (通过 ${selector})。`);
                
                // 显示通知
                const showNotifications = document.getElementById("show-notifications-checkbox")?.checked;
                if (showNotifications) {
                showNotification(`已切换到主题: ${themeName}`);
                }
                return true;
                
            } catch (error) {
                console.error(`[ThemeBinding-Debug] 通过选择器 ${selector} 应用主题失败:`, error);
            }
        }
    }
    
    // 方法2: 尝试使用SillyTavern的内部API
    if (window.changeTheme) {
        try {
            console.log(`[ThemeBinding-Debug] 尝试使用 window.changeTheme`);
            await window.changeTheme(themeName);
            console.log(`[ThemeBinding-Debug] 主题 '${themeName}' 应用成功 (通过 window.changeTheme)。`);
            
            const showNotifications = document.getElementById("show-notifications-checkbox")?.checked;
            if (showNotifications) {
                showNotification(`已切换到主题: ${themeName}`);
            }
            return true;
        } catch (error) {
            console.error(`[ThemeBinding-Debug] window.changeTheme 失败:`, error);
        }
    }
    
    // 方法3: 尝试使用斜杠命令
    const slashFunctions = [
        'executeSlashCommands',
        'executeSlashCommand', 
        'triggerSlash',
        'processSlashCommand'
    ];
    
    for (const funcName of slashFunctions) {
        if (typeof window[funcName] === "function") {
            try {
                console.log(`[ThemeBinding-Debug] 尝试使用 ${funcName}`);
                await window[funcName](`/theme ${themeName}`);
                console.log(`[ThemeBinding-Debug] 主题 '${themeName}' 应用成功 (通过 ${funcName})。`);
                
                const showNotifications = document.getElementById("show-notifications-checkbox")?.checked;
                if (showNotifications) {
                showNotification(`已切换到主题: ${themeName}`);
                }
                return true;
            } catch (error) {
                console.error(`[ThemeBinding-Debug] ${funcName} 失败:`, error);
            }
        }
    }
    
    console.error(`[ThemeBinding-Debug] 无法应用主题 '${themeName}'，所有方法均失败。`);
    
    // 显示错误通知
    const showNotifications = document.getElementById("show-notifications-checkbox")?.checked;
    if (showNotifications) {
        showNotification(`主题加载失败: ${themeName}`, 'error');
    }
    
    return false;
}

// 通用角色索引查找函数
async function findCharacterIndex(characterId, characters) {
    if (!characters || characters.length === 0) return -1;
    
    console.log(`[ThemeBinding-Debug] findCharacterIndex - 输入: characterId=${characterId} (类型: ${typeof characterId})`);
    console.log(`[ThemeBinding-Debug] findCharacterIndex - 角色列表长度: ${characters.length}`);
    console.log(`[ThemeBinding-Debug] findCharacterIndex - 前3个角色信息:`, characters.slice(0, 3).map(char => ({
        name: char.name,
        avatar: char.avatar,
        index: characters.indexOf(char)
    })));
    
    let matchingIndex = -1;
    
    // 方法1: 直接使用characterId作为索引（支持数字和字符串数字）
    const numericId = typeof characterId === 'string' ? parseInt(characterId, 10) : characterId;
    if (typeof numericId === 'number' && !isNaN(numericId) && numericId >= 0 && numericId < characters.length) {
        matchingIndex = numericId;
        console.log(`[ThemeBinding-Debug] findCharacterIndex - ✓ 直接索引匹配: ${matchingIndex} (${characters[matchingIndex].name})`);
    } else {
        console.log(`[ThemeBinding-Debug] findCharacterIndex - 直接索引匹配失败，characterId类型: ${typeof characterId}, 值: ${characterId}, 数字转换: ${numericId}`);
        
        // 方法2: 通过avatar字段匹配
        matchingIndex = characters.findIndex(char => 
            char.avatar === characterId || 
            char.avatar === String(characterId)
        );
        if (matchingIndex !== -1) {
            console.log(`[ThemeBinding-Debug] findCharacterIndex - ✓ avatar匹配成功: ${matchingIndex} (${characters[matchingIndex].name})`);
        } else {
            console.log(`[ThemeBinding-Debug] findCharacterIndex - avatar匹配失败，检查的值:`, characters.map(char => char.avatar));
        }
        
        // 方法3: 通过name字段匹配
        if (matchingIndex === -1) {
            matchingIndex = characters.findIndex(char => 
                char.name === characterId || 
                char.name === String(characterId)
            );
            if (matchingIndex !== -1) {
                console.log(`[ThemeBinding-Debug] findCharacterIndex - ✓ name匹配成功: ${matchingIndex} (${characters[matchingIndex].name})`);
            } else {
                console.log(`[ThemeBinding-Debug] findCharacterIndex - name匹配失败，检查的值:`, characters.map(char => char.name));
            }
        }
        
        // 方法4: 尝试模糊匹配（去除扩展名等）
        if (matchingIndex === -1) {
            const searchTerm = String(characterId).toLowerCase();
            console.log(`[ThemeBinding-Debug] findCharacterIndex - 尝试模糊匹配，搜索词: "${searchTerm}"`);
            
            matchingIndex = characters.findIndex(char => {
                const charAvatar = char.avatar?.toLowerCase() || '';
                const charName = char.name?.toLowerCase() || '';
                // 移除常见的图片扩展名进行匹配
                const cleanAvatar = charAvatar.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
                const cleanSearch = searchTerm.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
                
                const matches = charAvatar === searchTerm || 
                               charName === searchTerm ||
                               cleanAvatar === cleanSearch ||
                               charAvatar.includes(searchTerm) ||
                               charName.includes(searchTerm);
                
                if (matches) {
                    console.log(`[ThemeBinding-Debug] findCharacterIndex - 模糊匹配成功: "${searchTerm}" 匹配到 "${charName}" 或 "${charAvatar}"`);
                }
                
                return matches;
            });
            
            if (matchingIndex === -1) {
                console.log(`[ThemeBinding-Debug] findCharacterIndex - 模糊匹配也失败`);
            }
        }
    }
    
    console.log(`[ThemeBinding-Debug] findCharacterIndex - 最终结果: ${matchingIndex}`);
    return matchingIndex;
}

// 增强的角色检测函数
async function detectCurrentCharacter() {
    console.log(`[ThemeBinding-Debug] === 开始角色检测 ===`);
    
    const currentContext = SillyTavern.getContext();
    let activeCharacterId = currentContext?.characterId;
    
    console.log(`[ThemeBinding-Debug] 方法1 - context.characterId: ${activeCharacterId}`);
    
    // 方法2: 尝试从更底层的全局变量获取
    if (activeCharacterId === undefined || activeCharacterId === -1 || activeCharacterId === null) {
        try {
            // 检查 SillyTavern 的内部状态
            if (window.this_chid !== undefined && window.this_chid !== null && window.this_chid !== '') {
                activeCharacterId = window.this_chid;
                console.log(`[ThemeBinding-Debug] 方法2 - window.this_chid: ${activeCharacterId}`);
            }
        } catch (e) {
            console.log(`[ThemeBinding-Debug] 方法2 - window.this_chid 访问失败:`, e);
        }
    }
    
    // 方法3: 检查角色卡选择器的当前值
    if (activeCharacterId === undefined || activeCharacterId === -1 || activeCharacterId === null) {
        try {
            const characterSelect = document.querySelector('#character_cross_select, select[name="character"]');
            if (characterSelect && characterSelect.value) {
                activeCharacterId = characterSelect.value;
                console.log(`[ThemeBinding-Debug] 方法3 - 角色选择器value: ${activeCharacterId}`);
            }
        } catch (e) {
            console.log(`[ThemeBinding-Debug] 方法3 - 角色选择器访问失败:`, e);
        }
    }
    
    // 方法4: 检查URL参数
    if (activeCharacterId === undefined || activeCharacterId === -1 || activeCharacterId === null) {
        const urlParams = new URLSearchParams(window.location.search);
        const urlCharId = urlParams.get('char') || urlParams.get('character');
        if (urlCharId) {
            activeCharacterId = urlCharId;
            console.log(`[ThemeBinding-Debug] 方法4 - URL参数: ${activeCharacterId}`);
        }
    }
    
    // 方法5: 检查DOM中的角色名称元素
    if (activeCharacterId === undefined || activeCharacterId === -1 || activeCharacterId === null) {
        const chatSelectors = [
            '#character_name_pole',
            '.character_name',
            '[data-character-name]',
            '#rm_ch_create_block .ch_name',
            '.avatar.character_select.selected .ch_name'
        ];
        
        for (const selector of chatSelectors) {
            try {
                const element = document.querySelector(selector);
                if (element) {
                    const characterName = element.textContent?.trim() || element.dataset?.characterName?.trim();
                    if (characterName && characterName !== '' && characterName !== 'Character') {
                        activeCharacterId = characterName;
                        console.log(`[ThemeBinding-Debug] 方法5 - DOM (${selector}): ${activeCharacterId}`);
                        break;
                    }
                }
            } catch (e) {
                console.log(`[ThemeBinding-Debug] 方法5 - DOM选择器 ${selector} 失败:`, e);
            }
        }
    }
    
    // 方法6: 检查选中的角色卡元素
    if (activeCharacterId === undefined || activeCharacterId === -1 || activeCharacterId === null) {
        const charSelectors = [
            '.character_select.selected',
            '.character_select.active', 
            '.avatar.character_select.selected',
            '.character.selected'
        ];
        
        for (const selector of charSelectors) {
            try {
                const selectedChar = document.querySelector(selector);
                if (selectedChar) {
                    const charName = selectedChar.querySelector('.ch_name, .character_name')?.textContent?.trim();
                    const charAvatar = selectedChar.dataset.avatar || selectedChar.dataset.characterId;
                    activeCharacterId = charAvatar || charName;
                    if (activeCharacterId) {
                        console.log(`[ThemeBinding-Debug] 方法6 - 选中角色卡 (${selector}): ${activeCharacterId}`);
                        break;
                    }
                }
            } catch (e) {
                console.log(`[ThemeBinding-Debug] 方法6 - 角色卡选择器 ${selector} 失败:`, e);
            }
        }
    }
    
    console.log(`[ThemeBinding-Debug] === 角色检测完成，最终结果: ${activeCharacterId} ===`);
    return activeCharacterId;
}

// 填充角色卡下拉框 (恢复到之前的功能，并添加重试)
async function populateCharacterSelect(context) {
    // 接收 context
    const charSelect = document.getElementById("char-select");
    if (!charSelect) {
        console.error("[ThemeBinding-Debug] 找不到角色选择下拉框");
        return false;
    }

    // const context = SillyTavern.getContext(); // 移除重复获取 context
    const characters = context.characters;
    console.log(
        "[ThemeBinding-Debug] populateCharacterSelect 被调用，当前 characters 实际值:",
        characters
    ); // 打印实际值
    // 检查 characters 是否已加载且不为空
    if (!characters || characters.length === 0) {
        console.warn(
            "[ThemeBinding-Debug] populateCharacterSelect: 未找到角色卡，或者 SillyTavern 尚未加载完成。将显示加载提示并重试。当前 characters 长度:",
            characters?.length
        );
        console.trace(
            "[ThemeBinding-Debug] populateCharacterSelect: 调用栈 (characters 为空时):"
        ); // NEW: 添加调用栈追踪
        charSelect.innerHTML = '<option value="">加载中...</option>'; // 显示加载提示
        setTimeout(() => populateCharacterSelect(context), 1000); // 1秒后重试，并传递 context
        return false;
    }

    charSelect.innerHTML = ""; // 清空现有选项
    characters.forEach((char, index) => {
        const option = document.createElement("option");
        option.value = index;
        option.textContent = char.name;
        charSelect.appendChild(option);
    });

    console.log(
        "[ThemeBinding-Debug] populateCharacterSelect: 角色卡列表已填充。实际 characters 长度:",
        characters.length
    ); // NEW: 成功填充后的日志

    // 调试：打印角色列表和ID映射
    console.log("[ThemeBinding-Debug] characters 详细信息:");
    characters.forEach((char, index) => {
        console.log(`  [${index}] ID: ${char.avatar} | Name: ${char.name}`);
    });

    // 使用增强的角色检测
    const currentCharacterInSillyTavern = await detectCurrentCharacter();
    console.log(`[ThemeBinding-Debug] detectCurrentCharacter 返回: ${currentCharacterInSillyTavern}`);
    console.log(`[ThemeBinding-Debug] 角色ID类型: ${typeof currentCharacterInSillyTavern}`);
    
    if (
        currentCharacterInSillyTavern !== undefined &&
        currentCharacterInSillyTavern !== -1 &&
        currentCharacterInSillyTavern !== null &&
        currentCharacterInSillyTavern !== ""
    ) {
        // 尝试找到匹配的角色索引 - 增强匹配逻辑
        let matchingIndex = -1;
        
        // 方法1: 直接使用characterId作为索引
        if (typeof currentCharacterInSillyTavern === 'number' && 
            currentCharacterInSillyTavern >= 0 && 
            currentCharacterInSillyTavern < characters.length) {
            matchingIndex = currentCharacterInSillyTavern;
            console.log(`[ThemeBinding-Debug] 使用直接索引匹配: ${matchingIndex}`);
        } else {
            // 方法2: 通过avatar字段匹配（如果characterId是avatar名称）
            matchingIndex = characters.findIndex(char => 
                char.avatar === currentCharacterInSillyTavern || 
                char.avatar === String(currentCharacterInSillyTavern)
            );
            console.log(`[ThemeBinding-Debug] 通过avatar匹配结果: ${matchingIndex}`);
            
            // 方法3: 通过name字段匹配
            if (matchingIndex === -1) {
                matchingIndex = characters.findIndex(char => 
                    char.name === currentCharacterInSillyTavern || 
                    char.name === String(currentCharacterInSillyTavern)
                );
                console.log(`[ThemeBinding-Debug] 通过name匹配结果: ${matchingIndex}`);
            }
            
            // 方法4: 尝试模糊匹配（去除扩展名等）
            if (matchingIndex === -1) {
                const searchTerm = String(currentCharacterInSillyTavern).toLowerCase();
                matchingIndex = characters.findIndex(char => {
                    const charAvatar = char.avatar?.toLowerCase() || '';
                    const charName = char.name?.toLowerCase() || '';
                    // 移除常见的图片扩展名进行匹配
                    const cleanAvatar = charAvatar.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
                    const cleanSearch = searchTerm.replace(/\.(png|jpg|jpeg|gif|webp)$/i, '');
                    
                    return charAvatar === searchTerm || 
                           charName === searchTerm ||
                           cleanAvatar === cleanSearch ||
                           charAvatar.includes(searchTerm) ||
                           charName.includes(searchTerm);
                });
                console.log(`[ThemeBinding-Debug] 通过模糊匹配结果: ${matchingIndex}`);
            }
        }
        
        if (matchingIndex !== -1) {
            console.log(`[ThemeBinding-Debug] ✓ 找到匹配的角色索引: ${matchingIndex} (${characters[matchingIndex].name})`);
            charSelect.value = matchingIndex;
            currentSelectedCharacterForBinding = matchingIndex; // 使用索引而不是原始ID

            // 当角色卡被选中时，仅更新主题选择框，不应用主题
            const boundTheme = findBoundThemeForCharacter(matchingIndex, characters[matchingIndex], currentCharacterInSillyTavern);
            updateThemeSelector(boundTheme);
        } else {
            console.warn(`[ThemeBinding-Debug] ⚠ 无法找到匹配的角色，使用默认选择`);
            // 降级到默认逻辑
            selectDefaultCharacter(characters);
        }
    } else {
        console.log(`[ThemeBinding-Debug] 当前无有效角色ID，使用默认选择`);
        selectDefaultCharacter(characters);
    }
    
    console.log("[ThemeBinding-Debug] 角色卡下拉框填充完成");
    return true;
}

// 默认角色选择逻辑
function selectDefaultCharacter(characters) {
    const charSelect = document.getElementById("char-select");
    if (!charSelect || !characters || characters.length === 0) return;
    
    charSelect.value = 0; // 使用索引0
    currentSelectedCharacterForBinding = 0;
    
    // 查找第一个角色的绑定主题
    const boundTheme = findBoundThemeForCharacter(0, characters[0], null);
    updateThemeSelector(boundTheme);
    
    console.log(`[ThemeBinding-Debug] ✓ 选择默认角色: ${characters[0].name}${boundTheme ? `, 主题: ${boundTheme}` : ', 无绑定主题'}`);
}

// 多种加载方式
function tryInitialize() {
    console.log("[ThemeBinding-Debug] 尝试初始化...");

    // simpleInit 现在包含了重试机制，直接调用即可
    simpleInit();
}

// 立即执行 - 修改为等待 SillyTavern 就绪
console.log("[ThemeBinding-Debug] 准备开始初始化 (等待 DOM 就绪)...");

// 优先使用 jQuery 的 ready 事件 (如果存在)
if (window.jQuery) {
    console.log(
        "[ThemeBinding-Debug] 使用 jQuery(document).ready() 进行初始化。"
    );
    jQuery(document).ready(function () {
        tryInitialize();
    });
} else {
    // 其次使用 window.addEventListener('load') 作为 fallback
    console.warn(
        "[ThemeBinding-Debug] jQuery 不可用，将使用 window.addEventListener('load') 进行初始化。"
    );
    window.addEventListener("load", () => {
        tryInitialize();
    });
}

// 导出到全局作用域以便调试
window.ThemeBindingDebug = {
    MODULE_NAME: MODULE_NAME,
    init: simpleInit,
    version: "1.0.0-debug",
    // 调试功能
    forceSync: async () => {
        console.log("[ThemeBinding-Debug] === 手动强制同步 ===");
        const context = SillyTavern.getContext();
        const result = await syncCurrentCharacterToUI(context, true);
        console.log(`[ThemeBinding-Debug] 强制同步结果: ${result}`);
        return result;
    },
    detectCharacter: detectCurrentCharacter,
    showBindings: () => {
        console.log("[ThemeBinding-Debug] 当前所有绑定:", characterThemeBindings);
        return characterThemeBindings;
    },
    showCurrentState: () => {
        const context = SillyTavern.getContext();
        console.log("[ThemeBinding-Debug] === 当前状态 ===");
        console.log("context.characterId:", context.characterId);
        console.log("window.this_chid:", window.this_chid);
        console.log("currentSelectedCharacterForBinding:", currentSelectedCharacterForBinding);
        console.log("characters数量:", context.characters?.length);
        console.log("绑定数量:", Object.keys(characterThemeBindings).length);
        return {
            contextCharId: context.characterId,
            thisChid: window.this_chid,
            selectedForBinding: currentSelectedCharacterForBinding,
            charactersCount: context.characters?.length,
            bindingsCount: Object.keys(characterThemeBindings).length
        };
    }
};

console.log("[ThemeBinding-Debug] 脚本加载完成");
