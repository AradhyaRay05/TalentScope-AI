"""Headless adapter for Pushup Track AI (Pushup Track/TalentScope-AI-pushup_track)."""

from __future__ import annotations

import sys
import time
from typing import Any, Dict, List

import cv2
import numpy as np

from config import MODEL_ASSETS, PUSHUP_DIR
from analyzers.common import (
    band_color,
    build_environment_validation,
    percentile_from_score,
    prepare_frame_for_pose,
    status_from_knee_angle,
    status_from_spine_angle,
    utc_now_iso,
)


def _import_pushup_components():
    pushup_str = str(PUSHUP_DIR)
    if pushup_str not in sys.path:
        sys.path.insert(0, pushup_str)
    from src.pose.detector import PoseDetector
    from src.analysis.posture import analyze_pose
    from src.tracking.counter import PushUpCounter
    from src.analysis.report import build_assessment_report

    return PoseDetector, analyze_pose, PushUpCounter, build_assessment_report


def analyze_pushup_video(video_path: str, source_label: str = "uploaded_video.mp4") -> Dict[str, Any]:
    """Run headless Pushup Track biomechanics analysis and map to TalentScope schema."""
    started = time.perf_counter()
    PoseDetector, analyze_pose, PushUpCounter, build_assessment_report = _import_pushup_components()
    task_path = MODEL_ASSETS["pushup_track"]["pose_task"]
    if not task_path.exists():
        raise FileNotFoundError(f"Pushup MediaPipe task model not found: {task_path}")

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise ValueError(f"UNREADABLE_VIDEO: Could not open video file '{source_label}'.")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 0.0 or fps > 120.0 or not np.isfinite(fps):
        fps = 30.0

    detector = PoseDetector(model_path=str(task_path))
    counter = PushUpCounter()

    frame_count = 0
    visibilities: List[float] = []
    elbow_angles: List[float] = []
    body_line_angles: List[float] = []
    shoulder_angles: List[float] = []
    hip_angles: List[float] = []

    try:
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            timestamp = frame_count / fps
            frame_count += 1

            landmarks = detector.process(prepare_frame_for_pose(frame, as_rgb=False))
            if not landmarks:
                continue

            # Mean visibility across detected upper/lower landmarks
            vis = [float(getattr(lm, "visibility", 1.0)) for lm in landmarks.values()]
            if vis:
                visibilities.append(float(np.mean(vis)))

            analysis = analyze_pose(landmarks)
            if analysis.elbow_angle is not None:
                elbow_angles.append(float(analysis.elbow_angle))
            if analysis.body_line_angle is not None:
                body_line_angles.append(float(analysis.body_line_angle))
            if analysis.shoulder_angle is not None:
                shoulder_angles.append(float(analysis.shoulder_angle))
            if analysis.hip_angle is not None:
                hip_angles.append(float(analysis.hip_angle))

            counter.update(
                analysis.elbow_angle,
                analysis.body_line_angle,
                timestamp=timestamp,
                neck_angle=analysis.neck_angle,
            )
    finally:
        cap.release()
        detector.close()

    if counter.pose_frames == 0:
        raise ValueError(
            "NO_POSE_DETECTED: No human pose detected in the video. Record from a clear side view showing shoulders, elbows, wrists, hips, and ankles."
        )

    counter.finalize(frame_count / fps if frame_count > 0 else 0.0)
    raw_report = build_assessment_report(counter, source_label, frame_count, fps)
    summary = raw_report["summary"]
    attempts = raw_report["attempts"]

    avg_form_score = summary.get("average_form_score")
    overall_score = round(float(avg_form_score), 1) if avg_form_score is not None else 45.0
    valid_rate = float(summary.get("valid_rep_rate_percent") or 0.0)
    mean_body_line = float(np.mean(body_line_angles)) if body_line_angles else 165.0
    min_elbow = float(np.min(elbow_angles)) if elbow_angles else 120.0
    mean_hip = float(np.mean(hip_angles)) if hip_angles else 170.0
    mean_visibility = float(np.mean(visibilities)) if visibilities else 0.75

    spine_deviation = round(max(0.0, abs(180.0 - mean_body_line)), 1)
    alignment_score = round(float(np.clip(100.0 - spine_deviation * 3.5, 10.0, 100.0)), 1)
    depth_pass_count = sum(1 for a in attempts if not any(r.startswith("Depth") for r in a["failed_rules"]))
    depth_quality = round((depth_pass_count / len(attempts) * 100.0) if attempts else 40.0, 1)

    # Count per-rule issues for heatmap strain & injury risk estimation
    depth_fails = sum(1 for a in attempts if any(r.startswith("Depth") for r in a["failed_rules"]))
    align_fails = sum(1 for a in attempts if any("aligned" in r or "alignment" in r for r in a["failed_rules"]))
    lockout_fails = sum(1 for a in attempts if any("lockout" in r for r in a["failed_rules"]))
    neck_fails = sum(1 for a in attempts if a.get("neck_issue_observed"))
    total_att = max(len(attempts), 1)

    elbow_strain = round(float(np.clip(20.0 + ((depth_fails + lockout_fails) / total_att) * 60.0, 12.0, 92.0)), 1)
    lumbar_strain = round(float(np.clip(18.0 + (align_fails / total_att) * 68.0 + spine_deviation * 1.5, 12.0, 94.0)), 1)
    shoulder_strain = round(float(np.clip(22.0 + (depth_fails / total_att) * 45.0 + (neck_fails / total_att) * 20.0, 15.0, 88.0)), 1)
    neck_strain = round(float(np.clip(15.0 + (neck_fails / total_att) * 65.0, 10.0, 88.0)), 1)

    heatmap_spots = [
        {"joint": "Right Elbow", "strainScore": elbow_strain, "riskColor": band_color(elbow_strain), "confidence": round(mean_visibility * 100, 1)},
        {"joint": "Left Elbow", "strainScore": elbow_strain, "riskColor": band_color(elbow_strain), "confidence": round(mean_visibility * 100, 1)},
        {"joint": "Lumbar", "strainScore": lumbar_strain, "riskColor": band_color(lumbar_strain), "confidence": round(mean_visibility * 100, 1)},
        {"joint": "Right Shoulder", "strainScore": shoulder_strain, "riskColor": band_color(shoulder_strain), "confidence": round(mean_visibility * 100, 1)},
        {"joint": "Neck", "strainScore": neck_strain, "riskColor": band_color(neck_strain), "confidence": round(mean_visibility * 100, 1)},
    ]

    critical_warnings: List[Dict[str, Any]] = []
    if len(attempts) == 0:
        critical_warnings.append({
            "warningType": "No Completed Repetition",
            "severity": "Moderate",
            "angleDeviationDeg": round(max(0.0, min_elbow - 90.0), 1),
            "phase": "descent",
            "detail": "Pose was tracked, but elbow angle did not descend below 175 deg to start a push-up attempt.",
        })
    if align_fails > 0:
        critical_warnings.append({
            "warningType": "Lumbar & Body Line Alignment",
            "severity": "Critical" if align_fails >= max(1, total_att // 2) else "Moderate",
            "angleDeviationDeg": spine_deviation,
            "phase": "plank hold",
            "detail": f"Body line deviated from 175-180 deg across {align_fails} of {len(attempts)} attempt(s).",
        })
    if depth_fails > 0:
        critical_warnings.append({
            "warningType": "Insufficient Push-Up Depth",
            "severity": "Moderate",
            "angleDeviationDeg": round(max(0.0, min_elbow - 90.0), 1),
            "phase": "bottom position",
            "detail": f"Elbow flexion did not reach <= 90 deg in {depth_fails} attempt(s) (min observed {round(min_elbow, 1)} deg).",
        })
    if lockout_fails > 0:
        critical_warnings.append({
            "warningType": "Incomplete Top Lockout",
            "severity": "Moderate",
            "angleDeviationDeg": 5.0,
            "phase": "lockout",
            "detail": f"Arms did not fully lock out >= 175 deg in {lockout_fails} attempt(s).",
        })
    if neck_fails > 0:
        critical_warnings.append({
            "warningType": "Neck Forward Reach",
            "severity": "Low",
            "angleDeviationDeg": 15.0,
            "phase": "descent",
            "detail": f"Cervical alignment dropped below 160 deg in {neck_fails} attempt(s).",
        })

    priority_map = {"high": "High", "medium": "Medium", "info": "Low"}
    recommendations = []
    for item in raw_report["improvement_advice"]:
        issue = str(item.get("issue", "Form Focus"))
        recommendations.append({
            "title": issue,
            "desc": str(item.get("advice", "")),
            "priority": priority_map.get(str(item.get("priority", "info")).lower(), "Low"),
            "sets": "3 Sets" if issue != "No scored-rule failures detected" else None,
            "reps": "10-15 Reps" if issue != "No scored-rule failures detected" else None,
        })

    risk_pct = round(float(np.clip(100.0 - overall_score * 0.72 + (align_fails / total_att) * 20.0, 10.0, 92.0)), 1)
    if risk_pct >= 65.0 or (len(attempts) > 0 and overall_score < 45.0):
        risk_status = "High"
    elif risk_pct >= 38.0 or overall_score < 75.0:
        risk_status = "Moderate"
    else:
        risk_status = "Low"

    duration_s = frame_count / fps if fps > 0 else 0.0
    rep_cadences = [a["duration_seconds"] for a in attempts if a.get("duration_seconds") is not None]
    avg_cadence = round(float(np.mean(rep_cadences)), 2) if rep_cadences else None

    insights = [
        f"Completed {summary['valid_repetitions']} valid push-up rep(s) out of {summary['attempts']} attempt(s) ({summary['no_reps']} no-rep).",
        f"Mean body-line alignment: {round(mean_body_line, 1)} deg (target 175-180 deg); deepest elbow angle: {round(min_elbow, 1)} deg (target <= 90 deg).",
        f"Pose detection covered {raw_report['video']['pose_detection_rate_percent']}% of {frame_count} frames at {round(fps, 1)} fps ({round(duration_s, 1)}s).",
    ]
    if avg_cadence is not None:
        insights.append(f"Average repetition duration: {avg_cadence}s (target 2.0-3.0s).")
    insights.append(f"2D limits: Front/45-deg elbow flare, floor clearance (5 cm), and heart rate cannot be measured from side view.")

    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return {
        "sport": MODEL_ASSETS["pushup_track"]["sport"],
        "testType": "pushup_track",
        "overallScore": overall_score,
        "endurance": round(valid_rate if len(attempts) > 0 else overall_score, 1),
        "percentileRank": percentile_from_score(overall_score),
        "biometricsBreakdown": {
            "movementQuality": overall_score,
            "jointAlignment": alignment_score,
            "landingMechanics": depth_quality,
            "balanceStability": round(float(np.clip(100.0 - (neck_fails / total_att) * 25.0 - spine_deviation * 1.5, 25.0, 99.0)), 1),
            "enduranceIndex": round(valid_rate if len(attempts) > 0 else 40.0, 1),
            "coreTension": alignment_score,
        },
        "jointKinematics": {
            "kneeFlexionAngle": round(mean_hip, 1),
            "kneeFlexionStatus": status_from_knee_angle(mean_hip),
            "spineAngle": spine_deviation,
            "spineAlignmentStatus": status_from_spine_angle(spine_deviation),
            "hipAsymmetryPercentage": round(spine_deviation * 0.5, 1),
        },
        "hasPostureWarning": len(critical_warnings) > 0,
        "criticalWarnings": critical_warnings,
        "heatmapSpots": heatmap_spots,
        "injuryRiskClassification": {
            "riskStatus": risk_status,
            "riskPercentage": risk_pct,
            "asymmetryScore": round(spine_deviation * 2.5, 1),
            "fatigueIndex": round(max(10.0, (summary["no_reps"] / total_att) * 70.0), 1),
            "jointStress": round(max(elbow_strain, lumbar_strain), 1),
            "movementDeficiency": round(max(5.0, 100.0 - overall_score), 1),
        },
        "recommendations": recommendations,
        "aiMetadata": {
            "confidenceScore": round(mean_visibility * 100.0, 1),
            "modelVersion": "pushup-track-mediapipe-v1",
            "analysisTimestamp": utc_now_iso(),
            "processingTimeMs": elapsed_ms,
            "detectedFps": round(fps, 2),
            "frameCount": frame_count,
        },
        "aiInsights": insights,
        "environmentValidation": build_environment_validation(
            frame_count, counter.pose_frames, mean_visibility, fps=fps
        ),
        "modelDetails": raw_report,
    }
