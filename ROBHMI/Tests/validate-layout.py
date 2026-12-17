"""Static checks for RobotHMI's shared layout dimensions; run from anywhere."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "Properties/tchmiconfig.json").read_text(encoding="utf-8-sig"))
SYMBOLS = CONFIG["symbols"]
# Internal symbols may be represented under the symbols config namespace.
TEXT = (ROOT / "Properties/tchmiconfig.json").read_text(encoding="utf-8-sig")
TOKENS = [
    "HMI_RowHeight", "HMI_RowMinHeight", "HMI_ParameterRowHeight",
    "HMI_TitleHeight", "HMI_GroupTitleHeight", "HMI_ButtonHeight",
    "HMI_GridGap", "HMI_PanelPadding",
]
for token in TOKENS:
    assert f'"{token}"' in TEXT, f"Missing internal symbol {token}"
assert CONFIG["scaleMode"] == "None"

for path in sorted((ROOT / "UserControl/Skill_Paras").glob("*.usercontrol")):
    src = path.read_text(encoding="utf-8-sig")
    assert "hmi-skill-form" in src, path
    assert 'data-tchmi-height-mode="Value"' in src, path
    assert "HMI_ParameterRowHeight" in src, path
    match = re.search(
        r'data-tchmi-target-attribute="data-tchmi-row-options"[^>]*>(.*?)</script>',
        src,
        flags=re.S,
    )
    assert match, path
    rows = json.loads(match.group(1))
    assert rows and all(row.get("heightUnit") == "px" for row in rows), path
    assert all(isinstance(row.get("height"), str) and "%i%" in row["height"] for row in rows), path
print("RobotHMI layout source checks passed")
