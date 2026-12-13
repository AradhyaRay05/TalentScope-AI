"""Integration tests for TalentScope FastAPI AI Microservice across all 4 models."""

import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np
from fastapi.testclient import TestClient

SERVICE_DIR = Path(__file__).resolve().parent.parent
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))

from app import app
from config import MODEL_ASSETS


client = TestClient(app)


def test_health_and_models():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    for key in ("pushup_track", "sprint_100m", "running_800m", "shotput"):
        assert body["models"][key]["ready"] is True, f"{key} assets not ready: {body['models'][key]}"

    res_models = client.get("/models")
    assert res_models.status_code == 200
    assert res_models.json()["models"]["pushup_track"]["hasSampleVideo"] is True
    assert res_models.json()["models"]["sprint_100m"]["hasSampleVideo"] is True
    assert res_models.json()["models"]["running_800m"]["hasSampleVideo"] is False
    assert res_models.json()["models"]["shotput"]["hasSampleVideo"] is False


def test_pushup_track_sample_video():
    res = client.post(
        "/analyze",
        data={"test_type": "pushup_track", "use_sample": "true"},
    )
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert data["testType"] == "pushup_track"
    assert 0.0 <= data["overallScore"] <= 100.0
    assert data["injuryRiskClassification"]["riskStatus"] in {"Low", "Moderate", "High"}
    assert len(data["heatmapSpots"]) >= 4
    assert len(data["recommendations"]) >= 1
    assert data["modelDetails"]["summary"]["attempts"] >= 1
    assert data["aiMetadata"]["frameCount"] > 0


def test_sprint_100m_elite_and_amateur_samples():
    res_elite = client.post(
        "/analyze",
        data={"test_type": "sprint_100m", "use_sample": "true", "sample_variant": "elite"},
    )
    assert res_elite.status_code == 200, res_elite.text
    elite = res_elite.json()["data"]
    assert elite["testType"] == "sprint_100m"
    assert 0.0 <= elite["overallScore"] <= 100.0
    assert elite["injuryRiskClassification"]["riskStatus"] in {"Low", "Moderate", "High"}
    assert elite["modelDetails"]["validity_flag"] in {"Authentic", "Tampered"}

    # Test legacy alias 'sprint_acceleration' with amateur sample video upload
    amateur_video = MODEL_ASSETS["sprint_100m"]["sample_videos"]["amateur"]
    with open(amateur_video, "rb") as f:
        res_amateur = client.post(
            "/analyze",
            data={"test_type": "sprint_acceleration"},
            files={"video": (amateur_video.name, f, "video/mp4")},
        )
    assert res_amateur.status_code == 200, res_amateur.text
    amateur = res_amateur.json()["data"]
    assert amateur["testType"] == "sprint_100m"
    assert 0.0 <= amateur["overallScore"] <= 100.0
    assert amateur["injuryRiskClassification"]["riskStatus"] in {"Low", "Moderate", "High"}


def test_running_800m_and_shotput_video_upload():
    # Use a real video containing a human figure from datasets so MediaPipe + sklearn run end-to-end
    workout_video = MODEL_ASSETS["pushup_track"]["sample_videos"]["default"]

    with open(workout_video, "rb") as f:
        res_run = client.post(
            "/analyze",
            data={"test_type": "running_800m"},
            files={"video": ("runner_clip.mp4", f, "video/mp4")},
        )
    assert res_run.status_code == 200, res_run.text
    run_data = res_run.json()["data"]
    assert run_data["testType"] == "running_800m"
    assert 0.0 <= run_data["overallScore"] <= 100.0
    assert run_data["injuryRiskClassification"]["riskStatus"] in {"Low", "Moderate", "High"}
    assert "metrics" in run_data["modelDetails"]
    assert "rules_result" in run_data["modelDetails"]

    with open(workout_video, "rb") as f:
        res_shot = client.post(
            "/analyze",
            data={"test_type": "shotput"},
            files={"video": ("shotput_clip.mp4", f, "video/mp4")},
        )
    assert res_shot.status_code == 200, res_shot.text
    shot_data = res_shot.json()["data"]
    assert shot_data["testType"] == "shotput"
    assert 0.0 <= shot_data["overallScore"] <= 100.0
    assert shot_data["injuryRiskClassification"]["riskStatus"] in {"Low", "Moderate", "High"}
    assert "release_angle_deg" in shot_data["modelDetails"]["metrics"]
    assert "rules_result" in shot_data["modelDetails"]


def test_blank_video_and_error_guards():
    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp4") as tmp:
        tmp_path = Path(tmp.name)

    try:
        writer = cv2.VideoWriter(str(tmp_path), cv2.VideoWriter_fourcc(*"mp4v"), 15.0, (160, 120))
        blank = np.zeros((120, 160, 3), dtype=np.uint8)
        for _ in range(10):
            writer.write(blank)
        writer.release()

        with open(tmp_path, "rb") as f:
            res = client.post(
                "/analyze",
                data={"test_type": "pushup_track"},
                files={"video": ("blank.mp4", f, "video/mp4")},
            )
        assert res.status_code == 422
        assert res.json()["code"] == "NO_POSE_DETECTED"
    finally:
        tmp_path.unlink(missing_ok=True)

    # Running 800m without upload + use_sample=true returns explicit 400
    res_no_sample = client.post(
        "/analyze",
        data={"test_type": "running_800m", "use_sample": "true"},
    )
    assert res_no_sample.status_code == 400
    assert res_no_sample.json()["detail"]["code"] == "NO_SAMPLE_VIDEO"


def test_live_keypoints_endpoint():
    res = client.post(
        "/analyze-keypoints",
        json={
            "testType": "pushup_track",
            "landmarks": {
                "right_shoulder": {"x": 0.3, "y": 0.4},
                "right_elbow": {"x": 0.3, "y": 0.55},
                "right_wrist": {"x": 0.3, "y": 0.7},
                "right_hip": {"x": 0.55, "y": 0.4},
                "right_ankle": {"x": 0.85, "y": 0.4},
            },
        },
    )
    assert res.status_code == 200
    payload = res.json()["data"]
    assert payload["postureWarning"] is False
    assert payload["elbowAngle"] == 180.0
    assert payload["spineAngle"] == 0.0


def test_live_frame_telemetry_endpoint():
    cap = cv2.VideoCapture(str(MODEL_ASSETS["pushup_track"]["sample_videos"]["default"]))
    ok, frame = cap.read()
    cap.release()
    assert ok and frame is not None
    enc_ok, buf = cv2.imencode(".jpg", frame)
    assert enc_ok

    res = client.post(
        "/analyze-frame",
        data={"test_type": "pushup_track"},
        files={"image": ("frame.jpg", buf.tobytes(), "image/jpeg")},
    )
    assert res.status_code == 200, res.text
    telemetry = res.json()["data"]
    assert telemetry["poseDetected"] is True
    assert telemetry["distanceMeters"] is not None and telemetry["distanceMeters"] > 0.5
    assert telemetry["lightingLux"] > 0
    assert telemetry["poseConfidencePct"] > 0.0
    assert telemetry["distanceStatus"] in {"Good", "Too Close", "Too Far"}

    # Invalid image bytes returns structured 422
    bad_res = client.post(
        "/analyze-frame",
        data={"test_type": "pushup_track"},
        files={"image": ("bad.jpg", b"not-an-image", "image/jpeg")},
    )
    assert bad_res.status_code == 422
