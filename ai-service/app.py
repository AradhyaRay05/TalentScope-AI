"""FastAPI AI Microservice exposing TalentScope's 4 sports biomechanics models."""

from __future__ import annotations

import os
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

# Limit OpenCV FFmpeg H.264 reference buffers before importing cv2 to prevent 4K OOM spikes
os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "threads;1")

# Ensure ai-service directory itself is importable regardless of cwd
_SERVICE_DIR = str(Path(__file__).resolve().parent)
if _SERVICE_DIR not in sys.path:
    sys.path.insert(0, _SERVICE_DIR)

from config import MODEL_ASSETS, resolve_test_type
from analyzers.keypoints import evaluate_live_keypoints
from analyzers.live_frame import analyze_live_frame_bytes
from analyzers.pushup import analyze_pushup_video
from analyzers.running_800m import analyze_running_800m_video
from analyzers.shotput import analyze_shotput_video
from analyzers.sprint_100m import analyze_sprint_100m_video


ANALYZER_DISPATCH: Dict[str, Callable[[str, str], Dict[str, Any]]] = {
    "pushup_track": analyze_pushup_video,
    "sprint_100m": analyze_sprint_100m_video,
    "running_800m": analyze_running_800m_video,
    "shotput": analyze_shotput_video,
}

app = FastAPI(
    title="TalentScope AI Biomechanics Service",
    version="1.0.0",
    description="MediaPipe + Scikit-Learn inference API for Pushup Track, Sprint 100m, Running 800m, and Shotput.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class KeypointsRequest(BaseModel):
    testType: Optional[str] = "pushup_track"
    landmarks: Optional[Dict[str, Any]] = None
    kneeAngle: Optional[float] = None
    spineAngle: Optional[float] = None
    elbowAngle: Optional[float] = None


def _asset_status() -> Dict[str, Dict[str, Any]]:
    status: Dict[str, Dict[str, Any]] = {}
    for key, cfg in MODEL_ASSETS.items():
        checks = {}
        for k, v in cfg.items():
            if isinstance(v, Path):
                checks[k] = v.exists()
        samples = {
            name: path.exists() for name, path in cfg.get("sample_videos", {}).items()
        }
        ready = all(checks.values()) if checks else False
        status[key] = {
            "name": cfg["name"],
            "sport": cfg["sport"],
            "ready": ready,
            "assets": checks,
            "samples": samples,
            "hasSampleVideo": any(samples.values()),
        }
    return status


@app.get("/health")
def health_check():
    models = _asset_status()
    all_ready = all(m["ready"] for m in models.values())
    return {
        "status": "ok" if all_ready else "degraded",
        "service": "talentscope-ai-service",
        "models": models,
    }


@app.get("/models")
def list_models():
    return {"success": True, "models": _asset_status()}


@app.api_route("/sample-video/{test_type}", methods=["GET", "HEAD"])
def get_sample_video(test_type: str, variant: str = "default"):
    try:
        canonical = resolve_test_type(test_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "INVALID_TEST_TYPE", "message": str(exc)})
    samples = MODEL_ASSETS[canonical].get("sample_videos", {})
    sample_path = samples.get(variant) or samples.get("default")
    if not sample_path or not sample_path.exists():
        raise HTTPException(
            status_code=404,
            detail={"code": "NO_SAMPLE_VIDEO", "message": f"No sample video available for '{canonical}'."},
        )
    return FileResponse(str(sample_path), media_type="video/mp4", filename=sample_path.name)


@app.post("/analyze-keypoints")
def analyze_keypoints_endpoint(req: KeypointsRequest):
    return {"success": True, "data": evaluate_live_keypoints(req.model_dump())}


@app.post("/analyze-frame")
async def analyze_frame_endpoint(
    test_type: str = Form("pushup_track"),
    image: UploadFile = File(...),
):
    raw = await image.read()
    if not raw:
        raise HTTPException(status_code=400, detail={"code": "EMPTY_FRAME", "message": "Empty image frame"})
    try:
        result = await run_in_threadpool(analyze_live_frame_bytes, raw, test_type)
        return {"success": True, "data": result}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail={"code": "UNREADABLE_FRAME", "message": str(exc)})


@app.post("/analyze")
async def analyze_video_endpoint(
    test_type: str = Form(...),
    use_sample: bool = Form(False),
    sample_variant: str = Form("default"),
    video: Optional[UploadFile] = File(None),
):
    try:
        canonical = resolve_test_type(test_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "INVALID_TEST_TYPE", "message": str(exc)})

    analyzer = ANALYZER_DISPATCH[canonical]
    temp_path: Optional[str] = None

    try:
        if video is not None and video.filename:
            suffix = Path(video.filename).suffix or ".mp4"
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                shutil.copyfileobj(video.file, tmp)
                temp_path = tmp.name
            video_path = temp_path
            source_label = video.filename
        elif use_sample:
            samples = MODEL_ASSETS[canonical].get("sample_videos", {})
            sample_path = samples.get(sample_variant) or samples.get("default")
            if not sample_path or not sample_path.exists():
                raise HTTPException(
                    status_code=400,
                    detail={
                        "code": "NO_SAMPLE_VIDEO",
                        "message": f"No built-in sample video ships for '{canonical}'. Please upload an .mp4/.mov clip.",
                    },
                )
            video_path = str(sample_path)
            source_label = sample_path.name
        else:
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "VIDEO_REQUIRED",
                    "message": "Provide a video file upload or set use_sample=true where supported.",
                },
            )

        result = await run_in_threadpool(analyzer, video_path, source_label)
        return {"success": True, "data": result}

    except HTTPException:
        raise
    except FileNotFoundError as exc:
        return JSONResponse(
            status_code=500,
            content={"success": False, "code": "MODEL_ASSET_MISSING", "message": str(exc)},
        )
    except ValueError as exc:
        msg = str(exc)
        code = msg.split(":", 1)[0].strip() if ":" in msg else "ANALYSIS_INVALID_VIDEO"
        return JSONResponse(
            status_code=422,
            content={"success": False, "code": code, "message": msg},
        )
    except Exception as exc:
        return JSONResponse(
            status_code=500,
            content={"success": False, "code": "AI_INFERENCE_ERROR", "message": str(exc)},
        )
    finally:
        if temp_path and os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("app:app", host="0.0.0.0", port=port, reload=False)
