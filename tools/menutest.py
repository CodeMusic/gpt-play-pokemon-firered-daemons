#!/usr/bin/env python3
"""T-319: the menus the engine changed, read as the bridge reads them -- with no emulator.

    python3 tools/menutest.py [ROM.gba] [FILE.sym]      # defaults: engineGba's daemonsContent.gba, DAEMONS ai/pokefirered.sym

ROM reads come from the ROM itself; RAM is laid out here as the engine's C lays it out (src/option_menu.c, party_menu.c,
shop.c), so a reader left at vanilla's offsets fails. The .sym must be the ROM's own (DAEMONS tools/gbasym.py --write).
"""
import os, struct, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "pokefirered-daemons", "daemonsContent.gba")
SYM = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "DAEMONS", "ai", "pokefirered.sym")
os.environ["FIRERED_SYM_PATH"] = SYM
sys.path.insert(0, HERE)
from firered_bridge.memory import mgba
from firered_bridge.constants import addresses as A

rom, ram = open(ROM, "rb").read(), {}
def put(addr, data):
    for i, b in enumerate(data): ram[addr + i] = b
def read(addr, n):
    if 0x08000000 <= addr < 0x0A000000:
        return rom[addr - 0x08000000:addr - 0x08000000 + n]
    return bytes(ram.get(addr + i, 0) for i in range(n))
mgba.mgba_read8 = lambda a: read(a, 1)[0]
mgba.mgba_read16 = lambda a: struct.unpack("<H", read(a, 2))[0]
mgba.mgba_read32 = lambda a: struct.unpack("<I", read(a, 4))[0]
mgba.mgba_read_range = lambda a, n: list(read(a, n))
mgba.mgba_read_range_bytes = read
mgba.mgba_read_ranges_bytes = lambda rs: [read(a, n) for a, n in rs]
from firered_bridge.ui import menus
from firered_bridge.text import encoding
u16, u32 = (lambda *v: struct.pack("<%dH" % len(v), *v)), (lambda *v: struct.pack("<%dI" % len(v), *[x & 0xFFFFFFFF for x in v]))
HEAP, SB2 = 0x02010000, 0x02024588
def tasks(func):
    ram_tasks = u32(func | 1) + bytes([1]) + bytes(A.TASK_SIZE - 5)
    return ram_tasks + bytes(A.TASK_SIZE * (A.NUM_TASKS - 1))

# 1. OPTIONS: option[9], then the cursor -- on WIRE (row 7), which is ON; FOLLOWER OFF; L=A
put(A.GSAVEBLOCK2_PTR_ADDR, u32(SB2))
put(A.SOPTION_MENU_PTR_ADDR, u32(HEAP))
put(HEAP, u16(2, 0, 1, 1, 1, 4, 1, 1, 0, 7))
o = menus.get_option_menu_state(callback2=A.CB2_OPTION_MENU_ADDR | 1)
assert o and (o["selectedItem"], o["wire"], o["follower"], o["buttonMode"], o["frameType"]) == ("WIRE", "ON", "OFF", "L=A", 5), o

# 2. A party daemon's menu: nine actions is the most the game can list
ids = list(range(9))
put(HEAP + 0x0C, bytes([0, 0xFF, 0xFF]) + bytes(ids) + bytes([9]))
for n in (4, 9):
    put(HEAP + 0x18, bytes([n]))
    m = menus.get_party_action_menu_state(internal_ptr=HEAP)
    assert m and len(m["options"]) == n and not any(x.startswith("ACTION_") for x in m["options"]), m

# 3. THE REPO: the kinds, then one kind's items under its name, BACK last on both
from firered_bridge.memory.symbols import sym_addr
names = [struct.unpack("<I", read(sym_addr("sShopCategoryNames") + 4 * i, 4))[0] for i in range(9)]
back = sym_addr("sText_ShopBack")
def shop(rows, scroll, row):
    put(A.SSHOP_ROWS_PTR_ADDR, u32(HEAP + 0x400)); put(A.SSHOP_ROW_COUNT_ADDR, u16(len(rows)))
    put(HEAP + 0x400, b"".join(u32(l, i) for l, i in rows))
    put(A.SSHOPDATA_PTR_ADDR, u32(0, 0, 0) + u16(scroll, 0)[:0] + u16(row, scroll, 12, min(6, len(rows))))
    menus.get_player_money = lambda: 3000
    return menus.get_shop_buy_menu_state(callback2=A.CB2_BUY_MENU_ADDR | 1, tasks_raw=tasks(A.TASK_BUY_MENU_ADDR))
k = shop([(names[0], 0x4000), (names[1], 0x4001), (names[6], 0x4006), (back, -2)], 0, 2)
assert k and k["list"] == "kinds" and k["options"] == ["ALL", "REPAIRS", "BOXES", "BACK"] and k["description"], k
i = shop([(names[6], -3), (0, 4), (0, 3), (back, -2)], 0, 1)
assert i and i["list"] == "items" and i["entries"][1]["price"] and i["options"][0] == "[BOXES]" and i["options"][-1] == "BACK", i
assert i["selectedIndex"] == 1 and i["entries"][1]["name"] in i["visibleText"].split("►")[1], i

# 4. Every picture of the islands has a name
assert encoding.decode_gba_string(bytes([0xFC, 0x19, 0x48, 0xFC, 0x19, 0x49, 0xFF]), 7).replace(" ", "") == "[MUSHROOM][SPOON]"
print("menutest: OPTIONS, a daemon's menu, THE REPO's lists and the pictures all read as the game draws them")
print("  %s | %s" % (k["options"], i["options"]))
