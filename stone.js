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
  return `> [!question] ${source ? source.replace(/[\r\n]/g, ' ') : '石库题目'}\n` + body.split(/\r?\n/).map(line => '> ' + line).join('\n') + `\n>\n> 来源：[石库 #${id}](${BASE}/api/questions/${id})`;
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
module.exports={StonePanel,convertText,callout,protectImages,restoreImages};
