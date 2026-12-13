"""Build a deterministic player archive using Python 3.9+ and Node.js."""
import hashlib
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
NAME = "candystand-billiards-hd-v1.0.0"

GUIDE = """CANDYSTAND BILLIARDS HD  |  v1.0.0
Unofficial, non-commercial fan remaster

1. Extract this entire folder first.
2. Open Play Billiards.html in a current browser, such as Chrome, Edge,
   Firefox or Safari. You can double-click it. No installation, plug-in,
   account, server or internet connection is needed.
3. Choose a table, a game and an opponent. High Score is solo.
4. Click to place the cue ball. Move the mouse to aim. Hold the left
   button to build power, then release to take the shot. On a touch
   screen, aim on the table and hold and release SHOOT.
5. Open Rules for the selected mode. Quit/Submit resets this local
   edition without uploading scores.

If a file preview shows text or a blank page, extract the ZIP, save the
HTML file locally and open it directly with your browser.

Read DISCLAIMER.txt and LICENSE.txt for credits, ownership and the
rights-holder contact. The original game is preserved by Candystood at
https://candystood.com/billiards/
"""


def package():
    subprocess.run(["node", str(ROOT / "tools/build-standalone.mjs")], cwd=ROOT, check=True)
    files = {
        "Play Billiards.html": (DIST / "Play Billiards.html").read_bytes(),
        "HOW_TO_PLAY_LOCALLY.txt": GUIDE.encode("utf-8"),
        "DISCLAIMER.txt": (ROOT / "NOTICE").read_bytes(),
        "LICENSE.txt": (ROOT / "LICENSE").read_bytes(),
    }
    output = DIST / (NAME + ".zip")
    with zipfile.ZipFile(output, "w") as archive:
        for filename, content in files.items():
            entry = zipfile.ZipInfo(NAME + "/" + filename, (2026, 12, 13, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, content, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(output) as archive:
        for filename, content in files.items():
            if archive.read(NAME + "/" + filename) != content:
                raise ValueError("Archive verification failed for " + filename)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix(".zip.sha256").write_bytes(f"{digest}  {output.name}\n".encode("ascii"))
    print(f"{output.name}  {output.stat().st_size:,} bytes\nSHA-256  {digest}")


if __name__ == "__main__":
    package()
