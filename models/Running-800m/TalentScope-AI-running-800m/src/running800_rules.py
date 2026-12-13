def evaluate_running800_rules(torso_lean, knee_angle, overstriding):
    """
    Checks World Athletics (Olympic) 800m Run biomechanical standards
    that can be verified from a single 2D side-view smartphone camera.
    """
    violations = []
    coaching_notes = []

    # 1. Overstriding check (major shin/knee injury risk)
    if overstriding == 1:
        violations.append(
            "Overstriding detected: Front foot is landing too far ahead of your hips."
        )

    # 2. Torso Lean Standard (Ideal: 5 to 12 degrees forward)
    if torso_lean < 5:
        coaching_notes.append("Torso is too upright; add a slight 5-12 degree forward lean.")
    elif torso_lean > 15:
        coaching_notes.append("Leaning too far forward; keep posture tall to save energy.")
    else:
        coaching_notes.append("Good 800m running posture and torso lean.")

    # 3. Knee Drive / Flexion Standard (Ideal: 95 to 120 degrees)
    if knee_angle > 130:
        coaching_notes.append("Knee drive is too shallow; lift knees slightly higher during stride.")
    elif knee_angle < 85:
        coaching_notes.append("Excessive knee flexion; focus on smooth, relaxed middle-distance cadence.")

    return {
        "valid_running_form": len(violations) == 0,
        "rule_violations": violations,
        "coaching_notes": coaching_notes,
        "not_verifiable_from_2d_video": [
            "Lane infringement before the 100m breakline (requires full-track overhead camera)",
            "Obstruction / jostling against other runners",
            "Official 800m split timing and finish-line photo"
        ]
    }