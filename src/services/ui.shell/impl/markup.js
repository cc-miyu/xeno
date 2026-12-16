/* ui.shell/impl/markup.js — 青瓷外壳：一个主角、一条主按钮、一层边框。
 * 这里只放静态结构；按钮回调都在 panel.js 里接线。
 */
// 品牌标记在顶栏和首屏各出现一次；只留一份 SVG，避免改一处漏一处。
// 快捷面板的静态壳留在首屏标记里（只有十来个节点），但 55 个动作按钮
// 仍然等第一次打开才建。这样既不把一次 50ms 的构建压在启动上，也不让
// 首次 Ctrl+K 再付一次插入整层 DOM 的成本。
const PALETTE_HTML = `
  <div class="palette" data-palette hidden aria-hidden="true">
    <div class="palette-backdrop" data-palette-backdrop></div>
    <section class="palette-card" role="dialog" aria-modal="true" aria-label="快捷操作">
      <div class="palette-search">
        <span class="palette-glyph" aria-hidden="true">⌘</span>
        <input data-palette-input type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="palette-listbox" aria-label="搜索操作" placeholder="搜索操作、页面、模型…" autocomplete="off" spellcheck="false">
        <button class="palette-close" data-palette-close type="button" aria-label="关闭快捷操作">Esc</button>
      </div>
      <div class="palette-list" id="palette-listbox" data-palette-list role="listbox" aria-label="快捷操作"></div>
      <div class="palette-empty" data-palette-empty hidden>没有匹配的操作</div>
      <div class="palette-dock" aria-label="常用动作">
        <button type="button" data-palette-prompt="read --compact" title="读页面">读页面</button>
        <button type="button" data-palette-prompt="tab list" title="标签">标签</button>
        <button type="button" data-palette-prompt="search OpenAI" title="搜索">搜索</button>
      </div>
      <div class="palette-foot"><span data-palette-count>0 个操作</span><span><kbd>↑↓</kbd> 选择</span><span><kbd>Enter</kbd> 执行</span><span><kbd>Esc</kbd> 关闭</span></div>
    </section>
  </div>
`;
export const PANEL_HTML = `
  <div class="app-bg" data-bg aria-hidden="true"></div>
  <div class="top">
    <div class="brand">
      <span class="dot idle" data-dot></span>
      <span class="mark mark-400" aria-hidden="true"></span>
      <span class="brand-text"><b>Xeno</b><small>本机 · 不上云</small></span>
    </div>
    <span class="model-wrap">
      <span class="cat" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M8.2 10.2 6.7 5.8l4.1 1.4a8.3 8.3 0 0 1 4.4 0l4.1-1.4-1.5 4.4"></path>
          <path d="M5.4 13.5a6.6 6.6 0 0 0 13.2 0"></path>
          <circle cx="9" cy="13" r=".8"></circle>
          <circle cx="15" cy="13" r=".8"></circle>
          <path d="M12 14.5v1.2M10 16.5c.7.5 1.3.7 2 .7s1.3-.2 2-.7"></path>
        </svg>
      </span>
      <select class="select" data-model title="用哪个模型" tabindex="-1" aria-hidden="true"></select>
      <button class="model-trigger" data-model-open type="button" aria-haspopup="listbox" aria-controls="model-listbox" aria-expanded="false" title="选模型">
        <span data-model-label>选模型</span>
        <i class="model-chev" aria-hidden="true"></i>
      </button>
      <div class="model-menu" data-model-menu hidden>
        <div class="model-list" id="model-listbox" data-model-list role="listbox" aria-label="模型"></div>
      </div>
    </span>
    <button class="icon-btn burger" data-gear title="设置"><i></i><i></i><i></i></button>
  </div>

  <nav class="nav" aria-label="侧栏导航">
    <button class="nav-tab on" type="button">对话</button>
    <span class="nav-spacer" aria-hidden="true"></span>
    <span class="nav-meta" data-marq aria-label="本机通道" data-relay-meta>
      <span class="marq-track" data-marq-track aria-hidden="true"><i data-relay-text></i></span>
    </span>
    <button class="palette-open" data-palette-open type="button" title="快捷操作（Ctrl+K）" aria-keyshortcuts="Control+K Meta+K"><span>⌘</span>K</button>
    <span class="read-line" data-read-line aria-hidden="true"></span>
  </nav>

  <div class="health" data-health hidden role="status" aria-live="polite"></div>

  <span class="sr-only" data-live-status aria-live="polite" aria-atomic="true"></span>

  <div class="stream" data-stream role="region" aria-label="对话内容">
    <div class="inner">
      <div class="welcome" data-welcome>
        <section class="hero" data-spotlight>
          <div class="hero-glow" aria-hidden="true"></div>
          <div class="hero-spot" aria-hidden="true"></div>
          <div class="hero-strata" aria-hidden="true"><i></i><i></i><i></i></div>
          <div class="hero-beam" aria-hidden="true"></div>
          <div class="hero-copy">
            <span class="hero-kicker" data-scramble>本机</span>
            <h2 data-typewriter aria-label="先读这一页"><span data-type-text></span><i class="write-caret" aria-hidden="true"></i></h2>
            <p>读页面、开标签、查资料。能直接做的先在本机做，需要模型的部分再走你选的线路。</p>
            <div class="page-line" data-page-line hidden aria-live="off">
              <span class="pl-k">当前页</span>
              <b data-page-title></b>
              <span class="pl-meta" data-page-meta></span>
            </div>
          </div>
          <div class="hero-rule" aria-hidden="true"><span></span></div>
          <div class="metrics" aria-label="运行概况">
            <div><b data-count="20">0</b><span>服务</span></div>
            <div><b data-count="18">0</b><span>工具</span></div>
            <div><b data-count="0">0</b><span>云存</span></div>
          </div>
        </section>
        <div class="suggest action-deck" data-action-deck aria-label="首屏动作">
          <button class="deck-card primary" type="button" data-prompt="read --compact" data-welcome-action data-deck-index="0" data-slot="0" aria-expanded="true" aria-controls="deck-body-0">
            <span class="deck-head"><i class="deck-no">&rsaquo;</i><b class="deck-title">读这一页的正文</b><i class="deck-chev" aria-hidden="true">&#8629;</i></span>
            <span class="deck-body" id="deck-body-0"><span class="deck-desc">把这一页的正文读出来，先看清内容再决定问什么。</span><span class="deck-code">read --compact</span></span>
          </button>
          <button class="deck-card" type="button" data-prompt="tab list" data-welcome-action data-deck-index="1" data-slot="1" aria-expanded="false" aria-controls="deck-body-1">
            <span class="deck-head"><i class="deck-no">&rsaquo;</i><b class="deck-title">看看开着的标签</b><i class="deck-chev" aria-hidden="true">&#8629;</i></span>
            <span class="deck-body" id="deck-body-1"><span class="deck-desc">列出当前窗口的标签，找一页不用来回翻。</span><span class="deck-code">tab list</span></span>
          </button>
          <button class="deck-card" type="button" data-prompt="search OpenAI" data-welcome-action data-deck-index="2" data-slot="-1" aria-expanded="false" aria-controls="deck-body-2">
            <span class="deck-head"><i class="deck-no">&rsaquo;</i><b class="deck-title">搜一条今天的新闻</b><i class="deck-chev" aria-hidden="true">&#8629;</i></span>
            <span class="deck-body" id="deck-body-2"><span class="deck-desc">用你选的线路搜一条今天的新闻，再把摘要带回来。</span><span class="deck-code">search OpenAI</span></span>
          </button>
        </div>
      </div>
    </div>
  </div>

  <div class="composer">
    <button class="jump" data-jump type="button" aria-hidden="true"><span aria-hidden="true">↓</span> 最新</button>
    <textarea data-input rows="1" placeholder="说说要做什么，或让我读这一页…" aria-label="输入消息" aria-describedby="composer-hint"></textarea>
    <div class="composer-bar">
      <div class="dock quick-dock" data-quick-dock aria-label="快捷动作">
        <button class="dock-btn quick on" data-quick data-quick-prompt="read --compact" type="button" title="读页面" aria-label="读页面">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h5l3 3v8H4z"></path><path d="M9 2.5v3h3"></path><path d="M6 8.5h4M6 11h4"></path></svg>
          <span>读页面</span>
        </button>
        <button class="dock-btn quick" data-quick data-quick-prompt="tab list" type="button" title="标签" aria-label="标签">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h5l6 6-5 5-6-6z"></path><circle cx="5.5" cy="6.5" r=".9"></circle></svg>
          <span>标签</span>
        </button>
        <button class="dock-btn quick" data-quick data-quick-prompt="search OpenAI" type="button" title="搜索" aria-label="搜索">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"></circle><path d="M10.2 10.2 13 13"></path></svg>
          <span>搜索</span>
        </button>
        <button class="dock-btn quick" data-quick data-vision type="button" title="截当前页面并分析" aria-label="识屏分析">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2.5H3.5A1 1 0 0 0 2.5 3.5v2M10.5 2.5h2a1 1 0 0 1 1 1v2M5.5 13.5h-2a1 1 0 0 1-1-1v-2M10.5 13.5h2a1 1 0 0 0 1-1v-2"></path><circle cx="8" cy="8" r="2.2"></circle></svg>
          <span>识屏</span>
        </button>
        <button class="dock-btn quick" data-quick data-dock-settings type="button" title="设置" aria-label="打开设置">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h3M8 4.5h5.5M2.5 11.5h5.5M10.5 11.5h3"></path><circle cx="6.7" cy="4.5" r="1.4"></circle><circle cx="9.3" cy="11.5" r="1.4"></circle></svg>
          <span>设置</span>
        </button>
      </div>
      <span class="hint" id="composer-hint" data-hint title="Enter 发送 · Shift+Enter 换行">Enter 发送</span>
      <button class="send round" data-send data-magnetic type="button" aria-label="发送" title="发送">
        <svg class="send-arrow" viewBox="0 0 16 16" aria-hidden="true"><defs><linearGradient id="ink-g" x1="0.14" y1="0.12" x2="0.9" y2="0.9"><stop offset="0" stop-color="#ffffff"></stop><stop offset=".55" stop-color="#f6fffc"></stop><stop offset="1" stop-color="#dff6ee"></stop></linearGradient><linearGradient id="s1" gradientUnits="userSpaceOnUse" x1="6.0" y1="8.0" x2="1.5" y2="14.1"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"></stop><stop offset=".45" stop-color="#ffffff" stop-opacity=".45"></stop><stop offset=".8" stop-color="#ffffff" stop-opacity=".12"></stop><stop offset="1" stop-color="#ffffff" stop-opacity="0"></stop></linearGradient><linearGradient id="s2" gradientUnits="userSpaceOnUse" x1="2.4" y1="12.0" x2="0.4" y2="14.9"><stop offset="0" stop-color="#ffffff" stop-opacity=".62"></stop><stop offset=".6" stop-color="#ffffff" stop-opacity=".2"></stop><stop offset="1" stop-color="#ffffff" stop-opacity="0"></stop></linearGradient><linearGradient id="s3" gradientUnits="userSpaceOnUse" x1="2.5" y1="4.0" x2="0.5" y2="7.4"><stop offset="0" stop-color="#ffffff" stop-opacity=".5"></stop><stop offset=".6" stop-color="#ffffff" stop-opacity=".14"></stop><stop offset="1" stop-color="#ffffff" stop-opacity="0"></stop></linearGradient><filter id="sb" x="-6" y="-6" width="28" height="28"><feGaussianBlur stdDeviation="0.28"></feGaussianBlur></filter></defs><path fill="none" filter="url(#sb)" stroke="url(#s1)" stroke-width=".5" stroke-linecap="round" d="M5.95 8.05Q4.0 10.3 1.6 14.0"></path><path fill="none" filter="url(#sb)" stroke="url(#s2)" stroke-width=".36" stroke-linecap="round" d="M2.3 11.9Q1.5 13.2 0.45 14.8"></path><path fill="none" filter="url(#sb)" stroke="url(#s3)" stroke-width=".26" stroke-linecap="round" d="M2.35 4.05Q1.2 5.6 0.5 7.3"></path><path fill="url(#ink-g)" d="M2.2 3.5 13.3 7.78 2.2 12.5 5.9 8Z"></path></svg>
        <span class="send-stop" aria-hidden="true">■</span>
      </button>
    </div>
  </div>

  ${PALETTE_HTML}

  <div class="toast-stack" data-toast-stack aria-live="polite" aria-atomic="false"></div>

  <div class="foot">
    <span class="foot-keys">Alt+M</span>
    <span class="foot-star" aria-hidden="true"></span>
    <button class="foot-motion" type="button" data-motion-open title="打开 21 种动效官方页（新标签）"><span class="fm-k">官网</span> 动效 21 <span aria-hidden="true">↗</span></button>
    <span class="foot-version">Xeno <b data-version>—</b><span class="foot-tag"> · 少一点装饰，多一点秩序</span></span>
  </div>
`;

