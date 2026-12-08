// Embedded stone module; source is kept in stone.js.
const { StonePanel } = (() => {
const { requestUrl, Notice } = require('obsidian');
const BASE = 'https://www.shitpool.click';

function convertText(text) {
  return text.replace(/\\textbf\{([^{}]*)\}/g, '**$1**')
    .replace(/\\par\b\s*/g, '\n\n')
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, math) => `$${math}$`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math) => `$$\n${math}\n$$`);
}
function callout(stem, source, id) {
  const body = convertText(stem).trim();
  return `> [!question] ${source ? source.replace(/[\r\n]/g, ' ') : '石库题目'}\n` + body.split(/\r?\n/).map(line => '> ' + line).join('\n') + `\n>\n> 来源：[石库 #${id}](${BASE}/questions/${id})`;
}
function protectImages(stem) {
  if (/STONEIMAGEPLACEHOLDER\d+END/.test(stem)) throw new Error('题目包含保留标记，无法安全处理');
  const images = [];
  const text = stem.replace(/!\[\[Attachments\/shit-pool-[a-zA-Z0-9_.-]+\]\]/g, value => {
    const marker = `STONEIMAGEPLACEHOLDER${images.length}END`;
    images.push({ marker, value }); return marker;
  });
  return { text, images };
}
function restoreImages(text, images) {
  for (const image of images) {
    if (text.split(image.marker).length !== 2) throw new Error('AI 改动了题图标记，请重试');
    text = text.replace(image.marker, () => image.value);
  }
  if (/STONEIMAGEPLACEHOLDER\d+END/.test(text)) throw new Error('AI 返回了多余题图标记，请重试');
  return text;
}
class StonePanel {
  constructor(app, plugin, view) {
    this.app = app; this.plugin = plugin; this.view = view; this.editor = view.editor;
    this.file = view.file; this.snapshot = this.editor.getValue(); this.from = this.editor.getCursor('from'); this.to = this.editor.getCursor('to');
    this.page = 1; this.index = 0; this.sequence = 0; this.items = []; this.closed = false; this.busy = false;
  }
  open() {
    const doc = this.view.containerEl.ownerDocument, win = doc.defaultView;
    this.el = doc.createElement('div'); this.el.addClass('image-to-latex', 'stone-panel'); this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-label', '搜索石库'); doc.body.appendChild(this.el);
    let rect; try { const cm = this.editor.cm; rect = cm.coordsAtPos(cm.state.selection.main.head); } catch (_) {}
    if (!rect) rect = this.view.containerEl.getBoundingClientRect();
    const width = Math.min(460, win.innerWidth - 16); this.el.style.width = `${width}px`; this.el.style.left = `${Math.max(8, Math.min(rect.left, win.innerWidth-width-8))}px`; this.el.style.top = `${Math.max(8, Math.min(rect.bottom+5, win.innerHeight-340))}px`;
    const header = this.el.createDiv({cls:'image-to-latex-header'}); header.createEl('strong',{text:'搜索石库'});
    const close = header.createEl('button',{text:'×',attr:{'aria-label':'关闭'}}); close.addEventListener('click',()=>this.close());
    this.input = this.el.createEl('input',{type:'search',cls:'image-to-latex-note',attr:{placeholder:'输入题干或来源关键词，或题目 ID','aria-label':'搜索石库'}});
    this.status = this.el.createEl('p',{text:'输入关键词开始搜索。'}); this.list = this.el.createDiv({cls:'stone-results'}); this.list.setAttribute('role','listbox');
    this.el.createEl('p',{text:'↑↓ 选择，Enter 插入，PageUp/PageDown 翻页，Esc 关闭。'});
    this.input.addEventListener('input',()=>{ this.page=1; this.sequence++; this.items=[]; this.render(); clearTimeout(this.timer); this.timer=setTimeout(()=>this.search(),300); });
    this.el.addEventListener('keydown',e=>{
      if(e.isComposing) return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close();}
      else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(this.items.length){this.index=(this.index+(e.key==='ArrowDown'?1:-1)+this.items.length)%this.items.length;this.render();}}
      else if(e.key==='Enter'){e.preventDefault();if(this.items.length)this.insert(this.items[this.index]);}
      else if(e.key==='PageDown'||e.key==='PageUp'){e.preventDefault();const p=this.page+(e.key==='PageDown'?1:-1);if(p>=1 && (e.key==='PageUp'||this.page*10<this.total)){this.page=p;this.search();}}
    }); this.input.focus();
  }
  async search() {
    const q=this.input.value.trim(), seq=++this.sequence; this.items=[]; this.render();
    if(!q){this.status.setText('输入关键词开始搜索。');return;}
    this.status.setText('正在搜索……');
    try {
      let data;
      if (/^#?\d+$/.test(q)) { const id=q.replace('#',''); try { const res=await requestUrl({url:`${BASE}/api/questions/${id}`}); data={items:[res.json],total:1}; } catch(e) { if(e.status===404) data={items:[],total:0}; else throw e; } }
      else { const res=await requestUrl({url:`${BASE}/api/questions?q=${encodeURIComponent(q)}&page=${this.page}`}); data=res.json; }
      if(this.closed||seq!==this.sequence)return;
      if(!Array.isArray(data.items))throw new Error('返回格式不正确');
      this.items=data.items.filter(item=>Number.isSafeInteger(item.id)&&typeof item.stem==='string'); this.total=data.total||0; this.index=0; this.render(); this.status.setText(`第 ${this.page} 页，共 ${this.total} 条。`);
    } catch(e){if(!this.closed&&seq===this.sequence)this.status.setText(`搜索失败：${e.message||'请检查网络'}`);}
  }
  render() {
    this.list.empty(); this.items.forEach((item,i)=>{const row=this.list.createDiv({cls:'stone-result'}); row.setAttribute('role','option'); row.setAttribute('aria-selected',String(i===this.index));
      row.createEl('div',{text:`#${item.id} ${item.source||'无来源'}`}); row.createEl('small',{text:item.stem.replace(/\s+/g,' ').slice(0,140)});
      row.addEventListener('mouseenter',()=>{if(this.index!==i){this.index=i;this.render();}}); row.addEventListener('mousedown',e=>{e.preventDefault();this.insert(item);}); });
    const selected=this.list.children[this.index]; if(selected) selected.scrollIntoView({block:'nearest'});
  }
  async insert(item) {
    if(this.busy)return;
    if (!this.plugin.settings.apiKey.trim()) { this.status.setText('请先在插件设置中填写 DeepSeek API Key，后处理需要调用模型。'); return; }
    this.busy=true; this.status.setText('正在读取题目及题图……');
    try {
      const result=await requestUrl({url:`${BASE}/api/questions/${item.id}`}); let stem=result.json.stem;
      if(typeof stem!=='string')throw new Error('题目内容无效');
      const pattern=/\\includegraphics(?:\[[^\]]*\])?\{images\/([a-zA-Z0-9_.-]+)\}/g;
      const names=[...new Set([...stem.matchAll(pattern)].map(m=>m[1]))];
      if(/\\includegraphics/.test(stem.replace(pattern,'')))throw new Error('题目包含不支持的图片引用，未插入');
      for(const name of names){
        if(!/^[a-zA-Z0-9_-]+\.(?:png|jpe?g)$/i.test(name))throw new Error('不支持的题图文件名');
        const image=await requestUrl({url:`${BASE}/api/images/${encodeURIComponent(name)}`});
        if(!this.app.vault.getAbstractFileByPath('Attachments'))await this.app.vault.createFolder('Attachments');
        const path=`Attachments/shit-pool-${name}`;
        const existing=this.app.vault.getAbstractFileByPath(path);
        if(existing) { const previous=new Uint8Array(await this.app.vault.readBinary(existing)), incoming=new Uint8Array(image.arrayBuffer); if(previous.length!==incoming.length||previous.some((b,i)=>b!==incoming[i])) throw new Error('本地题图文件名冲突，未覆盖'); }
        else await this.app.vault.createBinary(path,image.arrayBuffer);
        stem=stem.replace(pattern,(match,n)=>n===name?`![[${path}]]`:match);
      }
      if(this.closed)return;
      this.status.setText('正在使用 DeepSeek 整理题目格式……');
      const protectedStem = protectImages(stem);
      const cleaned = await this.plugin.createProvider().generate('stone', null, protectedStem.text);
      if(this.closed)return;
      stem = restoreImages(cleaned.trim().replace(/^```(?:markdown|md)?\s*\n/i, '').replace(/\n```\s*$/, '').trim(), protectedStem.images);
      if(!stem)throw new Error('AI 返回了空题目');
      const output=callout(stem,result.json.source,item.id);
      if(this.closed)return;
      if(this.view.file!==this.file||this.view.editor!==this.editor||this.editor.getValue()!==this.snapshot){this.status.setText('原笔记已变化，未插入。请复制下方内容。');const area=this.el.createEl('textarea',{cls:'image-to-latex-result'});area.value=output;area.focus();area.select();return;}
      this.editor.replaceRange(output,this.from,this.to);this.close();new Notice('石库题目已插入');
    }catch(e){if(!this.closed)this.status.setText(`插入失败：${e.message||'请检查网络'}`);}finally{this.busy=false;}
  }
  close(){if(this.closed)return;this.closed=true;clearTimeout(this.timer);this.sequence++;this.el.remove();if(this.plugin.panel===this)this.plugin.panel=null;this.editor.focus();}
}
return {StonePanel,convertText,callout,protectImages,restoreImages};

})();
const { Plugin, PluginSettingTab, Setting, Notice, MarkdownView, requestUrl } = require('obsidian');

// Providers implement recognize(imageDataUrl, note) and return LaTeX without delimiters.
class DeepSeekProvider {
  constructor(apiKey) { this.apiKey = apiKey; }
  async generate(mode, image, note) {
    const prompts = {
      stone: 'Convert the following question from TeX to clean Obsidian Markdown. Preserve every word, mathematical meaning, numbers, choices and formulas exactly; never answer, solve, summarize or invent content. Keep math expressions in $...$ or $$...$$, convert text-mode formatting and layout commands to Markdown, remove unsupported layout-only TeX commands without deleting their contents. Keep every STONEIMAGEPLACEHOLDER marker exactly once at its original position. Output only the question body without a callout, explanation, or outer code fence.',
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
    this.questionActions = contentEl.createDiv({ cls: 'image-to-latex-choices' }); this.questionActions.hidden = true;
    this.insertQuestionButton = this.questionActions.createEl('button', { text: '插入当前笔记', cls: 'mod-cta' });
    this.insertQuestionButton.addEventListener('click', () => this.insertTranscribedQuestion());
    this.saveQuestionButton = this.questionActions.createEl('button', { text: '保存到本地石库' });
    this.saveQuestionButton.addEventListener('click', () => this.saveTranscribedQuestion());
    this.pasteHandler = e => this.paste(e); this.keyHandler = e => {
      if (this.mode === 'formula' && e.altKey && (e.key === '1' || e.key === '2')) { e.preventDefault(); e.stopPropagation(); this.inline.checked = e.key === '1'; this.block.checked = e.key === '2'; return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
      if (e.key === 'Enter' && !e.isComposing && e.target !== this.result && e.target.tagName !== 'BUTTON') { e.preventDefault(); this.submit(); }
    };
    contentEl.addEventListener('paste', this.pasteHandler);
    contentEl.addEventListener('keydown', this.keyHandler);
    this.note.focus();
  }
  paste(e) {
    const item = Array.from(e.clipboardData?.items || []).find(i => /^image\/(png|jpeg|gif|webp)$/.test(i.type));
    if (!item) return;
    e.preventDefault(); const file = item.getAsFile(); if (!file) return;
    if (this.mode === 'question') { this.transcribedBody = ''; this.questionActions.hidden = true; this.result.hidden = true; }
    if (file.size > 32 * 1024 * 1024) { this.status.setText('图片超过 32 MiB，请缩小后重试。'); return; }
    const reader = new FileReader(); reader.onload = () => { this.image = reader.result; this.preview.src = this.image; this.status.setText('图片已粘贴，可以开始识别。'); };
    reader.onerror = () => this.status.setText('无法读取图片，请重试。'); reader.readAsDataURL(file);
  }
  async submit() {
    if (this.busy) return;
    if (this.mode !== 'chat' && !this.image) { this.status.setText('请先粘贴图片。'); return; }
    if (this.mode === 'chat' && !this.note.value.trim()) { this.status.setText('请输入指令。'); return; }
    if (!this.plugin.settings.apiKey.trim()) { this.status.setText('请先在插件设置中填写 DeepSeek API Key。'); return; }
    if (this.mode === 'question') { this.transcribedBody = ''; this.questionActions.hidden = true; this.result.hidden = true; }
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
        let body = data.markdown.trim();
        for (let i = 0; i < data.figures.length; i++) {
          const marker = `[[FIGURE_${i+1}]]`;
          if (!body.includes(marker)) throw new Error('题图位置不完整，请重试');
          const path = await this.saveFigure(data.figures[i]);
          body = body.split(marker).join(`![[${path}]]`);
        }
        if (/\[\[FIGURE_\d+\]\]/.test(body)) throw new Error('题图位置不完整，请重试');
        if (this.closed) return;
        this.transcribedBody = body; this.result.value = body; this.result.hidden = false;
        this.questionActions.hidden = false; this.insertQuestionButton.disabled = false;
        if (this.insertTranscribedQuestion()) this.saveTranscribedQuestion();
        return;
      } else formatted = output;

      if (this.closed) return;
      if (this.view.file !== this.file || this.view.editor !== this.editor || this.editor.getValue() !== this.snapshot) {
        this.status.setText('原笔记已变化，未自动插入。请复制下方结果。'); this.result.value = formatted; this.result.hidden = false; this.result.focus(); this.result.select(); return;
      }
      this.editor.replaceRange(formatted, this.from, this.to); this.close(); new Notice('公式已插入');
    } catch (err) { if (!this.closed) this.status.setText(`识别失败：${err.message || '请检查网络和 API Key'}`); }
    finally { this.busy = false; this.button.disabled = false; }
  }
  insertTranscribedQuestion() {
    if (!this.transcribedBody) return;
    if (this.view.file !== this.file || this.view.editor !== this.editor || this.editor.getValue() !== this.snapshot) {
      this.status.setText('原笔记已变化，未插入；可复制结果或保存到本地石库。'); return;
    }
    const formatted = '> [!question]\n' + this.transcribedBody.split(/\r?\n/).map(line => '> ' + line).join('\n');
    this.editor.replaceRange(formatted, this.from, this.to);
    this.insertQuestionButton.disabled = true; new Notice('题目已插入'); return true;
  }
  saveTranscribedQuestion() {
    if (!this.transcribedBody) return;
    const pool = this.app.plugins?.getPlugin?.('shitpool-local');
    if (!pool || typeof pool.openTranscribedQuestion !== 'function') { if (this.insertQuestionButton.disabled) { this.close(); new Notice('题目已插入；请启用最新版 SHIT Pool Local 后保存到本地石库。'); } else this.status.setText('请先安装并启用最新版 SHIT Pool Local，再保存。'); return; }
    const body = this.transcribedBody; this.close();
    try { pool.openTranscribedQuestion(body); } catch (err) { new Notice('无法打开本地石库：' + (err.message || '请重试')); }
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
    new Setting(this.containerEl).setName('石库 Access Token').setDesc('保存在本地。当前石库的搜索和读取接口公开，无需 Token；此设置为后续鉴权接口预留。').addText(t => { t.inputEl.type = 'password'; t.setValue(this.plugin.settings.stoneToken).onChange(async value => { this.plugin.settings.stoneToken = value; await this.plugin.saveData(this.plugin.settings); }); });
    new Setting(this.containerEl).setName('DeepSeek API Key').setDesc('图片将发送至 DeepSeek 识别；密钥保存在本地插件配置中。').addText(t => {
      t.inputEl.type = 'password'; t.setPlaceholder('sk-…').setValue(this.plugin.settings.apiKey).onChange(async value => { this.plugin.settings.apiKey = value; await this.plugin.saveData(this.plugin.settings); });
    });
  }
}
module.exports = class ImageToLatexPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({ apiKey: '', stoneToken: '' }, await this.loadData());
    this.addSettingTab(new SettingsTab(this.app, this));
    this.addCommand({ id: 'search-stone', name: '搜索石库并插入题目', hotkeys: [{ modifiers: ['Alt'], key: 'o' }], editorCallback: (editor, view) => { if (!(view instanceof MarkdownView) || !view.file) { new Notice('请先打开可编辑的笔记'); return; } if (this.panel) this.panel.close(); this.panel = new StonePanel(this.app, this, view); this.panel.open(); } });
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
