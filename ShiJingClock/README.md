# 时静 1.6.2

这是时静的独立 Android 源码工程。应用包名为 `com.dsh.deskclock`，最低支持 Android 7.0（API 24），目标 API 为 34。

- `app/main/java` 放置 Android Activity、AI 接口、相机与提醒代码。
- `app/main/assets/www` 放置 WebView 使用的本地界面、表盘与字体。
- `app/main/res` 和 `app/main/AndroidManifest.xml` 放置原生资源与应用声明。
- `build.py` 负责编译资源和 Java、生成 DEX、打包及可选签名。

## 本地构建

准备 Python 3.9 或更高版本、JDK 21，以及 Android SDK Platform 34 和 Build Tools 34.0.0。构建使用已安装工具，可离线运行。

```powershell
python build.py --sdk "C:\Android\Sdk" --java-home "C:\Java\jdk-21"
```

也可以设置 `ANDROID_HOME` 和 `JAVA_HOME`，然后执行 `python build.py`。默认输出在 `build` 目录。带 `-unsigned` 的 APK 需签名后才能安装。

## 签名与升级

```powershell
python build.py --sdk "C:\Android\Sdk" --java-home "C:\Java\jdk-21" --keystore "C:\keys\release.jks" --alias your_alias
```

脚本会提示输入密钥库密码。也可以通过进程环境变量 `SHIJING_STORE_PASSWORD` 提供密钥库密码，并在私钥密码不同时设置 `SHIJING_KEY_PASSWORD`。覆盖安装已有版本需要对应的原签名证书。源码归档不包含签名密钥或 AI API Key。
