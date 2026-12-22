# VLA-DataPanel

面向机器人抓取示范的 React + Next.js 工作台。顶部导航包括机械臂状态、数据采集、数据管理、模型版本管理、模型推理和设置。当前以本地样例演示流程，无需连接机器人或相机。

## 本地运行

使用 Node.js 24 和 npm，在本目录运行下列命令。

```sh
npm ci
npm run dev
```

打开 [本地首页](http://localhost:3000)。所有页面无需配置后端。联调查询时可将 [.env.example](.env.example) 复制为 `.env.local`，仅填写要接入的服务地址，重启 Next.js。

## 查看机械臂状态

首页默认显示左臂。在标题右侧切换左右臂，展开「驱动与关节详情」查看单臂反馈。点击控制锁旁的问号可查看说明。设置页支持隐藏星空背景。

## 试用采集到质检

在「数据采集」选择来源，填写商品名并开始模拟采集。点「记录一条」后即可停止并保存，随后通过「进入质检」查看该批次。管理页支持筛选、逐条复核与 JSON 导出。演示记录保存在当前浏览器，视频只在本机临时预览。页面不会向机械臂发送指令。

## 文档入口

| 问题                               | 对应文档                                         |
| ---------------------------------- | ------------------------------------------------ |
| 一次会话能录几条？录完后谁来判定？ | [业务功能与流程](docs/design/features.md)        |
| 页面层级、颜色和窄屏布局如何维护？ | [页面视觉设计](docs/visual/workspace.md)         |
| 各模块如何分工？请求转发到哪里？   | [代码架构与 API](docs/implement/architecture.md) |

## 验证

```sh
npm run lint
npm run typecheck
npx playwright install chromium --only-shell
npm test
```

`npm test` 会先构建生产版本，再通过 Playwright 验证六页导航、模拟采集、质检、版本切换、设置和查询路由。测试使用本机 3210 至 3212 端口的临时服务，不需要 2080 或 UMI 环境。也可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定已有的 Chrome 可执行文件。

工程分层参考 [3D-VisualPanel](https://github.com/LtePrince/3D-VisualPanel/tree/bf982c38fdbae54788baaab69c3a12a7e02d477a)，业务依据见[功能文档](docs/design/features.md)。
