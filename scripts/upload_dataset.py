"""Upload local large files/model weights using Kaggle's official CLI.
Run on a machine or Kaggle notebook that has the files and authenticated CLI.
Never pass credentials as command-line arguments.
"""
import argparse
import json
import pathlib
import subprocess

def main():
    p = argparse.ArgumentParser()
    p.add_argument("directory", type=pathlib.Path)
    p.add_argument("--mode", choices=["create", "version"], required=True)
    p.add_argument("--message", default="Update model files")
    p.add_argument("--confirm", action="store_true")
    a = p.parse_args()
    root = a.directory.resolve(strict=True)
    if not root.is_dir():
        p.error("Expected a directory")
    metadata = json.loads((root / "dataset-metadata.json").read_text())
    if not isinstance(metadata.get("id"), str) or "/" not in metadata["id"]:
        p.error("dataset-metadata.json must identify owner/dataset")
    for path in root.rglob("*"):
        if path.is_symlink():
            p.error("Symbolic links are not supported")
    files = [x for x in root.rglob("*") if x.is_file() and x.name != "dataset-metadata.json"]
    print(json.dumps({"dataset": metadata["id"], "files": len(files), "bytes": sum(x.stat().st_size for x in files), "mode": a.mode}))
    if not a.confirm:
        print("Preview only. Add --confirm to upload.")
        return
    command = ["kaggle", "datasets", a.mode, "-p", str(root), "--dir-mode", "zip"]
    if a.mode == "version":
        command += ["-m", a.message]
    subprocess.run(command, check=True)

if __name__ == "__main__":
    main()
