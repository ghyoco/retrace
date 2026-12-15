"""Package only the files needed to run Retrace on Hugging Face Spaces."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    "README.md",
    "retrace-backend/app.py",
    "requirements.txt",
    "backend/inference.py",
    "training/results/models/retrace-e4.pt2",
)


def package() -> None:
    archive = ROOT / "retrace-backend.zip"
    for name in FILES:
        if not (ROOT / name).is_file():
            raise FileNotFoundError(ROOT / name)
    with ZipFile(archive, "w", compression=ZIP_DEFLATED) as bundle:
        for name in FILES:
            bundle.write(ROOT / name, Path(name).name)
    print(f"{archive} ({len(FILES)} files)")


if __name__ == "__main__":
    package()
