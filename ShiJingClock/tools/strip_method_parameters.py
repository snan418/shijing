"""Remove the optional MethodParameters attribute from Java class files.

Android build-tools 34's D8 (8.2.2) crashes on some javac-generated inner-class
constructors whose MethodParameters entry has no name. The attribute is not
needed for this app, so strip it before dexing.
"""
import io
import os
import struct
import sys


def strip_class(data: bytes) -> bytes:
    src = io.BytesIO(data)

    def u1():
        value = src.read(1)
        if len(value) != 1:
            raise ValueError("truncated class")
        return value[0]

    def u2():
        return struct.unpack(">H", src.read(2))[0]

    def u4():
        return struct.unpack(">I", src.read(4))[0]

    magic = src.read(4)
    if magic != b"\xca\xfe\xba\xbe":
        raise ValueError("not a class file")
    minor = u2()
    major = u2()
    cp_count = u2()
    cp = [None] * cp_count
    cp_raw = bytearray(magic)
    cp_raw += struct.pack(">HH", minor, major)
    cp_raw += struct.pack(">H", cp_count)

    i = 1
    while i < cp_count:
        tag = u1()
        cp_raw.append(tag)
        if tag == 1:  # Utf8
            length = u2()
            raw = src.read(length)
            cp_raw += struct.pack(">H", length) + raw
            cp[i] = raw.decode("utf-8", "replace")
        elif tag in (3, 4):  # Integer, Float
            cp_raw += src.read(4)
        elif tag in (5, 6):  # Long, Double
            cp_raw += src.read(8)
            i += 1
        elif tag in (7, 8, 16, 19, 20):  # Class, String, MethodType, Module, Package
            cp_raw += src.read(2)
        elif tag in (9, 10, 11, 12, 17, 18):  # refs, NameAndType, Dynamic, InvokeDynamic
            cp_raw += src.read(4)
        elif tag == 15:  # MethodHandle
            cp_raw += src.read(3)
        else:
            raise ValueError("unknown constant pool tag %d" % tag)
        i += 1

    out = bytearray(cp_raw)
    out += src.read(6)  # access_flags, this_class, super_class
    interfaces_count = u2()
    out += struct.pack(">H", interfaces_count)
    out += src.read(interfaces_count * 2)

    def copy_attributes():
        count = u2()
        kept = []
        for _ in range(count):
            name_index = u2()
            length = u4()
            payload = src.read(length)
            name = cp[name_index] if name_index < cp_count else ""
            if name != "MethodParameters":
                kept.append((name_index, length, payload))
        out.extend(struct.pack(">H", len(kept)))
        for name_index, length, payload in kept:
            out.extend(struct.pack(">HI", name_index, length))
            out.extend(payload)

    field_count = u2()
    out.extend(struct.pack(">H", field_count))
    for _ in range(field_count):
        out += src.read(6)
        copy_attributes()
    method_count = u2()
    out.extend(struct.pack(">H", method_count))
    for _ in range(method_count):
        out += src.read(6)
        copy_attributes()
    copy_attributes()  # class attributes

    if src.read(1):
        raise ValueError("trailing bytes")
    return bytes(out)


def main(root: str) -> None:
    count = 0
    for dirpath, _, filenames in os.walk(root):
        for filename in filenames:
            if not filename.endswith(".class"):
                continue
            path = os.path.join(dirpath, filename)
            with open(path, "rb") as handle:
                data = handle.read()
            with open(path, "wb") as handle:
                handle.write(strip_class(data))
            count += 1
    print("stripped MethodParameters from %d classes" % count)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
