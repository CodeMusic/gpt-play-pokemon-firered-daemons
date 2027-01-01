"""T-819: is an mGBA savestate whole, and was it made on this ROM?

    python3 firered_bridge/savestate.py DIR ROM    # the newest savestate in DIR fit to resume from, on stdout

What it passes over, and why, goes to stderr. Exit 0 with nothing printed: DIR holds no savestate, so the run is new.
Exit 1: there are some and none fits. Starting anyway would boot from the title screen under notes that are hours in,
and a minute later the bridge would be saving that boot over the good ones.

mGBA writes a PNG with the machine in a gbAs chunk (zlib), or the machine alone when it takes no picture. It holds the
CRC-32 of the ROM it was made on, so nothing has to be kept beside it. mGBA itself only warns when that differs.
Standard library only: the run scripts call this before anything else is up.
"""
import struct
import sys
import zlib
from pathlib import Path

PNG = b"\x89PNG\r\n\x1a\n"
STATE_SIZE = 0x61000        # struct GBASerializedState
ROM_CRC = 8                 # its romCrc32


def _machine(data: bytes) -> bytes:
    """The machine's bytes; ValueError says what is wrong with the file."""
    if not data.startswith(PNG):
        if len(data) < STATE_SIZE or data[3:4] != b"\x01":      # versionMagic is 0x01000000 and a small version
            raise ValueError("half-written, or not a savestate")
        return data[:STATE_SIZE]
    at, machine = len(PNG), None
    while True:
        head = data[at:at + 8]
        if len(head) < 8:
            raise ValueError("half-written")
        size, kind = struct.unpack(">I4s", head)
        body, crc = data[at + 8:at + 8 + size], data[at + 8 + size:at + 12 + size]
        if len(crc) < 4:
            raise ValueError("half-written")
        if struct.unpack(">I", crc)[0] != zlib.crc32(kind + body):
            raise ValueError("damaged")
        if kind == b"gbAs":
            try:
                machine = zlib.decompress(body)
            except zlib.error:
                raise ValueError("damaged") from None
        if kind == b"IEND":
            break
        at += 12 + size
    if machine is None or len(machine) < STATE_SIZE:
        raise ValueError("a picture with no machine in it")
    return machine


def problem(path, rom_crc=None):
    """None when the savestate can be resumed from, else why not. Without rom_crc, only whether it is whole."""
    try:
        machine = _machine(Path(path).read_bytes())
    except OSError as exc:
        return f"unreadable ({exc.strerror})"
    except ValueError as exc:
        return str(exc)
    if rom_crc is not None and struct.unpack_from("<I", machine, ROM_CRC)[0] != rom_crc:
        return "made on another ROM"
    return None


def main(folder, rom):
    states = sorted(Path(folder).glob("savestate_*.ss0"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not states:
        return 0
    crc = zlib.crc32(Path(rom).read_bytes())
    for p in states:
        why = problem(p, crc)
        if why is None:
            print(p)
            return 0
        print(f"passed over {p.name}: {why}", file=sys.stderr)
    print("no savestate here fits this ROM: for a new ROM, use a new run folder", file=sys.stderr)
    return 1


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(*sys.argv[1:]))
