#!/usr/bin/env python3
"""
على الـ VPS: رفع غير مطلوب هنا — يفترض أن صورة mq-api تحتوي server/ الحالي.
  docker exec mq-api-1 node /app/sql_reset_init_admin.js --yes
  docker exec mq-api-1 node /app/sql_check_sales_reissue_columns.js

  SFTP_PASSWORD=... python scripts/run_remote_db_reset_admin.py

يحذف كل بيانات التطبيق ويُنشئ admin/admin — استخدم بحذر شديد.
"""
from __future__ import annotations

import os
import sys

import paramiko

HOST = os.environ.get("SFTP_HOST", "194.163.157.119")
PORT = int(os.environ.get("SFTP_PORT", "22"))
USER = os.environ.get("SFTP_USER", "adminftp")
CONTAINER = os.environ.get("MQ_API_CONTAINER", "mq-api-1")


def main() -> None:
    pwd = os.environ.get("SFTP_PASSWORD") or os.environ.get("SFTP_PASS") or (sys.argv[1] if len(sys.argv) > 1 else "")
    if not pwd:
        print("Set SFTP_PASSWORD", file=sys.stderr)
        sys.exit(1)

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(HOST, port=PORT, username=USER, password=pwd, timeout=120, allow_agent=False, look_for_keys=False)

    cmds = [
        f"docker exec {CONTAINER} node /app/sql_reset_init_admin.js --yes",
        f"docker exec {CONTAINER} node /app/sql_check_sales_reissue_columns.js",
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
    print("Remote DB reset + column check finished.", flush=True)


if __name__ == "__main__":
    main()
