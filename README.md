# 武汉大学哲学学院团学事务助手

面向学院学生、老师和学生干部的网页原型，支持学院制度问答、通知发布与同步入库，以及浏览器内的咨询流转。

[在线网页](https://alpszz-cc.github.io/tuanxue-assistant/) · [历史开发记录](docs/PROGRESS.md)

## 当前功能

- 学生端仅提供在线问答。点击「配置 DeepSeek」并验证自己的 API Key 后即可提问；密钥仅留在当前问答页面内存，刷新或离开即清除。请求由浏览器直连 DeepSeek，费用计入用户自己的账号；联网失败时不会回退到离线答案。
- 问答限定为本院团学事务。优先使用上传的对应制度，支持附出处、基于已知资料部分作答和明确追问。无关问题不进入咨询工单；缺少制度依据不自动转人工。
- 管理端支持导入 TXT、Markdown、DOCX 和有文字层的 PDF。可按对象发布通知、查看已读、同步入库及处理咨询。
- 当前是演示身份，上传资料、通知和咨询保存在同一浏览器中，不会同步给其他访客，也不会直接发给老师。问题及相关资料片段会发送到 DeepSeek，请勿输入个人信息或上传不宜外发的资料。

## 本地开发

使用 Node.js 22.12 或更高版本。启动本地开发服务后，也在学生问答页填写自己的 DeepSeek API Key：

```sh
npm ci
npm run dev
npm test
npm run build
```

学生问答不需要配置环境变量，也不依赖 Hermes。仅管理端群聊整理需要另行部署并配置 [Hermes](hermes/README.md)；GitHub Pages 不提供 Hermes 网关。

## 源码与发布

`main` 存放可维护源码。提交并推送到 `main` 后，GitHub Actions 会安装依赖、测试、构建并更新原有 GitHub Pages 地址。网页文件无需再手动提交到 `gh-pages`。本地未提交的改动不会自动上传。不要提交 `.env.local`、密钥、私人材料、移交压缩包或构建产物。

## 历史演示截图

以下截图来自较早的演示版本，当前功能以在线网页为准。

![登录页](docs/screenshots/01-login.png)
![工作台](docs/screenshots/02-dashboard.png)
![学生端问答](docs/screenshots/03-student-chat.png)
![通知发布与同步知识库](docs/screenshots/04-admin-notices.png)
