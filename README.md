# 武汉大学哲学学院团学事务助手

面向学院学生、老师和学生干部的网页原型，支持学院制度问答、通知发布与同步入库，以及浏览器内的咨询流转。

[在线网页](https://alpszz-cc.github.io/tuanxue-assistant/) · [历史开发记录](docs/PROGRESS.md)

## 当前功能

- 学生端仅提供在线问答。先在本机未跟踪的 `.env.local` 中配置 `DEEPSEEK_API_KEY`，再由 Vite 服务端代理请求 DeepSeek；密钥不进入浏览器或构建产物。网络或模型失败时显示错误，不返回离线答案。此代理仅适用于本地 Node/Vite 服务，静态 GitHub Pages 不提供服务端代理。
- 问答限定为本院团学事务。优先使用上传的对应制度，支持附出处、基于已知资料部分作答和明确追问。无关问题不进入咨询工单；缺少制度依据不自动转人工。
- 管理端支持导入 TXT、Markdown、DOCX 和有文字层的 PDF。可按对象发布通知、查看已读、同步入库及处理咨询。
- 当前是演示身份，上传资料、通知和咨询保存在同一浏览器中，不会同步给其他访客，也不会直接发给老师。问题及相关资料片段会发送到 DeepSeek，请勿输入个人信息或上传不宜外发的资料。

## 本地开发

使用 Node.js 22.12 或更高版本。在项目根目录的 `.env.local` 中设置 `DEEPSEEK_API_KEY`（参照 `.env.example`，不要使用 `VITE_` 前缀），然后启动 Vite 服务：

```sh
npm ci
npm run dev
npm test
npm run build
```

不要在浏览器页面输入或保存 DeepSeek 密钥。密钥由本机 Vite 服务端从 `.env.local` 读取；修改后重启服务。核心制度问答直接经 Vite 服务端代理调用 DeepSeek，不依赖 Hermes。只有使用另行部署的管理端群聊整理时才需要 Hermes，参见 [Hermes 配置说明](hermes/README.md)。静态 GitHub Pages 不运行服务端代理或 Hermes 网关。

## 源码与发布

`main` 存放可维护源码。提交并推送到 `main` 后，GitHub Actions 会安装依赖、测试、构建并更新原有 GitHub Pages 地址。网页文件无需再手动提交到 `gh-pages`。本地未提交的改动不会自动上传。不要提交 `.env.local`、密钥、私人材料、移交压缩包或构建产物。

## 历史演示截图

以下截图来自较早的演示版本，当前功能以在线网页为准。

![登录页](docs/screenshots/01-login.png)
![工作台](docs/screenshots/02-dashboard.png)
![学生端问答](docs/screenshots/03-student-chat.png)
![通知发布与同步知识库](docs/screenshots/04-admin-notices.png)
