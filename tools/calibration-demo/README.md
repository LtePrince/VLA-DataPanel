# Windows 六点标定演示

将前后端的 `dev/jychen` 分支放在同一工作目录下。以下示例沿用本地目录名，前端也可以叫 `UMall-DataPanel`，后端也可以叫 `UMall-DataCenter`。

```text
项目目录/
  UMall/
    VLA-DataCenter/
    VLA-DataPanel/
      tools/calibration-demo/
  outputs/
    calibration-local/
      UMALL-X3-Gemini-20261229.zip
```

采样包需单独放置，仓库不包含原图或采集历史。使用 Node.js 24 在前端运行 `npm ci`，后端用 Python 3.12 或更高版本在仓库根目录建立 `.venv` 并安装项目。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e .
```

双击本目录的 `Open-Calibration.cmd`。演示后端监听 127.0.0.1 的 18341 端口，前端通过 [标定采集](http://127.0.0.1:3100/calibration) 访问。脚本只为演示进程清空现场数据源，不改动本地配置文件。首次运行缺少前端构建时会自动构建。若已更新前端代码，先结束旧演示，再在前端运行 `npm run build`。

页面应显示「演示模式」。标定记录保存在采样包旁的 `records` 目录。停留、运动和相机接收时间为模拟值。演示期间不会连接机械臂或现场相机。

可选的浏览器联测需要 Chrome。启动演示并确认空闲后，在前端根目录运行 `node tools/calibration-demo/Test-Calibration.mjs`。脚本校验演示来源后才执行，新增一条停止记录和一条完整记录，并更新采样包旁的截图与 `checked.zip`。
