const { Plugin, PluginSettingTab, Setting, Notice, MarkdownView, requestUrl } = require('obsidian');

// Providers implement recognize(imageDataUrl, note) and return LaTeX without delimiters.
class DeepSeekProvider {
  constructor(apiKey) { this.apiKey = apiKey; }
  async recognize(image, note) {
    const response = await requestUrl({
      url: 'https://api.deepseek.com/chat/completions', method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'deepseek-flash', thinking: { type: 'disabled' }, messages: [{ role: 'user', content: [
        { type: 'text', text: 'Transcribe the mathematical expression in this image faithfully into LaTeX. Return only the LaTeX source, without markdown fences, dollar signs, delimiters or commentary. Do not solve or modify it.' + (note ? '\nUser instructions: ' + note : '') },
        { type: 'image_url', image_url: { url: image } }
      ] }] })
    });
    const result = response.json?.choices?.[0]?.message?.content;
    if (typeof result !== 'string' || !result.trim()) throw new Error('API 未返回公式');
    return result.trim().replace(/^```(?:latex|tex)?\s*/i, '').replace(/\s*```$/, '').trim().replace(/^\$\$([\s\S]*?)\$\$$/, '$1').replace(/^\$([^$]*)\$$/, '$1').trim();
  }
}
class FormulaPanel {
  constructor(app, plugin, view) {
    this.app = app; this.plugin = plugin; this.view = view; this.editor = view.editor;
    this.file = view.file; this.snapshot = this.editor.getValue();
    this.from = this.editor.getCursor('from'); this.to = this.editor.getCursor('to');
    this.image = null; this.busy = false; this.closed = false;
  }
  open() {
    const doc = this.view.containerEl.ownerDocument;
    this.contentEl = doc.createElement('div');
    const contentEl = this.contentEl; contentEl.addClass('image-to-latex');
    contentEl.setAttribute('role', 'dialog'); contentEl.setAttribute('aria-label', '图片转 LaTeX');
    doc.body.appendChild(contentEl);
    const cm = this.editor.cm;
    let rect = null;
    try { if (cm) rect = cm.coordsAtPos(cm.state.selection.main.head); } catch (_) {}
    if (!rect) rect = this.view.containerEl.getBoundingClientRect();
    const win = doc.defaultView;
    const width = Math.min(360, win.innerWidth - 16);
    contentEl.style.width = `${width}px`;
    contentEl.style.left = `${Math.max(8, Math.min(rect.left, win.innerWidth - width - 8))}px`;
    contentEl.style.top = `${Math.max(8, Math.min(rect.bottom + 5, win.innerHeight - 320))}px`;
    const header = contentEl.createDiv({ cls: 'image-to-latex-header' });
    header.createEl('div', { text: '图片转 LaTeX', cls: 'image-to-latex-title' });
    const closeButton = header.createEl('button', { text: '×', attr: { 'aria-label': '关闭' } });
    closeButton.addEventListener('click', () => this.close());
    contentEl.createEl('p', { text: '按 Ctrl+V 粘贴公式图片，然后选择公式格式。' });
    this.status = contentEl.createEl('p', { text: '尚未粘贴图片', cls: 'image-to-latex-status' });
    this.preview = contentEl.createEl('img', { cls: 'image-to-latex-preview' });
    const choices = contentEl.createDiv({ cls: 'image-to-latex-choices' });
    const inline = choices.createEl('label'); this.inline = inline.createEl('input', { type: 'radio' });
    this.inline.name = 'formula-format'; this.inline.checked = true; inline.appendText(' 行内公式');
    const block = choices.createEl('label'); this.block = block.createEl('input', { type: 'radio' });
    this.block.name = 'formula-format'; block.appendText(' 独立公式');
    this.note = contentEl.createEl('input', { type: 'text', cls: 'image-to-latex-note', attr: { placeholder: '给 AI 的备注（可选）', 'aria-label': '给 AI 的备注（可选）' } });
    contentEl.createEl('p', { text: 'Tab 切换控件，方向键选择格式；Enter 识别；Esc 关闭。' });
    this.button = contentEl.createEl('button', { text: '识别并插入', cls: 'mod-cta' });
    this.button.addEventListener('click', () => this.submit());
    this.result = contentEl.createEl('textarea', { cls: 'image-to-latex-result', attr: { 'aria-label': '识别结果，可复制', readonly: 'true' } });
    this.result.hidden = true;
    this.pasteHandler = e => this.paste(e); this.keyHandler = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
      if (e.key === 'Enter' && !e.isComposing && e.target !== this.result) { e.preventDefault(); this.submit(); }
    };
    contentEl.addEventListener('paste', this.pasteHandler);
    contentEl.addEventListener('keydown', this.keyHandler);
    this.note.focus();
  }
  paste(e) {
    const item = Array.from(e.clipboardData?.items || []).find(i => /^image\/(png|jpeg|gif|webp)$/.test(i.type));
    if (!item) return;
    e.preventDefault(); const file = item.getAsFile(); if (!file) return;
    if (file.size > 32 * 1024 * 1024) { this.status.setText('图片超过 32 MiB，请缩小后重试。'); return; }
    const reader = new FileReader(); reader.onload = () => { this.image = reader.result; this.preview.src = this.image; this.status.setText('图片已粘贴，可以开始识别。'); };
    reader.onerror = () => this.status.setText('无法读取图片，请重试。'); reader.readAsDataURL(file);
  }
  async submit() {
    if (this.busy) return;
    if (!this.image) { this.status.setText('请先粘贴图片。'); return; }
    if (!this.plugin.settings.apiKey.trim()) { this.status.setText('请先在插件设置中填写 DeepSeek API Key。'); return; }
    const formatBlock = this.block.checked; this.busy = true; this.button.disabled = true; this.status.setText('正在识别，请稍候……');
    try {
      const latex = await this.plugin.createProvider().recognize(this.image, this.note.value.trim());
      const formatted = formatBlock ? `$$\n${latex}\n$$` : `$${latex}$`;
      if (this.closed) return;
      if (this.view.file !== this.file || this.view.editor !== this.editor || this.editor.getValue() !== this.snapshot) {
        this.status.setText('原笔记已变化，未自动插入。请复制下方结果。'); this.result.value = formatted; this.result.hidden = false; this.result.focus(); this.result.select(); return;
      }
      this.editor.replaceRange(formatted, this.from, this.to); this.close(); new Notice('公式已插入');
    } catch (err) { if (!this.closed) this.status.setText(`识别失败：${err.message || '请检查网络和 API Key'}`); }
    finally { this.busy = false; this.button.disabled = false; }
  }
  close() { if (this.closed) return; this.closed = true; this.contentEl.remove(); if (this.plugin.panel === this) this.plugin.panel = null; this.editor.focus(); }
}
class SettingsTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName('DeepSeek API Key').setDesc('图片将发送至 DeepSeek 识别；密钥保存在本地插件配置中。').addText(t => {
      t.inputEl.type = 'password'; t.setPlaceholder('sk-…').setValue(this.plugin.settings.apiKey).onChange(async value => { this.plugin.settings.apiKey = value; await this.plugin.saveData(this.plugin.settings); });
    });
  }
}
module.exports = class ImageToLatexPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({ apiKey: '' }, await this.loadData());
    this.addSettingTab(new SettingsTab(this.app, this));
    this.addCommand({ id: 'paste-formula', name: '粘贴图片并转换为 LaTeX', hotkeys: [{ modifiers: ['Alt'], key: 'f' }], editorCallback: (editor, view) => {
      if (!(view instanceof MarkdownView) || !view.file) { new Notice('请先打开可编辑的笔记'); return; }
      if (this.panel) this.panel.close();
      this.panel = new FormulaPanel(this.app, this, view); this.panel.open();
    } });
  }
  onunload() { if (this.panel) this.panel.close(); }
  createProvider() { return new DeepSeekProvider(this.settings.apiKey.trim()); }
};
