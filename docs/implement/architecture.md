# 代码架构与 API 转发

[项目首页](../../README.md) · [业务功能](../design/features.md) · [视觉设计](../visual/workspace.md)

## 模块边界

项目使用 React 19、Next.js 16 App Router、严格模式 TypeScript 和 CSS Modules。参考 [3D-VisualPanel 的分层](https://github.com/LtePrince/3D-VisualPanel/tree/bf982c38fdbae54788baaab69c3a12a7e02d477a/src) 组织页面、组件与接口。六张页面可静态生成，浏览器交互由各业务模块负责。

| 位置                                                                                                       | 职责                                                                                               |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [src/app](../../src/app)                                                                                   | 注册六页、布局、全局样式与 Route Handlers。使用查询参数的页面在 Suspense 中读取参数。              |
| [components/layout](../../src/components/layout)                                                           | 顶部导航、时钟、全屏、演示说明、星空背景及通用页标题。状态页单独组合带左右臂选择的标题。           |
| [components/arm](../../src/components/arm)                                                                 | ArmStatus 持有当前单臂样例，标题、控制概览、驱动与通信信息、JointDetails 使用同一个对象。          |
| [components/collection](../../src/components/collection)                                                   | 采集表单、会话草稿、临时视频预览和最近批次。更换视频或组件卸载时撤销对象 URL。                     |
| [components/data](../../src/components/data)                                                               | 批次列表和质检详情。用 `/data?batch=…` 定位批次。                                                  |
| [lib/samples](../../src/lib/samples)                                                                       | 共享演示批次、存储适配器与模型版本。原始判定和复核分开保留，锁定记录的原判优先。                   |
| [components/models](../../src/components/models) 与 [components/inference](../../src/components/inference) | 用 `/inference?model=…` 传递版本 ID，按动作索引读取预设输出，不运行推理。                          |
| [components/settings](../../src/components/settings)                                                       | 显示偏好、恢复默认值、浏览器存储订阅。                                                             |
| [lib/api/routes.ts](../../src/lib/api/routes.ts)                                                           | 提供按采集、管理分组的同源 URL，统一编码录像 ID。                                                  |
| [lib/server/query.ts](../../src/lib/server/query.ts)                                                       | 仅读取服务端环境配置，限定上游、校验参数、处理取消、超时与错误。                                   |
| [tests](../../tests)                                                                                       | 验证导航、采集与质检流程、模型版本传递、设置持久化和查询转发。上游测试使用两个独立的本机模拟服务。 |

## 单臂视图

[ArmStatus](../../src/components/arm/ArmStatus.tsx) 初始选择 samples.ts 中的左臂。两个按钮通过 aria-pressed 标记当前项，切换只更新本页 React 状态。关节表使用传入的样例，沿用原来的 details 节点，切换时保留展开状态。星空图使用本地静态文件 [galaxy.webp](../../public/galaxy.webp)，由 AppShell 根据显示偏好加载。

## 存储与硬件边界

- 当前标签页的采集草稿存放于 sessionStorage 的 `vla.collection.draft.v1`。保存成功后写入 localStorage 的 `vla.demo.batches.v1` 并重置草稿。显示偏好使用 `vla.display.*`。切换页面或刷新后用 useSyncExternalStore 读取浏览器快照。
- 设备状态演示字段参考 [DataCenter 协作锁](../../../VLA-DataCenter/src/vla_datacenter/drivers/arm/control.py) 和 [NERO 驱动](../../../VLA-DataCenter/src/vla_datacenter/drivers/arm/nero.py)。控制锁持有者与控制器反馈分别建模。浏览器不会执行 Python、获取锁或读取 CAN。
- 三个查询路由保留供联调。当前页面和演示存储不消费它们。配置上游地址也不会自动开启现场采集。接入真机时需要单独定义遥测与控制接口，未知、断线、过期反馈需明确显示，不能以演示值补齐。

## 路由映射

浏览器只访问本站。通过服务端环境变量为两个上游分别设置 HTTP(S) 源地址，包括协议、主机和端口。地址示例见 [.env.example](../../.env.example)。留空可以独立运行六个页面。

| 本站 GET                   | 环境变量                | Python 服务 GET | 内容                                   |
| -------------------------- | ----------------------- | --------------- | -------------------------------------- |
| `/api/v1/collector/state`  | `COLLECTOR_BACKEND_URL` | `/api/state`    | 会话、当前条、夹爪、相机和影子模式     |
| `/api/v1/manager/overview` | `MANAGER_BACKEND_URL`   | `/api/overview` | 批次列表、商品计数、处理状态和存储空间 |
| `/api/v1/manager/rec?id=…` | `MANAGER_BACKEND_URL`   | `/api/rec?id=…` | 批次详情、标签、每条的判定和原因       |

状态和概览不接受查询参数。详情只接受一个非空 `id`，从概览的 `recordings[].id` 取得。服务端重新编码该值，拒绝目录分隔符和 `..`。未开放控制、媒体、标注、上传和清理接口。

**查询也可能影响旧服务。** 旧版 [采集状态接口](../../../umall-teleop-2080/amper/umall/code/software/deployment/adapters/stellar/teleop/collector.py#L3164) 会更新心跳，`seen=1` 还会延长监看。管理查询可能读取采集状态或更新切段缓存。所有演示页面均不查询后端，测试使用模拟服务。请勿用采集状态接口做周期性存活探测。

## 转发约定

- 只按代码内的映射访问上游。拒绝地址中的凭据、附加路径、查询和片段。浏览器不能指定目标服务地址。
- 校验请求携带的 Origin 和跨站标记。上游请求不携带浏览器的 Cookie 或 Authorization，不跟随重定向。当前没有用户认证层，接入真实数据时应限制服务的访问范围。
- 禁用缓存，取消请求时向上游传递取消信号。只转发 JSON 内容及 HTTP 状态码，不把上游 Cookie 发给浏览器。保留上游返回的业务错误，例如未知批次的 404。
- 参数错误返回 400，跨源校验失败返回 403，已定义查询上的写方法返回 405。配置缺失或无效返回 503，上游不可达、重定向或不返回有效 JSON 时返回 502，10 秒超时返回 504。

未来如需视频预览，单独设计支持 Range 和中断的媒体路由。旧 [采集服务的 POST 处理器](../../../umall-teleop-2080/amper/umall/code/software/deployment/adapters/stellar/teleop/collector.py#L3224) 按请求体的 `cmd` 分派动作。新增控制接口时应逐个定义命令、权限、参数和结果，处理 HTTP 成功但业务返回 `busy` 或 `error` 的情况。
