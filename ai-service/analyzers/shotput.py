"""Headless adapter for Shotput AI (Shotput/TalentScope-AI-shotput)."""

from __future__ import annotations

import importlib.util
import math
import time
from functools import lru_cache
from typing import Any, Dict, List

import cv2
import joblib
import mediapipe as mp
import numpy as np
import pandas as pd

from config import MODEL_ASSETS, SHOTPUT_DIR
from analyzers.common import (
    R_ANKLE,
    R_ELBOW,
    R_HIP,
    R_KNEE,
    R_SHOULDER,
    R_WRIST,
    band_color,
    build_environment_validation,
    calculate_angle,
    create_video_pose_landmarker,
    normalize_risk_status,
    open_video_capture,
    prepare_frame_for_pose,
    percentile_from_score,
    risk_percentage_from_label,
    status_from_knee_angle,
    utc_now_iso,
)


@lru_cache(maxsize=1)
def _load_shotput_assets():
    assets = MODEL_ASSETS["shotput"]
    risk_model = joblib.load(assets["risk_model"])
    rules_path = SHOTPUT_DIR / "src" / "shotput_rules.py"
    spec = importlib.util.spec_from_file_location("shotput_rules_mod", str(rules_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Could not load shotput rules from {rules_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return risk_model, mod.evaluate_shotput_rules


def analyze_shotput_video(video_path: str, source_label: str = "shotput.mp4") -> Dict[str, Any]:
    """Run headless Shotput ML + World Athletics putting-action analysis and map to schema."""
    started = time.perf_counter()
    risk_model, evaluate_shotput_rules = _load_shotput_assets()
    task_path = MODEL_ASSETS["shotput"]["pose_task"]

    cap, fps, _ = open_video_capture(video_path)

    prev_wrist = None
    max_wrist_speed = 0.0
    release_angle = 0.0
    min_knee_angle = 180.0
    elbow_dropped = 0
    total_pose_frames = 0
    visibilities: List[float] = []
    frame_idx = 0
    last_ts_ms = -1

    detector = create_video_pose_landmarker(task_path)
    try:
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break

            rgb_frame = prepare_frame_for_pose(frame)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
            timestamp_ms = int((frame_idx / fps) * 1000)
            if timestamp_ms <= last_ts_ms:
                timestamp_ms = last_ts_ms + 1
            last_ts_ms = timestamp_ms
            frame_idx += 1

            result = detector.detect_for_video(mp_image, timestamp_ms)
            if not result.pose_landmarks:
                continue

            total_pose_frames += 1
            lm = result.pose_landmarks[0]
            visibilities.append(
                float(np.mean([lm[i].visibility for i in (R_SHOULDER, R_ELBOW, R_WRIST, R_HIP, R_KNEE, R_ANKLE)]))
            )

            shoulder = [lm[R_SHOULDER].x, lm[R_SHOULDER].y]
            elbow = [lm[R_ELBOW].x, lm[R_ELBOW].y]
            wrist = [lm[R_WRIST].x, lm[R_WRIST].y]
            hip = [lm[R_HIP].x, lm[R_HIP].y]
            knee = [lm[R_KNEE].x, lm[R_KNEE].y]
            ankle = [lm[R_ANKLE].x, lm[R_ANKLE].y]

            knee_angle = calculate_angle(hip, knee, ankle)
            if knee_angle < min_knee_angle:
                min_knee_angle = knee_angle

            if prev_wrist is not None:
                dx = wrist[0] - prev_wrist[0]
                dy = wrist[1] - prev_wrist[1]
                speed = math.sqrt(dx * dx + dy * dy) * fps
                if speed > max_wrist_speed:
                    max_wrist_speed = speed
                    arm_angle = abs(math.degrees(math.atan2(shoulder[1] - wrist[1], abs(wrist[0] - shoulder[0]) + 1e-6)))
                    release_angle = round(arm_angle, 2)
                    elbow_dropped = 1 if elbow[1] > shoulder[1] + 0.05 else 0

            prev_wrist = wrist
    finally:
        cap.release()
        detector.close()

    if total_pose_frames == 0:
        raise ValueError(
            "NO_POSE_DETECTED: No athlete pose detected in the shotput video. Capture from side view showing throwing arm and legs."
        )

    min_knee_rounded = round(float(min_knee_angle), 2)
    features_df = pd.DataFrame(
        [[release_angle, min_knee_rounded, elbow_dropped]],
        columns=["release_angle", "knee_angle", "elbow_dropped"],
    )
    raw_risk = str(risk_model.predict(features_df)[0])
    risk_probs = (
        {str(k): round(float(v), 3) for k, v in zip(risk_model.classes_, risk_model.predict_proba(features_df)[0])}
        if hasattr(risk_model, "predict_proba")
        else None
    )

    rules_result = evaluate_shotput_rules(release_angle, min_knee_rounded, elbow_dropped)

    release_error = abs(release_angle - 40.0)
    knee_error = abs(min_knee_rounded - 115.0)
    score = 100.0 - (release_error * 1.2) - (knee_error * 0.5) - (15.0 if elbow_dropped else 0.0)
    score = round(max(0.0, min(100.0, score)), 2)

    risk_status = normalize_risk_status(raw_risk)
    risk_pct = risk_percentage_from_label(risk_status, risk_probs)
    mean_visibility = float(np.mean(visibilities)) if visibilities else 0.75
    est_power = round(float(np.clip(0.85 + min(max_wrist_speed, 6.0) * 0.16 + score * 0.004, 0.8, 2.3)), 2)

    elbow_strain = round(float(np.clip(22.0 + (48.0 if elbow_dropped else 0.0) + release_error * 0.6, 15.0, 95.0)), 1)
    shoulder_strain = round(float(np.clip(24.0 + (42.0 if elbow_dropped else 0.0) + release_error * 0.8, 15.0, 92.0)), 1)
    knee_strain = round(float(np.clip(20.0 + knee_error * 0.9, 14.0, 88.0)), 1)
    lumbar_strain = round(float(np.clip(22.0 + knee_error * 0.4 + release_error * 0.5, 15.0, 85.0)), 1)
    conf_pct = round(mean_visibility * 100.0, 1)

    heatmap_spots = [
        {"joint": "Right Elbow", "strainScore": elbow_strain, "riskColor": band_color(elbow_strain), "confidence": conf_pct},
        {"joint": "Right Shoulder", "strainScore": shoulder_strain, "riskColor": band_color(shoulder_strain), "confidence": conf_pct},
        {"joint": "Right Knee", "strainScore": knee_strain, "riskColor": band_color(knee_strain), "confidence": conf_pct},
        {"joint": "Lumbar", "strainScore": lumbar_strain, "riskColor": band_color(lumbar_strain), "confidence": conf_pct},
    ]

    critical_warnings: List[Dict[str, Any]] = []
    if elbow_dropped == 1:
        critical_warnings.append({
            "warningType": "Right Elbow Drop (Putting Foul Risk)",
            "severity": "Critical",
            "angleDeviationDeg": 15.0,
            "phase": "delivery / release",
            "detail": "Throwing elbow dropped below shoulder height during peak wrist velocity (rotator cuff & UCL shear risk).",
        })
    if release_angle < 35.0 or release_angle > 45.0:
        critical_warnings.append({
            "warningType": "Suboptimal Release Trajectory",
            "severity": "Moderate",
            "angleDeviationDeg": round(release_error, 1),
            "phase": "release",
            "detail": f"Measured release angle {release_angle} deg (optimal World Athletics release window: 38-42 deg).",
        })
    if min_knee_rounded > 140.0 or min_knee_rounded < 90.0:
        critical_warnings.append({
            "warningType": "Power-Position Rear Knee Drive",
            "severity": "Moderate",
            "angleDeviationDeg": round(knee_error, 1),
            "phase": "power position",
            "detail": f"Deepest rear knee angle {min_knee_rounded} deg (optimal power-position load: 110-125 deg).",
        })

    recommendations = []
    if elbow_dropped == 1:
        recommendations.append({
            "title": "High-Elbow Shot Put Wall Drives",
            "desc": "Reinforces keeping elbow level or above shoulder during delivery to avoid slinging foul and shoulder stress.",
            "priority": "High",
            "sets": "4 Sets",
            "reps": "10 Throws",
        })
    if release_angle < 35.0 or release_angle > 45.0:
        recommendations.append({
            "title": "40-Degree Target Band Standing Puts",
            "desc": f"Recalibrates release trajectory from {release_angle} deg toward the 38-42 deg optimal flight corridor.",
            "priority": "High" if release_error > 8.0 else "Medium",
            "sets": "4 Sets",
            "reps": "8 Throws",
        })
    if min_knee_rounded > 140.0 or min_knee_rounded < 90.0:
        recommendations.append({
            "title": "Power-Position Pause & Drive",
            "desc": f"Load rear knee closer to ~115 deg (currently {min_knee_rounded} deg) before explosive hip-to-chest transfer.",
            "priority": "Medium",
            "sets": "3 Sets",
            "reps": "6 Reps",
        })
    if not recommendations:
        recommendations.append({
            "title": "Full-Approach Integration Throws",
            "desc": "Putting action, release trajectory, and power-position knee load meet reference targets.",
            "priority": "Low",
            "sets": "3 Sets",
            "reps": "6 Throws",
        })

    insights = (
        list(rules_result["rule_violations"])
        + list(rules_result["coaching_notes"])
        + [
            f"Peak release velocity (normalized): {round(max_wrist_speed, 3)} units/s at {release_angle} deg; min knee bend: {min_knee_rounded} deg.",
            f"Risk probabilities: {risk_probs}. 2D limits: toe-board foot foul, 34.92-deg sector lines, and shot weight are not verifiable from 2D side video.",
        ]
    )

    raw_report = {
        "sport": "Shot Put",
        "performance_score": score,
        "injury_risk": raw_risk,
        "injury_risk_probabilities": risk_probs,
        "rules_result": rules_result,
        "metrics": {
            "release_angle_deg": release_angle,
            "min_knee_angle_deg": min_knee_rounded,
            "elbow_dropped": elbow_dropped,
            "peak_wrist_speed_norm": round(max_wrist_speed, 3),
        },
    }

    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return {
        "sport": MODEL_ASSETS["shotput"]["sport"],
        "testType": "shotput",
        "overallScore": round(score, 1),
        "power": est_power,
        "percentileRank": percentile_from_score(score),
        "biometricsBreakdown": {
            "movementQuality": round(score, 1),
            "jointAlignment": round(float(np.clip(100.0 - (35.0 if elbow_dropped else 0.0) - release_error * 1.2, 20.0, 100.0)), 1),
            "landingMechanics": round(float(np.clip(100.0 - knee_error * 1.1, 20.0, 100.0)), 1),
            "balanceStability": round(float(np.clip(100.0 - release_error * 1.4, 20.0, 100.0)), 1),
            "powerOutput": est_power,
            "coreTension": round(float(np.clip(100.0 - (25.0 if elbow_dropped else 0.0) - knee_error * 0.6, 25.0, 99.0)), 1),
        },
        "jointKinematics": {
            "kneeFlexionAngle": min_knee_rounded,
            "kneeFlexionStatus": status_from_knee_angle(min_knee_rounded),
            "spineAngle": round(release_angle, 1),
            "spineAlignmentStatus": "Neutral" if 32.0 <= release_angle <= 48.0 else "Excessive Forward Lean",
            "hipAsymmetryPercentage": round(release_error * 0.4, 1),
        },
        "hasPostureWarning": len(critical_warnings) > 0,
        "criticalWarnings": critical_warnings,
        "heatmapSpots": heatmap_spots,
        "injuryRiskClassification": {
            "riskStatus": risk_status,
            "riskPercentage": risk_pct,
            "asymmetryScore": round((28.0 if elbow_dropped else 8.0) + release_error * 0.6, 1),
            "fatigueIndex": round(max(12.0, knee_error * 0.9), 1),
            "jointStress": round(max(elbow_strain, shoulder_strain, knee_strain), 1),
            "movementDeficiency": round(max(5.0, 100.0 - score), 1),
        },
        "recommendations": recommendations,
        "aiMetadata": {
            "confidenceScore": conf_pct,
            "modelVersion": "shotput-rf-rules-v1",
            "analysisTimestamp": utc_now_iso(),
            "processingTimeMs": elapsed_ms,
            "detectedFps": round(fps, 2),
            "frameCount": frame_idx,
        },
        "aiInsights": insights,
        "environmentValidation": build_environment_validation(
            frame_idx, total_pose_frames, mean_visibility, fps=fps
        ),
        "modelDetails": raw_report,
    }
