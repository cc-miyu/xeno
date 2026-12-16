#!/usr/bin/env python3
"""Miyu R5-A 本机验收入口；实现拆在 tools/r5a_local/ 里。"""

from __future__ import annotations

import sys

from r5a_local.main import main


if __name__ == "__main__":
    sys.exit(main())
