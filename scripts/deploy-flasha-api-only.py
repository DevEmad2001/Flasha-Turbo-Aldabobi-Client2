#!/usr/bin/env python3
"""Deploy flasha-api only (backend). Preserves DB and flasha-web."""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import paramiko

HOST = os.environ.get("SFTP_HOST", "194.163.157.119")
PORT = int(os.environ.get("SFTP_PORT", "22"))
USER = os.environ.get("SFTP_USER", "adminftp")
REMOTE_BACKEND = "/home/adminftp/ProductFlasha/back-end"
API_PORT = 3002
NETWORK = "mq_default"
SA_PASSWORD = os.environ.get("SQL_SA_PASSWORD", "MqSql#159753Aa")
DB_NAME = "flasha"

ROOT = Path(__file__).resolve().parents[1]
SKIP = {"node_modules", ".git", "__pycache__", ".pytest_cache", "data"}


def upload_dir(sftp: paramiko.SFTPClient, local: Path, remote: str) -> None:
    try:
        sftp.mkdir(remote)
    except OSError:
        pass
    for p in local.iterdir():
        if any(s in SKIP for s in p.parts):
            continue
        r = f"{remote}/{p.name}".replace("//", "/")
        if p.is_dir():
            upload_dir(sftp, p, r)
        else:
            sftp.put(str(p), r)


def ssh_run(ssh: paramiko.SSHClient, cmd: str, timeout: int = 900) -> int:
    print(f"\n>>> {cmd}", flush=True)
    _, o, _ = ssh.exec_command(cmd, timeout=timeout, get_pty=True)
    chunks: list[str] = []
    while True:
        if o.channel.recv_ready():
            chunks.append(o.channel.recv(65535).decode("utf-8", "replace"))
        if o.channel.exit_status_ready():
            while o.channel.recv_ready():
                chunks.append(o.channel.recv(65535).decode("utf-8", "replace"))
            break
        time.sleep(0.3)
    out = "".join(chunks)
    code = o.channel.recv_exit_status()
    if out.strip():
        print(out.rstrip())
    return code


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    pwd = os.environ.get("SFTP_PASSWORD") or os.environ.get("SFTP_PASS") or ""
    if not pwd:
        sys.exit("Set SFTP_PASSWORD")

    conn = (
        f"Server=sqlserver,1433;Database={DB_NAME};User Id=sa;Password={SA_PASSWORD};"
        "Encrypt=true;TrustServerCertificate=true"
    )
    cors = f"http://{HOST}:8081,http://tr.turbo-erp.com,https://tr.turbo-erp.com"

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(HOST, PORT, USER, pwd, timeout=120, allow_agent=False, look_for_keys=False)

    token = ""
    _, o, _ = ssh.exec_command(
        "docker inspect flasha-api --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null | grep '^AUTH_TOKEN_SECRET=' || true",
        timeout=30,
    )
    for line in o.read().decode().splitlines():
        if line.startswith("AUTH_TOKEN_SECRET="):
            token = line.split("=", 1)[1].strip()
    if not token:
        token = os.environ.get(
            "AUTH_TOKEN_SECRET",
            "48ae37823eab3f6f42d038d44303dca99115fa378ec89f1359eaf05a186da165",
        )

    ssh_run(ssh, f"mkdir -p {REMOTE_BACKEND}")
    sftp = ssh.open_sftp()
    print("Uploading backend...", flush=True)
    upload_dir(sftp, ROOT / "server", REMOTE_BACKEND)
    sftp.put(str(ROOT / "deploy" / "Dockerfile.api"), f"{REMOTE_BACKEND}/Dockerfile")
    sftp.close()

    ssh_run(ssh, "docker rm -f flasha-api 2>/dev/null || true")
    if ssh_run(ssh, f"docker build -t flasha-api {REMOTE_BACKEND}", timeout=900) != 0:
        ssh.close()
        sys.exit(1)

    api_env = (
        f"-e PORT={API_PORT} -e NODE_ENV=production -e DB_DIALECT=sqlserver "
        f"-e SQL_SERVER_CONNECTION_STRING='{conn}' "
        f"-e AUTH_TOKEN_SECRET='{token}' "
        f"-e CORS_ALLOWED_ORIGINS='{cors}'"
    )
    ssh_run(
        ssh,
        f"docker run -d --name flasha-api --restart unless-stopped --network {NETWORK} "
        f"-p {API_PORT}:{API_PORT} {api_env} flasha-api",
    )

    for _ in range(25):
        if (
            ssh_run(
                ssh,
                f"docker exec flasha-api node -e \"require('http').get('http://127.0.0.1:{API_PORT}/',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))\"",
                30,
            )
            == 0
        ):
            print("API health check OK")
            break
        time.sleep(4)
    else:
        print("WARNING: API health check did not pass in time")

    ssh_run(ssh, "docker ps --filter name=flasha-api --format 'table {{.Names}}\t{{.Status}}'")
    ssh.close()
    print("\n=== flasha-api update complete (web unchanged) ===")
    print("https://tr.turbo-erp.com")


if __name__ == "__main__":
    main()
