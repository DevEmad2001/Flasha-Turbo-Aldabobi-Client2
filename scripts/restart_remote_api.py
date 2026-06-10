#!/usr/bin/env python3
"""
إعادة تشغيل حاوية mq-api-1 على الـ VPS دون إعادة رفع الملفات.
  SFTP_PASSWORD=... python scripts/restart_remote_api.py

Requires: pip install paramiko
"""
from __future__ import annotations

import os
import sys

import paramiko

HOST = os.environ.get("SFTP_HOST", "194.163.157.119")
PORT = int(os.environ.get("SFTP_PORT", "22"))
USER = os.environ.get("SFTP_USER", "adminftp")


def main() -> None:
    pwd = os.environ.get("SFTP_PASSWORD") or os.environ.get("SFTP_PASS") or (sys.argv[1] if len(sys.argv) > 1 else "")
    if not pwd:
        print("Set SFTP_PASSWORD (or pass as first argument)", file=sys.stderr)
        sys.exit(1)

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(HOST, port=PORT, username=USER, password=pwd, timeout=120, allow_agent=False, look_for_keys=False)

    cmds = [
        "docker restart mq-api-1",
        "docker ps --filter name=mq-api-1 --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'",
    ]
    for cmd in cmds:
        print("+", cmd, flush=True)
        _, stdout, stderr = ssh.exec_command(cmd, get_pty=True)
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        if out.strip():
            print(out)
        if err.strip():
            print(err, file=sys.stderr)
        st = stdout.channel.recv_exit_status()
        if st != 0:
            ssh.close()
            sys.exit(st)

    ssh.close()
    print("Restart finished.", flush=True)


if __name__ == "__main__":
    main()
