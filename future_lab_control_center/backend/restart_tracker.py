"""Acompanha uma reinicialização pedida pelo painel até a conexão voltar de verdade."""
import threading
import time
from typing import Optional


class RestartTracker:
    """Estados: idle -> sending (comando em curso) -> waiting (aguardando sinal) -> idle | failed."""

    def __init__(self, settle_sec: float, timeout_sec: float):
        self.settle_sec = settle_sec    # antes disso, o sinal ainda pode ser o de antes do reinício
        self.timeout_sec = timeout_sec
        self._lock = threading.Lock()
        self._phase = "idle"
        self._started_at = 0.0
        self._sent_at = 0.0
        self._error: Optional[str] = None

    def begin(self) -> bool:
        with self._lock:
            if self._phase in ("sending", "waiting"):
                return False
            self._phase, self._started_at, self._error = "sending", time.time(), None
            return True

    def sent(self) -> None:
        with self._lock:
            self._phase, self._sent_at = "waiting", time.time()

    def fail(self, error: str) -> None:
        with self._lock:
            self._phase, self._error = "failed", error

    def read(self, connected: bool) -> dict:
        with self._lock:
            now = time.time()
            if connected and self._phase == "waiting" and now - self._sent_at >= self.settle_sec:
                self._phase = "idle"
            elif connected and self._phase == "failed" and self._error is None:
                self._phase = "idle"  # voltou depois do prazo
            elif self._phase == "waiting" and now - self._sent_at > self.timeout_sec:
                self._phase = "failed"
            return {
                "phase": self._phase,
                "elapsed_s": round(now - self._started_at) if self._phase != "idle" else None,
                "expected_s": round(self.timeout_sec),
                "error": self._error,
            }
