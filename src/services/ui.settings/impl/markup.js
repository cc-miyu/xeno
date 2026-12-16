// 设置面板的结构单独放，改文案不动逻辑。
export const SETTINGS_HTML = `
    <div class="grab" data-grab title="往下拖就能关"><i></i></div>
    <div class="head">
      <span>设置</span>
      <button class="icon-btn" data-close title="关掉">✕</button>
    </div>
    <div class="tabs" data-tabs>
      <span class="ind" data-ind></span>
      <button class="tab on" data-tab="keys">钥匙</button>
      <button class="tab" data-tab="pool">模型</button>
      <button class="tab" data-tab="feel">手感</button>
    </div>
    <div class="body">
      <section class="pane on" data-pane="keys">
        <div data-key-fields></div>
        <p class="note">纯云端：填智谱钥匙 / 讯飞钥匙 / Zen 钥匙 / OpenRouter 钥匙，本机地址/密码两行留空。本机 OpenCode 才填后两项；安装器不会把本机密码写进扩展，首次要在这里手填。</p>
      </section>

      <section class="pane" data-pane="pool">
        <div class="field">
          <label>模型池（只勾你真要用的）</label>
          <div class="pool-scroll"><div class="pool" data-pool></div></div>
        </div>
        <div class="field">
          <label>等多久算太久</label>
          <div class="slider">
            <input type="range" min="0" max="3" step="0.01" data-k="waitIndex">
            <span class="val" data-val></span>
          </div>
        </div>
        <div class="field">
          <label>候选模型数（主 + 备用）</label>
          <div class="slider">
            <input type="range" min="1" max="4" step="0.01" data-k="candidates">
            <span class="val" data-val2></span>
          </div>
        </div>
        <p class="note">这里只列免费模型：智谱的免费 FLASH 系列 + 讯飞 Spark 1.7B + OpenCode 本地/Zen 的免费池 + OpenRouter 免费池。付费模型不会出现。候选大于 1 时主备在 0ms 同时起跑，谁先出正文谁留下，另一条物理取消；最多 2 条活动。</p>
      </section>

      <section class="pane" data-pane="feel">
        <div class="field switch-row">
          <label>把思考过程显示出来</label>
          <button class="jelly" data-k="showThink" role="switch" aria-checked="true" title="开/关"><i></i></button>
        </div>
        <div class="field switch-row">
          <label>让模型先思考（慢一点，稳一点）</label>
          <button class="jelly" data-k="think" role="switch" aria-checked="false" title="开/关"><i></i></button>
        </div>
        <div class="field switch-row">
          <label>输入时预热缓存（首字更快）</label>
          <button class="jelly" data-k="prewarm" role="switch" aria-checked="true" title="开/关"><i></i></button>
        </div>
        <div class="field switch-row">
          <label>显式 miyu 命令本地直执行</label>
          <button class="jelly" data-k="localFast" role="switch" aria-checked="true" title="开/关"><i></i></button>
        </div>
        <div class="field">
          <label>核显图像路径</label>
          <span class="note" data-gpu-status>待探测：第一次识屏/打开设置时检查 WebGL</span>
        </div>
        <p class="note">备用只在主模型失败、首字超时或中途静默时接上；秒回模式下主备 0ms 同时起跑，先出正文者赢，另一条物理取消。界面不跑无限动画，流式更新降到约 20fps。截图缩放/灰度走核显 fragment shader；WebGL 不可用时回退 Canvas2D，不会把软件渲染写成核显。</p>
      </section>
    </div>
    <div class="row">
      <button class="send" data-save>保存</button>
      <span class="saved" data-saved>已保存</span>
    </div>
  `;;
