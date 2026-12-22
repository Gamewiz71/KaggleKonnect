"""Local operator fallback. Requires official kaggle package and configured credentials.
No shell execution, no credential persistence, no automatic upload of private output.
"""
import argparse
import re
import subprocess
from pathlib import Path

def main():
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["pull", "push", "save", "output", "files", "status", "logs", "quota"])
    p.add_argument("--ref")
    p.add_argument("--folder", default="kaggle-work")
    p.add_argument("--accelerator")
    p.add_argument("--timeout", type=int)
    p.add_argument("--confirm", action="store_true")
    a = p.parse_args()
    if a.action == "quota":
        cmd = ["kaggle", "quota"]
    elif a.action in ("push", "save"):
        if not a.confirm:
            p.error("Submission requires --confirm")
        folder = Path(a.folder).resolve()
        if not (folder / "kernel-metadata.json").is_file():
            p.error("Missing kernel-metadata.json")
        cmd = ["kaggle", "kernels", "push", "-p", str(folder)]
        if a.action == "save":
            cmd.append("--no-run")
        if a.accelerator:
            cmd += ["--accelerator", a.accelerator]
        if a.timeout is not None:
            if not 60 <= a.timeout <= 43200:
                p.error("Invalid timeout")
            cmd += ["--timeout", str(a.timeout)]
    else:
        if not a.ref or not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9-]+(?:/[1-9][0-9]*)?", a.ref):
            p.error("Use owner/notebook[/version]")
        cmd = ["kaggle", "kernels", a.action, a.ref]
        if a.action in ("pull", "output"):
            folder = Path(a.folder).resolve()
            folder.mkdir(parents=True, exist_ok=True)
            cmd += ["-p", str(folder)]
        if a.action == "pull":
            cmd.append("-m")
    subprocess.run(cmd, check=True)

if __name__ == "__main__":
    main()
