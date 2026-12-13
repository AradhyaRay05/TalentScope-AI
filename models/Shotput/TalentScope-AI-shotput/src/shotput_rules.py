def evaluate_shotput_rules(release_angle, knee_angle, elbow_dropped):
    """
    Checks World Athletics (Olympic) Shot Put rules that can be
    verified from a single 2D side-view smartphone camera.
    """
    violations = []
    coaching_notes = []

    # 1. Olympic Putting Action Rule (must push, not sling/throw)
    if elbow_dropped == 1:
        violations.append(
            "Putting Action Foul Risk: Throwing elbow dropped below shoulder (slinging motion)."
        )

    # 2. Biomechanical Release Angle Standard (Ideal: 38 to 42 deg)
    if release_angle < 35:
        coaching_notes.append("Release angle too low; aim closer to 38-42 degrees.")
    elif release_angle > 45:
        coaching_notes.append("Release angle too high; drive more forward.")
    else:
        coaching_notes.append("Release angle is within the optimal Olympic range.")

    # 3. Power Position Knee Bend Standard (Ideal: 110 to 125 deg)
    if knee_angle > 140:
        coaching_notes.append("Rear knee is too straight; bend closer to 115 degrees for leg drive.")
    elif knee_angle < 90:
        coaching_notes.append("Rear knee bend is very deep; ensure controlled upward drive.")

    return {
        "valid_putting_action": len(violations) == 0,
        "rule_violations": violations,
        "coaching_notes": coaching_notes,
        "not_verifiable_from_2d_video": [
            "Circle / Toe-board foot foul (requires calibrated ground-level camera)",
            "34.92-degree landing sector check (requires wide field camera)",
            "Official shot weight (7.26 kg men / 4 kg women)"
        ]
    }