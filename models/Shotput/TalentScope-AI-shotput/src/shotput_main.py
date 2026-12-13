import cv2
import json
import math
import os
import joblib
import pandas as pd
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

# --- 1. Helper: Calculate angle between 3 points (A, B, C) ---
def calculate_angle(a, b, c):
    radians = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(a[1] - b[1], a[0] - b[0])
    angle = abs(radians * 180.0 / math.pi)
    if angle > 180.0:
        angle = 360.0 - angle
    return angle

# --- 2. Load BOTH Models (MediaPipe Pose + Your Trained Shot Put Model) ---
pose_model_path = "models/pose_landmarker_lite.task"
base_options = python.BaseOptions(model_asset_path=pose_model_path)
options = vision.PoseLandmarkerOptions(
    base_options=base_options,
    running_mode=vision.RunningMode.VIDEO
)
detector = vision.PoseLandmarker.create_from_options(options)

risk_model = joblib.load("models/shotput_risk_model.pkl")

# --- 3. Open the Shot Put Video ---
video_path = "data/videos/shotput.mp4"
if not os.path.exists(video_path):
    raise FileNotFoundError("Please put a video at data/videos/shotput.mp4 first!")

cap = cv2.VideoCapture(video_path)
fps = cap.get(cv2.CAP_PROP_FPS) or 30
width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

os.makedirs("outputs/videos", exist_ok=True)
os.makedirs("outputs/results", exist_ok=True)
out_video = cv2.VideoWriter(
    "outputs/videos/shotput_annotated.mp4",
    cv2.VideoWriter_fourcc(*"mp4v"),
    fps,
    (width, height)
)

# Variables to track the throw
prev_wrist = None
max_wrist_speed = 0.0
release_angle = 0.0
min_knee_angle = 180.0
elbow_dropped = 0
frame_idx = 0

# --- 4. Process Video Frame by Frame ---
while cap.isOpened():
    ret, frame = cap.read()
    if not ret:
        break

    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
    timestamp_ms = int((frame_idx / fps) * 1000)
    result = detector.detect_for_video(mp_image, timestamp_ms)

    if result.pose_landmarks:
        lm = result.pose_landmarks[0]

        # Right-side joints: 12=Shoulder, 14=Elbow, 16=Wrist, 24=Hip, 26=Knee, 28=Ankle
        shoulder = [lm[12].x, lm[12].y]
        elbow    = [lm[14].x, lm[14].y]
        wrist    = [lm[16].x, lm[16].y]
        hip      = [lm[24].x, lm[24].y]
        knee     = [lm[26].x, lm[26].y]
        ankle    = [lm[28].x, lm[28].y]

        # Track deepest knee bend
        knee_angle = calculate_angle(hip, knee, ankle)
        if knee_angle < min_knee_angle:
            min_knee_angle = knee_angle

        # Track peak wrist speed to capture Release Angle & Elbow position AT THROW
        if prev_wrist is not None:
            dx = wrist[0] - prev_wrist[0]
            dy = wrist[1] - prev_wrist[1]
            speed = math.sqrt(dx * dx + dy * dy) * fps
            if speed > max_wrist_speed:
                max_wrist_speed = speed
                # Works whether athlete throws left OR right
                arm_angle = abs(math.degrees(math.atan2(shoulder[1] - wrist[1], abs(wrist[0] - shoulder[0]))))
                release_angle = round(arm_angle, 2)
                # Check elbow drop only during the actual throw
                elbow_dropped = 1 if elbow[1] > shoulder[1] + 0.05 else 0

        prev_wrist = wrist

        # Draw green dots on joints + live text
        for pt in [shoulder, elbow, wrist, hip, knee, ankle]:
            cx, cy = int(pt[0] * width), int(pt[1] * height)
            cv2.circle(frame, (cx, cy), 6, (0, 255, 0), -1)

        cv2.putText(frame, f"Knee Angle: {int(knee_angle)} deg", (20, 40),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        cv2.putText(frame, f"Release Angle: {release_angle} deg", (20, 80),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 255), 2)

    out_video.write(frame)
    frame_idx += 1

cap.release()
out_video.release()

# --- 5. Predict Injury Risk Using Your Trained ML Model ---
features_df = pd.DataFrame(
    [[release_angle, min_knee_angle, elbow_dropped]],
    columns=["release_angle", "knee_angle", "elbow_dropped"]
)
injury_risk = risk_model.predict(features_df)[0]

# --- 6. Calculate Performance Score (0-100) & Feedback ---
release_error = abs(release_angle - 40.0)
knee_error = abs(min_knee_angle - 115.0)
score = 100.0 - (release_error * 1.2) - (knee_error * 0.5) - (15.0 if elbow_dropped else 0.0)
score = round(max(0.0, min(100.0, score)), 2)

feedback = []
if release_angle < 35:
    feedback.append("Release angle is too low; aim closer to 40 degrees.")
elif release_angle > 45:
    feedback.append("Release angle is too high; drive more forward.")
else:
    feedback.append("Good release angle!")

if elbow_dropped == 1:
    feedback.append("Warning: Throwing elbow dropped below shoulder (shoulder strain risk).")
if min_knee_angle > 140:
    feedback.append("Bend your rear knee more in the power position for extra leg drive.")

# --- 7. Save JSON Report ---
report = {
    "sport": "Shot Put (Glide / Spin)",
    "performance_score": score,
    "injury_risk": injury_risk,
    "metrics": {
        "release_angle_deg": release_angle,
        "power_position_knee_angle_deg": round(min_knee_angle, 2),
        "peak_wrist_speed": round(max_wrist_speed, 2),
        "elbow_dropped": bool(elbow_dropped)
    },
    "feedback": feedback
}

with open("outputs/results/shotput_analysis.json", "w") as f:
    json.dump(report, f, indent=4)

print("Done! Saved outputs/results/shotput_analysis.json and outputs/videos/shotput_annotated.mp4")
print(json.dumps(report, indent=4))