#!/usr/bin/env python3
"""T-819: savestate.py on savestates made here -- whole, cut short, damaged, and another ROM's. Run: python3 tools/savestatetest.py"""
import os
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "firered_bridge" / "savestate.py"
ROM = b"a rom" * 99


def state(rom, png=True):
    m = bytearray(0x61000)
    struct.pack_into("<I", m, 0, 0x0100000B)
    struct.pack_into("<I", m, 8, zlib.crc32(rom))
    if not png:
        return bytes(m)
    def chunk(k, b): return struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", bytes(13)) + chunk(b"gbAs", zlib.compress(bytes(m))) + chunk(b"IEND", b"")


def pick(*files):
    """The files oldest first; what savestate.py picks, its exit code and what it said."""
    with tempfile.TemporaryDirectory() as d:
        rom = Path(d, "content.gba"); rom.write_bytes(ROM)
        for i, data in enumerate(files):
            p = Path(d, f"savestate_{i}.ss0"); p.write_bytes(data); os.utime(p, (1000 + i, 1000 + i))
        r = subprocess.run([sys.executable, str(SCRIPT), d, str(rom)], capture_output=True, text=True)
        return Path(r.stdout.strip()).name, r.returncode, r.stderr


good, other = state(ROM), state(b"another")
flipped = bytearray(good); flipped[60] ^= 1
assert pick() == ("", 0, "")
assert pick(good, good)[:2] == ("savestate_1.ss0", 0)
assert pick(state(ROM, png=False))[:2] == ("savestate_0.ss0", 0)
for bad, why in ((b"", "half-written"), (good[:-1], "half-written"), (good[:200], "half-written"), (good[:-12], "half-written"),
                 (bytes(flipped), "damaged"), (state(ROM, png=False)[:-1], "half-written"), (other, "another ROM")):
    name, code, said = pick(good, bad)
    assert (name, code) == ("savestate_0.ss0", 0) and why in said, (why, name, code, said)
    name, code, said = pick(bad)
    assert (name, code) == ("", 1) and "new run folder" in said, (why, name, code, said)
print("savestate.py: every case right")
