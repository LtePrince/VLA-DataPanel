# 代码架构与 API 转发

[项目首页](../../README.md) · [业务功能](../design/features.md) · [视觉设计](../visual/workspace.md)

## 模块边界

项目使用 React 19、Next.js 16 App Router、严格模式 TypeScript 和 CSS Modules。参考 [3D-VisualPanel 的分层](https://github.com/LtePrince/3D-VisualPanel/tree/bf982c38fdbae54788baaab69c3a12a7e02d477a/src) 组织页面、组件与接口。根布局通过 `connection()` 在请求时读取环境变量，仅将是否启用实时反馈的布尔值传给 LiveArmContext。浏览器交互由各业务模块负责。

| 位置                                                                                                       | 职责                                                                                           |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [src/app](../../src/app)                                                                                   | 注册七页、布局、全局样式与 Route Handlers。使用查询参数的页面在 Suspense 中读取参数。          |
| [components/layout](../../src/components/layout)                                                           | 顶部导航、时钟、全屏、演示说明、星空背景及通用页标题。状态页单独组合带左右臂选择的标题。       |
| [components/arm](../../src/components/arm)                                                                 | ArmStatus 组装三维视图、状态卡片和关节表，useArmFeedback 管理查询和反馈状态。                  |
| [components/collection](../../src/components/collection)                                                   | 现场控制、预览、HOME 弹窗、状态轮询及演示批次。                                                |
| [components/data](../../src/components/data)                                                               | 现场采集记录、磁盘空间、下载与删除。演示时用 `/data?batch=…` 定位批次和质检详情。              |
| [lib/samples](../../src/lib/samples)                                                                       | 共享演示批次、存储适配器与模型版本。原始判定和复核分开保留，锁定记录的原判优先。               |
| [components/models](../../src/components/models) 与 [components/inference](../../src/components/inference) | 用 `/inference?model=…` 传递版本 ID，按动作索引读取预设输出，不运行推理。                      |
| [components/logs](../../src/components/logs)                                                               | 读取两种服务的日志、翻页、过滤、滚动跟随和导出。                                               |
| [components/settings](../../src/components/settings)                                                       | 显示偏好、恢复默认值、浏览器存储订阅和左夹爪标定流程。                                         |
| [lib/api/routes.ts](../../src/lib/api/routes.ts)                                                           | 提供按机械臂、采集、管理分组的同源 URL，统一编码录像 ID。                                      |
| [客户端](../../src/lib/recordings.ts) 和 [记录代理](../../src/lib/server/recordings.ts)                    | 校验现场采集记录、删除回执和操作请求，按会话 ID 转发下载与删除。                               |
| [lib/server/query.ts](../../src/lib/server/query.ts)                                                       | 仅读取服务端环境配置，限定上游、校验参数、处理取消、超时与错误。                               |
| [tests](../../tests)                                                                                       | 验证导航、采集与质检流程、模型版本传递、设置持久化和查询转发。独立模拟上游覆盖演示与实时模式。 |

[TooltipLayer](../../src/components/layout/TooltipLayer.tsx) 由 AppShell 挂载，统一处理 `data-tooltip`、可选标题 `data-tooltip-label` 和配色 `data-tooltip-tone`。在捕获阶段监听指针事件以支持禁用按钮。仅在提示可见时观察对应元素的属性变化，反馈更新后同步内容，禁用原因消失时关闭。提示通过 Portal 挂载到页面或全屏容器，显示期间用 `aria-describedby` 关联触发元素。

## 单臂视图

[ArmStatus](../../src/components/arm/ArmStatus.tsx) 默认查看左臂。按 UMI `amper` 分支的 2080 配置，`left` 对应左臂（从臂）`can_nero_left`，`right` 对应右臂（主臂）`can_nero_right`。角色标注固定，两个按钮通过 `aria-pressed` 标记当前项。[useArmFeedback](../../src/components/arm/useArmFeedback.ts) 同时保存所选侧、当前读数或错误，切臂立即清空上一侧状态。未配置 DataCenter 时仅使用 samples.ts，不启动轮询。

配置后仅在首页可见时串行轮询当前侧。成功后间隔 250 ms，失败后间隔 1 秒自动重试。浏览器超时 2 秒。切换、隐藏和卸载时清除计时器并取消请求，返回前台立即重读。检查响应侧别、关节序号和七轴角度完整性。关节位置和速度单位为 rad 和 rad/s，表格按显示偏好转换，力矩估算值按 N·m 显示。可空字段保持未知。星空图使用本地静态文件 [galaxy.webp](../../public/galaxy.webp)，由 AppShell 根据显示偏好加载。

### 关节与电机详情

[JointDetails](../../src/components/arm/JointDetails.tsx) 使用原生 `details` 和 `summary`，通过 `onToggle` 在组件内记录展开状态，初始为折叠。切臂或短暂缺少数据时保留组件状态，页面重新挂载时恢复默认值。

「机械臂状态」复用七轴快照中的 `joints`。基本信息显示 `position_rad`、`velocity_rad_s`、`torque_nm` 和 `bus_voltage_v`。状态区显示 `enabled` 以及 `flags` 中的 `voltage_low`、`motor_overheat`、`driver_overheat` 和 `driver_error`。缺失的读数或标志均保留未知，不能按零值或未触发处理。

「电机状态」由 [useMotorParameters](../../src/components/arm/useMotorParameters.ts) 独立维护。只有点击「刷新」才向同源路由发送空 POST，由 DataCenter 发送固定的 CAN 参数查询帧。响应需通过侧别、通道、时间戳和七轴顺序校验，读数缺失时显示「—」。最后更新时间取该臂本轮最后有效应答的 Unix 秒，按本地或 UTC 偏好显示。页面内按臂保留快照，切臂期间的迟到响应只更新原臂。失败不覆盖上次成功的快照。演示模式仅加载本地样例。

### 模型与位姿

- **关节模型** 取自 UMI 的 `stellar_description/stellar_2.urdf` 单臂七轴链，以基座为坐标原点。2080 上的 `base_link.STL` 和 `Link1.STL` 至 `Link7.STL` 经 UMI 的 `MESHES.sha256` 核对后简化，连同关节原点和父子层级导出为 [nero.glb](../../public/nero.glb)。模型不包含夹爪或现场安装偏置，未做整机标定，不用于碰撞判断。
- **三维渲染** 使用 Three.js，将关节 `position_rad` 按序应用到 J1 至 J7 节点。OrbitControls 管理相机视角与缩放。WebGL 2 不可用或模型加载失败时，读数卡片、关节表和轮询仍可用。
- **法兰位姿** 独立读取同一响应中的 `position_m`（基座坐标系下的 X、Y、Z，米）和 `orientation_rad`（Rx、Ry、Rz，弧度，固定轴 XYZ 旋转）。前端按偏好换算显示。后端未收到完整有效的三组位姿帧时，两字段均为 `null`，页面显示「—」，不以模型计算值填补。

## 存储与硬件边界

- 当前标签页的采集草稿存放于 sessionStorage 的 `vla.collection.draft.v1`。保存成功后写入 localStorage 的 `vla.demo.batches.v1` 并重置草稿。显示偏好使用 `vla.display.*`。切换页面或刷新后用 useSyncExternalStore 读取浏览器快照。
- 设备状态演示字段参考 [DataCenter 协作锁](../../../VLA-DataCenter/src/vla_datacenter/drivers/arm/control.py) 和 [NERO 驱动](../../../VLA-DataCenter/src/vla_datacenter/drivers/arm/nero.py)。控制锁持有者与控制器反馈分别建模。浏览器不会执行 Python、获取锁或读取 CAN。
- 机械臂状态页提供被动反馈和手动参数查询。采集页只连接 VLA-DataCenter。管理查询保留供联调。配置地址及页面加载不会自动开启设备。

## 左臂六点标定

`/calibration` 由 `components/calibration` 组装。全局 Provider 在标定页读取 `state`，离页后仅在有任务或本浏览器有待核对的任务标记时读取 `active`。状态按服务端任务恢复，浏览器不会自动重发上次的运动命令。采集页识别可选 `motion_task`，原有状态枚举与录像格式不变。设置页的夹爪行程标定和标定采集使用各自的接口。

`/api/calibration/[...parts]` 只转发状态、预览、参考图、历史、图像、下载和 `POST actions`。代理校验同源、数据来源与路径，禁用缓存和重定向。请求体携带 `demo` 标记，代理验证它与当前配置匹配后再移除。标定服务默认使用 `DATACENTER_BACKEND_URL`。该变量为空时才允许使用指向 127.0.0.1 的 `CALIBRATION_DEMO_URL`。未配置两者时只显示连接提示。独立演示不启用现场采集与设备控制。

## 左夹爪标定

[GripperCalibration](../../src/components/settings/GripperCalibration.tsx) 提供现场确认和结果预览，演示时不发送请求。[useCalibration](../../src/components/settings/useCalibration.ts) 在现场进入页面时读取当前任务，寻端和测速中每轮间隔 600 ms，其他阶段间隔 4 秒。提交动作时暂停轮询，写入只发一次，响应丢失后重新查询。刷新页面只恢复 DataCenter 仍持有的任务和结果。浏览器不保存标定值。

同源 POST 只接受 `start`、`speed`、`cancel`、`save` 和 `discard`。启动位置标定或速度校正仅传 `{"confirmed":true}`，其余请求仅传当前 `job_id`。启动和停止成功返回 202，保存和放弃返回 200。[状态校验](../../src/lib/gripperCalibration.ts) 要求运行中及待保存的任务带有编号，待保存时提供 `result`。`current` 和 `result` 中的 `open_mm`、`open_count` 表示机械全开时的指尖间距和编码器位置。`target_open_mm`、`target_open_count` 表示日常张开目标的间距和编码器位置。界面直接展示 DataCenter 计算的张开目标和夹持目标，用全开和全闭的差值计算行程。旧接口同时缺少两个张开目标字段时，保留原最大开度显示，目标格数留空。配置持久化、硬件互斥及任务归属由 DataCenter 负责。

任务类型 `kind` 区分位置标定（`position`）和速度校正（`speed`）。`POST /api/gripper/calibration/speed` 返回 202 和速度任务状态，停止沿用 `cancel`。测速时按 `starting → opening → closing → saved` 展示进度，也可进入 `failed` 或 `cancelled`。`result` 始终为空，无手动保存步骤。

`speed` 是开合共用的寄存器设定，`target_close_s` 是目标闭合耗时，默认为 1.0 秒。DataCenter 按 `round(old_speed * elapsed_s / target_close_s)` 校正一次。`speed_blocked_reason` 只限制测速，`blocked_reason` 同时限制两类任务。旧接口未提供 `target_close_s` 时保留位置标定和已有实测记录，目标耗时留空，禁用速度校正。速度任务进入 `saved` 后，`speed_result` 提供闭合行程 `distance_mm`、耗时 `elapsed_s`、实测平均速度 `measured_mm_s`、新旧设定 `new_speed` 和 `old_speed`、停止计时时的负载 `end_load`（每格 0.1%）。浏览器只显示结果，不计算或下发新速度。

## 采集页模块

[CaptureWorkspace](../../src/components/collection/CaptureWorkspace.tsx) 组装控制区、[CameraGrid](../../src/components/collection/CameraGrid.tsx) 和 [CollectorDialog](../../src/components/collection/CollectorDialog.tsx)。页面可见时 [useCollector](../../src/components/collection/useCollector.ts) 每次读取完成 500 ms 后再请求，隐藏或卸载会取消请求。现场状态结构见 [lib/collector.ts](../../src/lib/collector.ts)。影子信号灯和启停按钮根据 `shadow.state` 同步更新。界面通过 `blockedReason` 预判操作可用性，后端复核会话、版本和控制权。操作请求只发一次。提交时递增操作序号，忽略先前发出的轮询结果。若后端仅返回受理回执，按钮保持禁用直至新一轮状态查询完成。演示模式不请求硬件，批次草稿和模拟控制状态分开。

[ProductPicker](../../src/components/collection/ProductPicker.tsx) 从[商品清单](../../src/lib/products.ts)读取选项，用 sessionStorage 的 `vla.collection.products.v1` 记住当前标签页最近两次选择的不同商品编号，首个编号为当前选择。仅 `start` 请求可附加 `product`，例如 `{"id":"P001","name":"午餐肉"}`。代理核对清单与字段，未选择时省略。录制和保存时以现场状态返回的 `product` 为准，刷新或其他页面打开时也显示该会话的标签。旧版状态缺少该字段时仍可停止采集。

回位按钮和提交前的 `reasonFor` 共用 `blockedReason`。影子为 `off` 时要求双锁空闲，`on` 时要求双锁均由当前任务持有。两种情况都要排除录制、保存、影子切换和其他回位操作。仅在 `return_home` 且影子为 `off` 时，`startupBlock` 读取双臂各自的 `home_issue`。该字段为 null 表示通过独立回位检查，缺失时沿用 `startup_issue`。状态灯、影子内回位及跟随和录制仍使用原启动条件。CaptureWorkspace 在打开确认框时记录影子状态和会话，任一变化或回位条件失效时须关闭后重新核对。影子回位由原持锁线程执行，页面把 `state=homing` 与 `shadow.state=on` 组合显示为「回位中」。回位结束后，影子从 `starting` 回到 `on` 才恢复可用。

采集状态中的 `shadow.gripper_mode` 可为 `off`、`observe`、`follow` 或 `invalid`。信号灯展示配置，不能据此判断夹爪实际运动状态。影子启停确认框按 `follow` 配置提示使能、卸力与右爪回弹，不根据 `gripper_configured` 推测跟随方式。

两种 `return_home` [确认框](../../src/components/collection/CollectorDialog.tsx) 均以 `shadow.gripper_managed=true` 为准提示先给左爪卸力，再让双臂按原路径回位。同时启用 `shadow.gripper_open_on_start` 时，两种确认框都说明双臂到达 HOME 后才让左爪原位使能、低速张开至设定的指尖间距。独立回位接着卸力，影子回位接着等待夹爪对位并恢复跟随。DataCenter 负责执行与核验，前端只发送一次原有回位请求，不单独发送夹爪指令。

[采集状态校验](../../src/lib/collector.ts) 允许缺省 `shadow.gripper_open_on_start`，提供时只接受布尔值。开启影子模式和恢复跟随的确认框按该字段提示自动张爪与夹爪对位，按 `gripper_spring` 提示右爪回弹。操作请求不包含夹爪配置。

启用自动张爪时，`canStopShadowStartup` 允许在 `shadow.state=starting` 阶段确认提交 `shadow_off`。此时 `shadow.follower_grip.phase=opening` 会触发临时对位提示。即使左爪开度已达上限，前端仍须等待 DataCenter 返回 `shadow.state=on`，才按既有双锁、机械臂与预览状态判断能否开始采集。

`readCollectorState` 从状态轮询和动作响应中读取可选的 `shadow.follower_grip`，包括 `width_mm`、`load`、`torque_limit` 和 `phase`。仅展示 `starting` 和 `on` 期间的有效反馈。缺省、空值、数值异常或未知阶段时清空本行，继续校验其余状态，避免单项读数异常阻断停止操作。页面不额外请求设备。

[ControlPanel](../../src/components/collection/ControlPanel.tsx) 负责单臂组合模式选择与确认。SDK 自动切换配置取自采集状态接口的 `sdk_auto_motion_mode`，仅展示，未增加设置接口。现场模式不从关节反馈推断此值，缺少字段时显示未知状态。图标的可访问名称与悬停提示同步更新。演示模式使用 `false`。[usePairFeedback](../../src/components/arm/usePairFeedback.ts) 并发读取左右臂，每次完成后等待 400 ms，单轮超时 800 ms。缺失、过期、错侧反馈和未提供检查结果的旧接口都不能授权启动。原始 ETHERNET_CONTROL_MODE 仅在展示时映射成 WEB_MODE。采集按钮和确认框同时使用任务状态及 [startupBlock](../../src/components/arm/control.ts) 的判断。现场模式优先显示上游返回的 `startup_issue`。现场检查和演示反馈共用 `startupModeIssue`，要求双臂由 CAN 控制，左臂允许 MOVE_J 或 MOVE_MIT，右臂仅允许 MOVE_MIT。启动任务时保留实际模式反馈，不额外发送模式切换请求。仅在启动影子模式且前置检查通过后，`alignmentIssue` 比较左右臂七个对应关节的角度。最大差值超过 3° 时返回回位提示和实测差值，分别用作悬停框的标题和正文。停止和预览独立于机械臂的启动检查。

[InitializeArm](../../src/components/collection/InitializeArm.tsx) 独立处理单臂初始化。前端依据采集任务和软件控制锁决定入口是否可用，普通模式切换的到位条件不影响初始化。每次打开弹窗都要重新确认。请求发出后锁定弹窗，失败时保留错误并禁止重发。[useCollector](../../src/components/collection/useCollector.ts) 在请求结束后刷新双臂反馈和采集状态。演示模式跳过网络请求。

人工模式切换与初始化共用 [postArm](../../src/lib/server/postArm.ts) 校验同源、侧别、请求体与响应。仅允许无查询参数的 JSON POST，最大 512 字节。[初始化契约](../../src/lib/armInitialization.ts) 只接受 `confirmed` 和 `enable_hold_confirmed` 两个布尔真值，拒绝旧请求。代理转发时限 15 秒，浏览器时限 17 秒。代理和浏览器共用 `validInitializeReply()`。完成回执要求 HTTP 200、`side` 与所选臂一致、`initialized` 为布尔真值、`control_mode` 为 `CAN_CTRL`。`mode_feedback` 保留持位末次实际反馈，左臂接受 `MOVE_J` 或 `MOVE_MIT`，右臂只接受 `MOVE_MIT`。此回执只代表本次初始化，后续任务仍须重新读取反馈。

模式请求由 [armMode.ts](../../src/lib/armMode.ts) 校验原来源、原运动模式、目标来源、目标运动模式、速度比例和明确确认。只允许两个来源与两种运动模式，至少一项改变。代理仅接收同源 JSON，转发时限 5 秒，响应必须为 200 且来源与运动模式均匹配。请求结束后重新读取双臂状态，不在本地预测成功或自动启动任务。

## 现场采集记录

[`/data`](../../src/app/data/page.tsx) 按 `LiveArmContext` 在现场采集记录与本地演示批次之间选择。只要设置了 `DATACENTER_BACKEND_URL`，页面就从 [DataCenter 代理](../../src/app/api/v1/recordings) 读写，地址无效、请求失败或响应结构异常时报告错误。旧版 `MANAGER_BACKEND_URL` 只供独立的兼容查询使用。

[DataWorkspace](../../src/components/data/DataWorkspace.tsx) 管理现场筛选和跨页选中的会话编号。[RecordingOverview](../../src/components/data/RecordingOverview.tsx) 汇总全部会话和磁盘空间，[RecordingTable](../../src/components/data/RecordingTable.tsx) 只展示当前页，[DeleteDialog](../../src/components/data/DeleteDialog.tsx) 在确认前列出即将移除的记录。

现场记录和 [演示批次](../../src/components/data/BatchExplorer.tsx) 共用 [DataPagination](../../src/components/data/DataPagination.tsx)。浏览器先筛选再分页，每页最多 10 条。更改筛选时回到第一页，刷新或删除后若当前页超出范围则回到新的末页。列表接口仍返回全部会话。

[useRecordings](../../src/components/data/useRecordings.ts) 读取 `{recordings, disk}`。每条记录包含 `session_id`、时间戳 `started_ns` 和 `ended_ns`、时长 `duration_s`、采样数 `samples`、占用 `size_bytes`、状态 `status`、错误 `error` 及 `downloading`、`can_download`、`can_delete`。时间和采样数允许为空，时间只作展示。状态可为 `complete`、`incomplete`、`recording`、`saving` 或 `abnormal`。磁盘容量、已用与剩余空间取自 `disk.total_bytes`、`disk.used_bytes` 和 `disk.free_bytes`。操作前后均以服务器返回的权限和最新列表为准。

[RecordingDetail](../../src/components/data/RecordingDetail.tsx) 根据路径中的会话编号查询详情。录制和保存期间每 3 秒重新读取，下载期间每秒更新下载状态和标签编辑权限。列表和详情中的 `product` 缺失时兼容旧记录，仅 `can_edit_product` 为真时开放编辑。保存请求使用 `{"product":{"id":"P001","name":"午餐肉"}}` 或 `{"product":null}`，代理核对商品清单、返回的会话编号与标签。采集信息从归档的 `config.target_hz`、`config.units` 和 `samples` 读取关节采样频率、数据单位和采样数。

详情页与 [RecordingPlayer](../../src/components/data/RecordingPlayer.tsx) 共用一次回放时间轴请求。每路按归档文件名中的接收时间戳独立去重，跳过缺失或倒序帧。以 BigInt 计算首末纳秒差，再用帧间隔数除以总秒数得到归档帧率。播放器以 `at_ms` 二分定位三路图像，保留文件名中的纳秒字符串。播放中最多预载后续 5 组画面，同一镜头重复时间戳复用图像。当前组的三路加载完成后一起切换，暂停、拖动或隐藏页面时停止播放。单帧只转发 JPEG，深度图由 DataCenter 转为伪彩预览。

代理只允许 DataCenter 生成的会话编号，格式如 `20261228T101203Z-1a2b3c4d5e`。所有路由拒绝查询参数和跨源请求，POST、PUT 和 DELETE 必须带同源 Origin，请求体最多 1 MiB。批量操作拒绝空列表、重复编号和其他字段。列表及删除请求等待上游最多 60 秒。

- 列表和详情页通过原生 GET 请求下载单条记录。批量下载用原生 POST 表单，多个同名的 `session_ids` 字段由代理转换成 `{"session_ids":[…]}`。上游返回 ZIP 时校验内容类型和附件名，单条为 `<会话编号>.zip`，多条为 `recordings-<数量>.zip`。代理将响应体直接转发给浏览器，禁用缓存和代理缓冲，下载不设固定总时限。取消下载时向上游传递断开信号。页面通过同源隐藏框读取下载失败的 JSON。
- 单条删除用 DELETE 提交 `{"confirmed":true}`，批量删除用 POST 提交 `{"session_ids":[…],"confirmed":true}`。代理与浏览器都核对 `deleted` 数组是否与所选编号一致。删除请求只发一次。上游业务错误保留状态码，将 `detail` 转为 `error` 展示。

## 左臂关节回放

[ReplayControls](../../src/components/data/ReplayControls.tsx) 在应用布局中保留当前任务和停止入口。详情页根据已完成、采样非空、50 Hz、rad 四项条件启用确认入口。仅在确认后发送一次 `{"session_id":"…","confirmed":true}`。停止时发送 `{"job_id":"…"}`，服务端按任务编号核对。代理只允许这两种同源 JSON 操作，禁止浏览器指定关节位置、夹爪目标、频率或侧别。[回放类型校验](../../src/lib/replay.ts) 检查状态、会话、任务及进度。DataCenter 在设备端处理首帧过渡、50 Hz 逐帧控制和夹爪动作，视频播放进度、倍速和网页计时器都不会改变运动。

[useReplay](../../src/components/data/useReplay.ts) 在现场数据管理页读取状态，空闲时每轮间隔 3 秒，准备、执行和停止期间每轮间隔 300 ms。进度显示服务返回的 `sent / total` 帧数。提交命令期间暂停轮询，响应不明时仅重查状态。已知任务运行时，即使状态查询失败也保留停止入口。采集台反馈 `state=replaying` 时同样读取任务，阻止冲突运动，并保留原预览状态，暂时禁用预览开关。切换页面后继续追踪已知任务至结束。回放开始和结束时，已打开的列表或对应详情会重新读取该记录的操作权限。

## 本机程序日志

[`GET /api/v1/logs`](../../src/app/api/v1/logs/route.ts) 由 Next.js 直接读取同机同用户的 systemd 日志。只在 `DATACENTER_BACKEND_URL` 配置为回环地址时启用。DataCenter 无需在线，查看日志也不会产生额外的 DataCenter HTTP 访问记录。接口执行同源检查，禁用缓存。只有 `source=datacenter` 和 `source=datapanel` 两个来源，可选一个 `before` 或 `after` 游标。其他参数和重复参数返回 400。

[日志读取模块](../../src/lib/server/journal.ts) 用 `execFile` 调用固定路径的 `journalctl --user`，服务名由服务器映射。使用 JSON 全文输出，保留消息、时间、优先级和游标。默认或向前翻页时反向查询，向后追踪时正向查询。含游标查询会校验首条记录并去掉重复项，位置失效时返回 410。每页按时间正序返回最多 200 条，多取一条判断该方向是否还有内容。请求取消时终止子进程，执行上限 5 秒。

[useProgramLogs](../../src/components/logs/useProgramLogs.ts) 每次读取结束后间隔 1 秒继续，追赶多页积压时缩短为 50 毫秒。切换来源、隐藏页面、暂停或离开时取消自动请求。浏览器保留 2000 条滚动窗口，旧记录仍可通过游标重新读取。日志正文使用纯文本渲染，不解析 HTML。

[日志分级](../../src/lib/logs.ts) 在浏览器按原始顺序处理已加载的记录。错误级别前缀、Python 异常和 journal 优先级 0 至 3 归入 ERROR，WARN、WARNING 和优先级 4 归入 WARNING，其余归入 INFO。识别 Python 堆栈时，独立成行的文件位置和后续缩进代码归入 ERROR。列表、条数和导出共用级别与关键词的筛选结果。切换级别不会改变轮询和翻页位置。

## 路由映射

浏览器只访问本站。通过服务端环境变量为两个上游分别设置 HTTP(S) 源地址，包括协议、主机和端口。地址示例见 [.env.example](../../.env.example)。留空可以打开八个页面，标定采集需要单独配置演示服务或 DataCenter。

| 本站路径                                          | 环境变量                 | Python 服务路径                                | 内容                                   |
| ------------------------------------------------- | ------------------------ | ---------------------------------------------- | -------------------------------------- |
| `/api/gripper/calibration`                        | `DATACENTER_BACKEND_URL` | `/api/gripper/calibration`                     | GET 当前配置、进度及位置或速度结果     |
| `/api/gripper/calibration/{action}`               | `DATACENTER_BACKEND_URL` | `/api/gripper/calibration/{action}`            | POST 启动标定或测速、停止、保存或放弃  |
| `/api/arms/{side}/joints`                         | `DATACENTER_BACKEND_URL` | `/api/arms/{side}/joints`                      | 七轴反馈、法兰位姿、控制器状态和协作锁 |
| `/api/arms/{side}/mode`                           | `DATACENTER_BACKEND_URL` | `/api/arms/{side}/mode`                        | POST 单臂人工切换并核对反馈            |
| `/api/arms/{side}/initialize`                     | `DATACENTER_BACKEND_URL` | `/api/arms/{side}/initialize`                  | POST 单臂初始化并核对完成回执          |
| `/api/v1/collector/state`                         | `DATACENTER_BACKEND_URL` | `/api/collection/state`                        | 只读采集、锁、影子和预览状态           |
| `/api/v1/collector/home`                          | `DATACENTER_BACKEND_URL` | `/api/collection/home`                         | GET 读角度、POST 保存                  |
| `/api/v1/collector/actions/{action}`              | `DATACENTER_BACKEND_URL` | `/api/collection/actions/{action}`             | POST 提交白名单动作                    |
| `/api/v1/collector/cameras/{camera}`              | `DATACENTER_BACKEND_URL` | `/api/collection/cameras/{camera}`             | GET 预览三路 MJPEG 及完整腕部视野      |
| `/api/v1/collector/cameras/{camera}/snapshot`     | `DATACENTER_BACKEND_URL` | `/api/collection/cameras/{camera}/snapshot`    | GET 下载当前镜头与关节 ZIP             |
| `/api/replay`                                     | `DATACENTER_BACKEND_URL` | `/api/replay`                                  | GET 左臂回放状态及进度                 |
| `/api/replay/{action}`                            | `DATACENTER_BACKEND_URL` | `/api/replay/{action}`                         | POST 启动 start 或停止 stop            |
| `/api/v1/recordings`                              | `DATACENTER_BACKEND_URL` | `/api/recordings`                              | GET 采集记录和磁盘空间                 |
| `/api/v1/recordings/{id}/download`                | `DATACENTER_BACKEND_URL` | `/api/recordings/{id}/download`                | GET 下载单条采集记录 ZIP               |
| `/api/v1/recordings/download`                     | `DATACENTER_BACKEND_URL` | `/api/recordings/download`                     | POST 批量下载 ZIP                      |
| `/api/v1/recordings/{id}`                         | `DATACENTER_BACKEND_URL` | `/api/recordings/{id}`                         | GET 详情，DELETE 确认删除单条记录      |
| `/api/v1/recordings/{id}/product`                 | `DATACENTER_BACKEND_URL` | `/api/recordings/{id}/product`                 | PUT 保存或清除商品标签                 |
| `/api/v1/recordings/{id}/playback`                | `DATACENTER_BACKEND_URL` | `/api/recordings/{id}/playback`                | GET 录像时间轴                         |
| `/api/v1/recordings/{id}/frames/{camera}/{stamp}` | `DATACENTER_BACKEND_URL` | `/api/recordings/{id}/frames/{camera}/{stamp}` | GET 归档画面 JPEG                      |
| `/api/v1/recordings/delete`                       | `DATACENTER_BACKEND_URL` | `/api/recordings/delete`                       | POST 确认批量删除记录                  |
| `/api/v1/manager/overview`                        | `MANAGER_BACKEND_URL`    | `/api/overview`                                | 批次列表、商品计数、处理状态和存储空间 |
| `/api/v1/manager/rec?id=…`                        | `MANAGER_BACKEND_URL`    | `/api/rec?id=…`                                | 批次详情、标签、每条的判定和原因       |

上表未标注方法的路由使用 GET。电机参数使用同源空请求 `POST /api/arms/{side}/parameters`，通过 `DATACENTER_BACKEND_URL` 原路径转发。必须带上同源 Origin，不能携带查询参数和请求体。浏览器等待上限为 2.5 秒，转发等待上限为 1.5 秒。同臂并发或 1 秒内重复查询时上游返回 429。

关节和电机查询只允许 `left` 和 `right`。关节、状态和概览查询均不接受参数。旧版管理服务的详情只接受一个非空 `id`，从概览的 `recordings[].id` 取得。服务端重新编码该值，拒绝目录分隔符和 `..`。旧版管理服务未开放标注、上传和清理接口。

动作只允许 `preview_on`、`preview_off`、`return_home`、`shadow_on`、`shadow_off`、`start`、`stop`，携带 session、confirmed，回位附带 revision。点击「停止采集」直接提交当前 session 和 `confirmed: true`，后端仍核对会话编号。仅在影子跟随中打开确认框并确认回位时额外发送 `resume_shadow: true`，独立回位不传。该字段仅允许出现在 `return_home` 请求中，传入时必须为布尔真值。后端复核请求与当前影子状态一致性。HOME 保存需要两组七轴角度、revision 和 confirmed。写请求要求同源 Origin 和 JSON。预览仅允许 wrist、wrist-full、gemini 和 depth。腕部放大时切换到 wrist-full，关闭时恢复 wrist。[流转发](../../src/lib/server/collectorStream.ts) 校验 MIME 和分隔符，客户端断开或连续 7 秒没有完整 JPEG 时释放上游。放大画面时卸载原位置的流。

放大视图中的 [Snapshot](../../src/components/collection/Snapshot.tsx) 仅在现场画面就绪时允许下载，使用 wrist、gemini 或 depth。wrist 快照始终包含完整鱼眼画面。快照代理只允许同源、无查询参数的 GET，等待上游最多 5 秒。它校验 ZIP 类型、文件头及带有对应镜头名和时间戳的附件文件名，屏蔽上游 Cookie。浏览器以 Blob 触发下载，打包期间禁用按钮，关闭弹窗会取消未完成的下载。

## 转发约定

- 只按代码内的映射访问上游。拒绝地址中的凭据、附加路径、查询和片段。浏览器不能指定目标服务地址。
- 校验请求携带的 Origin 和跨站标记。上游请求不携带浏览器的 Cookie 或 Authorization，不跟随重定向。当前没有用户认证层，接入真实数据时应限制服务的访问范围。
- 禁用缓存，取消请求时向上游传递取消信号。除预览流、快照和采集记录附件外只转发 JSON 内容及 HTTP 状态码，不把上游 Cookie 发给浏览器。保留上游返回的业务错误，例如未知批次的 404。
- 参数错误返回 400，跨源校验失败返回 403，不支持的请求方法返回 405。配置缺失或无效返回 503，上游不可达、重定向或不返回有效 JSON 时返回 502，超时返回 504。通用查询代理中 DataCenter 查询超时 1.5 秒，旧版管理查询超时 10 秒。
