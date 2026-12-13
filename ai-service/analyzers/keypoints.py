"""Real-time frame/keypoint biomechanics feedback helper for WebSocket streaming."""

from __future__ import annotations

from typing import Any, Dict, Optional

from analyzers.common import calculate_angle, calculate_vertical_lean


def _landmark_xy(landmarks: Dict[str, Any], name: str):
    lm = landmarks.get(name)
    if lm is None:
        return None
    if isinstance(lm, dict):
        return (float(lm["x"]), float(lm["y"]))
    if isinstance(lm, (list, tuple)) and len(lm) >= 2:
        return (float(lm[0]), float(lm[1]))
    return None


def evaluate_live_keypoints(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Evaluate single-frame joint angles and posture alignment cues."""
    landmarks = payload.get("landmarks") or {}
    test_type = str(payload.get("testType") or "pushup_track").lower()

    knee_angle: Optional[float] = payload.get("kneeAngle")
    spine_angle: Optional[float] = payload.get("spineAngle")
    elbow_angle: Optional[float] = payload.get("elbowAngle")

    # Compute directly from normalized MediaPipe landmark coordinates when supplied
    side = "right" if _landmark_xy(landmarks, "right_hip") else "left"
    shoulder = _landmark_xy(landmarks, f"{side}_shoulder")
    elbow = _landmark_xy(landmarks, f"{side}_elbow")
    wrist = _landmark_xy(landmarks, f"{side}_wrist")
    hip = _landmark_xy(landmarks, f"{side}_hip")
    knee = _landmark_xy(landmarks, f"{side}_knee")
    ankle = _landmark_xy(landmarks, f"{side}_ankle")

    if knee_angle is None and hip and knee and ankle:
        knee_angle = round(calculate_angle(hip, knee, ankle), 1)
    if elbow_angle is None and shoulder and elbow and wrist:
        elbow_angle = round(calculate_angle(shoulder, elbow, wrist), 1)
    if spine_angle is None and shoulder and hip:
        if "pushup" in test_type and ankle:
            spine_angle = round(abs(180.0 - calculate_angle(shoulder, hip, ankle)), 1)
        else:
            spine_angle = round(calculate_vertical_lean(shoulder, hip), 1)

    warning = False
    feedback = "Posture Aligned - Maintain Tempo"
    color = "#4ade80"

    if "pushup" in test_type:
        if spine_angle is not None and spine_angle > 10.0:
            warning = True
            feedback = f"Hips/Lumbar Drifting ({spine_angle} deg dev) - Brace Core"
            color = "#ff4d4f"
        elif elbow_angle is not None and elbow_angle <= 90.0:
            feedback = f"Target Depth Reached ({elbow_angle} deg)"
        elif elbow_angle is not None and elbow_angle >= 175.0:
            feedback = f"Full Lockout ({elbow_angle} deg)"
    elif "shotput" in test_type:
        if elbow and shoulder and elbow[1] > shoulder[1] + 0.05:
            warning = True
            feedback = "Keep Throwing Elbow High (Above Shoulder)"
            color = "#ff4d4f"
        elif knee_angle is not None and knee_angle > 140.0:
            warning = True
            feedback = f"Load Rear Knee Deeper ({knee_angle} deg)"
            color = "#faad14"
    else:
        # Sprint / 800m posture rules
        if spine_angle is not None and spine_angle > 28.0:
            warning = True
            feedback = f"Excessive Trunk Lean ({spine_angle} deg) - Run Tall"
            color = "#ff4d4f"
        elif knee_angle is not None and knee_angle < 85.0:
            feedback = f"Strong Knee Drive ({knee_angle} deg)"

    return {
        "kneeAngle": knee_angle,
        "spineAngle": spine_angle,
        "elbowAngle": elbow_angle,
        "postureWarning": warning,
        "feedback": feedback,
        "color": color,
    }
