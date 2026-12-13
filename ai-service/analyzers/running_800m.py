"""Headless adapter for 800m Running AI (Running-800m/TalentScope-AI-running-800m)."""

from __future__ import annotations

import importlib.util
import time
from functools import lru_cache
from typing import Any, Dict, List

import cv2
import joblib
import mediapipe as mp
import numpy as np
import pandas as pd

from config import MODEL_ASSETS, RUNNING_800_DIR
from analyzers.common import (
    R_ANKLE,
    R_HIP,
    R_KNEE,
    R_SHOULDER,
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


@lru_cache(maxsize=1)
def _load_running800_assets():
    assets = MODEL_ASSETS["running_800m"]
    risk_model = joblib.load(assets["risk_model"])
    rules_path = RUNNING_800_DIR / "src" / "running800_rules.py"
    spec = importlib.util.spec_from_file_location("running800_rules_mod", str(rules_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Could not load running800 rules from {rules_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return risk_model, mod.evaluate_running800_rules


def analyze_running_800m_video(video_path: str, source_label: str = "running800.mp4") -> Dict[str, Any]:
    """Run headless 800m Running ML + Olympic rules analysis and map to TalentScope schema."""
    started = time.perf_counter()
    risk_model, evaluate_running800_rules = _load_running800_assets()
    task_path = MODEL_ASSETS["running_800m"]["pose_task"]

    cap, fps, _ = open_video_capture(video_path)
    max_frames = max(int(fps * 10), 150)

    lean_angles: List[float] = []
    knee_angles: List[float] = []
    visibilities: List[float] = []
    hip_x_positions: List[float] = []
    overstriding_frames = 0
    total_pose_frames = 0
    frame_idx = 0
    last_ts_ms = -1

    detector = create_video_pose_landmarker(task_path)
    try:
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret or frame_idx >= max_frames:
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
            visibilities.append(float(np.mean([lm[i].visibility for i in (R_SHOULDER, R_HIP, R_KNEE, R_ANKLE)])))

            shoulder = [lm[R_SHOULDER].x, lm[R_SHOULDER].y]
            hip = [lm[R_HIP].x, lm[R_HIP].y]
            knee = [lm[R_KNEE].x, lm[R_KNEE].y]
            ankle = [lm[R_ANKLE].x, lm[R_ANKLE].y]

            dy_torso = abs(hip[1] - shoulder[1]) + 1e-6
            torso_lean = calculate_vertical_lean(shoulder, hip)
            knee_angle = calculate_angle(hip, knee, ankle)

            lean_angles.append(torso_lean)
            knee_angles.append(knee_angle)
            hip_x_positions.append(hip[0])

            if (abs(ankle[0] - hip[0]) / dy_torso) > 1.05:
                overstriding_frames += 1
    finally:
        cap.release()
        detector.close()

    if total_pose_frames == 0:
        raise ValueError(
            "NO_POSE_DETECTED: No runner pose detected in the video. Capture from side profile with shoulder, hip, knee, and ankle clearly visible."
        )

    avg_torso_lean = round(float(sum(lean_angles) / len(lean_angles)), 2)
    sorted_knees = sorted(knee_angles)
    rep_knee_angle = round(float(sorted_knees[int(len(sorted_knees) * 0.20)]), 2)
    overstriding = 1 if (overstriding_frames / total_pose_frames) > 0.25 else 0

    features_df = pd.DataFrame(
        [[avg_torso_lean, rep_knee_angle, overstriding]],
        columns=["torso_lean", "knee_angle", "overstriding"],
    )
    raw_risk = str(risk_model.predict(features_df)[0])
    risk_probs = (
        {str(k): round(float(v), 3) for k, v in zip(risk_model.classes_, risk_model.predict_proba(features_df)[0])}
        if hasattr(risk_model, "predict_proba")
        else None
    )

    rules_result = evaluate_running800_rules(avg_torso_lean, rep_knee_angle, overstriding)

    lean_error = abs(avg_torso_lean - 8.5)
    knee_error = abs(rep_knee_angle - 108.0)
    score = 100.0 - (lean_error * 2.0) - (knee_error * 0.5) - (15.0 if overstriding else 0.0)
    score = round(max(0.0, min(100.0, score)), 2)

    risk_status = normalize_risk_status(raw_risk)
    risk_pct = risk_percentage_from_label(risk_status, risk_probs)
    mean_visibility = float(np.mean(visibilities)) if visibilities else 0.75
    overstride_ratio = round((overstriding_frames / total_pose_frames) * 100.0, 1)

    norm_vel = float(np.mean(np.abs(np.diff(hip_x_positions)) * fps)) if len(hip_x_positions) > 1 else 0.25
    est_pace_mps = round(float(np.clip(4.2 + norm_vel * 2.2 + score * 0.02, 3.8, 8.2)), 2)
    endurance_idx = round(float(np.clip(score * 0.85 + (0.0 if overstriding else 12.0), 20.0, 99.0)), 1)

    knee_strain = round(float(np.clip(22.0 + knee_error * 1.1 + (28.0 if overstriding else 0.0), 15.0, 94.0)), 1)
    ankle_strain = round(float(np.clip(20.0 + (32.0 if overstriding else 0.0) + knee_error * 0.5, 14.0, 90.0)), 1)
    lumbar_strain = round(float(np.clip(18.0 + lean_error * 3.0, 14.0, 90.0)), 1)
    hip_strain = round(float(np.clip(18.0 + lean_error * 1.6 + (16.0 if overstriding else 0.0), 14.0, 86.0)), 1)
    conf_pct = round(mean_visibility * 100.0, 1)

    heatmap_spots = [
        {"joint": "Right Knee", "strainScore": knee_strain, "riskColor": band_color(knee_strain), "confidence": conf_pct},
        {"joint": "Right Ankle", "strainScore": ankle_strain, "riskColor": band_color(ankle_strain), "confidence": conf_pct},
        {"joint": "Lumbar", "strainScore": lumbar_strain, "riskColor": band_color(lumbar_strain), "confidence": conf_pct},
        {"joint": "Right Hip", "strainScore": hip_strain, "riskColor": band_color(hip_strain), "confidence": conf_pct},
    ]

    critical_warnings: List[Dict[str, Any]] = []
    if overstriding == 1:
        critical_warnings.append({
            "warningType": "Right Knee Overstriding Load",
            "severity": "Critical",
            "angleDeviationDeg": round(overstride_ratio, 1),
            "phase": "foot strike",
            "detail": f"Overstriding detected in {overstride_ratio}% of tracked frames (braking shear at knee & shin).",
        })
    if avg_torso_lean < 5.0 or avg_torso_lean > 15.0:
        critical_warnings.append({
            "warningType": "Torso Lean Alignment",
            "severity": "Moderate",
            "angleDeviationDeg": round(lean_error, 1),
            "phase": "mid-stride",
            "detail": f"Mean torso lean is {avg_torso_lean} deg (target 5-12 deg forward lean).",
        })
    if rep_knee_angle > 130.0 or rep_knee_angle < 85.0:
        critical_warnings.append({
            "warningType": "Knee Drive Flexion",
            "severity": "Moderate",
            "angleDeviationDeg": round(knee_error, 1),
            "phase": "swing phase",
            "detail": f"20th-percentile knee angle at {rep_knee_angle} deg (target 95-120 deg).",
        })

    recommendations = []
    if overstriding == 1:
        recommendations.append({
            "title": "Cadence Metronome Drills (180+ spm)",
            "desc": "Shortens ground contact ahead of center of mass to eliminate overstriding braking impact.",
            "priority": "High",
            "sets": "4 Sets",
            "reps": "200m",
        })
    if avg_torso_lean < 5.0 or avg_torso_lean > 15.0:
        recommendations.append({
            "title": "Ankle-Lean Falling Starts",
            "desc": f"Dial in 5-12 deg forward posture from ankles rather than waist bending (currently {avg_torso_lean} deg).",
            "priority": "Medium",
            "sets": "3 Sets",
            "reps": "60m",
        })
    if rep_knee_angle > 130.0 or rep_knee_angle < 85.0:
        recommendations.append({
            "title": "B-Skip Stride Cycling",
            "desc": f"Promotes efficient 95-120 deg swing-phase knee recovery (currently {rep_knee_angle} deg).",
            "priority": "Medium",
            "sets": "3 Sets",
            "reps": "40m",
        })
    if not recommendations:
        recommendations.append({
            "title": "800m Race-Pace Intervals",
            "desc": "Mechanics meet middle-distance benchmarks; sustain economy through controlled lap repeats.",
            "priority": "Low",
            "sets": "4 Sets",
            "reps": "400m",
        })

    insights = (
        list(rules_result["rule_violations"])
        + list(rules_result["coaching_notes"])
        + [
            f"Overstriding frames ratio: {overstride_ratio}% ({overstriding_frames}/{total_pose_frames} pose frames).",
            f"Risk probabilities: {risk_probs}. 2D limits: track lane infringement, obstruction, and official timing require full-track timing.",
        ]
    )

    raw_report = {
        "sport": "800m Run (Middle Distance)",
        "performance_score": score,
        "injury_risk": raw_risk,
        "injury_risk_probabilities": risk_probs,
        "rules_result": rules_result,
        "metrics": {
            "avg_torso_lean_deg": avg_torso_lean,
            "rep_knee_angle_deg": rep_knee_angle,
            "overstriding": overstriding,
            "overstriding_frame_percent": overstride_ratio,
        },
    }

    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return {
        "sport": MODEL_ASSETS["running_800m"]["sport"],
        "testType": "running_800m",
        "overallScore": round(score, 1),
        "speed": est_pace_mps,
        "endurance": endurance_idx,
        "percentileRank": percentile_from_score(score),
        "biometricsBreakdown": {
            "movementQuality": round(score, 1),
            "jointAlignment": round(float(np.clip(100.0 - lean_error * 3.0, 20.0, 100.0)), 1),
            "landingMechanics": round(float(np.clip(100.0 - overstride_ratio * 0.9, 15.0, 100.0)), 1),
            "balanceStability": round(float(np.clip(100.0 - knee_error * 1.1, 20.0, 100.0)), 1),
            "sprintSpeed": est_pace_mps,
            "enduranceIndex": endurance_idx,
            "coreTension": round(float(np.clip(100.0 - lean_error * 2.5, 25.0, 99.0)), 1),
        },
        "jointKinematics": {
            "kneeFlexionAngle": round(rep_knee_angle, 1),
            "kneeFlexionStatus": status_from_knee_angle(rep_knee_angle),
            "spineAngle": round(avg_torso_lean, 1),
            "spineAlignmentStatus": status_from_spine_angle(avg_torso_lean),
            "hipAsymmetryPercentage": round(overstride_ratio * 0.25, 1),
        },
        "hasPostureWarning": len(critical_warnings) > 0,
        "criticalWarnings": critical_warnings,
        "heatmapSpots": heatmap_spots,
        "injuryRiskClassification": {
            "riskStatus": risk_status,
            "riskPercentage": risk_pct,
            "asymmetryScore": round(overstride_ratio * 0.5, 1),
            "fatigueIndex": round(max(10.0, 100.0 - endurance_idx), 1),
            "jointStress": round(max(knee_strain, ankle_strain, lumbar_strain), 1),
            "movementDeficiency": round(max(5.0, 100.0 - score), 1),
        },
        "recommendations": recommendations,
        "aiMetadata": {
            "confidenceScore": conf_pct,
            "modelVersion": "running-800m-rf-rules-v1",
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
