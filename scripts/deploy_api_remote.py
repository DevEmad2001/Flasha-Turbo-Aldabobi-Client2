#!/usr/bin/env python3
"""
Deploy backend: upload MQ/server -> VPS ~/MQ/back-end (no node_modules), then rebuild mq-api + recreate mq-api-1.

  SFTP_PASSWORD=... python scripts/deploy_api_remote.py

Requires: pip install paramiko
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import paramiko

HOST = os.environ.get("SFTP_HOST", "194.163.157.119")
PORT = int(os.environ.get("SFTP_PORT", "22"))
USER = os.environ.get("SFTP_USER", "adminftp")
REMOTE_BACKEND = "/home/adminftp/MQ/back-end"
REMOTE_REDEPLOY = "/home/adminftp/MQ/redeploy_mq_api.py"

MQ_ROOT = Path(__file__).resolve().parents[1]
LOCAL_SERVER = MQ_ROOT / "server"
LOCAL_REDEPLOY = Path(__file__).resolve().parent / "redeploy_mq_api.py"

SKIP_NAMES = {"node_modules", ".git", "__pycache__", ".pytest_cache"}


def should_skip(path: Path) -> bool:
    return any(p in SKIP_NAMES for p in path.parts)


def upload_dir(sftp: paramiko.SFTPClient, local: Path, remote: str) -> None:
    for p in local.iterdir():
        if should_skip(p):
            continue
        rpath = f"{remote}/{p.name}".replace("//", "/")
        if p.is_dir():
            try:
                sftp.mkdir(rpath)
            except OSError:
                pass
            upload_dir(sftp, p, rpath)
        else:
            sftp.put(str(p), rpath)


def main() -> None:
    pwd = os.environ.get("SFTP_PASSWORD") or os.environ.get("SFTP_PASS") or (sys.argv[1] if len(sys.argv) > 1 else "")
    if not pwd:
        print("Set SFTP_PASSWORD", file=sys.stderr)
        sys.exit(1)
    if not LOCAL_SERVER.is_dir():
        print(f"Missing {LOCAL_SERVER}", file=sys.stderr)
        sys.exit(1)
    if not LOCAL_REDEPLOY.is_file():
        print(f"Missing {LOCAL_REDEPLOY}", file=sys.stderr)
        sys.exit(1)

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(HOST, port=PORT, username=USER, password=pwd, timeout=120, allow_agent=False, look_for_keys=False)
    sftp = ssh.open_sftp()

    print(f"Uploading backend {LOCAL_SERVER} -> {REMOTE_BACKEND}/")
    upload_dir(sftp, LOCAL_SERVER, REMOTE_BACKEND)
    sftp.put(str(LOCAL_REDEPLOY), REMOTE_REDEPLOY)
    sftp.close()

    cmd = "python3 /home/adminftp/MQ/redeploy_mq_api.py"
    print("RUN:", cmd, flush=True)
    _, stdout, stderr = ssh.exec_command(cmd, get_pty=True)
    out = stdout.read().decode("utf-8", "replace")
    err = stderr.read().decode("utf-8", "replace")
    print(out)
    if err.strip():
        print(err, file=sys.stderr)

    exit_status = stdout.channel.recv_exit_status()
    ssh.close()
    if exit_status != 0:
        sys.exit(exit_status)
    print("Deploy API finished.", flush=True)


if __name__ == "__main__":
    main()
