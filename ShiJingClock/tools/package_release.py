from hashlib import sha256
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

from xml.etree import ElementTree
import shutil

if not __debug__:
    raise SystemExit("Package validation requires Python assertions")
root = Path(__file__).resolve().parents[1]
build = Path(sys.argv[1]).resolve()
outputs = Path(sys.argv[2]).resolve()
manifest = ElementTree.parse(root / "app/main/AndroidManifest.xml").getroot()
number = manifest.attrib["{http://schemas.android.com/apk/res/android}versionName"]
version = "ShiJingClock-v" + number
assert f'Version = "{number}"' in (root / "windows/DesktopBridge.cs").read_text(encoding="utf-8")
program = (root / "windows/Program.cs").read_text(encoding="utf-8")
for attr in ("AssemblyVersion", "AssemblyFileVersion"):
    assert f'{attr}("{number}.0")' in program
assert f'AssemblyInformationalVersion("{number}")' in program
assert f'version="{number}.0"' in (root / "windows/ShiJingClock.manifest").read_text(encoding="utf-8")
assert f'return "{number}";' in (root / "app/main/java/com/dsh/deskclock/MainActivity.java").read_text(encoding="utf-8")
assert f'时静 v{number}' in (root / "app/main/assets/www/index.html").read_text(encoding="utf-8")
readme = root / "README.md"

required = {
    "ShiJingClock.exe", "ShiJingClock.exe.config", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
    "WebView2Loader.dll", "WebView2-LICENSE.txt", "WebView2-NOTICE.txt", "www/index.html",
    "PresentMon.exe", "PresentMon-LICENSE.txt",
    "www/windows.js", "www/desktop-performance.js", "www/desktop-performance.css", "www/pdfjs/build/pdf.min.mjs", "www/pdfjs/build/pdf.worker.min.mjs",
    "www/pdfjs/LICENSE",
}
batteryhub_files = {"batteryhub-json.exe", "third-party/BatteryHub/BatteryHub-LICENSE.txt",
                    "third-party/BatteryHub/BatteryHub-Source.zip"}
required.update(batteryhub_files)
windows_files = {
    file.relative_to(build).as_posix(): file for file in build.rglob("*")
    if file.is_file() and (file.relative_to(build).as_posix() in required or file.is_relative_to(build / "www"))
}
assert required <= windows_files.keys(), required - windows_files.keys()
assert windows_files["ShiJingClock.exe"].read_bytes()[:2] == b"MZ"
if batteryhub_files <= windows_files.keys():
    assert windows_files["batteryhub-json.exe"].read_bytes()[:2] == b"MZ"
    source_path = windows_files["third-party/BatteryHub/BatteryHub-Source.zip"]
    with ZipFile(source_path) as batteryhub_source:
        assert batteryhub_source.testzip() is None
        names = batteryhub_source.namelist()
        assert any(path.endswith("/src/bin/json.rs") for path in names)
        assert any(path.endswith("/Cargo.lock") for path in names)
        assert any(path.endswith("/LICENSE") for path in names)
assert sha256(windows_files["PresentMon.exe"].read_bytes()).hexdigest() == (
    "b2a706bc6ad475749e3b7e3409263aa1e6906d45bdcf993f6dbc0f660188f1af"
)
assert sha256(windows_files["PresentMon-LICENSE.txt"].read_bytes()).hexdigest() == (
    "4c949341b1893c8c6ad82f7fb4eedf622cd1fd9c22a9af8f19b2dac19d1947b6"
)
for file in (root / "app/main/assets/www").rglob("*"):
    if file.is_file():
        relative = file.relative_to(root / "app/main/assets").as_posix()
        assert windows_files[relative].read_bytes() == file.read_bytes(), relative
for file in (root / "windows/web").rglob("*"):
    if file.is_file():
        relative = "www/" + file.relative_to(root / "windows/web").as_posix()
        assert windows_files[relative].read_bytes() == file.read_bytes(), relative
windows_files["README.md"] = readme
screenshots = sorted((root / "docs/screenshots").glob("*.png"))
assert {path.name for path in screenshots} == {
    "windows-clock.png", "windows-performance.png", "windows-desktop-clock.png",
    "shijing-home.png", "shijing-rings.png", "shijing-orbit.png"
}
for image in screenshots:
    assert image.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    windows_files[image.relative_to(root).as_posix()] = image

for name, file in windows_files.items():
    if not file.is_relative_to(build):
        (build / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(file, build / name)

with ZipFile(outputs / (version + ".apk")) as apk:
    assert apk.testzip() is None
    for path in (root / "app/main/assets/www").rglob("*"):
        if path.is_file():
            assert apk.read(path.relative_to(root / "app/main").as_posix()) == path.read_bytes()

with ZipFile(outputs / (version + "-Windows-x64.zip"), "w", ZIP_DEFLATED) as archive:
    for name, file in sorted(windows_files.items()):
        archive.write(file, name)
with ZipFile(outputs / (version + "-Windows-x64.zip")) as archive:
    assert archive.testzip() is None
    assert set(archive.namelist()) == windows_files.keys()
    for name in archive.namelist():
        assert archive.read(name) == (build / name).read_bytes(), name

files = [root / name for name in ("build.py", ".gitignore", "tools/strip_method_parameters.py",
                                  "pc-monitor/phonebox_bridge.py", "README.md")]
files.extend(screenshots)
files.append(root / "tools/package_release.py")
files.extend(path for path in (root / "tests").iterdir() if path.suffix in (".mjs", ".cs"))
files.extend(path for path in (root / "app").rglob("*") if path.is_file())
files.extend(path for path in (root / "windows").rglob("*") if path.suffix in (".cs", ".ps1", ".js", ".css", ".config", ".manifest"))
def in_archive(file):
    assert file.is_file() and file.suffix.lower() not in (".jks", ".keystore", ".pfx", ".pem", ".key", ".env")
    return "ShiJingClock/" + file.relative_to(root).as_posix()

with ZipFile(outputs / (version + "-Source.zip"), "w", ZIP_DEFLATED) as archive:
    for file in sorted(files):
        archive.write(file, in_archive(file))
with ZipFile(outputs / (version + "-Source.zip")) as archive:
    assert archive.testzip() is None
    assert set(archive.namelist()) == {in_archive(file) for file in files}

packages = sorted(list(outputs.glob("*.zip")) + list(outputs.glob("*.apk")))
assert len(packages) == 3
if build == outputs:
    packages.append(build / "ShiJingClock.exe")
(outputs / "SHA256SUMS.txt").write_text("".join(
    f"{sha256(path.read_bytes()).hexdigest()}  {path.name}\n" for path in packages
), encoding="ascii")
print("Verified Windows, Android, shared Web assets, bundled components and source.")
