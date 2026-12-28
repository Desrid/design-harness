"""Restore the generated review files packed alongside the public examples."""
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path


def restore(archive):
    root = archive.parent.resolve()
    records = {}
    restored = 0
    source = archive
    if archive.name == "frames.zip.001":
        pieces = sorted(root.glob("frames.zip.[0-9][0-9][0-9]"))
        source = io.BytesIO()
        for index, piece in enumerate(pieces, 1):
            if piece.name != f"frames.zip.{index:03}" or piece.resolve().parent != root:
                raise ValueError(f"Missing or misplaced archive part: {piece}")
            source.write(piece.read_bytes())
        source.seek(0)
    with zipfile.ZipFile(source) as bundle:
        for item in bundle.infolist():
            path = item.filename
            if not re.fullmatch(r"[bv][0-9]{3}/critic/[\w.-]+\.(?:png|svg|html)", path):
                raise ValueError(f"Unexpected review file: {path}")
            version, relative = path.split("/", 1)
            target = root / path
            if root not in target.resolve().parents:
                raise ValueError(f"Path outside the example: {path}")
            if version not in records:
                record = json.loads((root / version / "record.json").read_text(encoding="utf-8"))
                records[version] = record.get("files", record.get("hashes", {}))
            expected = records[version].get(relative)
            exists = target.exists()
            data = target.read_bytes() if exists else bundle.read(item)
            if hashlib.sha256(data).hexdigest() != expected:
                raise ValueError(f"Review checksum mismatch: {target}")
            if not exists:
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open("xb") as output:
                    output.write(data)
                restored += 1
    return restored


if __name__ == "__main__":
    examples = Path(__file__).resolve().parent
    archives = sorted([*examples.rglob("frames.zip"), *examples.rglob("frames.zip.001")])
    count = sum(restore(archive) for archive in archives)
    print(f"Restored {count} files from {len(archives)} archives.")
