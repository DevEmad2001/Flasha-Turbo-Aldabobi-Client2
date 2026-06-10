#!/usr/bin/env python3
"""
Upload local dist/ to the VPS, then copy into the mq-web-fixed container (mq-erp.com -> :8080).
Requires: pip install paramiko
Env: SFTP_PASSWORD or pass password as argv[1]
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import paramiko

HOST = os.environ.get("SFTP_HOST", "194.163.157.119")
PORT = int(os.environ.get("SFTP_PORT", "22"))
USER = os.environ.get("SFTP_USER", "adminftp")
REMOTE_STAGING = os.environ.get("REMOTE_WEB_STAGING", "/home/adminftp/mq-web-html-staging")
CONTAINER = os.environ.get("MQ_WEB_CONTAINER", "mq-web-fixed")
CONTAINER_HTML = "/usr/share/nginx/html"


def upload_dir(sftp: paramiko.SFTPClient, local: Path, remote: str) -> None:
    try:
        sftp.mkdir(remote)
    except OSError:
        pass
    for p in local.iterdir():
        rpath = f"{remote}/{p.name}".replace("//", "/")
        if p.is_dir():
            upload_dir(sftp, p, rpath)
        else:
            sftp.put(str(p), rpath)


def main() -> None:
    password = os.environ.get("SFTP_PASSWORD") or os.environ.get("SFTP_PASS") or (
        sys.argv[1] if len(sys.argv) > 1 else ""
    )
    if not password:
        print("Set SFTP_PASSWORD or pass password as first argument.", file=sys.stderr)
        sys.exit(1)

    root = Path(__file__).resolve().parents[1]
    dist = root / "dist"
    if not dist.is_dir():
        print(f"Missing {dist}; run: npm run build", file=sys.stderr)
        sys.exit(1)

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(
        HOST,
        port=PORT,
        username=USER,
        password=password,
        timeout=60,
        allow_agent=False,
        look_for_keys=False,
    )

    def run(cmd: str) -> None:
        _, stdout, stderr = ssh.exec_command(cmd)
        exit_status = stdout.channel.recv_exit_status()
        err = stderr.read().decode("utf-8", "replace")
        if exit_status != 0:
            raise RuntimeError(f"Command failed ({exit_status}): {cmd}\n{err}")

    run(f"rm -rf {REMOTE_STAGING} && mkdir -p {REMOTE_STAGING}")

    sftp = ssh.open_sftp()
    print(f"Uploading {dist} -> {HOST}:{REMOTE_STAGING}/")
    upload_dir(sftp, dist, REMOTE_STAGING)
    sftp.close()

    cmds = [
        f"docker cp {REMOTE_STAGING}/. {CONTAINER}:{CONTAINER_HTML}/",
        f"docker exec {CONTAINER} ls -la {CONTAINER_HTML}/assets/sw.js {CONTAINER_HTML}/assets/manifest.webmanifest",
    ]
    for cmd in cmds:
        print("RUN:", cmd)
        _, stdout, stderr = ssh.exec_command(cmd)
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        print(out)
        if err:
            print(err, file=sys.stderr)

    ssh.close()
    print("Done. Test: https://mq-erp.com/assets/sw.js (should be JavaScript, not HTML)")


if __name__ == "__main__":
    main()
