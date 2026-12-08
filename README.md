# Image to LaTeX for Obsidian

将剪贴板中的公式图片识别为 LaTeX，并插入 Obsidian 笔记。默认使用 DeepSeek 的图片理解 API，识别服务封装为独立 provider，便于后续扩展。

## 安装

1. 在笔记库的 `.obsidian/plugins/` 下创建 `image-to-latex` 文件夹。
2. 将本仓库的 `manifest.json`、`main.js`、`stone.js` 和 `styles.css` 放入该文件夹。
3. 在 Obsidian 的社区插件设置中启用 **Image to LaTeX**，在插件设置中填写 DeepSeek API Key。
4. 如果插件未出现，重新加载 Obsidian。

## 使用

在可编辑的笔记中按 `Alt+F`，在光标附近的面板中粘贴图片，选择行内或独立公式，可填写给 AI 的备注，然后按 Enter。Tab 可切换控件，格式选择使用方向键，Esc 关闭面板。快捷键可以在 Obsidian 设置中更改。

图片及备注会发送至 DeepSeek；API 调用可能产生费用。API Key 保存在本地插件的 `data.json` 中，请勿分享该文件。如果识别过程中原笔记发生变化，结果会显示在面板中供复制，不会自动插入。

目前支持 PNG、JPEG、GIF、WebP，单张图片最大 32 MiB。识别结果请自行核对。

### 快捷操作

- `Alt+F`：粘贴公式图片；在面板中用 `Alt+1` 选择行内公式，`Alt+2` 选择独立公式。
- `Alt+P`：粘贴并识别题目图片；识别完成后自动插入 question callout，并打开保存到本地石库的窗口。题图由模型定位后从原图裁剪，保存到 `Attachments`。保存到石库需要启用 SHIT Pool Local 并先创建或关联一个本地石库；保存时可编辑题干、分类、来源和标签，解答留空。
- `Alt+C`：输入自由指令（可选粘贴图片），将模型返回的 Markdown 插入笔记。

三个面板均可按 Enter 提交、Esc 关闭。题目文字、公式和题图裁剪均可能识别有误，请核对原图。图片和指令会发送至 DeepSeek。若快捷键冲突，可在 Obsidian 快捷键设置中重新绑定。


### 石库检索

`Alt+O` 打开搜索面板，输入题干或来源关键词（也可输入题目 ID），使用上下方向键选择，Enter 插入题目，PageUp/PageDown 翻页。插入内容为 question callout 和来源链接；题图复制到库中的 `Attachments`。搜索目前使用石库公开读取 API，因此无需 Access Token；设置中的石库 Token 仅为将来的鉴权功能预留，不会发送。复杂 TeX 命令保留原样，建议核对插入效果。

选中石库题目后，插件会调用 DeepSeek 将题干中的 TeX 排版整理为 Obsidian Markdown，保留数学公式和题图；需要先配置 DeepSeek API Key，题干会发送给 DeepSeek。请对照原题检查结果。
