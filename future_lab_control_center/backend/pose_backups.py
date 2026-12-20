"""Cópias nomeadas das posições do braço, um arquivo YAML por cópia."""
import re
from datetime import datetime
from pathlib import Path
from typing import List, Optional

import yaml

NAME_MAX = 60
AUTO_KEEP = 10  # cópias automáticas mantidas; as criadas pelo usuário nunca são apagadas sozinhas
_ID = re.compile(r"^\d{8}-\d{6}-\d{6}$")
LEGACY_ID = "anterior"  # o .yaml.bak que o sistema já guardava


def _joints(poses: dict) -> dict:
    return {k: v for k, v in poses.items() if not str(k).startswith("_")}


def with_timezone(text: Optional[str]) -> Optional[str]:
    """Data ISO com fuso: o container roda em UTC e o navegador precisa converter."""
    try:
        return datetime.fromisoformat(str(text)).astimezone().isoformat(timespec="seconds")
    except ValueError:
        return None


def clean_name(name: str) -> str:
    cleaned = " ".join("".join(c for c in str(name or "") if c.isprintable()).split())
    if not cleaned or len(cleaned) > NAME_MAX:
        raise ValueError(f"O nome precisa ter de 1 a {NAME_MAX} letras.")
    return cleaned


class PoseBackups:
    def __init__(self, poses_file: Path):
        self.poses_file = poses_file
        self.folder = poses_file.parent / "pose_backups"

    def _path(self, backup_id: str) -> Path:
        if backup_id == LEGACY_ID:
            return self.poses_file.with_suffix(".yaml.bak")
        if not _ID.match(backup_id):
            raise KeyError(backup_id)
        return self.folder / f"{backup_id}.yaml"

    def _read(self, backup_id: str) -> dict:
        path = self._path(backup_id)
        if not path.exists():
            raise KeyError(backup_id)
        try:
            content = yaml.safe_load(path.read_text())
        except yaml.YAMLError:
            content = None
        if not isinstance(content, dict) or not _joints(content):
            raise ValueError("Esta cópia está vazia ou danificada.")
        return content

    def _write(self, path: Path, content: dict) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(yaml.safe_dump(content, allow_unicode=True))
        tmp.replace(path)

    def list(self, current: dict) -> List[dict]:
        ids = [p.stem for p in self.folder.glob("*.yaml") if _ID.match(p.stem)] if self.folder.exists() else []
        if self._path(LEGACY_ID).exists():
            ids.append(LEGACY_ID)
        now = _joints(current)
        items = []
        for backup_id in ids:
            try:
                content = self._read(backup_id)
            except (KeyError, ValueError, OSError):
                continue
            poses = _joints(content)
            items.append({
                "id": backup_id,
                "name": content.get("_name"),
                "auto": bool(content.get("_auto", backup_id == LEGACY_ID)),
                # Sem data própria, vale a do salvamento das posições.
                "saved_at": with_timezone(content.get("_backup_at") or content.get("_last_saved")),
                "poses": sorted(poses),
                "changed": sorted(k for k in {*poses, *now} if poses.get(k) != now.get(k)),
            })
        return sorted(items, key=lambda i: str(i["saved_at"] or ""), reverse=True)

    def create(self, poses: dict, name: Optional[str], auto: bool = False) -> str:
        if not _joints(poses):
            raise ValueError("Não há posições gravadas para guardar.")
        moment = datetime.now()
        backup_id = moment.strftime("%Y%m%d-%H%M%S-%f")
        self._write(self._path(backup_id), {
            **poses,
            "_name": None if auto else clean_name(name),
            "_auto": auto,
            "_backup_at": with_timezone(moment.isoformat()),
        })
        if auto:
            self._prune_auto(poses)
        return backup_id

    def _prune_auto(self, current: dict) -> None:
        autos = [i["id"] for i in self.list(current) if i["auto"] and i["id"] != LEGACY_ID]
        for old in autos[AUTO_KEEP:]:
            self._path(old).unlink(missing_ok=True)

    def keep_current(self, current: dict) -> None:
        """Guarda as posições atuais antes de trocá-las, se ainda não houver cópia igual."""
        if _joints(current) and all(item["changed"] for item in self.list(current)):
            self.create(current, None, auto=True)

    def poses_of(self, backup_id: str) -> dict:
        return _joints(self._read(backup_id))

    def rename(self, backup_id: str, name: str) -> None:
        if backup_id == LEGACY_ID:
            raise ValueError("A cópia automática antiga não pode ser renomeada.")
        content = self._read(backup_id)
        self._write(self._path(backup_id), {**content, "_name": clean_name(name), "_auto": False})

    def delete(self, backup_id: str) -> None:
        path = self._path(backup_id)
        if not path.exists():
            raise KeyError(backup_id)
        path.unlink()
