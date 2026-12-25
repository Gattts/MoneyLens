import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


def test_the_suite_refuses_to_run_with_a_database_url_in_the_environment(tmp_path):
    """Com FIN_DATABASE_URL exportado (o README a exporta para o pg_dump), a suíte para antes de coletar.

    Alguns testes descem migrações e trocam senhas no banco configurado: rodando, agiriam no banco que ela
    aponta, que pode ser o de produção. Como o subprocesso só coleta, nada toca a isca nem sem a trava.
    """
    bait = tmp_path / "isca.db"
    env = {**os.environ, "FIN_DATABASE_URL": f"sqlite:///{bait}"}
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "-p",
            "no:cacheprovider",
            "--collect-only",
            "-q",
            "tests/test_config.py",
        ],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert result.returncode != 0
    assert "FIN_DATABASE_URL" in result.stdout + result.stderr
    assert not bait.exists()
