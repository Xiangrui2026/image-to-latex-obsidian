# Image to LaTeX for Obsidian

将剪贴板中的公式图片识别为 LaTeX，并插入 Obsidian 笔记。默认使用 DeepSeek 的图片理解 API，识别服务封装为独立 provider，便于后续扩展。

## 安装

1. 在笔记库的 `.obsidian/plugins/` 下创建 `image-to-latex` 文件夹。
2. 将本仓库的 `manifest.json`、`main.js` 和 `styles.css` 放入该文件夹。
3. 在 Obsidian 的社区插件设置中启用 **Image to LaTeX**，在插件设置中填写 DeepSeek API Key。
4. 如果插件未出现，重新加载 Obsidian。

## 使用

在可编辑的笔记中按 `Alt+F`，在光标附近的面板中粘贴图片，选择行内或独立公式，可填写给 AI 的备注，然后按 Enter。Tab 可切换控件，格式选择使用方向键，Esc 关闭面板。快捷键可以在 Obsidian 设置中更改。

图片及备注会发送至 DeepSeek；API 调用可能产生费用。API Key 保存在本地插件的 `data.json` 中，请勿分享该文件。如果识别过程中原笔记发生变化，结果会显示在面板中供复制，不会自动插入。

目前支持 PNG、JPEG、GIF、WebP，单张图片最大 32 MiB。识别结果请自行核对。
