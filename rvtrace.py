"""Decode the supported retirement stream from a testbench log."""

import re


def decode(word):
    op = word & 127
    rd = (word >> 7) & 31
    a = (word >> 15) & 31
    b = (word >> 20) & 31
    fn = (word >> 12) & 7
    if op == 0x33:
        name = {0: "add", 256: "sub", 4: "xor", 6: "or", 7: "and"}.get(
            (word >> 25) * 8 + fn
        )
        if name:
            return f"{name} x{rd}, x{a}, x{b}"
    if op == 0x13 and fn == 0:
        return f"addi x{rd}, x{a}, {((word >> 20) ^ 2048) - 2048}"
    if op == 0x63 and fn == 0:
        offset = (
            (word >> 31) << 12
            | ((word >> 7) & 1) << 11
            | ((word >> 25) & 63) << 5
            | ((word >> 8) & 15) << 1
        )
        return f"beq x{a}, x{b}, {(offset ^ 4096) - 4096}"
    return "unknown encoding"


def retire(log):
    return [
        dict(cycle=int(i), pc=pc, word=word, assembly=decode(int(word, 16)))
        for i, pc, word in re.findall(
            r"^RETIRE (\d+) ([a-fA-F0-9]{8}) ([a-fA-F0-9]{8})$", log, re.M
        )
    ]
