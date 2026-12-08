const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
class Plugin{} class PluginSettingTab{} class Notice{} class MarkdownView{}
const mock={Plugin,PluginSettingTab,Notice,MarkdownView};const context={require:()=>mock,module:{exports:{}},URL,URLSearchParams};vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../main.js'),'utf8')+'\nthis.FormulaPanel=FormulaPanel;',context);
(async()=>{let received='',inserted='',content='原始笔记';const editor={getValue:()=>content,getCursor:()=>({line:0,ch:0}),replaceRange:value=>{inserted=value;},focus(){}};
const view={editor,file:{path:'note.md'}},pool={openTranscribedQuestion:body=>{assert.equal(panel.closed,true);received=body;}},app={plugins:{getPlugin:id=>id==='shitpool-local'?pool:null}};
const plugin={settings:{apiKey:'test'},createProvider:()=>({generate:async()=>JSON.stringify({markdown:'题目\n\n$x$',figures:[]})})};
const panel=new context.FormulaPanel(app,plugin,view,'question');Object.assign(panel,{image:'image',status:{setText(){}},insertQuestionButton:{disabled:false},questionActions:{},result:{},button:{},block:{checked:false},note:{value:''},contentEl:{remove(){}}});
await panel.submit();assert.equal(received,'题目\n\n$x$');assert.equal(inserted,'> [!question]\n> 题目\n> \n> $x$');assert.equal(panel.insertQuestionButton.disabled,true);
inserted='';received='';const other=new context.FormulaPanel(app,plugin,view,'question');Object.assign(other,{image:'image',status:{setText(){}},insertQuestionButton:{},questionActions:{},result:{},button:{},block:{checked:false},note:{value:''}});content='修改后的笔记';await other.submit();assert.equal(inserted,'');assert.equal(received,'');assert.equal(other.closed,false);
console.log('automatic insertion and save prompt checks passed');})().catch(e=>{console.error(e);process.exitCode=1;});
