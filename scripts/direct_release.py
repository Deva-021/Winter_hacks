"""Release the stdlib solver and static Next build with AWS CLI v2."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import urllib.request
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
STACK = "warmseat-production"


def aws(*args):
    return subprocess.check_output(["aws", *args, "--no-cli-pager", "--output", "json"], text=True)


def outputs(name):
    data = json.loads(aws("cloudformation", "describe-stacks", "--stack-name", name))
    stack = data["Stacks"][0]
    if stack["StackStatus"] not in ("CREATE_COMPLETE", "UPDATE_COMPLETE"):
        raise RuntimeError(stack["StackStatus"])
    return {v["OutputKey"]: v["OutputValue"] for v in stack["Outputs"]}


def backend(host, tmp):
    # Stage only runtime files. CLI package expects local CodeUri per function.
    shutil.copytree(ROOT / "backend/src", tmp / "src",
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".env*", ".local"))
    shutil.copy(ROOT / "backend/statemachine/optimization.asl.json", tmp)
    source = (ROOT / "infrastructure/template.yaml").read_text(encoding="utf8")
    source = source.replace("    CodeUri: ../backend/src", "")
    source = source.replace("      Handler:", "      CodeUri: src\n      Handler:")
    source = source.replace("../backend/statemachine/", "")
    template = tmp / "template.yaml"
    template.write_text(source, encoding="utf8")
    out = tmp / "packaged.yaml"
    aws("cloudformation", "package", "--template-file", str(template),
        "--s3-bucket", host["Bucket"], "--output-template-file", str(out))
    origin = host["Origin"]
    print(aws("cloudformation", "deploy", "--template-file", str(out), "--stack-name", STACK,
              "--capabilities", "CAPABILITY_IAM", "--no-fail-on-empty-changeset",
              "--parameter-overrides", "Environment=production", f"AllowedOrigin='{origin}'",
              f"AllowedCallbackUrls={origin}/auth/callback", f"AllowedLogoutUrls={origin}"))


def frontend(host, tmp):
    values = outputs(STACK)
    web = ROOT / "frontend"
    env = dict(os.environ, NEXT_PUBLIC_API_MODE="aws", NEXT_PUBLIC_AUTH_MODE="cognito",
               WARMSEAT_STATIC="1", NEXT_PUBLIC_API_BASE=values["PrivateApiBase"],
               NEXT_PUBLIC_PUBLIC_API_BASE=values["PublicApiBase"],
               NEXT_PUBLIC_COGNITO_DOMAIN=values["CognitoDomain"],
               NEXT_PUBLIC_COGNITO_CLIENT_ID=values["CognitoClientId"])
    subprocess.run([shutil.which("npm"), "run", "build"], cwd=web, env=env, check=True)
    folder = web / "out"
    archive = tmp / "web.zip"
    with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
        for path in folder.rglob("*"):
            if path.is_file():
                name = path.relative_to(folder).as_posix()
                bundle.write(path, "health.json" if name == "api/health" else name)
        for required in ("index.html", "plans/view.html", "rsvp/view.html",
                         "auth/callback.html", "kashmir.webp", "dashboard.html"):
            bundle.getinfo(required)
    target = ["--app-id", host["AppId"], "--branch-name", "main"]
    upload = json.loads(aws("amplify", "create-deployment", *target))
    request = urllib.request.Request(upload["zipUploadUrl"], data=archive.read_bytes(),
                                     method="PUT", headers={"Content-Type": "application/zip"})
    with urllib.request.urlopen(request, timeout=120) as result:
        print("Upload", result.status)
    job = [*target, "--job-id", upload["jobId"]]
    aws("amplify", "start-deployment", *job)
    for _ in range(90):
        summary = json.loads(aws("amplify", "get-job", *job))["job"]["summary"]
        if summary["status"] == "SUCCEED":
            print(host["Origin"], summary["jobId"])
            return
        if summary["status"] in ("FAILED", "CANCELLED"):
            raise RuntimeError(summary["status"])
        time.sleep(5)
    raise TimeoutError(upload["jobId"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["backend", "frontend"])
    parser.add_argument("--account", required=True)
    args = parser.parse_args()
    if json.loads(aws("sts", "get-caller-identity"))["Account"] != args.account:
        raise SystemExit("Account mismatch")
    with tempfile.TemporaryDirectory() as work:
        action = backend if args.phase == "backend" else frontend
        action(outputs("warmseat-hosting"), Path(work))
