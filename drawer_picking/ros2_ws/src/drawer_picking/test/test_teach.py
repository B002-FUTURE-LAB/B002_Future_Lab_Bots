"""What the teach wizard considers saved (keep / --missing)."""
import pytest

pytest.importorskip('rclpy')   # teach.py imports robot.py (ROS messages); runs inside the container

from drawer_picking import poses, teach  # noqa: E402


@pytest.fixture
def real_file(tmp_path, monkeypatch):
    path = str(tmp_path / 'real.yaml')
    monkeypatch.setitem(poses.POSE_FILES, 'real', path)
    return path


def test_nothing_saved(real_file):
    assert [teach.status('real', n) for n in poses.pose_names()] == ['not saved'] * len(poses.pose_names())


def test_pose_and_drawer_status(real_file):
    poses.save(real_file, 'home', [0.1] * 6)
    poses.save(real_file, 'drawer_A_approach', [0.2] * 6, 8)
    assert teach.status('real', 'home') == 'saved'
    assert teach.status('real', 'drawer_A_approach') == 'saved, first item 8 cm'
    assert not teach.is_saved('real', 'drawer_B_approach')


def test_drawer_without_a_valid_distance_is_not_saved(real_file):
    poses.save(real_file, 'drawer_B_approach', [0.2] * 6)
    assert not teach.is_saved('real', 'drawer_B_approach')


def test_selected_poses_by_letter_or_name():
    assert teach.selected_poses(['b', 'look']) == ['look', 'drawer_B_approach']
    assert teach.selected_poses([]) == poses.pose_names()
