"""Central path configuration and model registry for TalentScope AI."""

from pathlib import Path

AI_SERVICE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = AI_SERVICE_DIR.parent
MODELS_ROOT = PROJECT_ROOT / "models"

# Selected Pushup model directory (Pushup Track; excludes "Pushup Track Before Cleanup")
PUSHUP_DIR = MODELS_ROOT / "Pushup Track" / "TalentScope-AI-pushup_track"
RUNNING_800_DIR = MODELS_ROOT / "Running-800m" / "TalentScope-AI-running-800m"
SHOTPUT_DIR = MODELS_ROOT / "Shotput" / "TalentScope-AI-shotput"
SPRINT_100M_DIR = MODELS_ROOT / "Sprint 100m" / "TalentScope-AI-sprint-100m-model"

TEST_TYPE_ALIASES = {
    "pushup_track": "pushup_track",
    "pushup": "pushup_track",
    "push-up": "pushup_track",
    "sprint_100m": "sprint_100m",
    "sprint_acceleration": "sprint_100m",
    "sprint": "sprint_100m",
    "running_800m": "running_800m",
    "running-800m": "running_800m",
    "800m": "running_800m",
    "shotput": "shotput",
    "shot_put": "shotput",
}

MODEL_ASSETS = {
    "pushup_track": {
        "name": "Push-Up Track AI",
        "sport": "Strength & Conditioning",
        "pose_task": PUSHUP_DIR / "models" / "pose_landmarker_lite.task",
        "rules_xlsx": PUSHUP_DIR / "pushup_track detail_rules.xlsx",
        "sample_videos": {
            "default": PUSHUP_DIR / "data" / "videos" / "workout.mp4",
        },
    },
    "sprint_100m": {
        "name": "100m Sprint Biomechanics AI",
        "sport": "Athletics (100m Sprint)",
        "pose_task": SPRINT_100M_DIR / "models" / "pose_landmarker_lite.task",
        "score_model": SPRINT_100M_DIR / "trained_models" / "sprint_score_model.pkl",
        "injury_model": SPRINT_100M_DIR / "trained_models" / "sprint_injury_model.pkl",
        "validity_model": SPRINT_100M_DIR / "trained_models" / "sprint_validity_model.pkl",
        "rules_xlsx": SPRINT_100M_DIR / "sprint_100m_rules.xlsx",
        "sample_videos": {
            "default": SPRINT_100M_DIR / "data" / "sprint_100m" / "elite_good" / "vid2_01.mp4",
            "elite": SPRINT_100M_DIR / "data" / "sprint_100m" / "elite_good" / "vid2_01.mp4",
            "amateur": SPRINT_100M_DIR / "data" / "sprint_100m" / "amateur_flawed" / "vid6.mp4",
        },
    },
    "running_800m": {
        "name": "800m Middle-Distance Running AI",
        "sport": "Athletics (800m Run)",
        "pose_task": RUNNING_800_DIR / "models" / "pose_landmarker_lite.task",
        "risk_model": RUNNING_800_DIR / "models" / "running800_risk_model.pkl",
        "sample_videos": {},
    },
    "shotput": {
        "name": "Shotput Technique & Risk AI",
        "sport": "Athletics (Shot Put)",
        "pose_task": SHOTPUT_DIR / "models" / "pose_landmarker_lite.task",
        "risk_model": SHOTPUT_DIR / "models" / "shotput_risk_model.pkl",
        "sample_videos": {},
    },
}


def resolve_test_type(raw_test_type: str) -> str:
    """Normalize incoming testType identifier to a canonical AI model key."""
    key = (raw_test_type or "").strip().lower()
    if key in TEST_TYPE_ALIASES:
        return TEST_TYPE_ALIASES[key]
    raise ValueError(
        f"Unsupported test_type '{raw_test_type}'. Supported types: {sorted(MODEL_ASSETS.keys())}"
    )
