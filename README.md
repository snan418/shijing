# 时静 · ShiJingClock

**时静是一款适用于 Android 和 Windows 的桌面时钟。** 把手机横放在书桌上，或在电脑上打开全屏时钟，就能看到时间、天气和接下来的安排。需要专注时，可以开启番茄钟，或切到只显示时间的极简模式。

[下载 Windows x64 版](https://github.com/snan418/shijing/releases/download/v1.2.1/ShiJingClock-v1.2.1-Windows-x64.zip) · [下载 Android 版](https://github.com/snan418/shijing/releases/download/v1.2.1/ShiJingClock-v1.2.1.apk) · [双端源码](https://github.com/snan418/shijing/releases/download/v1.2.1/ShiJingClock-v1.2.1-Source.zip) · [1.2.1 发布说明](https://github.com/snan418/shijing/releases/tag/v1.2.1) · [历史版本](https://github.com/snan418/shijing/releases)

![时静横屏主页，左侧显示时间与秒环，右侧显示今日待办](ShiJingClock/docs/screenshots/shijing-home.png)

## 1.2.1 · Windows 开机自启与桌面时钟

**1.2.1 是继 2.0.0 后发布的新版。** Android 构建号已从 36 提升至 37，沿用相同签名，可覆盖升级。

在 **设置 → 显示** 中开启「开机自启」，下次登录当前 Windows 账户时会自动打开时静。默认关闭。开启后会在当前用户的启动文件夹中创建快捷方式，关闭后移除。移动程序或换用新版本后，请在新目录打开时静并重新开启此项。若曾在 Windows 启动应用中禁用时静，也需在那里启用。

打开 **设置 → 显示 → 桌面时钟**，点「仅看桌面时钟」收起主窗口。也可右键系统托盘里的时静图标打开或关闭小窗。选择「启动时仅显示桌面时钟」后，下次运行时静会自动收起主窗口。

在显示设置中点选预设。默认的「流光」使用薄荷色秒环，「翻页」将时分放进四张数字卡片，「星轨」把指针表盘和数字时间并排显示。「山岚」保留原有的不透明山景。

前三种预设可在显示设置中调节背景透明度（0% 至 75%，默认 38%）。数值越高，背后的壁纸越清晰。壁纸较花时可降低透明度。开启「浅色背景」会同步切换为深色文字。

![Windows 桌面时钟，五项快捷信息均已开启，日程和课表为演示数据](ShiJingClock/docs/screenshots/windows-desktop-clock.png)

**跟随桌面（默认）**　时钟显示在壁纸和桌面图标之间。图标在上方，点击、右键和拖动框选都由桌面接收。

**始终置顶**　右键系统托盘里的时静图标，选择「置顶并操作时钟」即可拖动小窗、右键切换预设或使用下表中的快捷入口。调整好位置后，右键小窗选「跟随桌面」，或在托盘选「时钟跟随桌面」，时钟会留在原位并回到图标下方。

需要更大的字，可在显示设置中开启「放大显示」。时制与秒数跟随主时钟。关闭全部快捷信息可只显示日期和时间。

| 点击位置 | 显示内容与操作 |
| --- | --- |
| 时间、日期 | 点时间打开番茄钟，点日期打开日程。 |
| 日程 | 优先显示接下来一条未完成的安排，没有后续安排时显示最近逾期的一条。 |
| 待办 | 显示未设日期的待办数量和第一条内容，点「＋」直接新建待办。 |
| 课表 | 查看当前或下一节课的时间、课程和教室，点按进入课表。 |
| 性能 | 显示本机 CPU 和内存占用率，点按查看详细指标。启用此项会在主窗口隐藏时继续采集。 |
| AI | 显示接口配置状态，点按打开 AI 问答。配置和发送方式与主窗口相同。 |

小窗开启后，选中的内容可在桌面上直接看到。共享屏幕前可在托盘关闭小窗。退出时静会同时关闭小窗。

## 轻点表盘，切换时迹

打开 **设置 → 时迹 → 启用时迹**，轻点表盘中央即可在两种样式之间切换。下图展示了同一时刻的两种读法。

| 同心双环 | 环绕双盘 |
| :---: | :---: |
| ![同心双环，内圈显示分钟，外圈显示秒数](ShiJingClock/docs/screenshots/shijing-rings.png) | ![环绕双盘，分秒刻度沿弧线延伸到屏幕边缘](ShiJingClock/docs/screenshots/shijing-orbit.png) |
| 分针指向内圈，秒针指向外圈。 | 跟随指针，看大刻度盘沿屏幕边缘转动。 |

时迹在切换时保留中央表盘和指针，让两组刻度平滑交替。动画中再次轻点，表盘会从当前位置折返。Windows 竖屏同时显示性能曲线时，中央表盘也会留在图表上方。喜欢静态切换时，可在系统中开启「减少动态效果」。

## 一天里可以这样用

- **上课前**　从教务网站导入整学期课表，核对开学日期和上课周次。在手机桌面小组件或 Windows 课表浮窗查看下一节课。
- **自习时**　设定一轮 25 分钟的专注计时。遇到难题，可以在「日程 → AI 问答」发图追问，或让 AI 结合已选的待办规划复习时间。需要自行配置兼容接口，识图还需要支持图片的模型。
- **使用电脑时**　在主页查看处理器占用率、帧率和网络曲线。也可以用 USB 或 Wi-Fi 连接手机，把手机当作性能监视屏。支持的无线外设还会显示剩余电量。

日程和课表保存在当前设备，无需注册时静账号。手机与电脑配对后共享的是性能读数，日程和课表各自保存。下方有[数据与隐私说明](#数据与隐私)。

## Windows 预览

主页底部可进入日程、番茄钟、课表和性能检测。截图中的天气、日程与性能数据均用于演示。

![时静 Windows 时钟与性能卡片](ShiJingClock/docs/screenshots/windows-clock.png)

![时静 Windows 性能检测与连接入口](ShiJingClock/docs/screenshots/windows-performance.png)

## 安装与升级

**Android**　使用 Android 7.0（API 24）或以上设备，打开 `ShiJingClock-v1.2.1.apk`。如系统提示，允许当前浏览器或文件管理器安装该 APK。已安装使用同一发布证书签名的旧版本时，可直接覆盖安装并保留本机数据。

**Windows**　本地构建目录内可直接双击 `ShiJingClock.exe`。若下载的是 Windows x64 版 ZIP，请先完整解压。支持 Windows 10／11 x64，需要 .NET Framework 4.8 和 Microsoft Edge WebView2 Runtime。程序依赖同目录的 DLL 和 `www` 文件夹。[获取 WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)

Windows 和 Android 版均为 `1.2.1`。Android 应用包名为 `com.dsh.deskclock`，构建版本号为 `37`，高于上一版的 36。

## 时钟、天气与外观

| 功能 | 用法 |
| --- | --- |
| 数字时钟 | 在外观设置选择经典、翻页或描边。翻页数字使用半透明卡片。支持 12／24 小时制，可单独控制秒数和农历显示。 |
| 时迹 | 轻点中央表盘，在同心双环与环绕双盘之间连续切换。也可以在设置中选择样式。 |
| 显示设置 | 可调时钟大小、亮度和背景遮罩，支持自选背景和屏幕常亮。Windows 版以窗口比例对应横屏、竖屏和自动布局，按 F11 全屏，支持窗口置顶。亮度自适应需要设备具备环境光传感器。 |
| 天气 | 显示当前温度、地点和当天高低温。支持搜索城市或区县。Windows 使用当前位置时，向 BigDataCloud 查询区县和城市名称。天气来自 Open-Meteo，断网时可显示已有缓存。 |

## 番茄时钟

Android 和 Windows 均可在时钟页的「设置 → 番茄时钟」开始专注或休息。默认专注 25 分钟、休息 5 分钟，可分别调整时长。支持暂停、继续和重置。运行中的倒计时也会显示在时钟页，计时和时长设置保存在当前设备。

计时结束会显示完成状态并响铃。Android 首次使用后台响铃时可在番茄时钟页授权。Windows 关闭窗口后可在任务栏托盘继续运行。

## 电脑性能检测与连接

在时静 Windows 版打开「设置 → 性能检测」。Windows 版直接采集本机指标。在「显示项目」中可单独选择帧率、CPU、GPU、内存、磁盘、网络和无线设备电量。传感器和显卡细项取决于硬件及驱动。

在「显示位置」开启「详细性能监测」可在设置页查看实时曲线和硬件数据。开启「时钟页显示详情」后，CPU、GPU、内存、帧率、网络接收与发送、磁盘读取与写入各有一张卡片，同一张卡片内显示当前读数和独立曲线。

开启「性能悬浮窗」可在 Windows 桌面查看所选读数。「悬浮窗内容」中的选择与主页和设置页独立保存。悬浮窗可拖动，主窗口隐藏后仍可使用。

性能检测页顶部可直接选择「USB 有线连接」或「Wi-Fi 无线连接」。

### 实时帧率

Windows x64 版默认开启「前台应用帧率」。在「设置 → 性能检测」打开悬浮窗，然后切到要测量的游戏或应用。PresentMon 统计前台程序每秒提交的画面数。切回时静或缺少有效样本时，界面会清除上一次读数。手机可通过 USB 或 Wi-Fi 查看电脑传来的帧率和采集状态。

如果显示「缺少采集权限」，请联系 Windows 管理员将当前账户加入 Performance Log Users（性能日志用户）组，注销并重新登录系统后再打开时静。时静不会自行变更账户权限。

关闭「前台应用帧率」后，仅显示 Windows 报告的桌面合成帧率。系统没有提供有效的已显示帧计数时，读数留空。[PresentMon 采集权限与使用说明](https://github.com/GameTechDev/PresentMon/tree/v2.6.0)

### 无线设备电量

Windows 版通过 BatteryHub v2.4 的独立 `batteryhub-json` 程序采集电量。开启性能检测后，时静在后台每分钟读取一次已连接的兼容设备，可显示蓝牙和部分 2.4 GHz 鼠标、键盘、耳机与手柄的电量。设备报告充电状态时也会显示「充电中」。手机通过 USB 或 Wi-Fi 连上电脑后可查看电脑采集的读数。[BatteryHub 支持的设备](https://github.com/ferloom/Wireless-Device-Battery-Monitor/tree/v2.4#supported-devices)

### USB 有线连接

1. 用 USB 数据线连接手机，在手机上授权 USB 调试。
2. 在手机时静打开「设置 → 性能检测」，开启功能，选择 USB 或自动模式并复制 USB 配对码。
3. 在 Windows 时静的连接设置中粘贴配对码。时静会自动查找 ADB。电脑没有 ADB 时，点「下载 ADB」从 Google 下载并校验，或选择已解压的官方 `adb.exe`。开启 USB 共享后，手机即可读取性能数据。 [Android Platform-Tools](https://developer.android.com/tools/releases/platform-tools)

源码包保留了兼容 PhoneBox Agent 的独立 USB 桥接脚本，供仍使用外置代理的电脑运行。该脚本需要 Python 3.9 或以上版本。

```powershell
python pc-monitor/phonebox_bridge.py
```

### Wi-Fi 无线连接

1. 让手机与电脑连接同一个局域网。在时静 Windows 版选择电脑的局域网 IPv4 地址并开启 Wi-Fi 共享。Windows 防火墙出现提示时，允许应用在专用网络通信。
2. 复制 Windows 版显示的完整 Wi-Fi 配对信息，粘贴到手机「设置 → 性能检测」。选择 Wi-Fi 或自动模式，保存并连接。
3. 自动模式优先使用 USB，未连上时尝试已配对的 Wi-Fi。只用 Wi-Fi 时，手机无需开启 USB 调试。电脑地址变更时，在 Windows 版切换至新地址后重新复制配对信息。

USB 和 Wi-Fi 共享只提供配对后的性能数据。Wi-Fi 连接用 HTTPS 验证从电脑端复制的证书指纹。[PhoneBox 性能监控与连接的参考源码](https://github.com/ersinkoc/phonebox/tree/ec32140248c5338f8947e9242aa608806ceb761e)

## 日程与提醒

- 在「日程」手动创建待办，设置日期、时间和提醒方式。时钟主页可显示待办，点圆圈标记完成。
- Android 支持系统通知、指定日期响铃和调用系统时钟。Windows 使用系统托盘通知和时静闹钟。点击 Windows 窗口的关闭按钮时，时静会留在托盘继续提醒。托盘菜单的「退出时静」会结束程序。
- 用「AI 问答」生成待确认的日程草稿。例如输入「明天下午三点交实验报告，发通知提醒我」，再核对日期、时间和提醒方式后保存。

## AI 问答

1. 打开「日程 → AI API 设置」，填入与 OpenAI Chat Completions 格式兼容的 **HTTPS 接口地址、模型名和 API Key**，保存后进入「AI 问答」。
2. 可输入问题、继续追问、获取学习建议，或让 AI 帮忙规划日程。使用「拍题 / 拍照」或「选图」可上传题目和日程图片，需要所选模型支持图片输入。
3. 要结合待办安排复习，点「学习计划」，补充科目、截止日期和可用时间。勾选「本次向 AI 分享未完成日程」后再提问，即可参考已排事项。
4. 日程草稿和外观调整建议会显示核对入口，由你确认后应用。

应用支持文字和图片提问，无需麦克风权限。

## 课程表

### 导入和查看

- **教务网站**　在「课表」点「教务网站导入」，输入学校提供的教务网址。南京工业大学可在导入窗口点「南工统一认证」打开学校认证。在学校网页完成登录，打开个人课表，选好学期后点「读取课表」。支持可识别的整学期列表和表格，导入前可核对第一周开学日期、周次、节次和教室。缺少时间时可按节次补填。
- **PDF**　点「导入 PDF」，选择最多 6 页的课表 PDF。应用会把页面图像发送至你配置的视觉 AI 接口，识别结果需要核对。
- **文件**　可导入时静 JSON 备份和 UTF-8 CSV。在课表页使用「导出备份」可以保存本机课表。
- **查看与维护**　再次打开课表时默认显示当前周，可跳转到其他周或查看全学期。支持录入单双周课程、课程笔记、课前提醒和单周调课、停课。课前提醒以当前选中的课表为准。

CSV 首行使用以下列名。星期用 `1` 到 `7` 表示周一至周日，时间为 24 小时制，周次支持 `每周`、`单周` 和 `双周`。

```csv
课程,星期,开始,结束,教室,老师,起始周,结束周,周次
大学英语,1,08:10,09:50,教学楼 201,王老师,1,16,每周
```

### 桌面课表

长按手机桌面空白处，进入系统的小组件列表，选择「时静课表」。放置时可设置背景透明度。小组件显示当前课表的下一节或正在进行的课程，点按可打开课表。应用内课表页的「桌面小组件设置」可调整默认背景透明度。

在 Windows 的「课表 → 桌面课表浮窗」打开桌面课表，在同一栏可调背景透明度。浮窗可拖动，点按打开课表，右键即可关闭。

## 数据与隐私

- 日程、课表、外观和自选背景保存在本机，日程与课表无需时静账号。
- 使用 AI 时，当前问答内容、附图及设备时间会发给所配置的接口。勾选分享日程时，本轮请求也会包含未完成日程。API Key 分别由 Android Keystore 和 Windows DPAPI 保护。
- 教务登录在学校网页内完成。天气请求包含所选位置的经纬度，自动定位功能使用 Android 的定位权限。
- 手机的性能检测开关和电脑侧连接共享均默认关闭。开启后，电脑性能指标通过 USB 或已配对的本地 Wi-Fi 传输。
- 发布附件和源码不包含签名密钥、API Key 或个人课表。

## 界面与操作

默认夜幕背景使用分层山景。时钟旁的细环显示秒进度，关闭秒数后一起隐藏。轻触空白处可找回快捷入口，鼠标移动也会唤出快捷入口。宽窗口使用左侧分类，手机竖屏的设置面板从底部打开，键盘可用方向键切换分类。系统选择减少动态效果时，界面会略过弹性过渡。

交互参考清晨方白晓的 [DawnUI](https://github.com/csuyincs-creator/dawnui)，包括 [Elastic](https://github.com/csuyincs-creator/dawnui/blob/main/lib/set-04.js) 的切换反馈与 [Essentials](https://github.com/csuyincs-creator/dawnui/blob/main/lib/set-08.js) 的亮度、弹层交互。时静使用独立的本地实现，未捆绑该库。

## 双端架构

Android WebView 和 Windows WebView2 从同一份 `app/main/assets/www/` 加载界面。原生层负责系统权限、设备和后台提醒。页面隐藏时暂停时钟和表盘动画，恢复时按实际时间刷新。番茄钟按截止时间计算剩余时长，暂停和结束后不再轮询。

| 文件 | 职责 |
| --- | --- |
| `app.js` | 初始化、前后台状态、时钟调度、日程和设置界面 |
| `settings.js` | 保留已有存储键，校验设置，合并连续写入 |
| `shiji.js`、`calendar.js` | 表盘绘制和动效、农历与节日计算 |
| `weather.js` | 城市搜索、定位、天气缓存与过期请求取消 |
| `metrics.js`、`performance.js` | 两端共享读数校验、汇总和展示。Windows 图表复用同一采样结果 |
| `WindowBrightness.java`、`DesktopBrightness.cs` | 各平台独立管理光传感器和亮度 |
| `WeatherPlaceResolver.java` | 封装 Android 新旧版地名解析接口 |
| `tools/package_release.py` | 核对两端版本、资源和依赖，生成 Windows 包、源码包和 SHA-256 清单 |

## 本地开发

安装 Node.js 后，在源码根目录运行以下命令，可离线测试偏好设置、农历回退、性能数据、天气请求竞争，以及番茄钟计时和提醒恢复。

~~~powershell
node tests/shared.mjs
node tests/pomodoro.mjs
~~~

源码压缩包中的 `ShiJingClock/` 包含共享 Web 界面以及 Android、Windows 两套原生接口。

| 路径 | 内容 |
| --- | --- |
| `app/main/java/com/dsh/deskclock/` | Android Activity、教务网站导入、AI 接口、提醒和桌面小组件 |
| `app/main/assets/www/` | 本地页面、时钟样式、课表视图及网页课表解析 |
| `app/main/res/` 和 `app/main/AndroidManifest.xml` | 原生资源、权限与组件声明 |
| `pc-monitor/phonebox_bridge.py` | 从 PhoneBox 桌面代理读取指标的 USB 连接脚本 |
| `windows/` | Windows 桌面时钟界面、USB 和 Wi-Fi 性能共享，以及构建脚本 |
| `build.py` | 编译资源和 Java、生成 DEX、打包与签名 |

准备 **Python 3.9+**、**JDK 21**、**Android SDK Platform 34** 和 **Build Tools 34.0.0**。安装依赖后可离线构建。在项目目录执行以下命令。

```powershell
python build.py --sdk "C:\Android\Sdk" --java-home "C:\Java\jdk-21"
```

也可设置 `ANDROID_HOME` 和 `JAVA_HOME` 后执行 `python build.py`。默认输出目录为 `build/`。安装前需签名，可用下列命令生成自签名 APK。

```powershell
python build.py --sdk "C:\Android\Sdk" --java-home "C:\Java\jdk-21" --keystore "C:\keys\release.jks" --alias your_alias
```

构建脚本可交互读取密钥库密码，也可通过进程环境变量 `SHIJING_STORE_PASSWORD` 提供密码。私钥密码与密钥库密码不同时，设置 `SHIJING_KEY_PASSWORD`。自签名包如使用不同证书，无法覆盖已安装的官方发布包。

### 构建 Windows 版

在装有 .NET Framework 4.8 的 Windows 上，从源码项目目录运行下列命令。脚本使用系统自带的 C# 编译器，下载并校验固定版本的 WebView2 SDK、PDF.js 和 x64 版 PresentMon。已有离线资源时，可用 `-SdkPath` 指定 SDK 解压目录、`-PdfArchive` 指定 PDF.js 压缩包、`-PresentMonPath` 指定包含 `PresentMon.exe` 和 `PresentMon-LICENSE.txt` 的文件夹。

```powershell
.\windows\build.ps1 -Output .\build\windows\ShiJingClock.exe
```

Windows x64 ZIP 随附 WebView2 SDK、PDF.js 和 PresentMon 的许可文件。PDF.js 用于在本机渲染课表页面。[WebView2](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution) · [Mozilla PDF.js](https://github.com/mozilla/pdf.js) · [PresentMon 2.6.0](https://github.com/GameTechDev/PresentMon/releases/tag/v2.6.0)

随 Windows 发布包附带的 `batteryhub-json.exe` 按 GPL-3.0-or-later 分发，其源代码和许可证在 `third-party/BatteryHub/`。源码压缩包内的 `SHIJINGCLOCK-BUILD.md` 记录了配套编译命令。构建时静时，可通过 `-BatteryHubPath` 指定同时包含 `batteryhub-json.exe`、`BatteryHub-LICENSE.txt` 和 `BatteryHub-Source.zip` 的文件夹。[BatteryHub v2.4 源码及构建说明](https://github.com/ferloom/Wireless-Device-Battery-Monitor/tree/v2.4)

---

Designed by 楠木
