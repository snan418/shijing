"""Read PhoneBox performance data over an Android USB reverse tunnel."""

import argparse
from collections import deque
from getpass import getpass, GetPassWarning
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import re
import shutil
import subprocess
import sys
import threading
import warnings


LOOPBACK = "127.0.0.1"
BRIDGE_PORT = 38765
PERFORMANCE_PATH = "/v1/performance"
PHONEBOX_PORT = 8765
PHONEBOX_PATH = "/api/state"
HEX_32 = re.compile(r"[0-9a-f]{32}\Z")
HEX_64 = re.compile(r"[0-9a-f]{64}\Z")
MAX_AGENT_BYTES = 128 * 1024
MAX_METRIC_BYTES = 2**53 - 1
GIB = 2**30
PORT_SPEC = f"tcp:{BRIDGE_PORT}"


def as_object(value):
    return value if isinstance(value, dict) else {}


def bounded_number(value, minimum, maximum):
    if type(value) not in (int, float) or not minimum <= value <= maximum:
        return None
    return round(value, 2) if math.isfinite(value) else None


def gib_to_bytes(value):
    value = bounded_number(value, 0, MAX_METRIC_BYTES // GIB)
    return None if value is None else round(value * GIB)


def clean_name(value):
    if not isinstance(value, str):
        return None
    value = "".join(character for character in value[:160] if character.isprintable()).strip()
    return value[:80] or None


def store_present(target, **fields):
    target.update((name, value) for name, value in fields.items() if value is not None)


def store_capacity(target, used_gib, total_gib, include_percent=False):
    used = gib_to_bytes(used_gib)
    total = gib_to_bytes(total_gib)
    if total is not None and used is not None:
        used = min(used, total)
        if include_percent and total > 0:
            target["percent"] = round(100 * used / total, 1)
    store_present(target, usedBytes=used, totalBytes=total)


def performance_sample(state):
    """Build the public subset without returning any original PhoneBox objects."""
    if not isinstance(state, dict):
        return None
    pc = as_object(state.get("pc"))
    if not pc:
        return None

    cpu = {}
    store_present(
        cpu,
        name=clean_name(pc.get("cpuName")),
        percent=bounded_number(pc.get("cpu"), 0, 100),
        temperature=bounded_number(pc.get("cpuTemp"), -100, 300),
        powerWatts=bounded_number(pc.get("cpuPower"), 0, 50_000),
    )
    memory = {}
    store_capacity(memory, pc.get("ramUsedGb"), pc.get("ramTotalGb"), include_percent=True)

    raw_gpus = pc.get("gpus")
    if not isinstance(raw_gpus, list) or not raw_gpus:
        raw_gpus = [pc.get("gpu")]
    gpus = []
    for raw_gpu in raw_gpus[:8]:
        gpu = as_object(raw_gpu)
        if not gpu:
            continue
        card = {"name": clean_name(gpu.get("name")) or f"GPU {len(gpus) + 1}"}
        store_present(
            card,
            percent=bounded_number(gpu.get("util"), 0, 100),
            temperature=bounded_number(gpu.get("temp"), -100, 300),
            powerWatts=bounded_number(gpu.get("power"), 0, 50_000),
            frequencyMhz=bounded_number(gpu.get("clock"), 0, 100_000),
            fanPercent=bounded_number(gpu.get("fan"), 0, 100),
        )
        store_capacity(card, gpu.get("vramUsed"), gpu.get("vramTotal"))
        gpus.append(card)

    disks = []
    raw_disks = pc.get("disks")
    if isinstance(raw_disks, list):
        for raw_disk in raw_disks[:12]:
            disk = as_object(raw_disk)
            if not disk:
                continue
            volume = {"name": clean_name(disk.get("name")) or f"磁盘 {len(disks) + 1}"}
            store_capacity(volume, disk.get("usedGb"), disk.get("totalGb"), include_percent=True)
            disks.append(volume)

    network = {}
    store_present(
        network,
        receiveBytesPerSec=bounded_number(pc.get("netDownBps"), 0, MAX_METRIC_BYTES),
        sendBytesPerSec=bounded_number(pc.get("netUpBps"), 0, MAX_METRIC_BYTES),
    )
    sample = {
        "cpu": cpu,
        "memory": memory,
        "gpus": gpus,
        "disks": disks,
        "network": [{"name": "总计", **network}] if network else [],
    }
    store_present(
        sample,
        uptimeSeconds=bounded_number(pc.get("uptimeSec"), 0, MAX_METRIC_BYTES),
        pingMs=bounded_number(as_object(state.get("ping")).get("ms"), 0, 120_000),
        host=clean_name(state.get("host")),
        os=clean_name(state.get("os")),
    )
    return sample


def read_phonebox():
    connection = http.client.HTTPConnection(LOOPBACK, PHONEBOX_PORT, timeout=2)
    try:
        connection.request("GET", PHONEBOX_PATH, headers={"Accept": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("unexpected PhoneBox status")
        data = response.read(MAX_AGENT_BYTES + 1)
        if len(data) > MAX_AGENT_BYTES:
            raise ValueError("PhoneBox state exceeds limit")
        return json.loads(data)
    finally:
        connection.close()


class PerformanceServer(ThreadingHTTPServer):
    def __init__(self, address, pairing_key, fetch_state=read_phonebox):
        self.pairing_key = pairing_key
        self.fetch_state = fetch_state
        self.nonce_lock = threading.Lock()
        self.nonce_order = deque(maxlen=256)
        self.nonces = set()
        super().__init__(address, PerformanceHandler)

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(4)
        return connection, address

    def accept_nonce(self, nonce):
        with self.nonce_lock:
            if nonce in self.nonces:
                return False
            if len(self.nonce_order) == self.nonce_order.maxlen:
                self.nonces.remove(self.nonce_order[0])
            self.nonce_order.append(nonce)
            self.nonces.add(nonce)
            return True

    def snapshot(self):
        try:
            sample = performance_sample(self.fetch_state())
        except (OSError, http.client.HTTPException, ValueError, RecursionError):
            return {
                "status": "waiting",
                "message": "请启动电脑上的 PhoneBox Agent，并确认本机端口 8765 可用。",
            }
        if sample is None:
            return {"status": "waiting", "message": "正在等待 PhoneBox Agent 的性能数据。"}
        return {"status": "connected", "sample": sample}


class PerformanceHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Request headers, paths and exceptions may contain identifying details.
        pass

    def single_header(self, name):
        values = self.headers.get_all(name, [])
        return values[0] if len(values) == 1 else ""

    def do_GET(self):
        if self.path != PERFORMANCE_PATH:
            self.send_error(404)
            return
        nonce = self.single_header("X-Shijing-Nonce")
        proof = self.single_header("X-Shijing-Proof")
        valid_headers = HEX_32.fullmatch(nonce) and HEX_64.fullmatch(proof)
        if valid_headers:
            expected = hmac.digest(self.server.pairing_key, f"request:{nonce}".encode("ascii"), "sha256").hex()
        if not valid_headers or not hmac.compare_digest(proof, expected) or not self.server.accept_nonce(nonce):
            self.send_error(403)
            return

        body = json.dumps(self.server.snapshot(), ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
        signature = hmac.digest(self.server.pairing_key, f"response:{nonce}\n".encode("ascii") + body, "sha256").hex()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Shijing-Signature", signature)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


class AdbReverse:
    def __init__(self, executable):
        self.executable = executable
        self.stop = threading.Event()
        self.owned_serial = None

    def run_adb(self, *arguments):
        try:
            return subprocess.run(
                [self.executable, "-d", *arguments],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=5,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None

    def update(self):
        device = self.run_adb("get-serialno")
        if device is None:
            return "ADB 无法执行或超时，请检查 Platform-Tools 和 --adb 指定的路径。"
        if device.returncode != 0 or device.stdout.strip() in ("", "unknown"):
            error = device.stderr.lower()
            if "unauthorized" in error:
                return "请解锁手机，并在手机上允许这台电脑的 USB 调试。"
            if "more than one" in error:
                return "检测到多台 USB 调试设备，请只保留一台 Android 手机连接。"
            return "等待 USB 调试连接，请使用数据线连接手机并开启 USB 调试。"

        serial = device.stdout.strip()
        if self.owned_serial != serial:
            self.owned_serial = None
        listing = self.run_adb("reverse", "--list")
        if listing is None or listing.returncode != 0:
            return "无法读取 USB 转发状态，请检查手机已授权，并使用新版 Android Platform-Tools。"
        for line in listing.stdout.splitlines():
            parts = line.split()
            if len(parts) >= 2 and parts[-2] == PORT_SPEC:
                if parts[-1] == PORT_SPEC:
                    return "USB 转发已就绪，回到手机打开时静的性能检测。"
                return f"手机端口 {BRIDGE_PORT} 已转发至其他端口，请关闭占用该端口的程序。"

        self.owned_serial = None
        created = self.run_adb("reverse", "--no-rebind", PORT_SPEC, PORT_SPEC)
        if created is None or created.returncode != 0:
            return "暂时无法建立 USB 转发，请检查数据线、手机调试授权和 Platform-Tools。"
        self.owned_serial = serial
        return "USB 转发已就绪，回到手机打开时静的性能检测。"

    def clean_up(self):
        if self.owned_serial is None:
            return
        device = self.run_adb("get-serialno")
        if device is None or device.returncode != 0 or device.stdout.strip() != self.owned_serial:
            return
        listing = self.run_adb("reverse", "--list")
        if listing is not None and listing.returncode == 0 and any(
            line.split()[-2:] == [PORT_SPEC, PORT_SPEC] for line in listing.stdout.splitlines()
        ):
            self.run_adb("reverse", "--remove", PORT_SPEC)

    def watch(self):
        try:
            last_status = None
            while not self.stop.is_set():
                status = self.update()
                if status != last_status:
                    print(status, flush=True)
                    last_status = status
                self.stop.wait(2)
        finally:
            self.clean_up()


def main():
    parser = argparse.ArgumentParser(description="通过 USB 将本机 PhoneBox 性能数据连接到时静。")
    parser.add_argument("--adb", default="adb", help="Android Platform-Tools 中 adb 可执行文件的路径")
    options = parser.parse_args()
    executable = shutil.which(options.adb)
    if executable is None:
        parser.error("找不到 adb。请安装 Android Platform-Tools，或用 --adb 提供 adb 的完整路径。")

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", GetPassWarning)
            pairing_code = getpass("输入时静「设置 → 性能检测」中的配对码（输入不回显）：").strip()
    except (EOFError, GetPassWarning):
        print("请在支持隐藏输入的终端中运行。", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 0
    if not HEX_32.fullmatch(pairing_code):
        print("配对码须为 32 位小写十六进制字符，请从时静重新复制。", file=sys.stderr)
        return 1

    try:
        server = PerformanceServer((LOOPBACK, BRIDGE_PORT), pairing_code.encode("ascii"))
    except OSError:
        print(f"本机端口 {BRIDGE_PORT} 无法使用，请关闭其他时静电脑端桥接后重试。", file=sys.stderr)
        return 1
    finally:
        del pairing_code

    monitor = AdbReverse(executable)
    with server:
        watcher = threading.Thread(target=monitor.watch, daemon=True)
        print("时静电脑端桥接已启动。请同时运行 PhoneBox Agent，按 Ctrl+C 停止桥接。", flush=True)
        watcher.start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            monitor.stop.set()
            watcher.join()
    return 0


if __name__ == "__main__":
    sys.exit(main())
