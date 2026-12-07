const { Plugin, PluginSettingTab, Setting, Notice, MarkdownView, requestUrl } = require('obsidian');

// Providers implement recognize(imageDataUrl, note) and return LaTeX without delimiters.
class DeepSeekProvider {
  constructor(apiKey) { this.apiKey = apiKey; }
  async generate(mode, image, note) {
    const prompts = {
      formula: 'Transcribe the mathematical expression faithfully into LaTeX. Return only LaTeX source without markdown fences or math delimiters. Do not solve it.',
      question: 'Transcribe the exercise faithfully in Chinese or its original language, without solving. Use Obsidian Markdown and LaTeX math. If there are diagrams needed for the exercise, identify each diagram in the original image. Return ONLY valid JSON: {"markdown":"exercise text with [[FIGURE_1]], [[FIGURE_2]] placeholders", "figures":[{"x":0,"y":0,"width":1000,"height":1000}]}. Coordinates are integer proportions 0 to 1000 of the original image, bounding boxes around diagrams only. Use an empty figures array if there is no diagram. Do not omit figures or invent content.',
      chat: 'Answer the user request in clean Obsidian-compatible Markdown. Return only the requested content without an outer Markdown code fence.'
    };
    const parts = [{ type: 'text', text: prompts[mode] + (note ? '\nUser instructions: ' + note : '') }];
    if (image) parts.push({ type: 'image_url', image_url: { url: image } });
    const response = await requestUrl({ url: 'https://api.deepseek.com/chat/completions', method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'deepseek-flash', thinking: { type: 'disabled' }, messages: [{ role: 'user', content: parts }] }) });
    const result = response.json?.choices?.[0]?.message?.content;
    if (typeof result !== 'string' || !result.trim()) throw new Error('API 未返回内容');
    return result.trim();
  }

}
class FormulaPanel {
  constructor(app, plugin, view, mode) {
    this.mode = mode; this.app = app; this.plugin = plugin; this.view = view; this.editor = view.editor;
    this.file = view.file; this.snapshot = this.editor.getValue();
    this.from = this.editor.getCursor('from'); this.to = this.editor.getCursor('to');
    this.image = null; this.busy = false; this.closed = false;
  }
  open() {
    const doc = this.view.containerEl.ownerDocument;
    this.contentEl = doc.createElement('div');
    const contentEl = this.contentEl; contentEl.addClass('image-to-latex');
    contentEl.setAttribute('role', 'dialog'); contentEl.setAttribute('aria-label', 'AI 插入');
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
    header.createEl('div', { text: {formula:'图片转公式', question:'图片转题目', chat:'AI 自由指令'}[this.mode], cls: 'image-to-latex-title' });
    const closeButton = header.createEl('button', { text: '×', attr: { 'aria-label': '关闭' } });
    closeButton.addEventListener('click', () => this.close());
    contentEl.createEl('p', { text: this.mode === 'chat' ? '输入指令，可选粘贴图片。' : '按 Ctrl+V 粘贴图片。' });
    this.status = contentEl.createEl('p', { text: '尚未粘贴图片', cls: 'image-to-latex-status' });
    this.preview = contentEl.createEl('img', { cls: 'image-to-latex-preview' });
    const choices = contentEl.createDiv({ cls: 'image-to-latex-choices' }); choices.hidden = this.mode !== 'formula';
    const inline = choices.createEl('label'); this.inline = inline.createEl('input', { type: 'radio' });
    this.inline.name = 'formula-format'; this.inline.checked = true; inline.appendText(' 行内公式');
    const block = choices.createEl('label'); this.block = block.createEl('input', { type: 'radio' });
    this.block.name = 'formula-format'; block.appendText(' 独立公式');
    this.note = contentEl.createEl('input', { type: 'text', cls: 'image-to-latex-note', attr: { placeholder: this.mode === 'chat' ? '输入指令（必填）' : '给 AI 的备注（可选）', 'aria-label': '给 AI 的备注（可选）' } });
    contentEl.createEl('p', { text: this.mode === 'formula' ? 'Alt+1 行内，Alt+2 独立；Enter 识别；Esc 关闭。' : 'Enter 生成；Esc 关闭。' });
    this.button = contentEl.createEl('button', { text: '识别并插入', cls: 'mod-cta' });
    this.button.addEventListener('click', () => this.submit());
    this.result = contentEl.createEl('textarea', { cls: 'image-to-latex-result', attr: { 'aria-label': '识别结果，可复制', readonly: 'true' } });
    this.result.hidden = true;
    this.pasteHandler = e => this.paste(e); this.keyHandler = e => {
      if (this.mode === 'formula' && e.altKey && (e.key === '1' || e.key === '2')) { e.preventDefault(); e.stopPropagation(); this.inline.checked = e.key === '1'; this.block.checked = e.key === '2'; return; }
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
    if (this.mode !== 'chat' && !this.image) { this.status.setText('请先粘贴图片。'); return; }
    if (this.mode === 'chat' && !this.note.value.trim()) { this.status.setText('请输入指令。'); return; }
    if (!this.plugin.settings.apiKey.trim()) { this.status.setText('请先在插件设置中填写 DeepSeek API Key。'); return; }
    const formatBlock = this.block.checked; this.busy = true; this.button.disabled = true; this.status.setText('正在识别，请稍候……');
    try {
      let output = await this.plugin.createProvider().generate(this.mode, this.image, this.note.value.trim());
      if (this.closed) return;
      let formatted;
      if (this.mode === 'formula') {
        const latex = output.replace(/^```(?:latex|tex)?\s*/i, '').replace(/\s*```$/, '').trim().replace(/^\$\$([\s\S]*?)\$\$$/, '$1').replace(/^\$([^$]*)\$$/, '$1').trim();
        formatted = formatBlock ? `$$\n${latex}\n$$` : `$${latex}$`;
      } else if (this.mode === 'question') {
        const clean = output.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        let data; try { data = JSON.parse(clean); } catch (_) { throw new Error('题目识别结果格式不正确，请重试'); }
        if (typeof data.markdown !== 'string' || !Array.isArray(data.figures)) throw new Error('题目识别结果不完整，请重试');
        if (this.view.file !== this.file || this.view.editor !== this.editor || this.editor.getValue() !== this.snapshot) throw new Error('原笔记已变化，请重新打开面板');
        let body = data.markdown.trim();
        for (let i = 0; i < data.figures.length; i++) {
          const marker = `[[FIGURE_${i+1}]]`;
          if (!body.includes(marker)) throw new Error('题图位置不完整，请重试');
          const path = await this.saveFigure(data.figures[i]);
          body = body.split(marker).join(`![[${path}]]`);
        }
        if (/\[\[FIGURE_\d+\]\]/.test(body)) throw new Error('题图位置不完整，请重试');
        formatted = '[!question]\n' + body.split(/\r?\n/).map(line => '> ' + line).join('\n');
        formatted = '> ' + formatted;
      } else formatted = output;

      if (this.closed) return;
      if (this.view.file !== this.file || this.view.editor !== this.editor || this.editor.getValue() !== this.snapshot) {
        this.status.setText('原笔记已变化，未自动插入。请复制下方结果。'); this.result.value = formatted; this.result.hidden = false; this.result.focus(); this.result.select(); return;
      }
      this.editor.replaceRange(formatted, this.from, this.to); this.close(); new Notice('公式已插入');
    } catch (err) { if (!this.closed) this.status.setText(`识别失败：${err.message || '请检查网络和 API Key'}`); }
    finally { this.busy = false; this.button.disabled = false; }
  }
  async saveFigure(box) {
    const { x, y, width, height } = box;
    if (![x,y,width,height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1000 || y + height > 1000) throw new Error('题图裁剪坐标无效，请重试');
    const image = new Image(); image.src = this.image; await image.decode();
    const canvas = this.contentEl.ownerDocument.createElement('canvas');
    const sx = Math.floor(x * image.naturalWidth / 1000), sy = Math.floor(y * image.naturalHeight / 1000);
    canvas.width = Math.max(1, Math.ceil(width * image.naturalWidth / 1000)); canvas.height = Math.max(1, Math.ceil(height * image.naturalHeight / 1000));
    canvas.getContext('2d').drawImage(image, sx, sy, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('无法裁剪题图');
    if (!this.app.vault.getAbstractFileByPath('Attachments')) await this.app.vault.createFolder('Attachments');
    const path = `Attachments/question-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.png`;
    await this.app.vault.createBinary(path, await blob.arrayBuffer()); return path;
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
    for (const [id, name, key, mode] of [
      ['paste-formula', '粘贴图片并转换为 LaTeX', 'f', 'formula'],
      ['paste-question', '粘贴图片并插入题目', 'p', 'question'],
      ['ask-ai', 'AI 自由指令', 'c', 'chat']
    ]) this.addCommand({ id, name, hotkeys: [{ modifiers: ['Alt'], key }], editorCallback: (editor, view) => {
      if (!(view instanceof MarkdownView) || !view.file) { new Notice('请先打开可编辑的笔记'); return; }
      if (this.panel) this.panel.close();
      this.panel = new FormulaPanel(this.app, this, view, mode); this.panel.open();
    } });
  }
  onunload() { if (this.panel) this.panel.close(); }
  createProvider() { return new DeepSeekProvider(this.settings.apiKey.trim()); }
};
