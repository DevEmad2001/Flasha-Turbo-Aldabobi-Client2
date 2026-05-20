#!/usr/bin/env python3
"""Run on the VPS (Python 3). Rebuilds mq-api and recreates mq-api-1 with the same env as before."""
import json
import subprocess
import sys

BACKEND = "/home/adminftp/MQ/back-end"
IMAGE = "mq-api"
NAME = "mq-api-1"
NETWORK = "mq_default"


def run(cmd, **kw):
    print("+", " ".join(cmd) if isinstance(cmd, list) else cmd, flush=True)
    return subprocess.run(cmd, **kw)


def main():
    # --no-cache يضمن نسخ أحدث server.js داخل الصورة (بدون طبقة COPY قديمة)
    run(["docker", "build", "--no-cache", "-t", IMAGE, BACKEND], check=True)

    try:
        out = subprocess.check_output(["docker", "inspect", NAME], stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        print("No existing container; starting with minimal env (adjust manually).", file=sys.stderr)
        run(
            [
                "docker",
                "run",
                "-d",
                "--name",
                NAME,
                "--restart",
                "unless-stopped",
                "--network",
                NETWORK,
                "-p",
                "3001:3001",
                "-e",
                "PORT=3001",
                "-e",
                "NODE_ENV=production",
                IMAGE,
            ],
            check=True,
        )
        return

    cfg = json.loads(out)[0]
    env = cfg.get("Config", {}).get("Env") or []
    run(["docker", "rm", "-f", NAME], stderr=subprocess.DEVNULL)
    args = [
        "docker",
        "run",
        "-d",
        "--name",
        NAME,
        "--restart",
        "unless-stopped",
        "--network",
        NETWORK,
        "-p",
        "3001:3001",
    ]
    for e in env:
        args.extend(["-e", e])
    args.append(IMAGE)
    run(args, check=True)
    run(["docker", "ps", "--filter", f"name={NAME}"], check=False)
    print("Done.", flush=True)


if __name__ == "__main__":
    main()
