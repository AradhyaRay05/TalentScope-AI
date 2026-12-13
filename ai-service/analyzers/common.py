"""Shared biomechanics geometry, MediaPipe setup, and schema mapping helpers."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "threads;1")

import cv2
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision


# MediaPipe Pose 33-landmark indices used across running, sprint, and shotput models
NOSE = 0
L_EAR = 7
R_EAR = 8
L_SHOULDER = 11
R_SHOULDER = 12
L_ELBOW = 13
R_ELBOW = 14
L_WRIST = 15
R_WRIST = 16
L_HIP = 23
R_HIP = 24
L_KNEE = 25
R_KNEE = 26
L_ANKLE = 27
R_ANKLE = 28


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def calculate_angle(a: Iterable[float], b: Iterable[float], c: Iterable[float]) -> float:
    """Interior angle in degrees [0, 180] at vertex b formed by points a-b-c."""
    a_arr = np.asarray(a, dtype=float)[:2]
    b_arr = np.asarray(b, dtype=float)[:2]
    c_arr = np.asarray(c, dtype=float)[:2]
    ba = a_arr - b_arr
    bc = c_arr - b_arr
    denom = float(np.linalg.norm(ba) * np.linalg.norm(bc))
    if denom < 1e-12:
        return 0.0
    cosine = float(np.clip(np.dot(ba, bc) / denom, -1.0, 1.0))
    return float(np.degrees(np.arccos(cosine)))


def calculate_vertical_lean(shoulder: Iterable[float], hip: Iterable[float]) -> float:
    """Angle of the torso segment from vertical in degrees."""
    s = np.asarray(shoulder, dtype=float)[:2]
    h = np.asarray(hip, dtype=float)[:2]
    dx = abs(float(s[0]) - float(h[0]))
    dy = abs(float(h[1]) - float(s[1])) + 1e-8
    return float(np.degrees(np.arctan2(dx, dy)))


def normalize_risk_status(raw_risk: object) -> str:
    """Map model class labels ('Low'|'Medium'|'Moderate'|'High') to Assessment enum."""
    text = str(raw_risk or "Low").strip().lower()
    if text == "high":
        return "High"
    if text in ("medium", "moderate"):
        return "Moderate"
    return "Low"


def risk_percentage_from_label(
    risk_status: str, probs: Optional[Dict[str, float]] = None, fallback: Optional[float] = None
) -> float:
    """Compute a calibrated 0-100 injury risk percentage from class probabilities or fallback."""
    if probs:
        # Handle either 'Medium' or 'Moderate' keys from sklearn classes_
        low_p = float(probs.get("Low", 0.0))
        med_p = float(probs.get("Medium", probs.get("Moderate", 0.0)))
        high_p = float(probs.get("High", 0.0))
        weighted = low_p * 18.0 + med_p * 55.0 + high_p * 88.0
        return round(float(np.clip(weighted, 5.0, 96.0)), 1)
    if fallback is not None:
        return round(float(np.clip(fallback, 5.0, 96.0)), 1)
    return {"Low": 18.0, "Moderate": 55.0, "High": 85.0}.get(risk_status, 20.0)


def band_color(strain_score: float) -> str:
    if strain_score >= 70.0:
        return "#ff4d4f"
    if strain_score >= 40.0:
        return "#faad14"
    return "#4ade80"


def percentile_from_score(score: float) -> str:
    if score >= 90:
        return "Top 5%"
    if score >= 80:
        return "Top 15%"
    if score >= 70:
        return "Top 30%"
    if score >= 55:
        return "Top 50%"
    return "Needs Conditioning"


def status_from_knee_angle(angle: float) -> str:
    if angle > 175.0:
        return "Hyperextended"
    if angle > 140.0:
        return "Insufficient Depth"
    return "Optimal"


def status_from_spine_angle(angle: float) -> str:
    if angle <= 20.0:
        return "Neutral"
    return "Excessive Forward Lean"


def build_environment_validation(
    frames_processed: int,
    frames_with_pose: int,
    mean_visibility: float,
    validity_flag: str = "Authentic",
    fps: float = 30.0,
) -> Dict[str, object]:
    detection_rate = (frames_with_pose / frames_processed) if frames_processed > 0 else 0.0
    lighting_lx = round(float(np.clip(mean_visibility * 900.0, 120.0, 950.0)), 1)
    conf_pct = round(float(np.clip((detection_rate * 0.4 + mean_visibility * 0.6) * 100.0, 10.0, 99.5)), 1)
    return {
        "lightingLx": lighting_lx,
        "distanceMeters": 3.0,
        "fps": round(float(fps), 2),
        "confidenceScore": conf_pct,
        "isCheatDetected": bool(validity_flag != "Authentic"),
    }


def prepare_frame_for_pose(
    frame: np.ndarray,
    max_dim: int = 960,
    as_rgb: bool = True,
) -> np.ndarray:
    """Downscale 4K/oversized frames before RGB conversion to prevent FFmpeg/TFLite memory spikes."""
    h, w = frame.shape[:2]
    longest = max(h, w)
    if longest > max_dim and longest > 0:
        scale = max_dim / float(longest)
        frame = cv2.resize(
            frame,
            (max(1, int(w * scale)), max(1, int(h * scale))),
            interpolation=cv2.INTER_AREA,
        )
    return cv2.cvtColor(frame, cv2.COLOR_BGR2RGB) if as_rgb else frame


def open_video_capture(video_path: str | Path) -> Tuple[cv2.VideoCapture, float, int]:
    path_str = str(video_path)
    if not os.path.exists(path_str):
        raise FileNotFoundError(f"Video file not found: {path_str}")
    cap = cv2.VideoCapture(path_str)
    if not cap.isOpened():
        raise ValueError(f"UNREADABLE_VIDEO: OpenCV could not decode video file '{os.path.basename(path_str)}'.")
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 0.0 or fps > 120.0 or not np.isfinite(fps):
        fps = 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    if width <= 0 or height <= 0:
        cap.release()
        raise ValueError("UNREADABLE_VIDEO: Video stream has empty frame dimensions.")
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    return cap, fps, frame_count


def create_video_pose_landmarker(task_path: Path) -> vision.PoseLandmarker:
    if not task_path.exists():
        raise FileNotFoundError(f"MediaPipe task model not found: {task_path}")
    base_options = mp_python.BaseOptions(model_asset_path=str(task_path))
    options = vision.PoseLandmarkerOptions(
        base_options=base_options,
        running_mode=vision.RunningMode.VIDEO,
    )
    return vision.PoseLandmarker.create_from_options(options)
