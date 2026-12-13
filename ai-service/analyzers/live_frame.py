"""Single-frame live camera/video telemetry using MediaPipe PoseLandmarker (IMAGE mode)."""

from __future__ import annotations

import math
import threading
from pathlib import Path
from typing import Any, Dict, Optional

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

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
    calculate_angle,
    calculate_vertical_lean,
)

L_EYE = 2
R_EYE = 5

_LANDMARKER_LOCK = threading.Lock()
_IMAGE_LANDMARKER: Optional[vision.PoseLandmarker] = None


def _get_image_landmarker() -> vision.PoseLandmarker:
    global _IMAGE_LANDMARKER
    if _IMAGE_LANDMARKER is None:
        task_path: Path = MODEL_ASSETS["pushup_track"]["pose_task"]
        if not task_path.exists():
            task_path = MODEL_ASSETS["sprint_100m"]["pose_task"]
        options = vision.PoseLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(task_path)),
            running_mode=vision.RunningMode.IMAGE,
        )
        _IMAGE_LANDMARKER = vision.PoseLandmarker.create_from_options(options)
    return _IMAGE_LANDMARKER


def _px_dist(lm1, lm2, w: int, h: int) -> float:
    return math.hypot((lm1.x - lm2.x) * w, (lm1.y - lm2.y) * h)


def analyze_live_frame_bytes(
    image_bytes: bytes, test_type: str = "pushup_track"
) -> Dict[str, Any]:
    """Extract real brightness, monocular distance (m), visibility, and live joint angles."""
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None or bgr.size == 0:
        raise ValueError("UNREADABLE_FRAME: Could not decode JPEG/PNG frame bytes.")

    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    mean_luma = float(np.mean(gray))
    lighting_lux = round(mean_luma * 3.8)
    if lighting_lux < 140:
        lighting_status = "Low Light"
    elif lighting_lux < 320:
        lighting_status = "Dim"
    else:
        lighting_status = "Optimal"

    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

    with _LANDMARKER_LOCK:
        detector = _get_image_landmarker()
        result = detector.detect(mp_image)

    if not result.pose_landmarks:
        return {
            "poseDetected": False,
            "fullBodyVisible": False,
            "anklesVisible": False,
            "distanceMeters": None,
            "distanceStatus": "Searching",
            "distanceBasis": None,
            "lightingLux": lighting_lux,
            "lightingStatus": lighting_status,
            "poseConfidencePct": 0.0,
            "elbowAngle": None,
            "kneeAngle": None,
            "spineAngle": None,
            "width": w,
            "height": h,
        }

    lm = result.pose_landmarks[0]

    # Pick more visible side for joint angles
    l_side_vis = float(np.mean([lm[i].visibility for i in (L_SHOULDER, L_ELBOW, L_HIP, L_KNEE)]))
    r_side_vis = float(np.mean([lm[i].visibility for i in (R_SHOULDER, R_ELBOW, R_HIP, R_KNEE)]))
    if r_side_vis >= l_side_vis:
        sh, el, wr, hp, kn, ak = lm[R_SHOULDER], lm[R_ELBOW], lm[R_WRIST], lm[R_HIP], lm[R_KNEE], lm[R_ANKLE]
    else:
        sh, el, wr, hp, kn, ak = lm[L_SHOULDER], lm[L_ELBOW], lm[L_WRIST], lm[L_HIP], lm[L_KNEE], lm[L_ANKLE]

    core_vis = [lm[i].visibility for i in (0, L_SHOULDER, R_SHOULDER, L_HIP, R_HIP, L_KNEE, R_KNEE, L_ANKLE, R_ANKLE)]
    pose_conf = round(float(np.mean([v for v in core_vis if v is not None])) * 100.0, 1)

    sh_vis = min(sh.visibility, 1.0) >= 0.45
    hp_vis = min(hp.visibility, 1.0) >= 0.45
    kn_vis = min(kn.visibility, 1.0) >= 0.45
    ak_vis = max(lm[L_ANKLE].visibility, lm[R_ANKLE].visibility) >= 0.45
    el_vis = min(sh.visibility, el.visibility, wr.visibility) >= 0.45

    # Pinhole monocular camera distance estimate from anatomical spans (~65 deg FOV)
    focal_px = 0.82 * max(w, h)
    distance_m: Optional[float] = None
    distance_basis: Optional[str] = None

    # Only trust landmark pairs inside visible frame [0..1] (avoid off-frame inferred hallucinations)
    def _in_frame(p, thresh=0.55):
        return p.visibility >= thresh and -0.05 <= p.x <= 1.05 and -0.05 <= p.y <= 1.05

    l_sh, r_sh = lm[L_SHOULDER], lm[R_SHOULDER]
    l_hp, r_hp = lm[L_HIP], lm[R_HIP]
    l_ak, r_ak = lm[L_ANKLE], lm[R_ANKLE]
    l_eye, r_eye = lm[L_EYE], lm[R_EYE]

    if _in_frame(sh, 0.55) and _in_frame(ak, 0.55):
        px = _px_dist(sh, ak, w, h)
        if px >= 12:
            distance_m = (1.38 * focal_px) / px
            distance_basis = "full_body"
    elif _in_frame(sh, 0.55) and _in_frame(hp, 0.55):
        px = _px_dist(sh, hp, w, h)
        if px >= 12:
            distance_m = (0.52 * focal_px) / px
            distance_basis = "torso"
    elif _in_frame(l_sh, 0.5) and _in_frame(r_sh, 0.5):
        px = _px_dist(l_sh, r_sh, w, h)
        if px >= 12:
            distance_m = (0.41 * focal_px) / px
            distance_basis = "shoulders"
    elif _in_frame(l_eye, 0.5) and _in_frame(r_eye, 0.5):
        px = _px_dist(l_eye, r_eye, w, h)
        if px >= 6:
            distance_m = (0.064 * focal_px) / px
            distance_basis = "face"

    if distance_m is not None:
        distance_m = round(float(np.clip(distance_m, 0.25, 12.0)), 2)
        if distance_m < 1.3:
            distance_status = "Too Close"
        elif distance_m <= 5.5:
            distance_status = "Good"
        else:
            distance_status = "Too Far"
    else:
        distance_status = "Searching"

    elbow_angle: Optional[float] = (
        round(calculate_angle([sh.x, sh.y], [el.x, el.y], [wr.x, wr.y]), 1)
        if el_vis
        else None
    )
    knee_angle: Optional[float] = (
        round(calculate_angle([hp.x, hp.y], [kn.x, kn.y], [ak.x, ak.y]), 1)
        if (hp_vis and kn_vis and ak_vis)
        else None
    )
    spine_angle: Optional[float] = None
    if sh_vis and hp_vis:
        if "pushup" in str(test_type).lower() and ak_vis:
            spine_angle = round(abs(180.0 - calculate_angle([sh.x, sh.y], [hp.x, hp.y], [ak.x, ak.y])), 1)
        else:
            spine_angle = round(calculate_vertical_lean([sh.x, sh.y], [hp.x, hp.y]), 1)

    return {
        "poseDetected": True,
        "fullBodyVisible": bool(sh_vis and hp_vis and kn_vis and ak_vis),
        "anklesVisible": bool(ak_vis),
        "distanceMeters": distance_m,
        "distanceStatus": distance_status,
        "distanceBasis": distance_basis,
        "lightingLux": lighting_lux,
        "lightingStatus": lighting_status,
        "poseConfidencePct": pose_conf,
        "elbowAngle": elbow_angle,
        "kneeAngle": knee_angle,
        "spineAngle": spine_angle,
        "width": w,
        "height": h,
    }
