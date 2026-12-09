from drawer_picking import poses


def test_default_poses_are_complete_and_within_limits():
    assert poses.problems(poses.DEFAULT_POSES, dict.fromkeys(poses.DRAWERS, 0.08)) == []


def test_pose_names_follow_the_cycle():
    names = poses.pose_names()
    assert names == ['home', 'look', 'drawer_A_safe', 'drawer_A_approach', 'drawer_B_safe', 'drawer_B_approach',
                     'drawer_C_safe', 'drawer_C_approach', 'dropoff']


def test_real_mode_uses_only_taught_poses(tmp_path):
    path = str(tmp_path / 'real.yaml')
    assert len(poses.problems(poses.load('real', path), poses.load_distances('real', path))) == 11      # nothing taught yet
    for name in poses.pose_names():
        poses.save(path, name, poses.DEFAULT_POSES[name], 8 if 'drawer' in name else None)
    assert poses.problems(poses.load('real', path), poses.load_distances('real', path)) == []
    assert (tmp_path / 'real.yaml.bak').exists()


def test_sim_mode_file_overrides_defaults(tmp_path):
    path = str(tmp_path / 'sim.yaml')
    poses.save(path, 'drawer_A_approach', [0.1] * 6)
    loaded = poses.load('sim', path)
    assert loaded['drawer_A_approach'] == [0.1] * 6
    assert loaded['drawer_B_approach'] == poses.DEFAULT_POSES['drawer_B_approach']


def test_look_is_only_required_for_the_gesture_mode():
    p = dict(poses.DEFAULT_POSES)
    del p['look']
    ready = dict.fromkeys(poses.DRAWERS, 0.08)
    assert poses.problems(p, ready) == []
    assert poses.problems(p, ready, gesture=True) == ['look: missing']
    assert poses.problems(poses.DEFAULT_POSES, ready, gesture=True) == []


def test_out_of_range_joint_is_reported():
    bad = dict(poses.DEFAULT_POSES, home=[0, 0, 0, 0, 0, 3.5])
    assert any('home: joint6' in p for p in poses.problems(bad, {}))


def test_big_swing_near_cabinet_is_warned():
    p = dict(poses.DEFAULT_POSES)
    p['home'] = list(p['drawer_A_approach'])
    p['drawer_A_safe'] = list(p['drawer_A_approach'])
    assert not any('drawer_A' in w for w in poses.warnings(p))
    p['drawer_A_safe'] = list(p['home'])
    p['drawer_A_safe'][4] += 2.0
    assert any('home -> drawer_A_safe' in w for w in poses.warnings(p))
    assert any('drawer_A_safe -> drawer_A_approach' in w for w in poses.warnings(p))


def test_saving_a_safe_pose_keeps_the_drawer_distance(tmp_path):
    path = str(tmp_path / 'real.yaml')
    poses.save(path, 'drawer_A_approach', [0.1] * 6, 9)
    poses.save(path, 'drawer_A_safe', [0.2] * 6)
    assert poses.load('real', path)['drawer_A_safe'] == [0.2] * 6
    assert poses.load_distances('real', path) == {'A': 0.09}


def test_distance_is_saved_with_its_pose_and_kept_by_other_saves(tmp_path):
    path = str(tmp_path / 'real.yaml')
    poses.save(path, 'drawer_A_approach', [0.1] * 6, 12)
    poses.save(path, 'home', [0.2] * 6)
    assert poses.load_distances('real', path) == {'A': 0.12}
    poses.save(path, 'drawer_A_approach', [0.3] * 6)
    assert poses.load_distances('real', path) == {}, 'a new pose drops the old distance'


def test_invalid_distances_are_not_used(tmp_path):
    path = tmp_path / 'real.yaml'
    path.write_text('drawer_A_distance: 4\ndrawer_B_distance: 14\n')
    assert poses.load_distances('real', str(path)) == {}
    path.write_text('drawer_A_distance: 8.55\ndrawer_B_distance: true\n')
    assert poses.load_distances('real', str(path)) == {}


def test_decimal_distance_is_saved_and_loaded(tmp_path):
    path = str(tmp_path / 'real.yaml')
    poses.save(path, 'drawer_A_approach', [0.1] * 6, 8.5)
    assert poses.load_distances('real', path) == {'A': 0.085}


def test_example_drawers_must_be_taught():
    assert poses.load_distances('sim', '/none') == {}


def test_teach_checks_up_to_the_last_item():
    assert poses.EXTRA_CM == 5.0
