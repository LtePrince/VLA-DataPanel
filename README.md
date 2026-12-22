# VLA-DataPanel

面向机器人抓取示范的 React + Next.js 工作台。顶部导航包括机械臂状态、数据采集、数据管理、模型版本管理、模型推理和设置。机械臂状态页可接入 VLA-DataCenter，实时查看七轴反馈和末端法兰位姿。其他业务流程使用本地样例。

## 本地运行

使用 Node.js 24 和 npm，在本目录运行下列命令。

```sh
npm ci
npm run dev
```

打开 [本地首页](http://localhost:3000)。所有页面无需配置后端。联调查询时可将 [.env.example](.env.example) 复制为 `.env.local`，仅填写要接入的服务地址，重启 Next.js。

## 查看机械臂状态

首页默认显示「左臂（从臂）」，可切换至「右臂（主臂）」。拖动或缩放三维视图可以从不同角度观察机械臂，不会控制真机。右侧显示位置姿态、关节角度和运动状态。长度和角度单位可在设置页切换。浏览器不支持 WebGL 2 或模型加载失败时，仍可查看数字读数。

「关节与电机详情」在演示模式下默认折叠，接入实时反馈后默认展开。选「机械臂状态」可对照七轴读数、温度、电流和保护状态。在「电机状态」点击「刷新」，读取当前臂的关节限制、碰撞等级和末端参数。最后更新时间来自设备应答，左右臂分别保存。未读取的值显示「—」。

在连接机械臂的主机上启动 [VLA-DataCenter](https://github.com/LtePrince/VLA-DataCenter)。在同一台主机上设置 `.env.local` 中的 `DATACENTER_BACKEND_URL=http://127.0.0.1:8000` 并重启 Next.js。使用生产构建时也可以直接运行以下命令。

```sh
npm run build
DATACENTER_BACKEND_URL=http://127.0.0.1:8000 npm start -- --hostname 127.0.0.1 --port 3000
```

此时首页标注「实时只读」，直接显示所选臂 J1 至 J7 的反馈，失联时显示原因并自动重试。远程查看只需在本地运行 `ssh -N -L 3000:127.0.0.1:3000 vla-2080`，再打开 [本地首页](http://localhost:3000)。浏览器只访问前端，无需转发 8000 端口。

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

`npm test` 会先构建生产版本，再通过 Playwright 验证六页导航、模拟采集、质检、版本切换、设置和查询路由。同时验证三维视图布局、模拟关节与位姿反馈、电机参数手动刷新、切臂、断线恢复和后台暂停。测试使用本机 3210 至 3214 端口的临时服务，不需要 2080 或 UMI 环境。也可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定已有的 Chrome 可执行文件。

工程分层参考 [3D-VisualPanel](https://github.com/LtePrince/3D-VisualPanel/tree/bf982c38fdbae54788baaab69c3a12a7e02d477a)，业务依据见[功能文档](docs/design/features.md)。
