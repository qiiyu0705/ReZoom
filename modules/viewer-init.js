// 从 viewer.js 拆出的顶层函数（W1 拆分，2026-07-28）。全局作用域，与 viewer.js 共享 window。

function showToast(msg, type) {
    const existing = document.getElementById('toast-msg');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.id = 'toast-msg';
    // 边框配色交给 CSS（.toast-success / .toast-warn / .toast-error），跟随主题。
    // 注意：不要在这里再写 transform/animation —— 会覆盖 CSS 里保留 X 居中的 toastIn 关键帧。
    el.className = (type === 'warn' || type === 'error') ? 'toast-' + type : 'toast-success';
    el.textContent = msg;
    Object.assign(el.style, {
        position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
        padding: '12px 28px', borderRadius: '10px', background: 'var(--glass-card-96)',
        backdropFilter: 'blur(12px)', color: 'var(--fg)', fontSize: '14px',
        fontWeight: '600', zIndex: '10000', boxShadow: '0 4px 24px var(--shadow-lg)',
    });
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; setTimeout(() => el.remove(), 400); }, 2500);
}

// ============================================
// 10. 初始化
// ============================================

function init() {
    // 全局未捕获异常处理
    window.addEventListener('unhandledrejection', e => {
        if (e.reason?.message?.includes('abort') || e.reason?.name === 'AbortError') return;
        console.warn('未捕获的 Promise 错误:', e.reason);
    });

    const canvas = document.getElementById('main-canvas');
    viewer = new ProteinViewer(canvas);
    viewer.start();
    setupFileUpload();
    setupDragReorder();
    buildLegend();
    updateProteinList();

    // AI 助手面板展开/收起时自动调整画布大小
    const aiPanel = document.getElementById('ai-panel');
    if (aiPanel) {
        aiPanel.addEventListener('transitionend', () => {
            if (viewer) viewer._resize();
        });
    }

    document.addEventListener('keydown', e => {
        // 重要：如果焦点在输入框/多行输入框/密码框里，跳过画布快捷键
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (e.key === '+' || e.key === '=') { viewer.zoomIn(); e.preventDefault(); }
        if (e.key === '-') { viewer.zoomOut(); e.preventDefault(); }
        if (e.key === 'Escape') { closeDetailPanel(); document.getElementById('modal-overlay').classList.remove('open'); closeAlignmentControls(); clearSelection(); }
        if (e.key === 'f' || e.key === 'F') { viewer.fitToView(); }
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
        if ((e.ctrlKey || e.metaKey) && ((e.code === 'KeyZ' && e.shiftKey) || e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); }
    });
}

// ====== 隐藏区域对话框 ======

// 应用启动入口：DOMContentLoaded 时调用 init()
// （init 定义于本文件，确保此行执行时 init 已在作用域内，规避加载顺序导致的 ReferenceError）
document.addEventListener('DOMContentLoaded', init);
