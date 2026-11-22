"""Build the clock from a JDK and the Android SDK, without an agent or package manager."""

import argparse
import getpass
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from xml.etree import ElementTree
from zipfile import BadZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo
import zlib

from tools.strip_method_parameters import main as strip_method_parameters

ROOT = Path(__file__).resolve().parent
MAIN = ROOT / "app" / "main"
SDK_API = 34
MIN_SDK = 24
ANDROID = "{http://schemas.android.com/apk/res/android}"
EXE = ".exe" if os.name == "nt" else ""


def tool(args, *, allow_crash=False, env=None):
    command = [str(arg) for arg in args]
    result = subprocess.run(command, cwd=ROOT, env=env, check=False)
    # Some Windows Android SDK builds write the complete ZIP data and crash
    # before emitting the central directory. Only the resource linker may recover.
    if result.returncode and not (
        allow_crash and result.returncode & 0xFFFFFFFF == 0xC0000005
    ):
        raise RuntimeError(f"{Path(command[0]).name} failed (exit {result.returncode})")
    return result.returncode


def recovered_entries(path):
    """Read intact local ZIP records after the Windows resource linker crash."""
    data = path.read_bytes()
    offset = 0
    header = struct.Struct("<4s5H3I2H")
    while data[offset:offset + 4] == b"PK\x03\x04":
        _, _, flags, method, _, _, crc, size, raw_size, name_len, extra_len = (
            header.unpack_from(data, offset)
        )
        if flags & 8 or method not in (ZIP_STORED, ZIP_DEFLATED):
            raise BadZipFile("Resource linker's partial ZIP uses unsupported records")
        name_start = offset + header.size
        start = name_start + name_len + extra_len
        name = data[name_start:name_start + name_len].decode("utf-8").replace(chr(92), "/")
        offset = start + size
        chunk = data[start:offset]
        contents = zlib.decompress(chunk, -15) if method == ZIP_DEFLATED else chunk
        if len(contents) != raw_size or zlib.crc32(contents) != crc:
            raise BadZipFile(f"Corrupt resource entry: {name}")
        yield name, contents, method


def zip_entries(path):
    with ZipFile(path) as archive:
        for entry in archive.infolist():
            yield entry.filename, archive.read(entry), entry.compress_type


def package(linked, partial, dex, destination):
    assets = {
        "assets/" + path.relative_to(MAIN / "assets").as_posix(): path.read_bytes()
        for path in (MAIN / "assets").rglob("*") if path.is_file()
    }
    entries = recovered_entries(linked) if partial else zip_entries(linked)
    seen = set()
    with ZipFile(destination, "w") as archive:
        for name, contents, method in entries:
            if name in seen or (".." in name.split("/")) or name.startswith("/"):
                raise BadZipFile(f"Unexpected package entry: {name}")
            if name in assets and assets[name] != contents:
                raise BadZipFile(f"Asset mismatch: {name}")
            seen.add(name)
            if method == ZIP_STORED:
                from zipfile import ZipInfo
                entry = ZipInfo(name)
                position = archive.fp.tell() + 30 + len(name.encode("utf-8"))
                if position % 4:
                    padding = (-position - 4) % 4
                    entry.extra = struct.pack("<HH", 0xD935, padding) + bytes(padding)
                archive.writestr(entry, contents)
            else:
                archive.writestr(name, contents, ZIP_DEFLATED)
        if not ({"AndroidManifest.xml", "resources.arsc"} | assets.keys()) <= seen:
            raise BadZipFile("Missing Android resources or app assets")
        for path in sorted(dex.glob("classes*.dex")):
            archive.write(path, path.name, ZIP_DEFLATED)
    with ZipFile(destination) as archive:
        if "classes.dex" not in archive.namelist() or archive.testzip() is not None:
            raise BadZipFile("APK assembly failed integrity validation")


def build(options):
    version = ElementTree.parse(MAIN / "AndroidManifest.xml").getroot().get(
        ANDROID + "versionName"
    )
    sdk = Path(options.sdk).resolve()
    jdk = Path(options.java_home).resolve()
    build_tools = sdk / "build-tools" / options.build_tools
    android_jar = sdk / "platforms" / f"android-{SDK_API}" / "android.jar"
    aapt2 = build_tools / ("aapt2" + EXE)
    javac = jdk / "bin" / ("javac" + EXE)
    java = jdk / "bin" / ("java" + EXE)
    d8 = build_tools / "lib" / "d8.jar"
    signer = build_tools / "lib" / "apksigner.jar"
    for path in (android_jar, aapt2, javac, java, d8, signer):
        if not path.is_file():
            raise FileNotFoundError(path)

    output = Path(options.output or ROOT / "build" / (
        f"ShiJingClock-v{version}.apk" if options.keystore
        else f"ShiJingClock-v{version}-unsigned.apk"
    )).resolve()
    if output.suffix.lower() != ".apk":
        raise ValueError("Output must end in .apk")
    # External SDK and JDK tools use project-relative paths for source files.
    with tempfile.TemporaryDirectory(prefix=".android-build-", dir=ROOT) as temporary:
        stage = Path(temporary).relative_to(ROOT)
        flats = stage / "flat"
        classes = stage / "classes"
        dex = stage / "dex"
        for folder in (flats, classes, dex):
            (ROOT / folder).mkdir()
        resources = sorted(path.relative_to(ROOT) for path in (MAIN / "res").rglob("*")
                           if path.is_file())
        tool([aapt2, "compile", "-o", flats, *resources])
        linked = stage / "linked.apk"
        partial = tool([
            aapt2, "link", "-o", linked, "-I", android_jar, "--manifest",
            (MAIN / "AndroidManifest.xml").relative_to(ROOT), "-A",
            (MAIN / "assets").relative_to(ROOT), "--min-sdk-version", MIN_SDK,
            "--target-sdk-version", SDK_API, "--auto-add-overlay",
            *sorted(path.relative_to(ROOT) for path in (ROOT / flats).glob("*.flat"))
        ], allow_crash=os.name == "nt")

        sources = sorted(path.relative_to(ROOT) for path in (MAIN / "java").rglob("*.java"))
        tool([javac, "-encoding", "UTF-8", "--release", "8",
              "-classpath", android_jar, "-d", classes, *sources])
        strip_method_parameters(ROOT / classes)
        tool([java, "-cp", d8, "com.android.tools.r8.D8", "--release", "--min-api", MIN_SDK,
              "--lib", android_jar, "--output", dex,
              *sorted(path.relative_to(ROOT) for path in (ROOT / classes).rglob("*.class"))])
        ready = ROOT / stage / "aligned.apk"
        package(ROOT / linked, partial, ROOT / dex, ready)
        if options.keystore:
            signed = ROOT / stage / "signed.apk"
            signing_env = os.environ.copy()
            signing_env["SHIJING_STORE_PASSWORD"] = (
                signing_env.get("SHIJING_STORE_PASSWORD") or getpass.getpass("Keystore password: ")
            )
            signing_env.setdefault("SHIJING_KEY_PASSWORD", signing_env["SHIJING_STORE_PASSWORD"])
            tool([java, "-jar", signer, "sign", "--ks", Path(options.keystore).resolve(),
                  "--ks-key-alias", options.alias, "--ks-pass", "env:SHIJING_STORE_PASSWORD",
                  "--key-pass", "env:SHIJING_KEY_PASSWORD", "--v4-signing-enabled", "false",
                  "--out", signed, ready], env=signing_env)
            tool([java, "-jar", signer, "verify", "--verbose", "--print-certs", signed])
            ready = signed
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ready, output)
    print(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", default=os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT"))
    parser.add_argument("--java-home", default=os.getenv("JAVA_HOME"))
    parser.add_argument("--build-tools", default="34.0.0")
    parser.add_argument("--keystore")
    parser.add_argument("--alias")
    parser.add_argument("--output")
    options = parser.parse_args()
    if not options.sdk or not options.java_home:
        parser.error("provide --sdk and --java-home, or set ANDROID_HOME and JAVA_HOME")
    if bool(options.keystore) != bool(options.alias):
        parser.error("--keystore and --alias must be used together")
    try:
        build(options)
    except (OSError, ValueError, RuntimeError, BadZipFile, struct.error, zlib.error) as error:
        parser.exit(1, f"Build failed: {error}\n")


if __name__ == "__main__":
    main()

