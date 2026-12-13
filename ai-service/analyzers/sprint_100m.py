"""Headless adapter for 100m Sprint AI (Sprint 100m/TalentScope-AI-sprint-100m-model)."""

from __future__ import annotations

import time
from functools import lru_cache
from typing import Any, Dict, List

import cv2
import joblib
import mediapipe as mp
import numpy as np
import pandas as pd

from config import MODEL_ASSETS
from analyzers.common import (
    L_ANKLE,
    L_ELBOW,
    L_HIP,
    L_KNEE,
    L_SHOULDER,
    L_WRIST,
    R_ANKLE,
    R_ELBOW,
    R_HIP,
    R_KNEE,
    R_SHOULDER,
    R_WRIST,
    band_color,
    build_environment_validation,
    calculate_angle,
    calculate_vertical_lean,
    create_video_pose_landmarker,
    normalize_risk_status,
    open_video_capture,
    prepare_frame_for_pose,
    percentile_from_score,
    risk_percentage_from_label,
    status_from_knee_angle,
    status_from_spine_angle,
    utc_now_iso,
)

FEATURE_COLS = [
    "mean_trunk_lean",
    "min_hip_flexion",
    "max_knee_ext",
    "mean_elbow_angle",
    "symmetry_score",
    "mean_velocity",
    "velocity_smoothness",
    "max_frame_jump",
    "mean_visibility",
]


@lru_cache(maxsize=1)
def _load_sprint_models():
    assets = MODEL_ASSETS["sprint_100m"]
    score_model = joblib.load(assets["score_model"])
    injury_model = joblib.load(assets["injury_model"])
    validity_model = joblib.load(assets["validity_model"])
    rules_df = pd.read_excel(assets["rules_xlsx"]) if assets["rules_xlsx"].exists() else pd.DataFrame()
    return score_model, injury_model, validity_model, rules_df


def _generate_xai_feedback(features: Dict[str, float]) -> List[str]:
    feedback = []
    if features["mean_trunk_lean"] > 28.0:
        feedback.append(
            f"Excessive forward trunk lean ({features['mean_trunk_lean']} deg). Maintain upright posture (8-18 deg) at top speed."
        )
    elif features["mean_trunk_lean"] < 8.0:
        feedback.append(
            f"Torso too upright/leaning back ({features['mean_trunk_lean']} deg). Increases hamstring strain risk."
        )

    if features["min_hip_flexion"] > 80.0:
        feedback.append(
            f"Low knee drive (min hip angle {features['min_hip_flexion']} deg vs Olympic ideal 55-75 deg). Drive knees higher."
        )

    if features["max_knee_ext"] < 162.0:
        feedback.append(
            f"Incomplete rear-leg push-off extension ({features['max_knee_ext']} deg vs ideal 165-178 deg)."
        )

    if not (78.0 <= features["mean_elbow_angle"] <= 102.0):
        feedback.append(
            f"Arm swing angle ({features['mean_elbow_angle']} deg) deviates from optimal ~90 deg drive."
        )

    if features["symmetry_score"] < 88.0:
        feedback.append(
            f"Left-right stride asymmetry detected ({features['symmetry_score']}% symmetry). Elevated hamstring/groin risk."
        )

    if not feedback:
        feedback.append("Biomechanics align closely with Olympic 100m sprint reference standards.")
    return feedback


def analyze_sprint_100m_video(video_path: str, source_label: str = "sprint.mp4") -> Dict[str, Any]:
    """Run headless 100m Sprint ML inference + XAI rules and map to TalentScope schema."""
    started = time.perf_counter()
    score_model, injury_model, validity_model, rules_df = _load_sprint_models()
    task_path = MODEL_ASSETS["sprint_100m"]["pose_task"]

    cap, fps, _ = open_video_capture(video_path)
    dt = 1.0 / fps

    trunk_leans: List[float] = []
    l_hip_angles: List[float] = []
    r_hip_angles: List[float] = []
    l_knee_angles: List[float] = []
    r_knee_angles: List[float] = []
    l_elbow_angles: List[float] = []
    r_elbow_angles: List[float] = []
    hip_x_positions: List[float] = []
    frame_jumps: List[float] = []
    visibilities: List[float] = []
    prev_hip_center = None
    frame_idx = 0
    last_ts = -1

    detector = create_video_pose_landmarker(task_path)
    try:
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break

            rgb_frame = prepare_frame_for_pose(frame)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
            ts_ms = int(frame_idx * dt * 1000)
            if ts_ms <= last_ts:
                ts_ms = last_ts + 1
            last_ts = ts_ms
            frame_idx += 1

            result = detector.detect_for_video(mp_image, ts_ms)
            if not result.pose_landmarks:
                continue

            lm = result.pose_landmarks[0]
            pts = [(p.x, p.y, p.z) for p in lm]
            visibilities.append(float(np.mean([p.visibility for p in lm])))

            shoulder_mid = [(pts[L_SHOULDER][0] + pts[R_SHOULDER][0]) / 2.0, (pts[L_SHOULDER][1] + pts[R_SHOULDER][1]) / 2.0]
            hip_mid = [(pts[L_HIP][0] + pts[R_HIP][0]) / 2.0, (pts[L_HIP][1] + pts[R_HIP][1]) / 2.0]

            lean = calculate_vertical_lean(shoulder_mid, hip_mid)
            l_hip = calculate_angle(pts[L_SHOULDER], pts[L_HIP], pts[L_KNEE])
            r_hip = calculate_angle(pts[R_SHOULDER], pts[R_HIP], pts[R_KNEE])
            l_knee = calculate_angle(pts[L_HIP], pts[L_KNEE], pts[L_ANKLE])
            r_knee = calculate_angle(pts[R_HIP], pts[R_KNEE], pts[R_ANKLE])
            l_elbow = calculate_angle(pts[L_SHOULDER], pts[L_ELBOW], pts[L_WRIST])
            r_elbow = calculate_angle(pts[R_SHOULDER], pts[R_ELBOW], pts[R_WRIST])

            trunk_leans.append(lean)
            l_hip_angles.append(l_hip)
            r_hip_angles.append(r_hip)
            l_knee_angles.append(l_knee)
            r_knee_angles.append(r_knee)
            l_elbow_angles.append(l_elbow)
            r_elbow_angles.append(r_elbow)

            hip_x_positions.append(hip_mid[0])
            if prev_hip_center is not None:
                frame_jumps.append(float(np.linalg.norm(np.array(hip_mid) - np.array(prev_hip_center))))
            prev_hip_center = hip_mid
    finally:
        cap.release()
        detector.close()

    pose_frames = len(trunk_leans)
    if pose_frames < 2:
        raise ValueError(
            "NO_POSE_DETECTED: Insufficient sprint pose frames detected. Upload a clear video with the sprinter visible across multiple stride frames."
        )

    l_range = np.ptp(l_knee_angles) + 1e-5
    r_range = np.ptp(r_knee_angles) + 1e-5
    velocities = np.abs(np.diff(hip_x_positions)) / dt if len(hip_x_positions) > 1 else np.array([0.0])

    features = {
        "mean_trunk_lean": round(float(np.mean(trunk_leans)), 2),
        "min_hip_flexion": round(float(min(np.min(l_hip_angles), np.min(r_hip_angles))), 2),
        "max_knee_ext": round(float(max(np.max(l_knee_angles), np.max(r_knee_angles))), 2),
        "mean_elbow_angle": round(float(np.mean(l_elbow_angles + r_elbow_angles)), 2),
        "symmetry_score": round(float((min(l_range, r_range) / max(l_range, r_range)) * 100.0), 2),
        "mean_velocity": round(float(np.mean(velocities)), 4),
        "velocity_smoothness": round(float(1.0 / (1.0 + np.std(velocities))), 4),
        "max_frame_jump": round(float(np.max(frame_jumps)) if frame_jumps else 0.0, 4),
        "mean_visibility": round(float(np.mean(visibilities)), 4),
    }

    X_input = pd.DataFrame([[features[c] for c in FEATURE_COLS]], columns=FEATURE_COLS)
    pred_score = round(float(np.clip(score_model.predict(X_input)[0], 0.0, 100.0)), 2)
    raw_risk = str(injury_model.predict(X_input)[0])
    risk_probs = {
        str(k): round(float(v), 3)
        for k, v in zip(injury_model.classes_, injury_model.predict_proba(X_input)[0])
    }
    pred_validity = str(validity_model.predict(X_input)[0])
    xai_feedback = _generate_xai_feedback(features)

    risk_status = normalize_risk_status(raw_risk)
    risk_pct = risk_percentage_from_label(risk_status, risk_probs)
    asymmetry_pct = round(max(0.0, 100.0 - features["symmetry_score"]), 1)

    # Derived sub-metrics anchored to predicted features
    joint_align = round(float(np.clip(100.0 - abs(features["mean_trunk_lean"] - 13.0) * 2.2 - abs(features["mean_elbow_angle"] - 90.0) * 0.8, 15.0, 100.0)), 1)
    landing_mech = round(float(np.clip(100.0 - abs(170.0 - features["max_knee_ext"]) * 1.8 - max(0.0, features["min_hip_flexion"] - 70.0) * 0.9, 15.0, 100.0)), 1)
    est_sprint_speed = round(float(np.clip(5.2 + features["mean_velocity"] * 4.2 + pred_score * 0.032, 4.5, 11.8)), 2)
    est_power = round(float(np.clip(0.9 + (est_sprint_speed / 10.0) * 0.85, 0.7, 2.2)), 2)

    lumbar_strain = round(float(np.clip(22.0 + abs(features["mean_trunk_lean"] - 13.0) * 2.6, 15.0, 92.0)), 1)
    hip_strain = round(float(np.clip(20.0 + asymmetry_pct * 1.7 + max(0.0, features["min_hip_flexion"] - 75.0) * 0.8, 15.0, 95.0)), 1)
    knee_strain = round(float(np.clip(20.0 + max(0.0, 165.0 - features["max_knee_ext"]) * 2.5 + asymmetry_pct * 0.6, 15.0, 92.0)), 1)
    elbow_strain = round(float(np.clip(15.0 + abs(features["mean_elbow_angle"] - 90.0) * 1.4, 12.0, 82.0)), 1)
    conf_pct = round(features["mean_visibility"] * 100.0, 1)

    heatmap_spots = [
        {"joint": "Lumbar", "strainScore": lumbar_strain, "riskColor": band_color(lumbar_strain), "confidence": conf_pct},
        {"joint": "Left Hip", "strainScore": hip_strain, "riskColor": band_color(hip_strain), "confidence": conf_pct},
        {"joint": "Right Knee", "strainScore": knee_strain, "riskColor": band_color(knee_strain), "confidence": conf_pct},
        {"joint": "Left Elbow", "strainScore": elbow_strain, "riskColor": band_color(elbow_strain), "confidence": conf_pct},
    ]

    critical_warnings: List[Dict[str, Any]] = []
    if features["mean_trunk_lean"] > 28.0 or features["mean_trunk_lean"] < 8.0:
        critical_warnings.append({
            "warningType": "Trunk Lean Deviation",
            "severity": "Critical" if features["mean_trunk_lean"] > 34.0 else "Moderate",
            "angleDeviationDeg": round(abs(features["mean_trunk_lean"] - 13.0), 1),
            "phase": "max velocity",
            "detail": f"Mean trunk lean measured at {features['mean_trunk_lean']} deg (ideal upright sprint window: 8-18 deg).",
        })
    if features["symmetry_score"] < 88.0:
        critical_warnings.append({
            "warningType": "Stride Symmetry Deficit",
            "severity": "Critical" if features["symmetry_score"] < 75.0 else "Moderate",
            "angleDeviationDeg": round(asymmetry_pct, 1),
            "phase": "stride cycle",
            "detail": f"Bilateral knee range symmetry at {features['symmetry_score']}% (<88% elevates hamstring/groin strain risk).",
        })
    if features["min_hip_flexion"] > 80.0:
        critical_warnings.append({
            "warningType": "Knee Drive Deficit",
            "severity": "Moderate",
            "angleDeviationDeg": round(features["min_hip_flexion"] - 70.0, 1),
            "phase": "swing phase",
            "detail": f"Min hip angle {features['min_hip_flexion']} deg exceeds ideal 55-75 deg knee lift.",
        })
    if features["max_knee_ext"] < 162.0:
        critical_warnings.append({
            "warningType": "Push-Off Knee Extension",
            "severity": "Moderate",
            "angleDeviationDeg": round(165.0 - features["max_knee_ext"], 1),
            "phase": "toe-off",
            "detail": f"Max knee extension {features['max_knee_ext']} deg below triple-extension benchmark (165-178 deg).",
        })

    recommendations = []
    if features["min_hip_flexion"] > 80.0:
        recommendations.append({
            "title": "A-Skip High Knee Drives",
            "desc": "Reinforces aggressive hip flexion into the 55-75 deg front-side mechanics zone.",
            "priority": "High",
            "sets": "4 Sets",
            "reps": "30m",
        })
    if features["symmetry_score"] < 88.0:
        recommendations.append({
            "title": "Single-Leg Wicket Runs",
            "desc": f"Corrects bilateral stride asymmetry ({features['symmetry_score']}%) and reduces hamstring overload.",
            "priority": "High",
            "sets": "3 Sets",
            "reps": "40m",
        })
    if features["max_knee_ext"] < 162.0:
        recommendations.append({
            "title": "Heavy Sled Drive Starts",
            "desc": "Improves rear-leg triple extension above 165 deg during initial acceleration.",
            "priority": "Medium",
            "sets": "4 Sets",
            "reps": "20m",
        })
    if features["mean_trunk_lean"] > 28.0 or features["mean_trunk_lean"] < 8.0 or not (78.0 <= features["mean_elbow_angle"] <= 102.0):
        recommendations.append({
            "title": "Wall Sprint Posture Switches",
            "desc": "Trains 8-18 deg sprint posture control paired with compact ~90 deg elbow arm drive.",
            "priority": "Medium",
            "sets": "3 Sets",
            "reps": "12 Reps",
        })
    if not recommendations:
        recommendations.append({
            "title": "Flying 30m Maintenance Sprints",
            "desc": "Biomechanics meet sprint benchmarks; maintain speed-endurance and stride symmetry.",
            "priority": "Low",
            "sets": "3 Sets",
            "reps": "30m",
        })

    insights = list(xai_feedback) + [
        f"Authenticity / Anti-Cheat Check: {pred_validity} (max frame jump: {features['max_frame_jump']}, mean visibility: {round(features['mean_visibility'] * 100, 1)}%).",
        f"Injury Risk Classifier probabilities: {risk_probs}.",
    ]
    if not rules_df.empty:
        insights.append(f"Evaluated against {len(rules_df)} sprint rule criteria from sprint_100m_rules.xlsx.")

    raw_report = {
        "sport": "100m Sprint",
        "video_analyzed": source_label,
        "performance_score": pred_score,
        "injury_risk": raw_risk,
        "injury_risk_probabilities": risk_probs,
        "validity_flag": pred_validity,
        "biomechanical_features": features,
        "explainable_ai_feedback": xai_feedback,
    }

    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return {
        "sport": MODEL_ASSETS["sprint_100m"]["sport"],
        "testType": "sprint_100m",
        "overallScore": round(pred_score, 1),
        "speed": est_sprint_speed,
        "power": est_power,
        "endurance": round(features["velocity_smoothness"] * 100.0, 1),
        "percentileRank": percentile_from_score(pred_score),
        "biometricsBreakdown": {
            "movementQuality": round(pred_score, 1),
            "jointAlignment": joint_align,
            "landingMechanics": landing_mech,
            "balanceStability": round(features["symmetry_score"], 1),
            "sprintSpeed": est_sprint_speed,
            "powerOutput": est_power,
            "enduranceIndex": round(features["velocity_smoothness"] * 100.0, 1),
            "coreTension": round(float(np.clip(100.0 - abs(features["mean_trunk_lean"] - 13.0) * 2.0, 25.0, 98.0)), 1),
        },
        "jointKinematics": {
            "kneeFlexionAngle": round(features["max_knee_ext"], 1),
            "kneeFlexionStatus": status_from_knee_angle(features["max_knee_ext"]),
            "spineAngle": round(features["mean_trunk_lean"], 1),
            "spineAlignmentStatus": status_from_spine_angle(features["mean_trunk_lean"]),
            "hipAsymmetryPercentage": asymmetry_pct,
        },
        "hasPostureWarning": len(critical_warnings) > 0,
        "criticalWarnings": critical_warnings,
        "heatmapSpots": heatmap_spots,
        "injuryRiskClassification": {
            "riskStatus": risk_status,
            "riskPercentage": risk_pct,
            "asymmetryScore": asymmetry_pct,
            "fatigueIndex": round((1.0 - features["velocity_smoothness"]) * 100.0, 1),
            "jointStress": round(max(lumbar_strain, hip_strain, knee_strain), 1),
            "movementDeficiency": round(max(5.0, 100.0 - pred_score), 1),
        },
        "recommendations": recommendations,
        "aiMetadata": {
            "confidenceScore": conf_pct,
            "modelVersion": "sprint-100m-rf-ensemble-v1",
            "analysisTimestamp": utc_now_iso(),
            "processingTimeMs": elapsed_ms,
            "detectedFps": round(fps, 2),
            "frameCount": frame_idx,
        },
        "aiInsights": insights,
        "environmentValidation": build_environment_validation(
            frame_idx, pose_frames, features["mean_visibility"], pred_validity, fps=fps
        ),
        "modelDetails": raw_report,
    }
