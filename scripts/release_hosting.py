"""Publish a configured Amplify branch using the deployed stack outputs."""
import json
import os
import subprocess
import time
from urllib.request import urlopen


def aws(*args):
    result = subprocess.check_output(["aws", *args, "--output", "json"], text=True)
    return json.loads(result or "{}")


def main():
    stage, app, branch = (os.environ[name] for name in ("STAGE", "APP_ID", "BRANCH"))
    target = ["--app-id", app, "--branch-name", branch]
    stack = aws("cloudformation", "describe-stacks", "--stack-name", f"warmseat-{stage}")
    outputs = {o["OutputKey"]: o["OutputValue"] for o in stack["Stacks"][0]["Outputs"]}
    env = aws("amplify", "get-branch", *target)["branch"].get("environmentVariables", {})
    env.update(NEXT_PUBLIC_API_MODE="aws", NEXT_PUBLIC_AUTH_MODE="cognito",
               NEXT_PUBLIC_API_BASE=outputs["PrivateApiBase"],
               NEXT_PUBLIC_PUBLIC_API_BASE=outputs["PublicApiBase"],
               NEXT_PUBLIC_COGNITO_DOMAIN=outputs["CognitoDomain"],
               NEXT_PUBLIC_COGNITO_CLIENT_ID=outputs["CognitoClientId"])
    aws("amplify", "update-branch", *target, "--environment-variables", json.dumps(env))
    release = aws("amplify", "start-job", *target, "--job-type", "RELEASE")
    job_id = release["jobSummary"]["jobId"]
    for _ in range(120):
        job = aws("amplify", "get-job", *target, "--job-id", job_id)["job"]["summary"]
        if job["status"] == "SUCCEED":
            if job["commitId"] != os.environ["GITHUB_SHA"]:
                raise RuntimeError("Hosting branch revision differs from the tested revision")
            with urlopen(os.environ["ORIGIN"] + "/api/health", timeout=15) as response:
                print("Hosting health", response.status)
            return
        if job["status"] in ("FAILED", "CANCELLED"):
            raise RuntimeError(f"Amplify job {job_id} ended with {job['status']}")
        time.sleep(15)
    raise TimeoutError(f"Amplify job {job_id} exceeded 30 minutes")


if __name__ == "__main__":
    main()
