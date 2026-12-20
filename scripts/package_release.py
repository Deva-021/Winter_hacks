"""Build and check the portable source archive, excluding local data and caches."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import os

ROOT = Path(__file__).resolve().parents[1]
SKIP = {".git", ".next", ".next-preview", ".local", "node_modules", "cdk.out", ".aws-sam",
        ".pytest_cache", "__pycache__", ".aws", ".cache", ".mypy_cache", ".ruff_cache", "dist", "out", "coverage", ".venv"}
TOP = {"README.md", "AGENTS.md", "amplify.yml", ".gitignore", ".env.example"}
DIRS = {"frontend", "backend", "infrastructure", "scripts", "shared", "docs", ".github", ".vscode"}


def main():
    target = ROOT / "dist" / "WarmSeatAI.zip"
    target.parent.mkdir(exist_ok=True)
    with ZipFile(target, "w", ZIP_DEFLATED) as archive:
        for folder, dirs, names in os.walk(ROOT):
            dirs[:] = sorted(d for d in dirs if d not in SKIP and
                             (Path(folder) != ROOT or d in DIRS))
            for name in sorted(names):
                f = Path(folder) / name
                if f.parent == ROOT / ".vscode" and name != "tasks.json":
                    continue
                if (Path(folder) == ROOT and name not in TOP
                        or name.startswith(".env") and name != ".env.example"
                        or f.suffix in {".tsbuildinfo", ".log", ".pyc", ".pem", ".key", ".pfx", ".p12", ".sqlite", ".db"}
                        or name in {"cdk.context.json", "samconfig.toml", "credentials", ".npmrc", ".netrc"}):
                    continue
                archive.write(f, f.relative_to(ROOT).as_posix())
    with ZipFile(target) as archive:
        assert archive.testzip() is None
        print(f"{len(archive.namelist())} files verified in {target}")


if __name__ == "__main__":
    main()

