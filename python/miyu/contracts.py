import json
import os
from pathlib import Path


class ContractMissing(RuntimeError):
    pass


def _candidates():
    env = os.environ.get("MIYU_CONTRACTS")
    here = Path(__file__).resolve()
    if env:
        yield Path(env)
    yield here.parents[1] / "contracts"
    yield here.parents[2] / "contracts"
    yield here.parents[2].parent / "contracts"



def load(name):
    for root in _candidates():
        f = root / name
        if f.is_file():
            with open(f, "r", encoding="utf-8") as fh:
                return json.load(fh)
    raise ContractMissing("找不到契约文件：" + str(name))


def commands():
    return load("commands.json")


def actions():
    return load("actions.json")


def relay():
    return load("relay.json")
