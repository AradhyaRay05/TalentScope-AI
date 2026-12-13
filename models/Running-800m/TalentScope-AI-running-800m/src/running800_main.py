import cv2
import json
import math
import os
import joblib
import pandas as pd
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
from running800_rules import evaluate_running800_rules

# --- 1. Helper: Calculate angle between 3 points (A, B, C) ---
def calculate_angle(a, b, c):
    radians = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(a[1] - b[1], a[0] - b[0])
    angle = abs(radians * 180.0 / math.pi)
    if angle > 180.0:
        angle = 360.0 - angle
    return angle

# --- 2. Load BOTH Models (MediaPipe Pose + Trained 800m Model) ---
pose_model_path = "models/pose_landmarker_lite.task"
base_options = python.BaseOptions(model_asset_path=pose_model_path)
options = vision.PoseLandmarkerOptions(
    base_options=base_options,
    running_mode=vision.RunningMode.VIDEO
)
detector = vision.PoseLandmarker.create_from_options(options)

risk_model = joblib.load("models/running800_risk_model.pkl")

# --- 3. Open the 800m Running Video ---
video_path = "data/videos/running800.mp4"
if not os.path.exists(video_path):
    raise FileNotFoundError("Please put a running video at data/videos/running800.mp4 first!")

cap = cv2.VideoCapture(video_path)
fps = cap.get(cv2.CAP_PROP_FPS) or 30
width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

os.makedirs("outputs/videos", exist_ok=True)
os.makedirs("outputs/results", exist_ok=True)
out_video = cv2.VideoWriter(
    "outputs/videos/running800_annotated.mp4",
    cv2.VideoWriter_fourcc(*"mp4v"),
    fps,
    (width, height)
)

# Variables to track running mechanics
lean_angles = []
knee_angles = []
overstriding_frames = 0
total_pose_frames = 0
frame_idx = 0
max_frames = int(fps * 10)  # Process up to 10 seconds

# --- 4. Process Video Frame by Frame ---
while cap.isOpened():
    ret, frame = cap.read()
    if not ret or frame_idx >= max_frames:
        break

    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
    timestamp_ms = int((frame_idx / fps) * 1000)
    result = detector.detect_for_video(mp_image, timestamp_ms)

    if result.pose_landmarks:
        total_pose_frames += 1
        lm = result.pose_landmarks[0]

        # Right-side joints: 12=Shoulder, 24=Hip, 26=Knee, 28=Ankle
        shoulder = [lm[12].x, lm[12].y]
        hip      = [lm[24].x, lm[24].y]
        knee     = [lm[26].x, lm[26].y]
        ankle    = [lm[28].x, lm[28].y]

        # 1. Torso lean angle from vertical
        dx_torso = abs(shoulder[0] - hip[0])
        dy_torso = abs(hip[1] - shoulder[1]) + 1e-6
        torso_lean = math.degrees(math.atan2(dx_torso, dy_torso))
        lean_angles.append(torso_lean)

        # 2. Knee flexion angle (collect all frames to ignore single-frame glitches)
        knee_angle = calculate_angle(hip, knee, ankle)
        knee_angles.append(knee_angle)

        # 3. Overstriding check (calibrated threshold so normal push-off isn't penalized)
        if (abs(ankle[0] - hip[0]) / dy_torso) > 1.05:
            overstriding_frames += 1

        # Draw green dots on joints + live text
        for pt in [shoulder, hip, knee, ankle]:
            cx, cy = int(pt[0] * width), int(pt[1] * height)
            cv2.circle(frame, (cx, cy), 6, (0, 255, 0), -1)

        cv2.putText(frame, f"Torso Lean: {int(torso_lean)} deg", (20, 40),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        cv2.putText(frame, f"Knee Angle: {int(knee_angle)} deg", (20, 80),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 255), 2)

    out_video.write(frame)
    frame_idx += 1

cap.release()
out_video.release()

# --- 5. Summarize Metrics & Predict Injury Risk ---
avg_torso_lean = round(sum(lean_angles) / len(lean_angles), 2) if lean_angles else 0.0

# Use 20th-percentile knee angle to filter out single-frame pose overlap glitches
if knee_angles:
    sorted_knees = sorted(knee_angles)
    rep_knee_angle = round(sorted_knees[int(len(sorted_knees) * 0.20)], 2)
else:
    rep_knee_angle = 0.0

overstriding = 1 if (total_pose_frames > 0 and (overstriding_frames / total_pose_frames) > 0.25) else 0

features_df = pd.DataFrame(
    [[avg_torso_lean, rep_knee_angle, overstriding]],
    columns=["torso_lean", "knee_angle", "overstriding"]
)
injury_risk = risk_model.predict(features_df)[0]

# --- 6. Olympic Rule Engine & Performance Score (0-100) ---
rules_result = evaluate_running800_rules(avg_torso_lean, rep_knee_angle, overstriding)

lean_error = abs(avg_torso_lean - 8.5)
knee_error = abs(rep_knee_angle - 108.0)
score = 100.0 - (lean_error * 2.0) - (knee_error * 0.5) - (15.0 if overstriding else 0.0)
score = round(max(0.0, min(100.0, score)), 2)

# --- 7. Save JSON Report ---
report = {
    "sport": "800m Run (Middle Distance)",
    "performance_score": score,
    "injury_risk": injury_risk,
    "metrics": {
        "avg_torso_lean_deg": avg_torso_lean,
        "min_knee_angle_deg": rep_knee_angle,
        "overstriding": bool(overstriding)
    },
    "olympic_rules": rules_result
}

with open("outputs/results/running800_analysis.json", "w") as f:
    json.dump(report, f, indent=4)

print("Done! Saved outputs/results/running800_analysis.json and outputs/videos/running800_annotated.mp4")
print(json.dumps(report, indent=4))